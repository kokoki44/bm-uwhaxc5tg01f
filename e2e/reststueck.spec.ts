import { expect, test } from "@playwright/test";
import { spielMitHofUndBus } from "./hilfen";

// Koko, Frage 6 nach 3d (A3d-13): Bliebe durch eine neue Aufstellung ein zu schmales Teil allein übrig, nennt der Editor diesen Grund.
test("Aufstellung ändern: gesperrt mit eigenem Text, wenn ein Teil unter dem Mindestmaß allein übrig bliebe", async ({ page }) => {
  test.setTimeout(120000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Reststueck Test");
  await page.getByTestId("menu-betriebshof").click();
  const meldung = page.getByTestId("editor-meldung"), eintraege = page.getByTestId("editor-liste").locator("button"), aufstellung = page.getByTestId("auswahl-flaeche-aufstellung");
  const baue = async (typ: string, r: number[]) => {
    const vorher = await eintraege.count();
    await page.getByTestId(`werkzeug-${typ}`).check();
    if (typ === "stellflaeche") await page.getByTestId("flaeche-aufstellung").selectOption(r[0] === 76 ? "laengs" : "senkrecht");
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
    await page.getByTestId("e-t").press("Enter");
    await expect(eintraege).toHaveCount(vorher + 1);
  };
  await page.getByTestId("zukauf-seite").selectOption("o");
  await page.getByTestId("zukauf-meter").fill("46");
  await page.getByTestId("zukauf-kaufen").click();
  // Der Streifen 2 × 20 gehört zur Fläche im Westen. Die Fläche im Osten ist nur wegen ihrer Aufstellung eigenständig
  await baue("fahrweg", [50, 0, 4, 40]);
  await baue("stellflaeche", [54, 0, 20, 20]);
  await baue("stellflaeche", [74, 0, 2, 20]);
  await baue("stellflaeche", [76, 0, 20, 18]);
  const summe = await page.getByTestId("sum-abstellplaetze").textContent();
  await expect(aufstellung).toHaveValue("laengs");
  await aufstellung.selectOption("senkrecht");
  await page.getByTestId("auswahl-flaeche-aendern").click();
  await expect(meldung).toContainText("Danach stünde ein Teil dieser oder einer angrenzenden Fläche allein, das kleiner als das Mindestmaß ist.");
  await expect(page.getByTestId("auswahl-flaeche-aendern-ja")).toBeHidden();
  await expect(page.getByTestId("sum-abstellplaetze")).toHaveText(summe!);

  // Ohne den Streifen geht es
  await eintraege.filter({ hasText: /2 × 20/ }).click();
  await page.getByTestId("auswahl-abreissen").click();
  await eintraege.filter({ hasText: /20 × 18/ }).click();
  await aufstellung.selectOption("senkrecht");
  await page.getByTestId("auswahl-flaeche-aendern").click();
  await expect(meldung).toContainText(/geändert\./);
  expect(fehler).toEqual([]);
});

// Koko, 29.12.2026: Dasselbe gilt für einen Bau. Der Anbau 20 × 20 im Süden ließe den Streifen 2 × 20 allein stehen.
test("Bau: gesperrt mit eigenem Text, wenn ein bestehendes Teil unter dem Mindestmaß allein übrig bliebe", async ({ page }) => {
  test.setTimeout(120000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Reststueck Bau");
  await page.getByTestId("menu-betriebshof").click();
  const meldung = page.getByTestId("editor-meldung"), eintraege = page.getByTestId("editor-liste").locator("button");
  const baue = async (typ: string, r: number[]) => {
    await page.getByTestId(`werkzeug-${typ}`).check();
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
    await page.getByTestId("e-t").press("Enter");
  };
  await page.getByTestId("zukauf-seite").selectOption("o");
  await page.getByTestId("zukauf-meter").fill("46");
  await page.getByTestId("zukauf-kaufen").click();
  await baue("fahrweg", [50, 0, 4, 40]);
  await baue("stellflaeche", [54, 0, 20, 20]);
  await baue("stellflaeche", [74, 0, 2, 20]);
  const vorher = await eintraege.count(), summe = await page.getByTestId("sum-abstellplaetze").textContent();
  await baue("stellflaeche", [54, 20, 20, 20]);
  await expect(meldung).toContainText("Danach stünde ein bestehendes Teil allein, das kleiner als das Mindestmaß ist.");
  await expect(page.getByTestId("editor-bauen-ja")).toBeHidden();
  await expect(eintraege).toHaveCount(vorher);
  await expect(page.getByTestId("sum-abstellplaetze")).toHaveText(summe!);
  // Ohne den Streifen geht es
  await eintraege.filter({ hasText: /2 × 20/ }).click();
  await page.getByTestId("auswahl-abreissen").click();
  await baue("stellflaeche", [54, 20, 20, 20]);
  await expect(eintraege).toHaveCount(vorher);
  await expect(eintraege.filter({ hasText: /20 × 20/ })).toHaveCount(2);
  expect(fehler).toEqual([]);
});
