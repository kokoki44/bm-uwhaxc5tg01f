import { expect, test, type Locator, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { baueStellplatz, euroWert, kaufePlan, spielMitHofUndBus } from "./hilfen";

// Nachbesserung des Editors, Schritt 5: Im Betriebshof-Editor wird geplant und einmal gekauft (A3d-24).
// Ausgangslage aus den Hilfen, Grundstück 50 × 40 m: Tor im Westen, Fahrweg y 16 bis 23, vier Stellplätze, Werkstatt, Büro, Bus 1.
const cfg = config.betriebshof;
const buero = 16 * cfg.bauteile.buero.kostenEurM2;
const platz = 60 * cfg.bauteile.stellplatz.kostenEurM2;

const lager = 16 * cfg.bauteile.lager.kostenEurM2;

type Spieltest = { vorspulenTage(n: number): void; speichern(): Promise<boolean> };

/** Baut per Eingabefeldern (nur Tastatur). */
async function baue(page: Page, typ: string, r: [number, number, number, number]) {
  await page.getByTestId(`werkzeug-${typ}`).check();
  for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
  await page.getByTestId("e-t").press("Enter");
}
async function kaufeZu(page: Page, seite: string, m: number) {
  await page.getByTestId("zukauf-seite").selectOption(seite);
  await page.getByTestId("zukauf-meter").fill(String(m));
  await page.getByTestId("zukauf-kaufen").click();
}
async function reisseAb(page: Page, eintrag: Locator) {
  await eintrag.click();
  await page.getByTestId("auswahl-abreissen").click();
}
const konto = (page: Page) => euroWert(page.getByTestId("kontostand"));
/** Die Leiste zeigt neue Teile, Zukauf, Erstattung und deren Summe; der Kontostand danach passt zum Konto in der Kopfzeile. */
async function leiste(page: Page, soll: { neu?: number; zukauf?: number; erstattung?: number }) {
  const summe = (soll.neu ?? 0) + (soll.zukauf ?? 0) - (soll.erstattung ?? 0);
  await expect.poll(() => euroWert(page.getByTestId("plan-summe"))).toBeCloseTo(summe, 2);
  expect(await euroWert(page.getByTestId("plan-neu"))).toBeCloseTo(soll.neu ?? 0, 2);
  expect(await euroWert(page.getByTestId("plan-zukauf"))).toBeCloseTo(soll.zukauf ?? 0, 2);
  expect(Math.abs(await euroWert(page.getByTestId("plan-erstattung")))).toBeCloseTo(soll.erstattung ?? 0, 2);
  expect(await euroWert(page.getByTestId("plan-danach"))).toBeCloseTo((await konto(page)) - summe, 2);
  return summe;
}
/** Umriss des Betriebshofs auf der Karte. */
const aufKarte = (page: Page) =>
  page.evaluate(async () => {
    const q = (document.getElementById("map") as unknown as { __karte: { getSource(s: string): { getData(): Promise<unknown> } } }).__karte.getSource("grundstueck");
    return JSON.stringify(await q.getData());
  });
async function spieleWeiter(page: Page) {
  await page.getByTestId("setup-weiter").click();
  await expect(page.locator("#kopfleiste")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click();
}
/** Setzt Bus 1 außerhalb des Editors auf den Platz mit diesem Namen um und öffnet den Editor wieder. */
async function setzeUm(page: Page, name: RegExp) {
  await page.getByTestId("editor-schliessen").click();
  await page.getByTestId("menu-fahrzeuge").click();
  const fz = page.getByTestId("fenster-fahrzeuge"), wahl = fz.getByTestId("fahrzeug-umsetzen");
  if (!(await wahl.isVisible())) await fz.getByTestId("fahrzeug-1").click();
  await wahl.selectOption((await wahl.locator("option", { hasText: name }).first().getAttribute("value"))!);
  await expect(fz).toContainText("Umgesetzt auf");
  await fz.getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
}
async function kaufeBus(page: Page, name: string) {
  await page.getByTestId("menu-fahrzeugmarkt").click();
  const markt = page.getByTestId("fenster-fahrzeugmarkt");
  await markt.getByTestId("markt-filter-hersteller").selectOption("MAN");
  await markt.getByTestId("markt-filter-antrieb").selectOption("Elektro");
  await markt.getByTestId("markt-modell").filter({ hasText: /^MAN Lion's City E 12$/ }).click();
  await markt.getByTestId("markt-kaufen").click();
  await expect(markt.getByTestId("markt-meldung")).toContainText(`Gekauft: ${name}`);
  await markt.getByTestId("fenster-schliessen").click();
}

test("Planen kostet nichts, der Kauf bucht genau die Summe: Entfernen, Abriss, Rückgängig und Verwerfen, auch mit der Tastatur", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Plan Test");
  await page.getByTestId("menu-betriebshof").click();
  const kaufen = page.getByTestId("plan-kaufen"), zurueck = page.getByTestId("plan-zurueck"), verwerfen = page.getByTestId("plan-verwerfen"), ja = page.getByTestId("plan-verwerfen-ja");
  const grund = page.getByTestId("plan-grund"), meldung = page.getByTestId("editor-meldung"), liste = page.getByTestId("editor-liste");
  const geplant = page.locator("[data-geplant]"), abriss = page.locator("[data-abriss]"), abrissListe = page.getByTestId("plan-abriss");
  const eintrag = (text: string | RegExp) => liste.locator("button", { hasText: text });
  const start = await konto(page);

  // Ohne Plan: alles gesperrt, der Grund steht als Text da, auch die Prüfung nennt keinen Plan
  await leiste(page, {});
  for (const b of [kaufen, zurueck, verwerfen]) await expect(b).toBeDisabled();
  await expect(grund).toContainText("Noch nichts geplant");
  await expect(ja).toBeHidden();
  await expect(page.getByTestId("editor-pruefung")).not.toContainText("geplant");

  // Zwei Stellplätze planen: Das Konto bleibt, die Leiste läuft mit, Geplantes ist als Text und in der Draufsicht gekennzeichnet
  await baueStellplatz(page, 24, 1);
  await expect(meldung).toContainText("geplant für 7.200,00 €");
  await leiste(page, { neu: platz });
  await baueStellplatz(page, 28, 1);
  await leiste(page, { neu: 2 * platz });
  expect(await konto(page)).toBe(start);
  await expect(eintrag(/^Stellplatz .*, geplant$/)).toHaveCount(2);
  await expect(eintrag(/, geplant/)).toHaveCount(2);
  await expect(geplant).toHaveCount(2);
  await expect(geplant.first().getByTestId("geplant-rand")).toHaveAttribute("stroke-dasharray", /\d/);
  await expect(page.getByTestId("editor-pruefung")).toContainText("geplanter Hof");
  await expect(page.getByTestId("editor-summen")).toContainText("geplanter Hof");
  await expect(kaufen).toBeEnabled();

  // Geplantes entfernen kostet nichts und bringt nichts
  await page.getByTestId("werkzeug-auswahl").check();
  await eintrag(/, geplant/).first().click();
  await expect(page.getByTestId("editor-auswahl")).toContainText("Geplant, noch nicht gekauft");
  await expect(page.getByTestId("auswahl-abreissen")).toContainText("kostenlos");
  await page.getByTestId("auswahl-abreissen").click();
  await expect(meldung).toContainText("aus dem Plan entfernt");
  await leiste(page, { neu: platz });
  await expect(abriss).toHaveCount(0);

  // Gekauftes abreißen bringt die Hälfte, bleibt aber bis zum Kauf erkennbar
  await reisseAb(page, eintrag(/^Büro/));
  await expect(meldung).toContainText("Abriss geplant");
  await leiste(page, { neu: platz, erstattung: buero / 2 });
  await expect(abriss).toHaveCount(1);
  await expect(abrissListe).toContainText(/Büro \d+ 4 × 4 m, Abriss geplant/);
  await expect(eintrag(/^Büro/)).toHaveCount(0);
  await expect(page.getByTestId("editor-betrieb")).toContainText("Büro");
  await page.screenshot({ path: info.outputPath("plan.png") });

  // Rückgängig mit der Tastatur: erst der Abriss, dann das Entfernen; der Knopf behält den Fokus
  await zurueck.focus();
  await page.keyboard.press("Enter");
  await expect(eintrag(/^Büro/)).toHaveCount(1);
  await expect(abriss).toHaveCount(0);
  await leiste(page, { neu: platz });
  await expect(zurueck).toBeFocused();
  await page.keyboard.press("Space");
  await leiste(page, { neu: 2 * platz });
  await expect(geplant).toHaveCount(2);

  // Verwerfen erst mit dem zweiten Knopf; eine andere Änderung nimmt die Rückfrage zurück
  await verwerfen.click();
  await expect(ja).toBeVisible();
  await leiste(page, { neu: 2 * platz });
  await baueStellplatz(page, 32, 1);
  await expect(ja).toBeHidden();
  await leiste(page, { neu: 3 * platz });
  await verwerfen.focus();
  await page.keyboard.press("Enter");
  await expect(ja).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(meldung).toContainText("Plan verworfen");
  await expect(geplant).toHaveCount(0);
  await expect(eintrag(/^Stellplatz/)).toHaveCount(4);
  await expect(page.getByTestId("editor-auswahl")).toContainText("Kein Bauteil ausgewählt");
  await leiste(page, {});
  for (const b of [kaufen, zurueck, verwerfen]) await expect(b).toBeDisabled();
  expect(await konto(page)).toBe(start);

  // Kaufen mit der Tastatur: genau die angezeigte Summe, der Ausschnitt bleibt stehen
  await page.getByTestId("zoom-plus").click();
  const ausschnitt = async () => (await page.getByTestId("editor-flaeche").getAttribute("viewBox"))!.split(" ").map(Number);
  const vorher = await ausschnitt();
  const steht = async () => {
    for (const [i, v] of (await ausschnitt()).entries()) expect(v).toBeCloseTo(vorher[i], 3);
  };
  await baueStellplatz(page, 24, 1);
  await reisseAb(page, eintrag(/^Büro/));
  await kaufeZu(page, "s", 10);
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 50 m");
  const zukauf = await euroWert(page.getByTestId("plan-zukauf"));
  expect(zukauf).toBeGreaterThan(0);
  await zurueck.click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 40 m");
  await steht();
  await kaufeZu(page, "s", 10);
  const summe = await leiste(page, { neu: platz, zukauf, erstattung: buero / 2 });
  expect(await konto(page)).toBe(start);
  await kaufen.focus();
  await page.keyboard.press("Enter");
  await expect(meldung).toContainText("Gekauft");
  expect(await konto(page)).toBeCloseTo(start - summe, 2);
  await leiste(page, {});
  await expect(geplant).toHaveCount(0);
  await expect(abriss).toHaveCount(0);
  await expect(liste).not.toContainText("geplant");
  await expect(eintrag(/^Stellplatz/)).toHaveCount(5);
  await expect(eintrag(/^Büro/)).toHaveCount(0);
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 50 m");
  await expect(page.getByTestId("editor-pruefung")).not.toContainText("geplant");
  await steht();
  for (const b of [kaufen, zurueck, verwerfen]) await expect(b).toBeDisabled();

  // Bringt der Plan Geld, steigt der Kontostand beim Kauf
  await reisseAb(page, eintrag(/^Werkstatt/));
  const gutschrift = -(await euroWert(page.getByTestId("plan-summe")));
  expect(gutschrift).toBeCloseTo((75 * cfg.bauteile.werkstatt.kostenEurM2) / 2, 2);
  await kaufePlan(page);
  expect(await konto(page)).toBeCloseTo(start - summe + gutschrift, 2);
  expect(fehler).toEqual([]);
});

test("Offener Plan bleibt beim Schließen und Neuladen, Karte und Fahrzeuge nutzen den gebauten Hof; ein später gekaufter Bus sperrt den Kauf", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Plan Laden Test");
  const kaufen = page.getByTestId("plan-kaufen"), zurueck = page.getByTestId("plan-zurueck"), grund = page.getByTestId("plan-grund");
  const plaetze = page.getByTestId("editor-liste").locator("button", { hasText: /^Stellplatz \d/ });
  const karteVorher = await aufKarte(page), start = await konto(page);
  await page.getByTestId("menu-betriebshof").click();
  await kaufeZu(page, "o", 10);
  const zukauf = await euroWert(page.getByTestId("plan-zukauf"));
  // Die drei Stellplätze ohne Bus zum Abriss, dafür kein Ersatz: Der gebaute Hof hat sie noch
  for (let i = 0; i < 4; i++) {
    const vorher = await plaetze.count();
    await plaetze.nth(4 - 1 - i).click();
    await page.getByTestId("auswahl-abreissen").click();
    if ((await plaetze.count()) === vorher) await expect(page.getByTestId("editor-meldung")).toContainText("lässt sich nicht abreißen");
  }
  await expect(plaetze).toHaveCount(1);
  const soll = { neu: 0, zukauf, erstattung: 1.5 * platz };
  await leiste(page, soll);

  // Schließen: Konto und Karte wie vorher; beim Öffnen ist der Plan wieder da
  await page.getByTestId("editor-schliessen").click();
  expect(await konto(page)).toBe(start);
  expect(await aufKarte(page)).toBe(karteVorher);
  await page.getByTestId("menu-betriebshof").click();
  await leiste(page, soll);
  await expect(page.getByTestId("plan-abriss").locator("li")).toHaveCount(3);

  // Neu laden mitten im Editor, gleich nach einem Schritt: Auch der ist gespeichert
  await baue(page, "lager", [10, 24, 4, 4]);
  soll.neu = lager;
  await leiste(page, soll);
  await page.reload();
  await spieleWeiter(page);
  expect(await konto(page)).toBe(start);
  expect(await aufKarte(page)).toBe(karteVorher);
  await page.getByTestId("menu-betriebshof").click();
  await leiste(page, soll);
  await expect(plaetze).toHaveCount(1);
  await expect(page.getByTestId("editor-grundstueck")).toContainText("60 × 40 m");
  await expect(kaufen).toBeEnabled();
  await page.getByTestId("editor-schliessen").click();

  // Ein Bus kommt auf einen gebauten Platz, den der Plan abreißt: gesperrt, der Bus ist genannt
  await kaufeBus(page, "Bus 2");
  await page.getByTestId("menu-betriebshof").click();
  await expect(kaufen).toBeDisabled();
  await expect(grund).toContainText("Bus 2");
  await expect(grund).not.toContainText("Bus 1");
  await expect(page.getByTestId("bus-im-hof")).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("gesperrt-bus.png") });
  // Nach dem Zurücknehmen von Lager und Abrissen geht es wieder, gekauft wird nur der Zukauf
  for (let i = 0; i < 4; i++) await zurueck.click();
  await expect(plaetze).toHaveCount(4);
  await expect(kaufen).toBeEnabled();
  const vorher = await konto(page);
  await leiste(page, { zukauf });
  await kaufePlan(page);
  expect(await konto(page)).toBeCloseTo(vorher - zukauf, 2);
  await page.getByTestId("editor-schliessen").click();
  expect(await aufKarte(page)).not.toBe(karteVorher);
  expect(fehler).toEqual([]);
});

test("Offener Plan und Schutzmerkmale: Beim Öffnen bleibt er, wie er ist, das Lösen gehört zum nächsten Schritt; ein beschädigter Plan wird gemeldet", async ({ page }) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Plan Merkmale Test");
  const meldung = page.getByTestId("editor-meldung"), liste = page.getByTestId("editor-liste"), zurueck = page.getByTestId("plan-zurueck");
  await page.getByTestId("menu-betriebshof").click();
  await kaufeZu(page, "s", 60);
  await baue(page, "fahrweg", [46, 23, 4, 77]);
  await baue(page, "stellflaeche", [6, 70, 40, 25]);
  await kaufePlan(page);
  // Der Bus auf der Fläche hält den Anbau getrennt, danach ein offener Plan und der Bus zieht um
  await setzeUm(page, /Stellplatzfläche .* Platz 1$/);
  await baue(page, "stellflaeche", [6, 45, 40, 25]);
  await expect(meldung).toContainText("Nicht verschmolzen");
  await kaufePlan(page);
  await baue(page, "lager", [10, 24, 4, 4]);
  await setzeUm(page, /^Stellplatz Nr/);
  await expect(meldung).toHaveText("");
  await expect(liste).not.toContainText("Verbund aus 2 Teilen");
  await expect(liste).not.toContainText("Änderung geplant");
  await leiste(page, { neu: lager });
  // Der nächste Schritt verschmilzt die Flächen mit, Rückgängig trennt sie wieder
  await baue(page, "lager", [16, 24, 4, 4]);
  await expect(meldung).toContainText("ist jetzt mit der Nachbarfläche verschmolzen");
  await expect(liste).toContainText("Stellplatzfläche, Verbund aus 2 Teilen");
  await leiste(page, { neu: 2 * lager });
  await zurueck.click();
  await expect(liste).not.toContainText("Stellplatzfläche, Verbund aus 2 Teilen");
  await zurueck.click();
  await expect(page.getByTestId("plan-grund")).toContainText("Noch nichts geplant");
  // Ohne offenen Plan löst das Öffnen sie wie bisher, und das ist kein Plan
  await page.getByTestId("editor-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await expect(meldung).toHaveText(/^Stellplatzfläche \d+ ist jetzt mit der Nachbarfläche verschmolzen\.$/);
  await expect(page.getByTestId("plan-grund")).toContainText("Noch nichts geplant");
  await leiste(page, {});

  // Beschädigter Plan im Spielstand: Der Stand lädt, ein Fenster meldet den verworfenen Plan
  await baue(page, "lager", [10, 24, 4, 4]);
  await page.evaluate(() => (window as unknown as { __spieltest: Spieltest }).__spieltest.speichern());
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
            g.result.payload.hofplan = g.result.payload.hofplan.slice(5);
            s.put(g.result, "autosave");
          };
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => resolve();
        };
      }),
  );
  await page.reload();
  await spieleWeiter(page);
  await expect(page.getByTestId("fenster-hofplan")).toContainText("ließ sich nicht laden und wurde verworfen");
  await page.getByTestId("fenster-hofplan").getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await leiste(page, {});
  await expect(liste.locator("button", { hasText: "Lager" })).toHaveCount(0);
  expect(fehler).toEqual([]);
});

test("Kauf gesperrt: fehlendes Geld mit Betrag, auch nach einer Buchung aus dem Spiel, und Zukauf an der Torseite ohne neues Tor", async ({ page }, info) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Plan Geld Test");
  const vorspulen = (tage: number) => page.evaluate((n) => (window as unknown as { __spieltest: Spieltest }).__spieltest.vorspulenTage(n), tage);
  // Ein Fahrer, damit am Monatsende Lohn abgeht
  await page.getByTestId("menu-personal").click();
  const pers = page.getByTestId("fenster-personal"), einstellen = pers.locator("[data-testid^='bewerber-einstellen-']");
  for (let s = 1; s <= 6; s++) await pers.getByTestId(`lohn-fahrer-${s}`).fill("28"), await pers.getByTestId(`lohn-fahrer-${s}`).press("Enter");
  await pers.getByTestId("personal-art").selectOption("fahrer");
  for (let i = 0; i < 5 && !(await einstellen.count()); i++) {
    await pers.getByTestId("personal-ausschreiben").click();
    await expect(pers.getByTestId("personal-meldung")).toContainText("ausgeschrieben");
    await vorspulen(15);
  }
  await einstellen.first().click();
  await expect(pers.getByTestId("personal-meldung")).toContainText("eingestellt");
  await pers.getByTestId("fenster-schliessen").click();

  await page.getByTestId("menu-betriebshof").click();
  const kaufen = page.getByTestId("plan-kaufen"), zurueck = page.getByTestId("plan-zurueck"), grund = page.getByTestId("plan-grund"), danach = page.getByTestId("plan-danach");
  const start = await konto(page);
  await expect(page.getByTestId("zukauf-info")).toBeVisible();

  // Torseite: planbar, aber erst mit einem neuen Tor zu kaufen
  await kaufeZu(page, "w", 10);
  await expect(page.getByTestId("editor-grundstueck")).toContainText("60 × 40 m");
  await expect(kaufen).toBeDisabled();
  await expect(grund).toContainText("Bus 1");
  await expect(grund).toContainText("neues Tor");
  await page.screenshot({ path: info.outputPath("gesperrt-tor.png") });
  await baue(page, "tor", [-10, 16, 4, 7]);
  await baue(page, "fahrweg", [-6, 16, 6, 7]);
  await expect(kaufen).toBeEnabled();
  const summe = await euroWert(page.getByTestId("plan-summe"));
  expect(await konto(page)).toBe(start);
  await kaufePlan(page);
  expect(await konto(page)).toBeCloseTo(start - summe, 2);

  // Über den Kontostand hinaus planen: Hallen, bis das Geld nicht mehr reicht
  await kaufeZu(page, "s", 80);
  let y = 45;
  while ((await euroWert(danach)) >= 0) {
    await baue(page, "halle", [5, y, 40, 15]);
    y += 15;
    expect(y).toBeLessThan(120);
  }
  const fehlt = async () => euroWert(grund, /fehlen ([\d.,]+)/);
  await expect(kaufen).toBeDisabled();
  await expect(grund).toContainText("Kontostand reicht nicht");
  expect(await fehlt()).toBeCloseTo(-(await euroWert(danach)), 2);
  await expect(page.getByTestId("editor-meldung")).toContainText("geplant für");
  await page.screenshot({ path: info.outputPath("gesperrt-geld.png") });

  // Der Lohn am Monatsende ändert Kontostand danach und fehlenden Betrag, ohne dass der Editor neu geöffnet wird
  const [k0, d0, f0] = [await konto(page), await euroWert(danach), await fehlt()];
  await vorspulen(32);
  const lohn = k0 - (await konto(page));
  expect(lohn).toBeGreaterThan(0);
  expect(await euroWert(danach)).toBeCloseTo(d0 - lohn, 2);
  expect(await fehlt()).toBeCloseTo(f0 + lohn, 2);

  // Kleines Fenster: Leiste ganz sichtbar, keine Überlappung der Knöpfe, die Draufsicht behält Platz
  await page.setViewportSize({ width: 1024, height: 640 });
  const kasten = (x: Locator) => x.evaluate((e) => (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(e.getBoundingClientRect()));
  await page.getByTestId("plan-verwerfen").click();
  const teile = await Promise.all(["plan-neu", "plan-zukauf", "plan-erstattung", "plan-summe", "plan-danach", "plan-kaufen", "plan-zurueck", "plan-verwerfen", "plan-verwerfen-ja", "plan-grund"].map((id) => kasten(page.getByTestId(id))));
  for (const [i, a] of teile.entries()) {
    expect(a.left >= 0 && a.top >= 0 && a.right <= 1024 && a.bottom <= 640, `Teil ${i} sichtbar: ${JSON.stringify(a)}`).toBe(true);
    for (const b of teile.slice(i + 1)) expect(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5).toBe(true);
  }
  expect((await kasten(page.getByTestId("editor-flaeche"))).bottom - (await kasten(page.getByTestId("editor-flaeche"))).top).toBeGreaterThan(300);
  await page.screenshot({ path: info.outputPath("kleines-fenster.png") });

  // Die letzte Halle zurücknehmen: Es reicht wieder
  await zurueck.click();
  await expect(page.getByTestId("plan-verwerfen-ja")).toBeHidden();
  while (!(await kaufen.isEnabled())) await zurueck.click();
  await kaufePlan(page);
  expect(await konto(page)).toBeGreaterThanOrEqual(0);
  expect(fehler).toEqual([]);
});

test("Altes Tor nach einem Zukauf an der Torseite: abreißen, Fahrweg und neues Tor setzen, erst dann kaufen; mit Rückgängig", async ({ page }) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Altes Tor Test");
  await page.getByTestId("menu-betriebshof").click();
  const kaufen = page.getByTestId("plan-kaufen"), grund = page.getByTestId("plan-grund"), meldung = page.getByTestId("editor-meldung");
  const tor = page.getByTestId("editor-liste").locator("button", { hasText: /^Zufahrt und Tor \d/ }), start = await konto(page);
  // In Betrieb bleibt es gesperrt
  await reisseAb(page, tor);
  await expect(meldung).toContainText("lässt sich nicht abreißen: Ein Bus hätte danach keinen gültigen Platz mehr");
  await kaufeZu(page, "w", 10);
  await reisseAb(page, tor);
  await expect(tor).toHaveCount(0);
  await page.getByTestId("plan-zurueck").click();
  await expect(tor).toHaveCount(1);
  await reisseAb(page, tor);
  await expect(tor).toHaveCount(0);
  await baue(page, "fahrweg", [-6, 16, 10, 7]);
  await expect(kaufen).toBeDisabled();
  await expect(grund).toContainText("Bus 1");
  await expect(grund).toContainText("neues Tor");
  await baue(page, "tor", [-10, 16, 4, 7]);
  await expect(kaufen).toBeEnabled();
  const summe = await euroWert(page.getByTestId("plan-summe"));
  await kaufePlan(page);
  expect(await konto(page)).toBeCloseTo(start - summe, 2);
  await expect(page.getByTestId("editor-gueltig")).toHaveClass("ok");
  expect(fehler).toEqual([]);
});
