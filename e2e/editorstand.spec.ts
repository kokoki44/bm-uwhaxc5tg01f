import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { euroWert, kaufePlan, spielMitHofUndBus } from "./hilfen";

// Nachbesserung des Editors, Schritt 10: Der offene Editor folgt dem Fuhrpark, und Eingaben verschlucken weder Fokus noch Klick.
const preis = config.betriebshof.ladestationEur;
const baue = async (page: Page, typ: string, r: [number, number, number, number]) => {
  await page.getByTestId(`werkzeug-${typ}`).check();
  for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
  await page.getByTestId("e-t").press("Enter");
};
const summe = (page: Page, wert: number) => expect.poll(() => euroWert(page.getByTestId("plan-summe"))).toBeCloseTo(wert, 2);
const eintrag = (page: Page, name: string) => page.getByTestId("editor-liste").locator("button", { hasText: new RegExp(`^${name} \\d`) });

test("Umsetzen, Lackieren, Kaufen und Verkaufen bei offenem Editor: Sperre und Zeichnung folgen sofort, Eingaben, Zug und Auswahl bleiben", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Fuhrpark Editor");
  // Beide Fenster bleiben offen und liegen über dem Editor
  await page.getByTestId("menu-fahrzeugmarkt").click();
  const markt = page.getByTestId("fenster-fahrzeugmarkt");
  await markt.getByTestId("markt-filter-hersteller").selectOption("MAN");
  await markt.getByTestId("markt-filter-antrieb").selectOption("Elektro");
  await markt.getByTestId("markt-modell").filter({ hasText: /^MAN Lion's City E 12$/ }).click();
  await page.getByTestId("menu-fahrzeuge").click();
  const fz = page.getByTestId("fenster-fahrzeuge"), umsetzen = fz.getByTestId("fahrzeug-umsetzen");
  await fz.getByTestId("fahrzeug-1").click();
  await page.getByTestId("menu-betriebshof").click();
  /** Klick ohne Maus, weil sich Fenster und Editor überdecken. */
  const druecke = (id: string, in_ = page.locator("body")) => in_.getByTestId(id).evaluate((el: HTMLElement) => el.click());
  const kaufen = page.getByTestId("plan-kaufen"), grund = page.getByTestId("plan-grund"), bus = page.getByTestId("bus-im-hof");
  const mitteBus = async () => (await bus.first().locator("rect").evaluate((r) => Number(r.getAttribute("x")) + Number(r.getAttribute("width")) / 2));

  // Abriss des vierten Platzes (x 16 bis 20) geplant, dann setzt das Fenster Bus 1 dorthin um
  const vierter = eintrag(page, "Stellplatz").nth(3), nr = /Stellplatz (\d+)/.exec(await vierter.innerText())![1];
  await vierter.evaluate((el: HTMLElement) => el.click());
  await druecke("auswahl-abreissen");
  await expect(kaufen).toBeEnabled();
  expect(await mitteBus()).toBeCloseTo(6, 1);
  await page.getByTestId("e-x").fill("33");
  const ziel = async (text: string) => umsetzen.selectOption({ value: (await umsetzen.locator("option", { hasText: new RegExp(`^${text}\\b`) }).getAttribute("value"))! });
  await ziel(`Stellplatz Nr. ${nr}`);
  await expect(kaufen).toBeDisabled();
  await expect(grund).toContainText("Bus 1");
  expect(await mitteBus()).toBeCloseTo(18, 1);
  await expect(page.getByTestId("e-x")).toHaveValue("33");
  await page.screenshot({ path: info.outputPath("gesperrt.png") });
  // Zurück: Die Sperre verschwindet ohne neues Öffnen
  await ziel("Stellplatz Nr. 3");
  await expect(kaufen).toBeEnabled();
  expect(await mitteBus()).toBeCloseTo(6, 1);

  // Lackieren während eines Zugs: neue Farbe, der Zug läuft weiter und baut am Ende genau das Gezogene
  await page.getByTestId("werkzeug-lager").evaluate((el: HTMLInputElement) => el.click());
  const punkt = (x: number, y: number) =>
    page.getByTestId("editor-flaeche").evaluate((el, [px, py]) => {
      const p = new DOMPoint(px, py).matrixTransform((el as unknown as SVGSVGElement).getScreenCTM()!);
      return [p.x, p.y] as [number, number];
    }, [x, y]);
  await fz.evaluate((el) => (el.style.visibility = "hidden"));
  await markt.evaluate((el) => (el.style.visibility = "hidden"));
  await page.mouse.move(...(await punkt(34, 26)));
  await page.mouse.down();
  await page.mouse.move(...(await punkt(39, 31)), { steps: 4 });
  await expect(page.getByTestId("vorschau")).toHaveCount(1);
  await fz.getByTestId("fahrzeug-farbe").evaluate((el: HTMLInputElement) => (el.value = "#123456"));
  await druecke("fahrzeug-lackieren", fz);
  await expect(bus.locator("rect")).toHaveAttribute("fill", "#123456");
  await expect(page.getByTestId("vorschau")).toHaveCount(1);
  await page.mouse.up();
  await expect(eintrag(page, "Lager")).toHaveCount(1);
  await expect(eintrag(page, "Lager")).toContainText("5 × 5 m");

  // Offene Auswahl rechts mit begonnener Eingabe: Ein Kauf auf dem Markt zeichnet den zweiten Bus, die Eingabe bleibt
  await eintrag(page, "Stellplatz").nth(1).click();
  await page.getByTestId("station-einbauen").click();
  const kw = page.getByTestId("auswahl-ladeleistung");
  await expect(kw).toBeFocused();
  await kw.press("ControlOrMeta+a");
  await kw.pressSequentially("22");
  await druecke("markt-kaufen", markt);
  await expect(bus).toHaveCount(2);
  await expect(kw).toBeFocused();
  await expect(kw).toHaveValue("22");
  await kw.pressSequentially("0");
  await kw.press("Enter");
  await expect(page.getByTestId("station-zeichen")).toContainText("220 kW");
  // Verkauf: Der Bus verschwindet, der Kontostand danach steigt
  const danach = await euroWert(page.getByTestId("plan-danach"));
  await druecke("fahrzeug-verkaufen", fz);
  await druecke("fahrzeug-verkaufen-ja", fz);
  await expect(bus).toHaveCount(1);
  expect(await euroWert(page.getByTestId("plan-danach"))).toBeGreaterThan(danach);
  expect(fehler).toEqual([]);
});

test("Zahlenfelder der Ladestationen: Fokus und Klick direkt nach dem Eintippen gehen nicht verloren und arbeiten mit dem neuen Stand", async ({ page }) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Felder Test");
  await page.getByTestId("menu-betriebshof").click();
  const anzahl = page.getByTestId("halle-stationen"), kw = page.getByTestId("auswahl-ladeleistung"), breite = page.getByTestId("e-b");
  const meldung = page.getByTestId("editor-meldung"), abriss = page.getByTestId("auswahl-abreissen"), zeichen = page.getByTestId("station-zeichen");
  const zurueck = page.getByTestId("plan-zurueck"), kaufen = page.getByTestId("plan-kaufen");
  const halle = 8 * 15 * config.betriebshof.bauteile.halle.kostenEurM2;
  await baue(page, "halle", [10, 23, 8, 15]);

  // Halle: weiter ins Feld "Breite" links, Tippen landet dort
  await anzahl.fill("1");
  await breite.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("2");
  await expect(breite).toBeFocused();
  await expect(breite).toHaveValue("2");
  await expect(anzahl).toHaveValue("1");
  await summe(page, halle + preis);
  // Enter bleibt im Feld, Tab geht zum nächsten Element: von der Anzahl zur Leistung, von dort zum Abriss
  await anzahl.fill("2");
  await anzahl.press("Enter");
  await expect(zeichen).toContainText("2 ×");
  await expect(anzahl).toBeFocused();
  await anzahl.fill("1");
  await anzahl.press("Tab");
  await expect(zeichen).toContainText("1 ×");
  await expect(kw).toBeFocused();
  await kw.fill("200");
  await kw.press("Enter");
  await expect(zeichen).toContainText("200 kW");
  await expect(kw).toBeFocused();
  await kw.fill("210");
  await kw.press("Tab");
  await expect(zeichen).toContainText("210 kW");
  await expect(abriss).toBeFocused();

  // Rückgängig nimmt genau das eben Eingetippte zurück
  await anzahl.fill("2");
  await zurueck.click();
  await expect(meldung).toContainText("Letzter Schritt zurückgenommen");
  await expect(anzahl).toHaveValue("1");
  await expect(zeichen).toContainText("1 × 210 kW");
  // Klick auf eine freie Zelle der Draufsicht: Die Zahl gilt, die Zelle ist gewählt
  await page.getByTestId("werkzeug-auswahl").check();
  await eintrag(page, "Halle").click();
  await anzahl.fill("2");
  const p = await page.getByTestId("editor-flaeche").evaluate((el) => {
    const q = new DOMPoint(35.5, 30.5).matrixTransform((el as unknown as SVGSVGElement).getScreenCTM()!);
    return [q.x, q.y] as [number, number];
  });
  await page.mouse.click(...p);
  await expect(page.getByTestId("zelle")).toHaveCount(1);
  await expect(page.getByTestId("e-x")).toHaveValue("35");
  await expect(zeichen).toContainText("2 ×");
  await expect(anzahl).toHaveCount(0);
  // Klick auf ein anderes Teil in der Liste
  await eintrag(page, "Halle").click();
  await anzahl.fill("1");
  await eintrag(page, "Lager").or(eintrag(page, "Werkstatt")).first().click();
  await expect(zeichen).toContainText("1 ×");
  await expect(page.getByTestId("editor-auswahl").locator("h3")).toContainText("Werkstatt");
  // Kauf direkt nach dem Eintippen: gekauft sind zwei Stationen
  await eintrag(page, "Halle").click();
  await anzahl.fill("2");
  const vorher = await euroWert(page.getByTestId("kontostand"));
  await kaufen.click();
  await expect(meldung).toContainText("Gekauft");
  expect(await euroWert(page.getByTestId("kontostand"))).toBeCloseTo(vorher - halle - 2 * preis, 2);
  await expect(zeichen).toHaveAttribute("data-station", "da");
  // Der Kauf ist gesperrt, solange nichts geplant ist: Der Klick direkt nach dem Eintippen kauft trotzdem schon
  await expect(kaufen).toBeDisabled();
  const konto = await euroWert(page.getByTestId("kontostand")), knopf = (await kaufen.boundingBox())!;
  await anzahl.fill("1");
  await page.mouse.click(knopf.x + knopf.width / 2, knopf.y + knopf.height / 2);
  await expect(zeichen).toContainText("1 ×");
  await expect.poll(() => euroWert(page.getByTestId("kontostand"))).toBeCloseTo(konto + preis / 2, 2);
  // Abriss direkt nach dem Eintippen
  await anzahl.fill("2");
  await abriss.click();
  await expect(meldung).toContainText("Halle");
  await expect(eintrag(page, "Halle")).toHaveCount(0);

  // Einzelner Platz: Leistung eintippen, direkt ausbauen
  await eintrag(page, "Stellplatz").nth(1).click();
  await page.getByTestId("station-einbauen").click();
  await kw.fill("300");
  await page.getByTestId("station-ausbauen").click();
  await expect(zeichen).toHaveCount(0);
  await expect(page.getByTestId("station-einbauen")).toBeFocused();
  expect(fehler).toEqual([]);
});

test("Stellplatzfläche: Platzauswahl behält den Fokus, und der Bau einer zweiten Fläche setzt sie zurück", async ({ page }) => {
  test.setTimeout(180000);
  await spielMitHofUndBus(page, "Platzwahl Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await baue(page, "fahrweg", [46, 23, 4, 77]);
  await baue(page, "stellflaeche", [6, 65, 40, 32]);
  const platz = page.getByTestId("auswahl-platz"), weg = page.getByTestId("auswahl-platz-weg");
  await platz.focus();
  await platz.selectOption({ label: "Platz 5" });
  await expect(weg).toContainText("Platz 5");
  await expect(platz).toBeFocused();
  await expect(page.getByTestId("weg-linie")).toHaveCount(1);
  // Die zweite Fläche grenzt nicht an: Ausgewählt ist sie, nicht mehr Platz 5 der ersten
  await baue(page, "stellflaeche", [22, 40, 24, 20]);
  await expect(eintrag(page, "Stellplatzfläche")).toHaveCount(2);
  await expect(platz).toHaveValue("");
  await expect(weg).toHaveCount(0);
  await expect(page.locator("[data-testid=flaeche-platz][stroke-width='3']")).toHaveCount(0);
});

test("Offener Plan beim Laden: Verschmölzen seine Flächen heute, bleibt der Platz des Busses trotzdem stehen", async ({ page }) => {
  test.setTimeout(180000);
  await spielMitHofUndBus(page, "Plan Schutz Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await baue(page, "fahrweg", [46, 23, 4, 77]);
  await baue(page, "stellflaeche", [6, 70, 40, 25]);
  await kaufePlan(page);
  await page.getByTestId("editor-schliessen").click();
  // Bus 1 auf die gebaute Fläche, danach der Anbau nur im Plan: Er bleibt des Busses wegen getrennt
  await page.getByTestId("menu-fahrzeuge").click();
  const fz = page.getByTestId("fenster-fahrzeuge"), wahl = fz.getByTestId("fahrzeug-umsetzen");
  await fz.getByTestId("fahrzeug-1").click();
  await wahl.selectOption((await wahl.locator("option", { hasText: /Stellplatzfläche .* Platz 1$/ }).first().getAttribute("value"))!);
  await fz.getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await baue(page, "stellflaeche", [6, 45, 40, 25]);
  await expect(page.getByTestId("editor-meldung")).toContainText("Nicht verschmolzen");
  const bus = page.getByTestId("bus-im-hof").locator("rect"), lage = async () => [await bus.getAttribute("x"), await bus.getAttribute("y")].map(Number);
  const vorher = await lage();
  await page.evaluate(() => (window as unknown as { __spieltest: { speichern(): Promise<boolean> } }).__spieltest.speichern());
  await page.reload();
  await expect(page.getByTestId("setup-stand")).toBeVisible();
  // Als hätte eine frühere Fassung die Flächen noch nicht verschmolzen: ohne das Merkmal, das sie heute getrennt hält
  const entfernt = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open("busmanager", 1);
        let n = 0;
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("spielstaende", "readwrite"), s = tx.objectStore("spielstaende"), g = s.get("autosave");
          g.onsuccess = () => {
            const plan = JSON.parse(g.result.payload.hofplan);
            for (const b of plan.hof.bauteile) if (b.eigenstaendig) (delete b.eigenstaendig, n++);
            g.result.payload.hofplan = JSON.stringify(plan);
            s.put(g.result, "autosave");
          };
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => resolve(n);
        };
      }),
  );
  expect(entfernt).toBe(1);
  await page.reload();
  await page.getByTestId("setup-weiter").click();
  await expect(page.locator("#kopfleiste")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await expect(eintrag(page, "Stellplatzfläche")).toHaveCount(2);
  await expect(page.getByTestId("editor-liste")).not.toContainText("Verbund aus 2 Teilen");
  await expect(page.getByTestId("plan-kaufen")).toBeEnabled();
  const nachher = await lage();
  expect(nachher[0]).toBeCloseTo(vorher[0], 3);
  expect(nachher[1]).toBeCloseTo(vorher[1], 3);
});
