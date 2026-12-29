import { expect, test } from "@playwright/test";
import { kaufePlan, spielMitHofUndBus } from "./hilfen";

// A3d-28: Stellplatzfläche ohne Weg im Editor ziehen und eingeben, die Tiefe passt immer für eine oder zwei Reihen.
test("Ohne Weg: Die Tiefe rastet beim Ziehen ein, die Eingabe lehnt andere Tiefen ab, mit dem Fahrweg zählen die Plätze", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Ziehen Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  const svg = page.getByTestId("editor-flaeche"), vorschau = page.getByTestId("vorschau"), kosten = page.getByTestId("editor-baukosten"), meldung = page.getByTestId("editor-meldung");
  const weg = page.getByTestId("flaeche-weg"), auswahl = page.getByTestId("editor-auswahl"), teile = page.locator("[data-bauteil]"), plaetze = page.getByTestId("sum-abstellplaetze");
  const punkt = (x: number, y: number) =>
    svg.evaluate((el, [px, py]) => {
      const p = new DOMPoint(px, py).matrixTransform((el as unknown as SVGSVGElement).getScreenCTM()!);
      return [p.x, p.y] as [number, number];
    }, [x, y]);
  const maus = async (x: number, y: number) => page.mouse.move(...(await punkt(x, y)), { steps: 4 });
  const lage = () => vorschau.evaluate((v) => ["x", "y", "width", "height"].map((n) => Number(v.getAttribute(n))));
  const felder = () => Promise.all(["e-x", "e-y", "e-b", "e-t"].map(async (id) => Number(await page.getByTestId(id).inputValue())));
  const gib = async (r: number[]) => {
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
  };

  // Vorgabe ist "mit Weg"; die Auswahl steht nur bei der Stellplatzfläche
  await page.getByTestId("werkzeug-stellplatz").check();
  await expect(weg).toBeHidden();
  await page.getByTestId("werkzeug-stellflaeche").check();
  await expect(weg).toHaveValue("mit");
  await page.getByTestId("flaeche-platzgroesse").selectOption("standard");
  await weg.selectOption("ohne");
  await expect(page.getByTestId("flaeche-aufstellung").locator("option:checked")).toHaveText("Reihen entlang der längeren Seite");

  // Am Rand: Zwei Reihen passen nicht, es bleibt bei einer. Zurück am Anfang ohne Länge wird nichts gebaut
  const vorher = await teile.count();
  await maus(10, 80);
  await page.mouse.down();
  await maus(50, 99);
  expect(await lage()).toEqual([10, 80, 40, 15]);
  await maus(10, 80);
  await page.mouse.up();
  await expect(teile).toHaveCount(vorher);

  // Von unten rechts nach oben links: Die Ecke unten rechts bleibt stehen, die Tiefe springt zwischen 15 und 30 m
  const ecke = [50, 90];
  await maus(ecke[0], ecke[1]);
  await page.mouse.down();
  await maus(10, 80);
  expect(await lage()).toEqual([10, 75, 40, 15]);
  await expect(kosten).toContainText("72.000,00 €");
  await expect(kosten).toContainText("Plätze: 11, ohne Fahrgasse, Reihen von West nach Ost.");
  await maus(10, 64);
  expect(await lage()).toEqual([10, 60, 40, 30]);
  await expect(kosten).toContainText("Plätze: 22, ohne Fahrgasse");
  await expect(page.getByTestId("vorschau-muster").getByTestId("flaeche-platz")).toHaveCount(22);
  await expect(page.getByTestId("vorschau-muster").getByTestId("flaeche-gasse")).toHaveCount(0);
  await page.mouse.up();
  await expect(teile).toHaveCount(vorher + 1);
  expect(await felder()).toEqual([10, 60, 40, 30]);
  await expect(auswahl).toContainText("Lage x 10 m, y 60 m, Größe 40 × 30 m");
  await expect(page.getByTestId("auswahl-kapazitaet")).toHaveText(/^22 Plätze zu 3,[45] × 15 m, ohne Weg, Reihen von West nach Ost$/);
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("0 von 22 Plätzen erreichbar.");
  await expect(page.getByTestId("flaeche-platz-blass")).toHaveCount(22);
  await expect(page.getByTestId("editor-fehler")).toHaveCount(0);

  // Passt auch eine Reihe nicht, steht der Grund da und gebaut wird nichts
  await maus(10, 92);
  await page.mouse.down();
  await maus(30, 98);
  expect(await lage()).toEqual([10, 92, 20, 15]);
  const grund = "Hier passt keine Reihe aufs Grundstück: Bis zum Rand sind es 8 m, eine Reihe ist 15 m tief.";
  await expect(kosten).toContainText(grund);
  await page.mouse.up();
  await expect(meldung).toContainText(grund);
  await expect(teile).toHaveCount(vorher + 1);

  // Eingabe: 20 m abgelehnt, die Werte bleiben stehen; 15 m wird gebaut
  await gib([10, 40, 40, 20]);
  await expect(kosten).toContainText("Die Tiefe 20 m passt nicht.");
  await page.getByTestId("e-t").press("Enter");
  await expect(meldung).toContainText("Die Tiefe 20 m passt nicht. Passend sind 15 m für eine Reihe oder 30 m für zwei Reihen.");
  expect(await felder()).toEqual([10, 40, 40, 20]);
  await expect(teile).toHaveCount(vorher + 1);
  await gib([12, 28, 20, 30]);
  await expect(kosten).toContainText("Die Reihen laufen hier von Nord nach Süd, ihre Tiefe steht im Feld Breite. Die Tiefe 20 m passt nicht.");
  await gib([10, 40, 36, 15]);
  await page.getByTestId("e-t").press("Enter");
  await expect(teile).toHaveCount(vorher + 2);

  // Gekauft wird auch ohne Zufahrt; mit dem Fahrweg dazwischen zählen die Plätze an ihm
  await kaufePlan(page);
  await expect(plaetze).toContainText("0 auf Stellplatzflächen");
  await page.getByTestId("werkzeug-fahrweg").check();
  await gib([10, 55, 40, 5]);
  await page.getByTestId("e-t").press("Enter");
  await expect(plaetze).toContainText("0 auf Stellplatzflächen");
  await gib([46, 23, 4, 32]);
  await page.getByTestId("e-t").press("Enter");
  await expect(plaetze).toContainText("21 auf Stellplatzflächen");
  await expect(page.getByTestId("flaeche-platz-blass")).toHaveCount(11);
  await expect(page.getByTestId("editor-warnungen")).toContainText("sind 11 von 22 Plätzen erreichbar. Die übrigen zählen, sobald ihre Stirnseite ganz an Fahrweg oder Tor liegt.");
  await page.getByTestId("editor-liste").locator("button", { hasText: /40 × 30/ }).click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("11 von 22 Plätzen erreichbar.");
  await expect(page.getByTestId("auswahl-flaeche-aufstellung").locator("option:checked")).toHaveText("Reihen von West nach Ost");
  await page.screenshot({ path: info.outputPath("ohne-weg-erreichbar.png") });
  await kaufePlan(page);
  expect(fehler).toEqual([]);
});
