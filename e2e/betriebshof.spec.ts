import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { baueStellplatz, kaufePlan, spielMitHofUndBus } from "./hilfen";

// Oberflächentest Etappe 2: Katalogfehler beim Start, Standort wählen, Grundstück kaufen, Betriebshof im Editor bauen.

async function starte(page: Page) {
  await page.goto("./");
  await expect(page.locator("#s-name")).toBeFocused();
  await page.keyboard.type("Hofbau Test");
  await page.keyboard.press("Enter");
  await expect(page.locator("#kopfleiste")).toBeVisible({ timeout: 30000 });
}

/** Baut per Eingabefeldern (nur Tastatur). */
async function baueMitEingabe(page: Page, typ: string, r: { x: number; y: number; b: number; t: number }) {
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

test("Betriebshof: Katalogfehler, Standort wählen, Grundstück kaufen, Layout bauen und prüfen", async ({ page }, info) => {
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await starte(page);

  // Katalogfehler nur, weil es Fehler gibt: zwei Zeilen ohne Länge; Schließen-Knopf
  const kat = page.getByTestId("fenster-katalog");
  await expect(kat).toBeVisible({ timeout: 30000 });
  await expect(kat).toContainText("altas_novus_cityline");
  await expect(kat).toContainText("altas_novus_ecoline");
  await expect(kat.getByTestId("katalog-fehler").locator("li")).toHaveCount(2);
  // auch in der Testansicht (F3)
  await page.keyboard.press("F3");
  await expect(page.getByTestId("status")).toContainText(/Fahrzeugkatalog: 206 von 208 Zeilen nutzbar, 2 Fehler/);
  await page.keyboard.press("F3");
  await kat.getByTestId("fenster-schliessen").click();
  await expect(kat).toHaveCount(0);

  // Standortliste: Preis, Fläche, Anbindung je Standort; Auswahl per Tastatur
  const liste = page.getByTestId("fenster-standorte");
  await expect(liste).toBeVisible();
  await expect(liste.locator("tbody tr").first()).toContainText("€/m²");
  const ersterStandort = liste.locator("tbody button").first();
  await ersterStandort.focus();
  await page.keyboard.press("Enter");
  const gs = page.getByTestId("fenster-grundstueck");
  await expect(gs).toBeVisible();
  await expect(gs.getByTestId("grundstueck-preis")).toHaveText(/\d+ €\/m²/);
  await expect(gs.getByTestId("grundstueck-kosten")).toContainText("2.000 m²");
  // Vorschau des Grundstücks auf der Karte; laufen viele Tests gleichzeitig, zeichnet die Karte sie erst nach bis zu 7 s
  await expect
    .poll(() => page.evaluate(() => (document.getElementById("map") as unknown as { __karte: { querySourceFeatures(s: string): unknown[] } }).__karte.querySourceFeatures("grundstueck").length), { timeout: 30000 })
    .toBeGreaterThan(0);
  // zu klein wird abgelehnt
  await gs.getByTestId("grundstueck-breite").fill("30");
  await expect(gs.getByTestId("grundstueck-meldung")).toContainText("mindestens");
  await expect(gs.getByTestId("grundstueck-kaufen")).toBeDisabled();
  await gs.getByTestId("grundstueck-breite").fill("50");
  await expect(gs.getByTestId("grundstueck-kaufen")).toBeEnabled();
  const vorher = await page.getByTestId("kontostand").innerText();
  await gs.getByTestId("grundstueck-kaufen").click();
  await expect(page.getByTestId("kontostand")).not.toHaveText(vorher);

  // Editor öffnet sich als eigene Ansicht
  const editor = page.getByTestId("editor");
  await expect(editor).toBeVisible();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 40 m");
  await expect(page.getByTestId("editor-gueltig")).toContainText("ungültig");
  await expect(page.getByTestId("editor-fehler")).toContainText("kein Tor");

  // Bauen mit Eingabe (Tastatur)
  await baueStellplatz(page, 4, 1);
  await expect(page.getByTestId("editor-meldung")).toContainText("geplant für");
  await expect(page.getByTestId("editor-gueltig")).toContainText("ungültig");
  await baueMitEingabe(page, "tor", { x: 0, y: 16, b: 4, t: 7 });
  await baueMitEingabe(page, "fahrweg", { x: 4, y: 16, b: 46, t: 7 });
  await expect(page.getByTestId("editor-gueltig")).toContainText("Layout gültig");
  await expect(page.getByTestId("editor-betrieb")).toContainText("Werkstatt");
  await baueMitEingabe(page, "werkstatt", { x: 4, y: 23, b: 5, t: 15 });
  await baueMitEingabe(page, "buero", { x: 27, y: 23, b: 4, t: 4 });
  await expect(page.getByTestId("editor-betrieb")).toHaveText(/✔ Betriebsbereit/);
  // nur ein Tor und ein schmaler Fahrweg mit Stellplätzen: Warnung, Layout bleibt gültig
  await expect(page.getByTestId("editor-warnungen")).toContainText("keine Wendemöglichkeit");
  await expect(page.getByTestId("editor-gueltig")).toContainText("Layout gültig");
  // Überlappung wird abgelehnt
  await baueMitEingabe(page, "lager", { x: 5, y: 17, b: 4, t: 4 });
  await expect(page.getByTestId("editor-meldung")).toContainText("überlappt");

  // Mit der Maus einen zweiten Stellplatz setzen: ein Klick, der Platz liegt mittig unter dem Zeiger
  await page.getByTestId("werkzeug-stellplatz").check();
  const a = await hofPunkt(page, 10, 8.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.click(a.x, a.y);
  await expect(page.getByTestId("editor-meldung")).toContainText("Stellplatz");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("2 (2 Stellplätze");

  // Prüfanzeige: Klick auf den ersten Stellplatz zeigt Weg vom Tor und Fahrzeit
  await page.getByTestId("werkzeug-auswahl").check();
  const p = await hofPunkt(page, 6, 9);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId("auswahl-weg")).toHaveText("Weg vom Tor: 12,5 m, Fahrzeit 4,5 s bei 10 km/h");
  await expect(page.getByTestId("weg-linie")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("editor.png") });

  // Auswahl auch per Tastatur über die Bauteilliste: Tor zeigt die Anbindung an die Straße
  await page.getByTestId("editor-liste").locator("button", { hasText: "Zufahrt und Tor" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("auswahl-anbindung")).toContainText(/Anbindung: [\d,.]+ m/);
  // Zukauf an der Torseite (Westen) warnt vorher
  await page.getByTestId("zukauf-seite").selectOption("w");
  await expect(page.getByTestId("zukauf-info")).toContainText("Tor");
  await page.getByTestId("zukauf-seite").selectOption("o");
  await expect(page.getByTestId("zukauf-info")).not.toContainText("Tor");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("60 × 40 m");

  await kaufePlan(page);
  // Zurück zur Karte: Betriebshof ist eingezeichnet, Menü öffnet den Editor wieder
  await page.getByTestId("editor-schliessen").click();
  await expect(editor).toHaveCount(0);
  await page.getByTestId("menu-betriebshof").click();
  await expect(editor).toBeVisible();
  await expect(page.getByTestId("editor-liste").locator("button")).toHaveCount(6);
  expect(fehler).toEqual([]);
});

test("Einzelner Stellplatz: feste Größe wählen, per Klick setzen, Ausrichtung nach dem Fahrweg, Vorschau unter dem Zeiger", async ({ page }, info) => {
  test.setTimeout(120000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Stellplatz Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  await kaufePlan(page);

  // Die Stellplatzfläche steht direkt unter dem Stellplatz
  const werkzeuge = await page.locator("input[name=werkzeug]").evaluateAll((l) => l.map((i) => (i as HTMLInputElement).value));
  expect(werkzeuge.indexOf("stellflaeche")).toBe(werkzeuge.indexOf("stellplatz") + 1);

  // Feste Größe: Auswahl statt Breite und Tiefe, die Aufstellung gibt es nur bei der Fläche
  const groesse = page.getByTestId("flaeche-platzgroesse"), kosten = page.getByTestId("editor-baukosten"), vorschau = page.getByTestId("vorschau");
  // Platzgröße und Aufstellung sieht nur, wer sie braucht (Regression: das Feld stand beim Öffnen leer da)
  const aufstellung = page.getByTestId("flaeche-aufstellung"), eintraege = groesse.locator("option");
  const ohneAuswahl = async (fall: string) => {
    for (const x of [groesse, aufstellung, page.getByText("Platzgröße", { exact: true })]) await expect(x, fall).toBeHidden();
  };
  await ohneAuswahl("nach dem Öffnen");
  for (const w of ["tor", "fahrweg", "lager", "auswahl"]) {
    await page.getByTestId("werkzeug-stellplatz").check();
    await expect(groesse).toBeVisible();
    await expect(aufstellung).toBeHidden();
    expect(await eintraege.count()).toBeGreaterThan(2);
    await page.getByTestId("werkzeug-stellflaeche").check();
    await expect(groesse).toBeVisible();
    await expect(aufstellung).toBeVisible();
    expect(await eintraege.count()).toBeGreaterThan(2);
    await page.getByTestId(`werkzeug-${w}`).check();
    await ohneAuswahl(w);
  }
  await page.getByTestId("werkzeug-stellflaeche").check();
  await expect(page.getByTestId("flaeche-aufstellung")).toBeVisible();
  await expect(page.getByTestId("e-b")).toBeVisible();
  await page.getByTestId("werkzeug-stellplatz").check();
  await expect(groesse).toBeVisible();
  for (const id of ["flaeche-aufstellung", "e-b", "e-t"]) await expect(page.getByTestId(id)).toBeHidden();
  await expect(page.getByLabel("Platzgröße")).toBeVisible();
  // Längster Bus im Fuhrpark (12 m) ist vorausgewählt, "Standard" ist 1 m länger
  await expect(kosten).toContainText("Ein Platz 4 × 14 m");
  await groesse.selectOption("standard");
  await expect(kosten).toContainText("Ein Platz 4 × 15 m");

  const maus = async (x: number, y: number, klick = false) => {
    const p = await hofPunkt(page, x, y);
    await page.mouse.move(p.x, p.y);
    if (klick) await page.mouse.click(p.x, p.y);
  };
  const mass = async (rahmen = vorschau) => rahmen.evaluate((r) => ["x", "y", "width", "height"].map((a) => Number(r.getAttribute(a))));
  const plaetze = page.locator("[data-testid=editor-liste] button", { hasText: /^Stellplatz \d/ });
  const konto = async () => Number((await page.getByTestId("kontostand").innerText()).replace(/[^\d,-]/g, "").replace(",", "."));
  await expect(plaetze).toHaveCount(4);

  // Drei Klicks entlang des Fahrwegs (y 16 bis 23), die Vorschau folgt dem Zeiger ohne gedrückte Taste
  await maus(24, 8.5);
  expect(await mass()).toEqual([22, 1, 4, 15]);
  await expect(kosten).toHaveText("Baukosten: 7.200,00 € Ein Platz 4 × 15 m, die Ausrichtung ergibt sich aus dem Fahrweg.");
  await maus(28, 8.5);
  expect(await mass()).toEqual([26, 1, 4, 15]);
  await expect(plaetze).toHaveCount(4);
  const vorher = await konto();
  for (const x of [24, 28, 32]) {
    await maus(x, 8.5, true);
    await expect(page.getByTestId("editor-meldung")).toContainText("geplant für");
  }
  await expect(plaetze).toHaveCount(7);
  expect(await konto()).toBe(vorher);
  await kaufePlan(page);
  expect(vorher - (await konto())).toBeCloseTo(3 * 7200, 2);
  await page.mouse.move(0, 0);
  await expect(vorschau).toHaveCount(0);
  await expect(page.getByTestId("editor-fehler")).toHaveCount(0);

  // Hier erreicht ihn kein Bus: Hinweis vor dem Klick, der Rahmen bleibt normal
  await maus(38, 42);
  await expect(kosten).toContainText("⚠ Ein Bus erreicht diesen Platz nicht. Eine Stirnseite muss ganz an Fahrweg oder Tor grenzen.");
  await expect(vorschau).not.toHaveAttribute("fill", "url(#schraffur)");
  // Ungültige Lage: roter, schraffierter Rahmen und Grund
  await maus(38, 2);
  await expect(kosten).toContainText("⚠ Das Bauteil muss ganz auf dem Grundstück liegen.");
  await expect(vorschau).toHaveAttribute("fill", "url(#schraffur)");
  await maus(35, 8.5);
  await expect(kosten).toContainText("⚠ Das Bauteil überlappt ein anderes.");
  await expect(vorschau).toHaveAttribute("stroke", config.betriebshof.zeichnung.farben.nichtVerbunden);
  await page.screenshot({ path: info.outputPath("stellplatz-ungueltig.png") });

  // An einem Nord-Süd-Fahrweg liegt der Platz quer, auch mit Tastatur: x und y eingeben, Enter
  await page.getByTestId("werkzeug-fahrweg").check();
  for (const [id, v] of [["e-x", 46], ["e-y", 23], ["e-b", 4], ["e-t", 60]] as const) await page.getByTestId(id).fill(String(v));
  await page.getByTestId("e-t").press("Enter");
  await page.getByTestId("werkzeug-stellplatz").check();
  await expect(groesse).toHaveValue("standard");
  await maus(38.5, 40);
  expect(await mass()).toEqual([31, 38, 15, 4]);
  await maus(38.5, 40, true);
  await expect(plaetze).toHaveCount(8);
  await page.getByTestId("e-x").fill("31");
  await page.getByTestId("e-y").fill("42");
  expect(await mass()).toEqual([31, 42, 15, 4]);
  await page.getByTestId("e-y").press("Enter");
  await expect(plaetze).toHaveCount(9);
  // Größe wechseln ändert die Maße: 12-m-Bus, also 14 m lang
  await groesse.selectOption("fuhrpark");
  await maus(39, 48);
  expect(await mass()).toEqual([32, 46, 14, 4]);
  await maus(39, 48, true);
  await expect(plaetze).toHaveCount(10);
  await expect(page.getByTestId("editor-fehler")).toHaveCount(0);
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("10 (10 Stellplätze");

  // Klick auf ein vorhandenes Bauteil wählt es aus und baut nicht
  await maus(38, 40, true);
  await expect(page.getByTestId("editor-auswahl")).toContainText("15 × 4 m");
  await expect(vorschau).toHaveCount(0);
  await expect(plaetze).toHaveCount(10);
  // Einrasten: 2 m Lücke zum Fahrweg, der Platz legt sich an, und der Klick baut genau die gezeigte Lage
  await maus(37, 54);
  expect(await mass()).toEqual([32, 52, 14, 4]);
  await maus(37, 54, true);
  await expect(plaetze).toHaveCount(11);
  await expect(page.getByTestId("editor-auswahl")).toContainText("Lage x 32 m, y 52 m, Größe 14 × 4 m");
  await expect(page.getByTestId("editor-fehler")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("stellplatz.png") });
  expect(fehler).toEqual([]);
});
