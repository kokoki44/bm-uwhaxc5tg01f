import { expect, test } from "@playwright/test";
import { baueStellplatz, kaufePlan, spielMitHofUndBus } from "./hilfen";

// A3d-29: Fahrwege sind auch über die Fahrgasse einer Stellplatzfläche verbunden, nicht aber über Stellplätze.
test("Durchfahrt: Fahrweg und Stellplatz hinter einer Fläche sind über ihre Gasse verbunden, der Editor nennt den Grund, wenn nicht", async ({ page }, info) => {
  test.setTimeout(180000);
  const seitenfehler: string[] = [];
  page.on("pageerror", (e) => seitenfehler.push(String(e)));
  await spielMitHofUndBus(page, "Durchfahrt Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  const fehler = page.getByTestId("editor-fehler"), plaetze = page.getByTestId("sum-abstellplaetze"), meldung = page.getByTestId("editor-meldung");
  const bau = async (typ: string, r: number[]) => {
    await page.getByTestId(`werkzeug-${typ}`).check();
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
    await page.getByTestId("e-t").press("Enter");
  };

  // Fahrweg im Osten am Tor, ein zweiter im Westen mit einem Stellplatz daran: noch ohne Verbindung
  await bau("fahrweg", [46, 23, 4, 55]);
  await bau("fahrweg", [6, 40, 4, 40]);
  await baueStellplatz(page, 6, 80);
  await expect(plaetze).toContainText("(4 Stellplätze");
  await expect(fehler).toContainText(/Fehlende Zufahrt: Fahrweg \d+ ist nicht mit dem Tor verbunden\./);

  // Die Fläche dazwischen verbindet sie über ihre Fahrgasse
  await page.getByTestId("werkzeug-stellflaeche").check();
  await page.getByTestId("flaeche-platzgroesse").selectOption("standard");
  await bau("stellflaeche", [10, 40, 36, 34]);
  await expect(plaetze).toContainText("20 auf Stellplatzflächen");
  await expect(plaetze).toContainText("(5 Stellplätze");
  await expect(fehler).toHaveCount(0);

  // Ein Fahrweg, der nur an Stellplätze grenzt, bekommt einen eigenen Grund, bis er an einem Fahrweg hängt
  await bau("fahrweg", [15, 74, 25, 4]);
  await expect(fehler.locator("li")).toHaveCount(1);
  await expect(fehler).toContainText(/Fahrweg \d+ grenzt an Stellplatzfläche \d+ nur an Stellplätze, nicht an eine Fahrgasse\. Dort kommt kein Bus durch\./);
  await page.screenshot({ path: info.outputPath("durchfahrt.png") });
  await bau("fahrweg", [40, 74, 6, 4]);
  await expect(fehler).toHaveCount(0);

  // Gedrehte Reihen: Die Fläche bleibt über den Fahrweg im Süden erreichbar, der Stellplatz dahinter nicht. Davor warnt der Editor
  await page.getByTestId("editor-liste").locator("button", { hasText: /36 × 34/ }).click();
  await page.getByTestId("auswahl-flaeche-aufstellung").selectOption("laengs");
  await page.getByTestId("auswahl-flaeche-aendern").click();
  await expect(meldung).toContainText("Plätze: 20, danach 18. Andere Abstellplätze verlieren ihre Zufahrt, weil sie über diese Fläche führt: 1.");
  await expect(plaetze).toContainText("(5 Stellplätze");
  await page.getByTestId("auswahl-flaeche-aendern-ja").click();
  await expect(plaetze).toContainText("(4 Stellplätze");
  await expect(plaetze).toContainText("18 auf Stellplatzflächen");
  await expect(fehler).toContainText(/Fahrweg \d+ grenzt an Stellplatzfläche \d+ nur an Stellplätze/);
  await page.getByTestId("plan-zurueck").click();
  await expect(plaetze).toContainText("(5 Stellplätze");
  await kaufePlan(page);
  await expect(fehler).toHaveCount(0);
  await expect(plaetze).toContainText("20 auf Stellplatzflächen");
  expect(seitenfehler).toEqual([]);
});
