import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { kaufePlan, spielMitHofUndBus } from "./hilfen";

// Oberflächentest Etappe 3d: Bauteil-Verbund und Stellplatzfläche im Betriebshof-Editor. Bauen per Eingabefeldern und
// Auswahllisten (ohne Maus), Klick auf einen Platz zeigt Weg und Zeit, "nicht verschmolzen", Umsetzen auf die Fläche,
// Teilabriss gesperrt.

/** Baut per Eingabefeldern (nur Tastatur). */
async function baue(page: Page, typ: string, r: { x: number; y: number; b: number; t: number }) {
  await page.getByTestId(`werkzeug-${typ}`).check();
  for (const [id, v] of [["e-x", r.x], ["e-y", r.y], ["e-b", r.b], ["e-t", r.t]] as const) await page.getByTestId(id).fill(String(v));
  await page.getByTestId("e-t").press("Enter");
}

/** Bildschirmpunkt eines Hofpunkts (m) in der Draufsicht. */
async function hofPunkt(page: Page, x: number, y: number) {
  return page.getByTestId("editor-flaeche").evaluate((svg, [px, py]) => {
    const m = (svg as SVGSVGElement).getScreenCTM()!;
    const p = new DOMPoint(px, py).matrixTransform(m);
    return { x: p.x, y: p.y };
  }, [x, y] as const);
}

test("Platzgröße ändern: Warnung vor weniger Plätzen, Sperre bei 0, Standard mit Bus im Fuhrpark, aktuelle Größe vorausgewählt", async ({ page }) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Platzgröße Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  await baue(page, "fahrweg", { x: 46, y: 23, b: 4, t: 77 });
  await baue(page, "fahrweg", { x: 6, y: 96, b: 40, t: 4 }); // Anschluss im Süden, für die Aufstellung längs
  // Zwei Flächen ohne Berührung, Platzgröße "längster Bus im Fuhrpark": 40 × 34 (22 Plätze) und 40 × 20 (11 Plätze)
  await baue(page, "stellflaeche", { x: 6, y: 40, b: 40, t: 34 });
  await baue(page, "stellflaeche", { x: 6, y: 76, b: 40, t: 20 });
  await page.getByTestId("werkzeug-auswahl").check();
  const flaechen = page.getByTestId("editor-liste").locator("button", { hasText: "Stellplatzfläche" });
  const groesse = page.getByTestId("auswahl-flaeche-groesse"), aufstellung = page.getByTestId("auswahl-flaeche-aufstellung");
  const aendern = page.getByTestId("auswahl-flaeche-aendern"), ja = page.getByTestId("auswahl-flaeche-aendern-ja");
  const waehle = async (name: string) => groesse.selectOption(await groesse.locator("option", { hasText: name }).first().evaluate((o) => (o as HTMLOptionElement).value));
  const gewaehlt = groesse.locator("option:checked");

  await flaechen.nth(0).click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("22 von 22 Plätzen erreichbar.");
  await expect(gewaehlt).toContainText("Längster Bus im Fuhrpark");
  // Weniger Plätze: Der erste Klick warnt nur, eine andere Auswahl nimmt die Bestätigung zurück
  await waehle("Größter Bus Solo (");
  await aendern.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("Plätze: 22, danach 11.");
  await expect(ja).toBeVisible();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("22 von 22 Plätzen erreichbar.");
  await aufstellung.selectOption("laengs");
  await expect(ja).toBeHidden();
  await expect(page.getByTestId("editor-meldung")).toHaveText("");
  await aufstellung.selectOption("senkrecht");
  await aendern.click();
  await ja.click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("11 von 11 Plätzen erreichbar.");
  await expect(gewaehlt).toContainText("Größter Bus Solo (");
  // Zurück auf "Standard", auch mit einem Bus im Fuhrpark: mehr Plätze, keine Rückfrage
  await waehle("Standard (");
  await aendern.click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("22 von 22 Plätzen erreichbar.");
  await expect(gewaehlt).toContainText("Standard (");

  // 40 × 20 m: Für Gelenkbusse passt kein Platz hinein, die Änderung ist gesperrt
  await flaechen.nth(1).click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("11 von 11 Plätzen erreichbar.");
  await waehle("Größter Bus Gelenk (");
  await aendern.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("lässt sich nicht ändern: Danach gäbe es dort keinen erreichbaren Platz mehr");
  await expect(ja).toBeHidden();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("11 von 11 Plätzen erreichbar.");
  // Nur die Aufstellung ändern: Die Größe "Standard" bleibt
  await waehle("Standard (");
  await aendern.click();
  await expect(gewaehlt).toContainText("Standard (");
  await aufstellung.selectOption("laengs");
  await aendern.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("Plätze: 11, danach 10.");
  await ja.click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("10 von 10 Plätzen erreichbar.");
  await expect(gewaehlt).toContainText("Standard (");
  await expect(aufstellung).toHaveValue("laengs");
  expect(fehler).toEqual([]);
});

test("Alte Fläche mit Plätzen für 12-m-Busse: \"Bisherige Größe\" ist vorausgewählt und bleibt, bis eine andere gewählt wird", async ({ page }) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Bisherige Größe Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  await baue(page, "fahrweg", { x: 46, y: 23, b: 4, t: 77 });
  await baue(page, "stellflaeche", { x: 6, y: 40, b: 40, t: 31 });
  await kaufePlan(page);
  // Spielstand wie vor der Korrektur: Platz 3,45 × 13,5 m, keine gespeicherte Gassenbreite (A3d-27). Im Einrichtungsdialog läuft kein Spiel, das speichern könnte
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
            const flaeche = hof.bauteile.find((b: { typ: string }) => b.typ === "stellflaeche");
            Object.assign(flaeche, { platzKurzM: 3.45, platzLangM: 13.5 });
            delete flaeche.gasseM;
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
  await page.getByTestId("editor-liste").locator("button", { hasText: "Stellplatzfläche" }).click();

  // Tiefe 31 m: Doppelreihe mit 13,5 m langen Plätzen (30,5 m, mit 4 m Gasse 31 m), mit 15,0 m nur eine Reihe
  const groesse = page.getByTestId("auswahl-flaeche-groesse"), aendern = page.getByTestId("auswahl-flaeche-aendern");
  const bisher = groesse.locator("option", { hasText: "Bisherige Größe" });
  await expect(groesse.locator("option:checked")).toHaveText("Bisherige Größe (12 × 2,6 m)");
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("22 von 22 Plätzen erreichbar.");
  // Ohne neue Größe bleibt alles, wie es ist
  await aendern.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("geändert.");
  await expect(groesse.locator("option:checked")).toHaveText("Bisherige Größe (12 × 2,6 m)");
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("22 von 22 Plätzen erreichbar.");
  // Wechsel auf "Standard": Warnung, danach gibt es den Eintrag nicht mehr
  await groesse.selectOption("standard");
  await aendern.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("Plätze: 22, danach 11.");
  await page.getByTestId("auswahl-flaeche-aendern-ja").click();
  await expect(page.getByTestId("auswahl-flaeche")).toHaveText("11 von 11 Plätzen erreichbar.");
  await expect(groesse.locator("option:checked")).toHaveText("Standard (13,5 × 2,6 m)");
  await expect(bisher).toHaveCount(0);
  expect(fehler).toEqual([]);
});

test("Belegte Plätze schützen und wieder lösen: Anbau bleibt getrennt, Reihen bleiben; nach dem Umsetzen ändert es der Editor beim Öffnen", async ({ page }, info) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Merkmale Test");
  const meldung = page.getByTestId("editor-meldung"), liste = page.getByTestId("editor-liste");
  /** Setzt Bus 1 außerhalb des Editors auf den Platz mit diesem Namen um und öffnet den Editor wieder. */
  const setzeUm = async (platz: RegExp) => {
    await kaufePlan(page);
    await page.getByTestId("editor-schliessen").click();
    await page.getByTestId("menu-fahrzeuge").click();
    const fz = page.getByTestId("fenster-fahrzeuge");
    if (!(await fz.getByTestId("fahrzeug-umsetzen").isVisible())) await fz.getByTestId("fahrzeug-1").click();
    const wert = await fz.getByTestId("fahrzeug-umsetzen").locator("option", { hasText: platz }).first().getAttribute("value");
    await fz.getByTestId("fahrzeug-umsetzen").selectOption(wert!);
    await expect(fz).toContainText("Umgesetzt auf");
    await fz.getByTestId("fenster-schliessen").click();
    await page.getByTestId("menu-betriebshof").click();
    await expect(page.getByTestId("editor")).toBeVisible();
    // Das Lösen der Merkmale beim Öffnen ist keine Planung
    await expect(page.getByTestId("plan-grund")).toContainText("Noch nichts geplant");
  };
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  const ostweg = { x: 46, y: 23, b: 4, t: 77 };
  await baue(page, "fahrweg", ostweg);
  await baue(page, "stellflaeche", { x: 6, y: 70, b: 40, t: 25 });
  await expect(meldung).toHaveClass("erfolg");
  await setzeUm(/Stellplatzfläche .* Platz 1$/);
  await expect(meldung).toHaveText("");

  // Anbau im Norden: Verschmolzen begännen die Reihen bei y 45, den Platz des Busses gäbe es nicht mehr
  await baue(page, "stellflaeche", { x: 6, y: 45, b: 40, t: 25 });
  await expect(meldung).toContainText("Nicht verschmolzen: Sonst würden belegte Plätze ihre Lage ändern");
  await expect(liste).not.toContainText("Verbund aus 2 Teilen");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("22 auf Stellplatzflächen");
  // Bus auf einen Stellplatz: Beim Öffnen verschmelzen die Flächen, 3 Reihen zu 11 Plätzen
  await setzeUm(/^Stellplatz Nr/);
  await expect(meldung).toHaveText(/^Stellplatzfläche \d+ ist jetzt mit der Nachbarfläche verschmolzen\.$/);
  await expect(liste).toContainText("Verbund aus 2 Teilen");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("33 auf Stellplatzflächen");
  await page.screenshot({ path: info.outputPath("geloest.png") });

  // Reihen: Fahrweg im Süden statt im Osten, die Reihen laufen von Nord nach Süd, 2 × 14 Plätze
  await baue(page, "fahrweg", { x: 0, y: 23, b: 4, t: 77 });
  await baue(page, "fahrweg", { x: 4, y: 95, b: 42, t: 4 });
  await page.getByTestId("werkzeug-auswahl").check();
  await liste.locator("button", { hasText: "Fahrweg" }).nth(1).click();
  await page.getByTestId("auswahl-abreissen").click();
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("28 auf Stellplatzflächen");
  await setzeUm(/Stellplatzfläche .* Platz 2$/);
  // Mit dem Fahrweg im Osten wären es gedreht 33 Plätze, der Bus auf Platz 2 hält die Reihen
  await baue(page, "fahrweg", ostweg);
  await expect(meldung).toContainText("Die Reihen bleiben, wie sie sind: Sonst würden belegte Plätze ihre Lage ändern.");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("28 auf Stellplatzflächen");
  await setzeUm(/^Stellplatz Nr/);
  await expect(meldung).toHaveText(/^Stellplatzfläche \d+: Die Reihen sind neu ausgerichtet, 33 Plätze erreichbar\.$/);
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("33 auf Stellplatzflächen");
  // Noch einmal öffnen: nichts mehr zu melden
  await page.getByTestId("editor-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await expect(meldung).toHaveText("");
  expect(fehler).toEqual([]);
});

test("Vorschau beim Ziehen einer Stellplatzfläche: Plätze, Gassen, Zahl und Kosten laufen mit, ungültige Lage mit Grund", async ({ page }, info) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Vorschau Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  await page.getByTestId("editor-raster").selectOption("1");
  const rahmen = page.getByTestId("vorschau"), muster = page.getByTestId("vorschau-muster"), kosten = page.getByTestId("editor-baukosten");
  const ziehe = async (x: number, y: number) => {
    const p = await hofPunkt(page, x, y);
    await page.mouse.move(p.x, p.y, { steps: 4 });
  };
  const zeigt = async (plaetze: number, gassen: number) => {
    await expect(muster.getByTestId("flaeche-platz")).toHaveCount(plaetze);
    await expect(muster.getByTestId("flaeche-gasse")).toHaveCount(gassen);
  };
  const farbe = (name: "nichtVerbunden" | "text") => config.betriebshof.zeichnung.farben[name];

  await page.getByTestId("werkzeug-stellflaeche").check();
  await page.getByTestId("e-b").fill("33");
  const bauteile = await page.locator("[data-bauteil]").count();
  // 40 × 40 m ziehen, nicht loslassen: eine Doppelreihe, 1.600 m² × 120 €
  await ziehe(6, 45);
  await page.mouse.down();
  await ziehe(46, 85);
  await zeigt(22, 1);
  await expect(kosten).toContainText("192.000");
  await expect(kosten).toContainText("Plätze: 22, Fahrgassen: 1.");
  await expect(page.getByTestId("e-b")).toHaveValue("40");
  await expect(rahmen).toHaveAttribute("stroke", farbe("text"));
  await page.screenshot({ path: info.outputPath("vorschau.png") });
  // Weiterziehen: 40 × 20 m, eine Reihe
  await ziehe(46, 65);
  await zeigt(11, 1);
  await expect(kosten).toContainText("96.000");
  await expect(kosten).toContainText("Plätze: 11, Fahrgassen: 1.");
  // Über den Querweg: keine Plätze, roter Rahmen mit Schraffur, Grund als Text
  await ziehe(46, 18);
  await zeigt(0, 0);
  await expect(rahmen).toHaveAttribute("stroke", farbe("nichtVerbunden"));
  await expect(rahmen).toHaveAttribute("fill", "url(#schraffur)");
  await expect(kosten).toContainText("⚠ Das Bauteil überlappt ein anderes.");
  await expect(kosten).not.toContainText("Plätze:");
  await page.screenshot({ path: info.outputPath("vorschau-ungueltig.png") });
  // Zurück auf den Anfangspunkt und loslassen baut nichts, die Eingabefelder sind wie vorher
  await ziehe(6, 45);
  await page.mouse.up();
  await expect(rahmen).toHaveCount(0);
  await expect(muster).toHaveCount(0);
  await expect(page.locator("[data-bauteil]")).toHaveCount(bauteile);
  await expect(page.getByTestId("e-b")).toHaveValue("33");
  await expect(kosten).not.toContainText("⚠");
  // Neu ziehen, über das Grundstück hinaus und wieder zurück: Loslassen baut genau das Gezeigte
  await page.mouse.down();
  await ziehe(46, 101);
  await expect(kosten).toContainText("⚠ Das Bauteil muss ganz auf dem Grundstück liegen.");
  await zeigt(0, 0);
  await ziehe(46, 85);
  await zeigt(22, 1);
  await page.mouse.up();
  await expect(page.getByTestId("editor-meldung")).toContainText("geplant für 192.000");
  await expect(rahmen).toHaveCount(0);
  await expect(muster).toHaveCount(0);
  await expect(page.getByTestId("flaeche-muster").getByTestId("flaeche-platz")).toHaveCount(22);
  await expect(page.locator("[data-bauteil]")).toHaveCount(bauteile + 1);
  await expect(page.getByTestId("e-t")).toHaveValue("40");
  await expect(kosten).toContainText("Plätze: 22, Fahrgassen: 1.");

  // Zu klein: frei stehend mit Grund, als Anbau an die Fläche nicht (A3d-19)
  await ziehe(6, 88);
  await page.mouse.down();
  await ziehe(46, 90);
  await expect(kosten).toContainText("⚠ Zu klein. Mindestmaß:");
  await ziehe(6, 88);
  await page.mouse.up();
  await ziehe(6, 85);
  await page.mouse.down();
  await ziehe(46, 87);
  await expect(kosten).toContainText("Plätze: 0, Fahrgassen: 0.");
  await expect(rahmen).toHaveAttribute("stroke", farbe("text"));
  await ziehe(6, 85);
  await page.mouse.up();
  // Reicht das Geld nicht, lässt sich trotzdem planen: normale Vorschau, die Leiste sperrt den Kauf und nennt den Betrag
  await page.getByTestId("zukauf-meter").fill("30");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 130");
  await ziehe(6, 102);
  await page.mouse.down();
  await ziehe(46, 122);
  await expect(kosten).toContainText("96.000");
  await expect(kosten).not.toContainText("⚠");
  await expect(rahmen).toHaveAttribute("stroke", farbe("text"));
  await zeigt(11, 1);
  await page.mouse.up();
  await expect(page.locator("[data-bauteil]")).toHaveCount(bauteile + 2);
  await expect(page.getByTestId("plan-grund")).toContainText(/⚠ Kauf gesperrt: Der Kontostand reicht nicht, es fehlen [\d.]+,\d{2}\s€\./);
  await expect(page.getByTestId("plan-kaufen")).toBeDisabled();
  await page.getByTestId("plan-zurueck").click();
  // Andere Bauteile wie bisher: nur der Rahmen, die Felder ändern sich erst beim Loslassen
  await page.getByTestId("werkzeug-lager").check();
  const vorher = await page.getByTestId("e-b").inputValue();
  await ziehe(20, 90);
  await page.mouse.down();
  await ziehe(31, 97);
  await expect(rahmen).toHaveCount(1);
  await expect(muster).toHaveCount(0);
  await expect(page.getByTestId("e-b")).toHaveValue(vorher);
  await ziehe(20, 90);
  await page.mouse.up();
  await expect(page.locator("[data-bauteil]")).toHaveCount(bauteile + 1);
  expect(fehler).toEqual([]);
});

test("Busse in einem Hallen-Verbund stehen ganz in der Halle, mit der Stirnseite zur Zufahrt", async ({ page }, info) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Hallen Test");
  // Geld und Busse kommen über den Spielstand: Zwei Hallen 20 × 15 m nebeneinander, Zufahrt im Norden, sechs gleiche Busse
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
            const hof = JSON.parse(rec.payload.betriebshof), park = JSON.parse(rec.payload.fuhrpark);
            hof.grundstueck.flaeche.t = 100;
            const neu = (typ: string, x: number, y: number, b: number, t: number) => hof.bauteile.push({ id: hof.naechsteId, typ, x, y, b, t }) && hof.naechsteId++;
            neu("fahrweg", 46, 23, 4, 60);
            neu("fahrweg", 6, 41, 40, 4);
            const halle = neu("halle", 6, 45, 20, 15);
            neu("halle", 26, 45, 20, 15);
            const bus = park.busse[0];
            park.busse = [0, 1, 2, 3, 4, 5].map((i) => ({ ...bus, id: bus.id + i, flottennummer: String(i + 1), kennzeichen: `SE-X ${i + 1}`, platz: { art: "halle", id: halle } }));
            park.naechsteBusId = bus.id + 6;
            rec.payload.betriebshof = JSON.stringify(hof);
            rec.payload.fuhrpark = JSON.stringify(park);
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
  await expect(page.getByTestId("editor-liste")).toContainText("Halle, Verbund aus 2 Teilen");
  await expect(page.getByTestId("bus-im-hof")).toHaveCount(6);
  await page.screenshot({ path: info.outputPath("hallen.png") });
  const busse = await page.getByTestId("bus-im-hof").locator("rect").evaluateAll((r) => r.map((x) => {
    const [px, y, b, t] = ["x", "y", "width", "height"].map((a) => Number(x.getAttribute(a)));
    return { x: px, y, b, t };
  }));
  for (const [i, b] of busse.entries()) {
    // Beide Hallen zusammen: x 6 bis 46, y 45 bis 60
    expect(b.x >= 6 && b.x + b.b <= 46 && b.y >= 45 && b.y + b.t <= 60, `Bus ${i + 1}: ${JSON.stringify(b)}`).toBe(true);
    expect(b.t).toBeGreaterThan(b.b);
    for (const c of busse.slice(i + 1)) expect(b.x + b.b <= c.x || c.x + c.b <= b.x).toBe(true);
  }
  expect(fehler).toEqual([]);
});

test("Hofausbau: Stellplatzfläche, Weg zu einem Platz, Verbund, nicht verschmolzen, Umsetzen, Teilabriss", async ({ page }, info) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Hofausbau Test");

  await page.getByTestId("menu-betriebshof").click();
  await expect(page.getByTestId("editor")).toBeVisible();
  // Grundstück nach Süden um 60 m erweitern (50 × 100 m)
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  // Zubringer am Ostrand vom Querweg (y 16 bis 23) nach Süden
  await baue(page, "fahrweg", { x: 46, y: 23, b: 4, t: 77 });

  // Stellplatzfläche 40 × 40 m: Platzgröße "längster Bus im Fuhrpark", Busse senkrecht zur langen Seite; Zahl der Plätze sofort
  await page.getByTestId("werkzeug-stellflaeche").check();
  await expect(page.getByTestId("flaeche-einstellung")).toBeVisible();
  await expect(page.getByTestId("flaeche-platzgroesse").locator("option").first()).toContainText("Längster Bus im Fuhrpark");
  await page.getByTestId("flaeche-aufstellung").selectOption("senkrecht");
  for (const [id, v] of [["e-x", 6], ["e-y", 45], ["e-b", 40], ["e-t", 40]] as const) await page.getByTestId(id).fill(String(v));
  // Tiefe 40 m: eine Doppelreihe (2 × 13,7 + 4 m), je Reihe ⌊40 / 3,45⌋ = 11 Plätze
  await expect(page.getByTestId("editor-baukosten")).toContainText("Plätze: 22, Fahrgassen: 1.");
  await page.getByTestId("e-t").press("Enter");
  await expect(page.getByTestId("editor-meldung")).toContainText("Stellplatzfläche");
  await expect(page.getByTestId("editor-gueltig")).toHaveText("✔ Layout gültig");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("26 (4 Stellplätze, 0 Hallenplätze, 22 auf Stellplatzflächen)");
  await expect(page.getByTestId("flaeche-muster")).toHaveCount(1);

  // Klick auf einen Platz zeigt Weg und Zeit (Platz 12: zweite Reihe, westlich)
  await page.getByTestId("werkzeug-auswahl").check();
  const p = await hofPunkt(page, 7.5, 70);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId("auswahl-platz-weg")).toContainText("Platz 12: Weg vom Tor");
  await expect(page.getByTestId("weg-linie")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("flaeche-platz-weg.png") });
  // ohne Maus: Platz über die Auswahlliste
  await page.getByTestId("auswahl-platz").selectOption({ label: "Platz 5" });
  await expect(page.getByTestId("auswahl-platz-weg")).toContainText("Platz 5: Weg vom Tor");

  // Werkstatt-Anbau 3 × 15 m an die bestehende Werkstatt (5 × 15 m): ein Verbund aus 2 Teilen
  await baue(page, "werkstatt", { x: 9, y: 23, b: 3, t: 15 });
  await expect(page.getByTestId("editor-liste")).toContainText("Werkstatt, Verbund aus 2 Teilen: 1 Arbeitsplätze");
  await expect(page.getByTestId("verbund-umriss")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("verbund.png") });

  // Zweite Fläche mit anderer Aufstellung direkt südlich: nicht verschmolzen, Hinweis mit Grund
  await page.getByTestId("werkzeug-stellflaeche").check();
  await page.getByTestId("flaeche-aufstellung").selectOption("laengs");
  for (const [id, v] of [["e-x", 6], ["e-y", 85], ["e-b", 40], ["e-t", 15]] as const) await page.getByTestId(id).fill(String(v));
  await page.getByTestId("e-t").press("Enter");
  await expect(page.getByTestId("editor-hinweise")).toContainText("Nicht verschmolzen: Platzgröße oder Aufstellung sind verschieden.");
  await page.screenshot({ path: info.outputPath("nicht-verschmolzen.png") });
  // wieder abreißen (Auswahl über die Liste)
  await page.getByTestId("werkzeug-auswahl").check();
  await page.getByTestId("editor-liste").locator("button").last().click();
  await page.getByTestId("auswahl-abreissen").click();
  await expect(page.getByTestId("editor-hinweise")).toHaveCount(0);
  await kaufePlan(page);
  await page.getByTestId("editor-schliessen").click();

  // Bus auf die Fläche umsetzen (Fahrzeugfenster, Auswahlliste)
  await page.getByTestId("menu-fahrzeuge").click();
  const fz = page.getByTestId("fenster-fahrzeuge");
  await fz.getByTestId("fahrzeug-1").click();
  const wert = await fz.getByTestId("fahrzeug-umsetzen").locator("option", { hasText: "Stellplatzfläche" }).first().getAttribute("value");
  await fz.getByTestId("fahrzeug-umsetzen").selectOption(wert!);
  await expect(fz).toContainText("Stellplatzfläche Nr.");
  await fz.getByTestId("fenster-schliessen").click();

  // Teilabriss: Fläche mit Bus gesperrt; Hauptteil der Werkstatt gesperrt (Anbau bliebe unter dem Mindestmaß)
  await page.getByTestId("menu-betriebshof").click();
  await expect(page.getByTestId("bus-im-hof")).toHaveCount(1);
  await page.getByTestId("editor-liste").locator("button", { hasText: "Stellplatzfläche" }).first().click();
  await page.getByTestId("auswahl-abreissen").click();
  await expect(page.getByTestId("editor-meldung")).toContainText("lässt sich nicht abreißen: Ein Bus hätte danach keinen gültigen Platz mehr");
  await page.getByTestId("editor-liste").locator("button", { hasText: "Werkstatt" }).first().click();
  await page.getByTestId("auswahl-abreissen").click();
  await expect(page.getByTestId("editor-meldung")).toContainText("Ein verbleibendes Teil wäre kleiner als das Mindestmaß");
  await page.screenshot({ path: info.outputPath("teilabriss.png") });
  expect(fehler).toEqual([]);
});
