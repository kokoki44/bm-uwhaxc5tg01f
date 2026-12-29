import { expect, test } from "@playwright/test";
import { spielMitHofUndBus } from "./hilfen";

// A3d-28: Der Editor stellt einen Spielstand mit Flächen ohne Weg richtig dar. Bauen lassen sie sich dort noch nicht.
test("Spielstand mit Flächen ohne Weg: Plätze, Warnung, Weg und Station, kein Hinweis zu Gassen oder zum Verschmelzen", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Ohne Weg Test");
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
            const rec = g.result, hof = JSON.parse(rec.payload.betriebshof), id = hof.naechsteId;
            hof.grundstueck.flaeche.t += 60;
            const flaeche = { typ: "stellflaeche", y: 40, t: 32, platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht", ohneWeg: "y" };
            hof.bauteile.push(
              { id, typ: "fahrweg", x: 46, y: 23, b: 4, t: 60 },
              // Eine Reihe am Fahrweg, daneben zwei Reihen ohne Zufahrt
              { id: id + 1, ...flaeche, x: 31, b: 15, stationen: [{ id: id + 3, x: 31, y: 40, ladeleistungKw: 150 }] },
              { id: id + 2, ...flaeche, x: 1, b: 30 },
            );
            hof.naechsteId = id + 4;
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

  const editor = page.getByTestId("editor"), liste = page.getByTestId("editor-liste"), aendern = page.getByTestId("auswahl-flaeche-aendern");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("9 auf Stellplatzflächen");
  await expect(page.getByTestId("editor-betrieb")).toHaveText(/✔ Betriebsbereit/);
  await expect(editor).toContainText("erreicht ein Bus noch keinen Platz. Die Plätze zählen, sobald ihre Stirnseite ganz an Fahrweg oder Tor liegt.");
  await expect(page.getByTestId("flaeche-gasse")).toHaveCount(0);
  for (const masse of [/30 × 32/, /15 × 32/]) {
    await liste.locator("button", { hasText: masse }).click();
    await expect(aendern).toHaveText("Platzgröße und Aufstellung ändern");
    await expect(page.getByTestId("auswahl-flaeche-gasse")).toHaveCount(0);
    await expect(page.getByTestId("auswahl-nicht-verschmolzen")).toHaveCount(0);
  }
  // Platz am Fahrweg: Weg vom Tor und Station mit ihrer Leistung
  await page.getByTestId("auswahl-platz").selectOption({ index: 1 });
  await expect(page.getByTestId("auswahl-platz-weg")).toContainText(/Platz 1\D+\d+/);
  await expect(page.getByTestId("auswahl-ladeleistung")).toHaveValue("150");
  // Andere Aufstellung: Die Tiefe wäre 32 m
  await page.getByTestId("auswahl-flaeche-aufstellung").selectOption("laengs");
  await aendern.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("Die Tiefe passt dann nicht mehr. Passend wären 15 m für eine Reihe oder 30 m für zwei Reihen.");
  await page.screenshot({ path: info.outputPath("ohne-weg.png") });
  expect(fehler).toEqual([]);
});
