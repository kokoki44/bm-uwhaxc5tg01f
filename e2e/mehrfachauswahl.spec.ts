import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { euroWert, kaufePlan, spielMitHofUndBus } from "./hilfen";

// A3d-30: mehrere Plätze auswählen und auf einmal mit Ladestationen ausrüsten.
const preis = config.betriebshof.ladestationEur;

test("Mehrfachauswahl: Umschalt mit Klick und Ziehen, Esc, Strg verschiebt weiter; einbauen, einmal rückgängig, ohne Maus, Auswahl verfällt", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Mehrfach Test");
  await page.getByTestId("menu-betriebshof").click();
  const panel = page.getByTestId("mehrfach"), anzahl = page.getByTestId("mehrfach-anzahl"), folge = page.getByTestId("mehrfach-folge"), marken = page.getByTestId("mehrfach-marke");
  const einbauen = page.getByTestId("mehrfach-einbauen"), kw = page.getByTestId("mehrfach-leistung"), dazu = page.getByTestId("mehrfach-dazu"), zeichen = page.getByTestId("station-zeichen");
  const meldung = page.getByTestId("editor-meldung"), liste = page.getByTestId("editor-liste"), stellplaetze = liste.locator("button", { hasText: /^Stellplatz \d/ }), svg = page.getByTestId("editor-flaeche");
  const summe = (wert: number) => expect.poll(() => euroWert(page.getByTestId("plan-summe"))).toBeCloseTo(wert, 2);
  const punkt = (x: number, y: number) =>
    svg.evaluate((el, [px, py]) => {
      const p = new DOMPoint(px, py).matrixTransform((el as SVGSVGElement).getScreenCTM()!);
      return [p.x, p.y] as const;
    }, [x, y] as const);
  const klick = async (p: Page, x: number, y: number, ...tasten: string[]) => {
    for (const t of tasten) await p.keyboard.down(t);
    await p.mouse.click(...(await punkt(x, y)));
    for (const t of tasten) await p.keyboard.up(t);
  };
  const ziehe = async (p: Page, von: [number, number], bis: [number, number], ...tasten: string[]) => {
    const a = await punkt(...von), b = await punkt(...bis);
    for (const t of tasten) await p.keyboard.down(t);
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    await p.mouse.move(...b);
    await expect(p.getByTestId("mehrfach-rahmen")).toHaveCount(tasten.includes("Control") ? 0 : 1);
    await p.mouse.up();
    for (const t of tasten) await p.keyboard.up(t);
  };

  // Zwei Flächen ohne Weg am Fahrweg: nördlich eine Reihe, südlich zwei, deren hintere kein Bus erreicht
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-kaufen").click();
  await page.getByTestId("werkzeug-stellflaeche").check();
  await page.getByTestId("flaeche-platzgroesse").selectOption("standard");
  await page.getByTestId("flaeche-weg").selectOption("ohne");
  for (const [x, y, b, t, aufstellung] of [[20, 1, 30, 15, "senkrecht"], [9, 23, 18, 30, "laengs"]] as const) {
    await page.getByTestId("flaeche-aufstellung").selectOption(aufstellung);
    for (const [id, v] of [["e-x", x], ["e-y", y], ["e-b", b], ["e-t", t]] as const) await page.getByTestId(id).fill(String(v));
    await page.getByTestId("e-t").press("Enter");
  }
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("17 (4 Stellplätze, 0 Hallenplätze, 13 auf Stellplatzflächen)");
  await kaufePlan(page);
  await page.getByTestId("werkzeug-auswahl").check();
  await expect(page.getByTestId("editor-baukosten")).toContainText("Umschalt mit Klick oder Ziehen wählt mehrere Plätze");
  await expect(panel).toBeHidden();

  // Umschalt mit Klick: Stellplatz, Platz einer Fläche und ein nicht erreichbarer; ein zweiter Klick nimmt ihn heraus
  await klick(page, 6, 8, "Shift");
  await klick(page, 21.7, 8, "Shift");
  await klick(page, 10.7, 45, "Shift");
  await expect(anzahl).toHaveText("3 Plätze ausgewählt");
  await expect(folge.locator("li")).toHaveText(["Neue Ladestationen: 2", "Übersprungen, nicht erreichbar: 1", /^Gesamtkosten: 150\.000,00\s€$/]);
  await expect(einbauen).toHaveText(/^2 Ladestationen einbauen \(150\.000,00\s€\)$/);
  await expect(marken).toHaveCount(3);
  // Nicht nur an der Farbe zu erkennen: Jede Marke trägt einen Haken
  await expect(marken.locator("polyline")).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("mehrfach-klick.png") });
  await klick(page, 10.7, 45, "Shift");
  await expect(anzahl).toHaveText("2 Plätze ausgewählt");
  await expect(folge).not.toContainText("nicht erreichbar");
  // Auf dem Fahrweg liegt kein Platz: Es ändert sich nichts
  await klick(page, 20, 19, "Shift");
  await expect(anzahl).toHaveText("2 Plätze ausgewählt");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(marken).toHaveCount(0);

  // Ein einfach ausgewählter Platz gehört dazu
  await klick(page, 6, 8);
  await klick(page, 10, 8, "Shift");
  await expect(anzahl).toHaveText("2 Plätze ausgewählt");
  await page.getByTestId("mehrfach-aufheben").click();
  await expect(panel).toBeHidden();

  // Rahmen: nur Plätze, deren Mitte darin liegt (die des vierten bei x 18 nicht), die Ansicht bleibt stehen
  const ganz = await svg.getAttribute("viewBox");
  await ziehe(page, [2, 5], [17, 17], "Shift");
  await expect(anzahl).toHaveText("3 Plätze ausgewählt");
  await expect(page.getByTestId("mehrfach-rahmen")).toHaveCount(0);
  expect(await svg.getAttribute("viewBox")).toBe(ganz);
  // Ein Rahmen ohne Platz lässt die Auswahl stehen und sagt es
  await ziehe(page, [32, 26], [45, 50], "Shift");
  await expect(meldung).toContainText("liegt die Mitte keines Stellplatzes");
  await expect(anzahl).toHaveText("3 Plätze ausgewählt");

  // Strg verschiebt, auch zusammen mit Umschalt, und ändert die Auswahl nicht
  for (const tasten of [["Control"], ["Control", "Shift"]]) {
    await page.getByTestId("zoom-plus").click();
    const vorher = await svg.getAttribute("viewBox");
    await ziehe(page, [25, 50], [20, 45], ...tasten);
    expect(await svg.getAttribute("viewBox")).not.toBe(vorher);
    await expect(anzahl).toHaveText("3 Plätze ausgewählt");
    await page.getByTestId("zoom-ganz").click();
  }

  // Einbauen: eine Leistung für alle, ein Planschritt; die Platzzahl bleibt
  await kw.fill("500");
  await einbauen.click();
  await expect(meldung).toContainText("zwischen 22 und 450 kW");
  await summe(0);
  await kw.fill("300");
  await einbauen.click();
  await expect(meldung).toHaveText(/^3 Ladestationen mit 300 kW geplant für 225\.000,00\s€\.$/);
  await expect(zeichen).toHaveText(Array(3).fill("⚡ 300 kW"));
  await summe(3 * preis);
  await expect(folge.locator("li")).toHaveText(["Neue Ladestationen: 0", "Übersprungen, schon ausgerüstet: 3", /^Gesamtkosten: 0,00\s€$/]);
  await expect(einbauen).toBeDisabled();
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("17 (4 Stellplätze");
  await page.screenshot({ path: info.outputPath("mehrfach-eingebaut.png") });
  await page.getByTestId("plan-zurueck").click();
  await expect(zeichen).toHaveCount(0);
  await summe(0);
  await expect(page.getByTestId("plan-zurueck")).toBeDisabled();
  await expect(einbauen).toHaveText(/^3 Ladestationen einbauen/);

  // Ohne Maus: alle Plätze der Fläche, dann einzelne dazu und wieder weg
  await liste.locator("button", { hasText: /18 × 30/ }).press("Enter");
  await page.getByTestId("mehrfach-flaeche").press("Enter");
  await expect(anzahl).toHaveText("13 Plätze ausgewählt");
  await expect(folge).toContainText("Neue Ladestationen: 8");
  await expect(folge).toContainText("Übersprungen, nicht erreichbar: 5");
  await expect(page.getByTestId("mehrfach-flaeche")).toBeFocused();
  await page.getByTestId("auswahl-platz").selectOption({ index: 1 });
  await expect(dazu).toHaveText("Aus der Auswahl nehmen");
  await dazu.press("Enter");
  await expect(anzahl).toHaveText("12 Plätze ausgewählt");
  await expect(dazu).toHaveText("Zur Auswahl hinzufügen");
  await expect(dazu).toBeFocused();
  await stellplaetze.nth(3).press("Enter");
  await dazu.press("Enter");
  await expect(anzahl).toHaveText("13 Plätze ausgewählt");

  // Fällt ein Platz durch einen Planschritt weg, verfällt die Auswahl mit Hinweis
  await page.getByTestId("auswahl-abreissen").click();
  await expect(meldung).toContainText("Die Auswahl mehrerer Plätze ist aufgehoben");
  await expect(panel).toBeHidden();
  await page.getByTestId("plan-zurueck").click();
  await expect(panel).toBeHidden();
  // Ebenso beim Wechsel des Werkzeugs
  await klick(page, 6, 8, "Shift");
  await expect(marken).toHaveCount(1);
  await page.getByTestId("werkzeug-fahrweg").check();
  await expect(panel).toBeHidden();
  await expect(marken).toHaveCount(0);
  await page.getByTestId("werkzeug-auswahl").check();

  // Gekaufte Stationen, deren Ausbau geplant ist, bleiben mit ihrer Leistung, nur die dritte wird neu gekauft
  await ziehe(page, [2, 5], [13, 17], "Shift");
  await kw.fill("50");
  await einbauen.click();
  await kaufePlan(page);
  await expect(anzahl).toHaveText("2 Plätze ausgewählt");
  for (const i of [0, 1]) {
    await stellplaetze.nth(i).click();
    await page.getByTestId("station-ausbauen").click();
  }
  await summe(-preis);
  await expect(einbauen).toHaveText("2 Ladestationen behalten (kostenlos)");
  await klick(page, 14, 8, "Shift");
  await expect(folge.locator("li")).toHaveText(["Neue Ladestationen: 1", "Bleiben kostenlos, ihr Ausbau war nur geplant: 2", /^Gesamtkosten: 75\.000,00\s€$/]);
  await kw.fill("200");
  await einbauen.click();
  await expect(meldung).toHaveText(/^1 Ladestation mit 200 kW geplant für 75\.000,00\s€\. 2 Ladestationen bleiben, ohne Kosten\.$/);
  await summe(preis);
  await expect(zeichen).toHaveText(["⚡ 50 kW", "⚡ 50 kW", "⚡ 200 kW"]);
  expect(fehler).toEqual([]);
});
