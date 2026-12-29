import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { euroWert, kaufePlan, spielMitHofUndBus } from "./hilfen";

// Nachbesserung des Editors, Schritt 6: Ladestation am einzelnen Stellplatz (A3d-25).
const preis = config.betriebshof.ladestationEur;

test("Ladestation: einbauen, Leistung ändern, kaufen, neu laden, ausbauen; gekennzeichnet in Draufsicht, Liste und beim Umsetzen", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Laden Test");
  const konto = () => euroWert(page.getByTestId("kontostand"));
  const einbauen = page.getByTestId("station-einbauen"), ausbauen = page.getByTestId("station-ausbauen"), kw = page.getByTestId("auswahl-ladeleistung");
  const meldung = page.getByTestId("editor-meldung"), zeichen = page.getByTestId("station-zeichen"), ladepunkte = page.getByTestId("sum-ladepunkte");
  const plaetze = page.getByTestId("editor-liste").locator("button", { hasText: /^Stellplatz \d/ });
  const summe = (wert: number) => expect.poll(() => euroWert(page.getByTestId("plan-summe"))).toBeCloseTo(wert, 2);
  /** Einträge zum Umsetzen von Bus 1 im Fahrzeugfenster, dazu sein eigener Platz. */
  const umsetzen = async (p: Page) => {
    await p.getByTestId("editor-schliessen").click();
    await p.getByTestId("menu-fahrzeuge").click();
    const fz = p.getByTestId("fenster-fahrzeuge");
    await fz.getByTestId("fahrzeug-1").click();
    const texte = [await fz.getByTestId("fahrzeug-platz-1").innerText(), ...(await fz.getByTestId("fahrzeug-umsetzen").locator("option").allInnerTexts())];
    await fz.getByTestId("fenster-schliessen").click();
    await p.getByTestId("menu-betriebshof").click();
    return texte.filter((x) => x.includes("Ladestation"));
  };
  const start = await konto();
  await page.getByTestId("menu-betriebshof").click();
  await expect(ladepunkte).toHaveText("0");

  // Einbau am Platz mit Bus und an einem freien: Kosten im Plan, das Leistungsfeld bekommt den Fokus
  await plaetze.nth(0).click();
  await expect(einbauen).toHaveText(/Ladestation einbauen \(75\.000,00\s€\)/);
  await einbauen.click();
  await expect(meldung).toContainText(/Ladestation in Stellplatz \d+ geplant für 75\.000,00\s€/);
  await expect(kw).toHaveValue("150");
  await expect(kw).toBeFocused();
  await expect(page.getByTestId("auswahl-kapazitaet")).toContainText("Ladestation mit 150 kW");
  await expect(page.getByTestId("bus-im-hof")).toHaveCount(1);
  await summe(preis);
  await plaetze.nth(1).click();
  await einbauen.click();
  await summe(2 * preis);
  await expect(zeichen).toHaveCount(2);
  await expect(page.locator("[data-station=neu]")).toHaveCount(2);
  await expect(plaetze.nth(0)).toHaveText(/⚡ Ladestation 150 kW geplant$/);
  await expect(ladepunkte).toHaveText("2");
  await expect(page.getByTestId("sum-abstellplaetze")).toContainText("4 (4 Stellplätze");

  // Leistung: außerhalb der Grenzen abgelehnt, sonst kostenlos
  await kw.fill("500");
  await kw.press("Tab");
  await expect(meldung).toContainText("zwischen 22 und 450 kW");
  await expect(plaetze.nth(1)).toContainText("150 kW");
  await kw.fill("300");
  await kw.press("Tab");
  await expect(plaetze.nth(1)).toContainText("⚡ Ladestation 300 kW");
  await expect(zeichen.nth(1)).toContainText("300 kW");
  await summe(2 * preis);

  // Bis zum Kauf ist sie nur geplant: Beim Umsetzen steht sie noch nicht da
  expect(await umsetzen(page)).toEqual([]);
  expect(await konto()).toBe(start);
  await page.screenshot({ path: info.outputPath("station-geplant.png") });
  await kaufePlan(page);
  expect(await konto()).toBeCloseTo(start - 2 * preis, 2);
  await expect(page.locator("[data-station=neu]")).toHaveCount(0);
  await expect(zeichen).toHaveCount(2);
  await expect(page.getByTestId("editor-liste")).not.toContainText("geplant");
  await page.screenshot({ path: info.outputPath("station-gekauft.png") });

  // Neu laden: Stationen und Leistung sind noch da, jetzt auch beim Umsetzen und am Platz des Busses
  await page.reload();
  await page.getByTestId("setup-weiter").click();
  await expect(page.locator("#kopfleiste")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await expect(plaetze.nth(0)).toHaveText(/⚡ Ladestation 150 kW$/);
  await expect(plaetze.nth(1)).toHaveText(/⚡ Ladestation 300 kW$/);
  const texte = await umsetzen(page);
  expect(texte).toHaveLength(2);
  expect(texte[0]).toMatch(/^Stellplatz Nr\. \d+, ⚡ Ladestation 150 kW$/);
  expect(texte[1]).toMatch(/^Stellplatz Nr\. \d+, ⚡ Ladestation 300 kW$/);

  // Ausbau einer gekauften bringt die Hälfte, bis zum Kauf bleibt sie erkennbar; wieder einbauen kostet nichts und behält die Leistung
  const vorher = await konto();
  await plaetze.nth(1).click();
  await expect(ausbauen).toHaveText(/Ladestation ausbauen \(Erstattung 37\.500,00\s€\)/);
  await ausbauen.click();
  await expect(meldung).toContainText(/Ausbau der Ladestation geplant, Erstattung 37\.500,00\s€ beim Kauf/);
  await expect(einbauen).toBeFocused();
  await expect(plaetze.nth(1)).toHaveText(/Ausbau der Ladestation geplant$/);
  await expect(page.locator("[data-station=weg]")).toHaveCount(1);
  await expect(ladepunkte).toHaveText("1");
  await summe(-preis / 2);
  await page.screenshot({ path: info.outputPath("station-ausbau.png") });
  await expect(einbauen).toHaveText("Ladestation behalten (kostenlos)");
  await einbauen.click();
  await expect(kw).toHaveValue("300");
  await summe(0);
  await expect(page.getByTestId("plan-kaufen")).toBeDisabled();
  await ausbauen.click();
  // Eine nur geplante wieder auszubauen kostet nichts
  await plaetze.nth(2).click();
  await einbauen.click();
  await expect(ausbauen).toHaveText("Ladestation ausbauen (kostenlos)");
  await ausbauen.click();
  await summe(-preis / 2);
  await kaufePlan(page);
  expect(await konto()).toBeCloseTo(vorher + preis / 2, 2);
  await expect(zeichen).toHaveCount(1);
  // Abriss mit gekaufter Station: Der Platz mit Bus bleibt, der Knopf nennt die Erstattung für beides
  await plaetze.nth(0).click();
  await expect(page.getByTestId("auswahl-abreissen")).toHaveText(/Erstattung 41\.[\d.]+,\d{2}\s€/);
  expect(fehler).toEqual([]);
});

test("Ladestation auf der Fläche: Platz 5 ausrüsten, kaufen, anbauen, sie bleibt stehen; Teilabriss, Bus und Station rücken gemeinsam; neu laden", async ({ page }, info) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Fläche Laden");
  const konto = () => euroWert(page.getByTestId("kontostand"));
  const einbauen = page.getByTestId("station-einbauen"), ausbauen = page.getByTestId("station-ausbauen"), platz = page.getByTestId("auswahl-platz");
  const meldung = page.getByTestId("editor-meldung"), zeichen = page.getByTestId("station-zeichen"), ladepunkte = page.getByTestId("sum-ladepunkte");
  const flaechen = page.getByTestId("editor-liste").locator("button", { hasText: /^Stellplatzfläche \d/ });
  const summe = (wert: number) => expect.poll(() => euroWert(page.getByTestId("plan-summe"))).toBeCloseTo(wert, 2);
  const m2 = config.betriebshof.bauteile.stellflaeche.kostenEurM2;
  const baue = async (typ: string, r: [number, number, number, number]) => {
    await page.getByTestId(`werkzeug-${typ}`).check();
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
    await page.getByTestId("e-t").press("Enter");
  };
  const waehle = async (nr: number, zusatz = "") => platz.selectOption({ label: `Platz ${nr}${zusatz}` });

  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await baue("fahrweg", [46, 23, 4, 77]);
  // Fläche 40 × 31 m: zwei Reihen zu 11 Plätzen, Platz 5 in der Nordreihe
  await page.getByTestId("werkzeug-stellflaeche").check();
  await page.getByTestId("flaeche-aufstellung").selectOption("senkrecht");
  await baue("stellflaeche", [6, 65, 40, 31]);
  await expect(meldung).toContainText("Stellplatzfläche");
  await kaufePlan(page);
  await flaechen.first().click();
  await waehle(5);
  await einbauen.click();
  await expect(meldung).toContainText(/Ladestation in Stellplatzfläche Nr\. \d+, Platz 5 geplant für 75\.000,00\s€/);
  await expect(page.getByTestId("auswahl-ladeleistung")).toBeFocused();
  await summe(preis);
  await expect(ladepunkte).toHaveText("1");
  await expect(zeichen).toHaveCount(1);
  await expect(platz.locator("option:checked")).toHaveText("Platz 5, ⚡ Ladestation 150 kW geplant");
  await expect(flaechen.first()).toHaveText(/⚡ 1 Ladestation, Änderung geplant$/);
  await page.screenshot({ path: info.outputPath("flaeche-station-geplant.png") });
  await kaufePlan(page);
  await expect(flaechen.first()).toHaveText(/⚡ 1 Ladestation$/);

  // Anbau im Norden: Verschmolzen lägen die Plätze woanders, deshalb bleibt er eigenständig und die Station, wo sie ist
  const vorher = (await zeichen.boundingBox())!;
  await baue("stellflaeche", [6, 45, 40, 20]);
  await expect(meldung).toContainText("Nicht verschmolzen: Sonst würden Plätze mit Bus oder Ladestation ihre Lage ändern");
  const nachher = (await zeichen.boundingBox())!;
  for (const k of ["x", "y", "width", "height"] as const) expect(nachher[k]).toBeCloseTo(vorher[k], 0);
  await expect(ladepunkte).toHaveText("1");
  await page.getByTestId("werkzeug-auswahl").check();
  await flaechen.first().click();
  await waehle(5, ", ⚡ Ladestation 150 kW");
  // Eine andere Platzgröße verschöbe die Station: gesperrt mit eigenem Grund. Die Aufstellung längs hat hier keinen Platz 5 an dieser Stelle
  await page.getByTestId("auswahl-flaeche-aufstellung").selectOption("laengs");
  await page.getByTestId("auswahl-flaeche-aendern").click();
  await expect(meldung).toContainText("Eine Ladestation hätte danach keinen gültigen Platz mehr");

  // Ohne die Station verschmelzen beide zu 33 Plätzen (Reihen bei y 45, 62,2 und 75,9)
  await page.getByTestId("plan-zurueck").click();
  await flaechen.first().click();
  await waehle(5, ", ⚡ Ladestation 150 kW");
  await ausbauen.click();
  await expect(page.locator("[data-station=weg]")).toHaveCount(1);
  await expect(einbauen).toHaveText("Ladestation behalten (kostenlos)");
  await summe(-preis / 2);
  await kaufePlan(page);
  await baue("stellflaeche", [6, 45, 40, 20]);
  await expect(page.getByTestId("flaeche-muster").getByTestId("flaeche-platz")).toHaveCount(33);
  await page.getByTestId("werkzeug-auswahl").check();
  await flaechen.first().click();
  await waehle(27);
  await einbauen.click();
  await kaufePlan(page);
  await page.getByTestId("editor-schliessen").click();

  // Bus auf Platz 27 umsetzen; die Auswahl kennzeichnet ihn
  const fz = page.getByTestId("fenster-fahrzeuge");
  await page.getByTestId("menu-fahrzeuge").click();
  await fz.getByTestId("fahrzeug-1").click();
  const option = fz.getByTestId("fahrzeug-umsetzen").locator("option", { hasText: "Ladestation" });
  await expect(option).toHaveText(/^Stellplatzfläche Nr\. \d+, Platz 27, ⚡ Ladestation 150 kW$/);
  await fz.getByTestId("fahrzeug-umsetzen").selectOption((await option.getAttribute("value"))!);
  await expect(fz.getByTestId("fahrzeug-platz-1")).toHaveText(/Platz 27, ⚡ Ladestation 150 kW$/);
  await fz.getByTestId("fenster-schliessen").click();

  // Teilabriss der Nordfläche: Bus und Station rücken gemeinsam auf Platz 16 der Restfläche, bezahlt wird nur die Fläche
  await page.getByTestId("menu-betriebshof").click();
  const start = await konto();
  await flaechen.last().click();
  await page.getByTestId("auswahl-abreissen").click();
  await expect(meldung).toContainText("1 Bus wechselt beim Kauf auf einen anderen Platz. 1 Ladestation rückt auf den nächsten freien Platz, ohne Kosten.");
  await summe(-40 * 20 * m2 / 2);
  await expect(zeichen).toHaveCount(1);
  const [s, b] = [(await zeichen.boundingBox())!, (await page.getByTestId("bus-im-hof").boundingBox())!];
  expect(Math.abs(s.x + s.width / 2 - b.x - b.width / 2)).toBeLessThan(2);
  await page.screenshot({ path: info.outputPath("flaeche-teilabriss.png") });
  await kaufePlan(page);
  expect(await konto()).toBeCloseTo(start + 40 * 20 * m2 / 2, 2);

  await page.reload();
  await page.getByTestId("setup-weiter").click();
  await expect(page.locator("#kopfleiste")).toBeVisible({ timeout: 30000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-fahrzeuge").click();
  await expect(fz.getByTestId("fahrzeug-platz-1")).toHaveText(/Platz 16, ⚡ Ladestation 150 kW$/);
  await fz.getByTestId("fenster-schliessen").click();
  await page.getByTestId("menu-betriebshof").click();
  await expect(ladepunkte).toHaveText("1");
  await flaechen.first().click();
  await waehle(16, ", ⚡ Ladestation 150 kW");
  await expect(ausbauen).toHaveText(/Erstattung 37\.500,00\s€/);
  expect(fehler).toEqual([]);
});
