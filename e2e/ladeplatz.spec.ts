import { expect, test } from "@playwright/test";
import { euroWert, spielMitHofUndBus } from "./hilfen";

// Nachbesserung des Editors, Schritt 9: Der Ladeplatz ist nicht mehr baubar, schon gebaute und geplante bleiben (A3d-26).
test("Ladeplatz: nicht mehr in der Werkzeugliste; alter Stand und alter Plan bleiben sichtbar, einstellbar, abreißbar und kaufbar", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Ladeplatz Test");
  await page.getByTestId("menu-betriebshof").click();
  const werkzeuge = await page.locator("fieldset.werkzeuge input[name=werkzeug]").evaluateAll((l) => l.map((i) => (i as HTMLInputElement).value));
  expect(werkzeuge).toEqual([
    "auswahl", "tor", "fahrweg", "stellplatz", "stellflaeche", "halle", "werkstatt", "waschanlage", "lager", "buero", "tankstelle", "toilette", "kueche", "pausenraum",
  ]);
  await expect(page.locator("fieldset.werkzeuge")).not.toContainText("Ladeplatz");

  // Stand wie vor Schritt 9: ein Ladeplatz gebaut (x 20), ein zweiter nur geplant (x 24)
  await page.evaluate(() => (window as unknown as { __spieltest: { speichern(): Promise<boolean> } }).__spieltest.speichern());
  await page.reload();
  await expect(page.getByTestId("setup-stand")).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("busmanager", 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("spielstaende", "readwrite");
          const s = tx.objectStore("spielstaende");
          const g = s.get("autosave");
          g.onsuccess = () => {
            const rec = g.result;
            const hof = JSON.parse(rec.payload.betriebshof);
            const platz = (x: number) => ({ id: hof.naechsteId++, typ: "ladeplatz", x, y: 1, b: 4, t: 15, ladeleistungKw: 150 });
            hof.bauteile.push(platz(20));
            rec.payload.betriebshof = JSON.stringify(hof);
            const basis = { naechsteId: hof.naechsteId, kaufpreisEur: hof.grundstueck.kaufpreisEur };
            const neu = platz(24);
            hof.bauteile.push(neu);
            rec.payload.hofplan = JSON.stringify({ hof, umzuege: [], schritte: [{ neu: [neu.id], alt: [] }], basis });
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
  await expect(page.getByTestId("fenster-hofplan")).toHaveCount(0);
  const konto = () => euroWert(page.getByTestId("kontostand"));
  const start = await konto();
  await page.getByTestId("menu-betriebshof").click();

  const plaetze = page.getByTestId("editor-liste").locator("button", { hasText: /^Ladeplatz \(Elektro\) \d/ });
  const ladepunkte = page.getByTestId("sum-ladepunkte"), kw = page.getByTestId("auswahl-ladeleistung");
  const summe = (wert: number) => expect.poll(() => euroWert(page.getByTestId("plan-summe"))).toBeCloseTo(wert, 2);
  const preis = 60 * 1200;
  await expect(plaetze).toHaveCount(2);
  await expect(plaetze.nth(1)).toContainText("geplant");
  await expect(ladepunkte).toHaveText("2");
  await summe(preis);

  // Einstellen: wie bisher, kostenlos, und ohne Knöpfe für eine Ladestation
  await plaetze.nth(0).click();
  await expect(page.getByTestId("auswahl-kapazitaet")).toContainText("Ein Ladepunkt mit 150 kW");
  await expect(page.getByTestId("station-einbauen")).toHaveCount(0);
  await expect(page.getByTestId("station-ausbauen")).toHaveCount(0);
  await kw.fill("300");
  await kw.press("Tab");
  await expect(page.getByTestId("auswahl-kapazitaet")).toContainText("Ein Ladepunkt mit 300 kW");
  await summe(preis);
  await page.screenshot({ path: info.outputPath("ladeplatz-1280.png") });

  // Abriss des gebauten bringt die Hälfte, Rückgängig holt ihn mit seiner Leistung zurück
  await page.getByTestId("auswahl-abreissen").click();
  await expect(plaetze).toHaveCount(1);
  await expect(ladepunkte).toHaveText("1");
  await summe(preis / 2);
  await page.getByTestId("plan-zurueck").click();
  await expect(plaetze).toHaveCount(2);
  await plaetze.nth(0).click();
  await expect(kw).toHaveValue("300");
  await summe(preis);

  // Der geplante lässt sich kaufen, danach einer für die Hälfte abreißen
  await page.getByTestId("plan-kaufen").click();
  await expect(page.getByTestId("plan-grund")).toContainText("Noch nichts geplant");
  await expect.poll(konto).toBeCloseTo(start - preis, 2);
  await plaetze.nth(1).click();
  await page.getByTestId("auswahl-abreissen").click();
  await summe(-preis / 2);
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.screenshot({ path: info.outputPath("ladeplatz-1024.png") });
  await page.getByTestId("plan-kaufen").click();
  await expect(ladepunkte).toHaveText("1");
  await expect.poll(konto).toBeCloseTo(start - preis / 2, 2);
  expect(fehler).toEqual([]);
});
