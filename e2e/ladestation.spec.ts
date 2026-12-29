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
