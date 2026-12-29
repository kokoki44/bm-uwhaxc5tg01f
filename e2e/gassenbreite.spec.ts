import { expect, test } from "@playwright/test";
import { kaufePlan, spielMitHofUndBus } from "./hilfen";

// A3d-27: Neue Flächen haben 4 m breite Fahrgassen, Flächen aus älteren Spielständen behalten 3,5 m, bis der Spieler sie umstellt.
test("Alte Fläche mit 3,5 m Gasse: Anbau bleibt mit Grund getrennt, Umstellen bei gleicher Größe, danach eine Fläche", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Gassen Test");
  const meldung = page.getByTestId("editor-meldung"), liste = page.getByTestId("editor-liste"), gassen = page.getByTestId("flaeche-gasse");
  const hinweis = page.getByTestId("auswahl-flaeche-gasse"), aendern = page.getByTestId("auswahl-flaeche-aendern"), plaetze = page.getByTestId("sum-abstellplaetze");
  const baue = async (typ: string, r: number[]) => {
    await page.getByTestId(`werkzeug-${typ}`).check();
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
    await page.getByTestId("e-t").press("Enter");
  };
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await baue("fahrweg", [46, 23, 4, 77]);
  // Platz für den Bus im Fuhrpark: 13,7 m lang, Doppelreihe mit 4 m Gasse 31,4 m
  await baue("stellflaeche", [6, 40, 40, 32]);
  await expect(meldung).toHaveClass("erfolg");
  await expect(gassen).toHaveAttribute("height", "4");
  await expect(hinweis).toHaveCount(0);
  await expect(aendern).toHaveText("Platzgröße und Aufstellung ändern");
  await kaufePlan(page);

  // Spielstand wie vor der Änderung: ohne gespeicherte Gassenbreite. Im Einrichtungsdialog läuft kein Spiel, das speichern könnte
  await page.evaluate(() => (window as unknown as { __spieltest: { speichern(): Promise<boolean> } }).__spieltest.speichern());
  await page.reload();
  await expect(page.getByTestId("setup-stand")).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("busmanager", 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("spielstaende", "readwrite"), s = tx.objectStore("spielstaende"), g = s.get("autosave");
          g.onsuccess = () => {
            const rec = g.result, hof = JSON.parse(rec.payload.betriebshof);
            for (const b of hof.bauteile) delete b.gasseM;
            rec.payload.betriebshof = JSON.stringify(hof);
            s.put(rec, "autosave");
          };
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => resolve();
        };
      }),
  );
  await page.reload();
  await page.getByTestId("setup-weiter").click();
  await expect(page.locator("#kopfleiste")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await expect(gassen).toHaveAttribute("height", "3.5");

  // Ein Streifen unter dem Mindestmaß ginge nur durch Verschmelzen: eigener Grund. Der Anbau bleibt getrennt
  await baue("stellflaeche", [4, 40, 2, 32]);
  await expect(meldung).toContainText("Zu klein. Mindestmaß: 2,9 × 7,5 m. Mit der Fläche daneben verschmilzt dieses Teil nicht, weil deren Fahrgassen eine andere Breite haben.");
  await baue("stellflaeche", [6, 72, 40, 20]);
  await expect(page.getByTestId("auswahl-nicht-verschmolzen")).toContainText("Nicht verschmolzen: Die Fahrgassen sind verschieden breit.");
  await expect(plaetze).toContainText("33 auf Stellplatzflächen");

  // Umstellen ohne neue Größe: Alle Plätze bleiben, die Flächen verschmelzen
  await liste.locator("button", { hasText: /40 × 32/ }).click();
  await expect(hinweis).toHaveText("Die Fahrgassen dieser Fläche sind 3,5 m breit, neue Flächen haben 4 m. Der Knopf unten stellt sie um, auch wenn Platzgröße und Aufstellung gleich bleiben.");
  await expect(aendern).toHaveText("Ändern und Fahrgassen auf 4 m umstellen");
  await page.screenshot({ path: info.outputPath("gasse-alt.png") });
  await aendern.click();
  await expect(meldung).toContainText("geändert.");
  await expect(liste).toContainText("Verbund aus 2 Teilen");
  await expect(plaetze).toContainText("33 auf Stellplatzflächen");
  for (const g of await gassen.all()) await expect(g).toHaveAttribute("height", "4");
  await expect(hinweis).toHaveCount(0);
  await expect(aendern).toHaveText("Platzgröße und Aufstellung ändern");
  await kaufePlan(page);
  expect(fehler).toEqual([]);
});
