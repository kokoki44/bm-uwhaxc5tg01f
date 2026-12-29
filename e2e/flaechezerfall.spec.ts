import { expect, test } from "@playwright/test";
import { kaufePlan, spielMitHofUndBus } from "./hilfen";

// Koko, Frage 4 nach 3d (A3d-17): Zerfällt eine Fläche im Plan, gehört der Bus zu dem Teil unter seinem Platz, und der Editor sagt es.
test("Zerfallene Fläche: Der Editor nennt die Busse, die zu einem anderen Teil gehören; sie bleiben stehen, auch nach Kauf und Neuladen", async ({ page }) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Zerfall Test");
  const meldung = page.getByTestId("editor-meldung"), rechteck = page.getByTestId("bus-im-hof").first().locator("rect").first();
  const lage = async () => [await rechteck.getAttribute("x"), await rechteck.getAttribute("y")];
  const eintraege = page.getByTestId("editor-liste").locator("button");
  const baue = async (typ: string, r: [number, number, number, number]) => {
    const vorher = await eintraege.count();
    await page.getByTestId(`werkzeug-${typ}`).check();
    if (typ === "stellflaeche") await page.getByTestId("flaeche-platzgroesse").selectOption("standard");
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
    await page.getByTestId("e-t").press("Enter");
    await expect(eintraege).toHaveCount(vorher + 1);
  };
  const zukauf = async (seite: string, m: number) => {
    await page.getByTestId("zukauf-seite").selectOption(seite);
    await page.getByTestId("zukauf-meter").fill(String(m));
    await page.getByTestId("zukauf-kaufen").click();
  };
  await page.getByTestId("menu-betriebshof").click();
  await zukauf("s", 20);
  await zukauf("o", 46);
  // Drei Teile nebeneinander verschmelzen, Fahrwege auf beiden Seiten. Das dritte beginnt 69 m neben dem ersten, das sind genau
  // 20 Plätze zu 3,45 m: Sein erster Platz liegt auch allein an derselben Stelle
  await baue("fahrweg", [0, 23, 4, 37]);
  await baue("fahrweg", [50, 16, 46, 7]);
  await baue("fahrweg", [92, 23, 4, 37]);
  for (const [x, b] of [[4, 34], [38, 35], [73, 19]]) await baue("stellflaeche", [x, 40, b, 19]);
  await kaufePlan(page);
  await page.getByTestId("editor-schliessen").click();
  // Bus 1 auf den ersten Platz über dem dritten Teil
  await page.getByTestId("menu-fahrzeuge").click();
  const fz = page.getByTestId("fenster-fahrzeuge"), wahl = fz.getByTestId("fahrzeug-umsetzen");
  await fz.getByTestId("fahrzeug-1").click();
  await wahl.selectOption((await wahl.locator("option", { hasText: /Stellplatzfläche .* Platz 21$/ }).first().getAttribute("value"))!);
  await fz.getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  const vorher = await lage();
  expect(Number(vorher[0])).toBeGreaterThanOrEqual(73);

  // Ohne das mittlere Teil zerfällt die Fläche. Der Bus zeigte auf das erste Teil, er steht auf dem dritten
  await eintraege.filter({ hasText: /^Stellplatzfläche \d/ }).nth(1).click();
  await page.getByTestId("auswahl-abreissen").click();
  await expect(meldung).toContainText("Eine Stellplatzfläche ist in Teile zerfallen. 1 Bus gehört jetzt zu dem Teil, auf dem sein Platz liegt, und bleibt stehen.");
  expect(await lage()).toEqual(vorher);
  await kaufePlan(page);
  expect(await lage()).toEqual(vorher);

  await page.evaluate(() => (window as unknown as { __spieltest: { speichern(): Promise<boolean> } }).__spieltest.speichern());
  await page.reload();
  await page.getByTestId("setup-weiter").click({ timeout: 60000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click({ timeout: 60000 });
  await page.getByTestId("menu-betriebshof").click();
  expect(await lage()).toEqual(vorher);
  expect(fehler).toEqual([]);
});
