import { expect, test, type Page } from "@playwright/test";
import { spielMitHofUndBus } from "./hilfen";

// Koko, Frage 2 nach 3d: Beim Ziehen in der Draufsicht markiert der Browser keinen Text. Fokus, Tasten und Eingabefelder arbeiten weiter.
test("Ziehen in der Draufsicht markiert keinen Text, auch nicht über den Rand hinaus; Tasten und Felder arbeiten weiter", async ({ page }) => {
  test.setTimeout(120000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Markierung Test");
  await page.getByTestId("menu-betriebshof").click();
  const svg = page.getByTestId("editor-flaeche"), ansicht = page.getByTestId("editor-ansicht"), liste = page.getByTestId("editor-liste").locator("button");
  const punkt = (x: number, y: number) =>
    svg.evaluate((el, [px, py]) => {
      const p = new DOMPoint(px, py).matrixTransform((el as unknown as SVGSVGElement).getScreenCTM()!);
      return [p.x, p.y] as [number, number];
    }, [x, y]);
  const mitte = async (l: ReturnType<Page["getByTestId"]>) => {
    const r = (await l.boundingBox())!;
    return [r.x + r.width / 2, r.y + r.height / 2] as [number, number];
  };
  const markiert = () => page.evaluate(() => getSelection()!.toString());
  /** Zieht von a über alle weiteren Punkte und prüft unterwegs und danach, dass nichts markiert ist. */
  const ziehe = async (a: [number, number], ...ziele: [number, number][]) => {
    await page.evaluate(() => getSelection()!.removeAllRanges());
    await page.mouse.move(...a);
    await page.mouse.down();
    for (const z of ziele) {
      await page.mouse.move(...z, { steps: 8 });
      expect.soft(await markiert()).toBe("");
    }
    await page.mouse.up();
    expect.soft(await markiert()).toBe("");
  };
  const anzahl = await liste.count(), schild = svg.locator("[data-typ=werkstatt] > text");
  await expect(schild).toHaveCount(1);

  // Vom freien Feld über beschriftete Bauteile und zurück: Gebaut wird genau das Rechteck
  await page.getByTestId("werkzeug-lager").check();
  await ziehe(await punkt(12, 26), await punkt(6, 30), await mitte(schild), await punkt(10, 6), await punkt(17, 32));
  await expect(liste).toHaveCount(anzahl + 1);
  await expect(liste.filter({ hasText: /^Lager \d/ })).toContainText("5 × 6 m");
  // Beginn auf einer Beschriftung und Ende außerhalb: rechte Spalte, Werkzeuge links, Leiste unten, Zeile darüber
  await page.getByTestId("werkzeug-auswahl").check();
  const [sx, sy] = await mitte(schild);
  for (const ziel of [page.getByTestId("editor-grundstueck"), page.getByTestId("werkzeug-lager"), page.getByTestId("plan-grund"), page.getByTestId("zoom-ganz")]) await ziehe([sx, sy], await mitte(ziel));
  // Doppelklick auf eine Beschriftung
  await page.mouse.dblclick(sx, sy);
  expect.soft(await markiert()).toBe("");

  // Der Klick gibt der Draufsicht den Fokus, ihre Tasten wirken
  await page.getByTestId("e-x").focus();
  await page.getByTestId("zoom-ganz").click();
  await page.mouse.click(...(await punkt(40, 34)));
  await expect(ansicht).toBeFocused();
  const breite = async () => Number((await svg.getAttribute("viewBox"))!.split(" ")[2]), links = async () => Number((await svg.getAttribute("viewBox"))!.split(" ")[0]);
  const ganz = await breite();
  for (let i = 0; i < 4; i++) await page.keyboard.press("+");
  expect(await breite()).toBeLessThan(ganz);
  const vorher = await links();
  await page.keyboard.press("ArrowRight");
  expect(await links()).toBeGreaterThan(vorher);
  await page.keyboard.press("0");

  // Ein Zahlenfeld übernimmt seinen Wert beim Klick in die Draufsicht
  await liste.filter({ hasText: /^Stellplatz \d/ }).nth(1).click();
  await page.getByTestId("station-einbauen").click();
  const kw = page.getByTestId("auswahl-ladeleistung");
  await kw.fill("220");
  await page.mouse.click(...(await punkt(40, 34)));
  await expect(page.getByTestId("station-zeichen")).toContainText("220 kW");
  await expect(ansicht).toBeFocused();

  // Überall sonst bleibt Text markierbar
  for (const id of ["editor-grundstueck", "editor-gueltig", "plan-grund"]) {
    await page.getByTestId(id).dblclick();
    expect(await markiert()).not.toBe("");
  }
  expect(fehler).toEqual([]);
});
