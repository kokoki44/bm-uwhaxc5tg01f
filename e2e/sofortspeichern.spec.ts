import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { spielMitHofUndBus } from "./hilfen";

// Koko, Frage 3 nach 3d: Was am Fuhrpark oder am Konto geschieht, steht sofort im Spielstand und nicht erst nach dem Takt.

type Schreiben = { konto: number; busse: { id: number; farbe: string; platz: string }[] };
type Fenster = { schreiben: Schreiben[] };

/**
 * Nur das Speichern der Aktion selbst zählt: Takt und Speichern beim Verlassen sind aus, wie bei einem Absturz oder wenn die
 * Desktop-App beendet wird. Jeder an den Speicher übergebene Stand wird mitgeschrieben.
 */
const nurSofort = (page: Page) =>
  page.addInitScript((takt) => {
    addEventListener("pagehide", (e) => e.stopImmediatePropagation(), true);
    addEventListener("visibilitychange", (e) => e.stopImmediatePropagation(), true);
    const intervall = window.setInterval.bind(window);
    window.setInterval = ((f: TimerHandler, ms?: number, ...a: unknown[]) => (ms === takt ? 0 : intervall(f, ms, ...a))) as typeof window.setInterval;
    const w = window as unknown as Fenster, put = IDBObjectStore.prototype.put;
    w.schreiben = [];
    IDBObjectStore.prototype.put = function (wert: unknown, ...rest) {
      const p = (wert as { payload: { kontostandEur: number; fuhrpark: string } }).payload;
      const { busse } = JSON.parse(p.fuhrpark) as { busse: { id: number; konfig: { lackierung: string }; platz: unknown }[] };
      w.schreiben.push({ konto: p.kontostandEur, busse: busse.map((b) => ({ id: b.id, farbe: b.konfig.lackierung, platz: JSON.stringify(b.platz) })) });
      return put.call(this, wert, ...rest);
    };
  }, config.storage.autosaveSekunden * 1000);

type Schritt = { id: string; wert?: string };
/** Führt die Schritte in einem Zug aus, ohne dass dazwischen Zeit vergeht. Je Schritt: die dabei übergebenen Stände. Danach auf Wunsch sofort neu laden. */
const fuehreAus = async (page: Page, schritte: Schritt[], neuLaden = true) => {
  const lauf = page.evaluate(([liste, laden]) => {
    const w = window as unknown as Fenster;
    const je = liste.map(({ id, wert }) => {
      const el = document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!, vorher = w.schreiben.length;
      if (wert === undefined) el.click();
      else {
        el.value = wert;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return w.schreiben.slice(vorher);
    });
    if (laden) location.reload();
    return je;
  }, [schritte, neuLaden] as const);
  if (!neuLaden) return lauf;
  const [je] = await Promise.all([lauf, page.waitForEvent("load", { timeout: 60000 })]);
  await page.getByTestId("setup-weiter").click({ timeout: 60000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click({ timeout: 60000 });
  return je;
};

const oeffneMarkt = async (page: Page) => {
  await page.getByTestId("menu-fahrzeugmarkt").click();
  const markt = page.getByTestId("fenster-fahrzeugmarkt");
  await markt.getByTestId("markt-filter-hersteller").selectOption("MAN");
  await markt.getByTestId("markt-filter-antrieb").selectOption("Elektro");
  await markt.getByTestId("markt-modell").filter({ hasText: /^MAN Lion's City E 12$/ }).click();
  return markt;
};
const jeSchritt = (je: Schreiben[][]) => je.map((x) => x.length);

test("Kaufen, umsetzen und verkaufen: gleich danach neu geladen, alles noch da, je Aktion ein Speichern", async ({ page }) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await nurSofort(page);
  await spielMitHofUndBus(page, "Sofort Test");
  const fz = page.getByTestId("fenster-fahrzeuge");

  await oeffneMarkt(page);
  const kauf = await fuehreAus(page, [{ id: "markt-kaufen" }]);
  await page.getByTestId("menu-fahrzeuge").click();
  await expect.soft(fz.getByTestId("fahrzeug-1")).toBeVisible();
  await expect(fz.getByTestId("fahrzeug-2")).toBeVisible();
  expect(jeSchritt(kauf)).toEqual([1]);

  await fz.getByTestId("fahrzeug-2").click();
  const ziel = fz.getByTestId("fahrzeug-umsetzen").locator("option").last();
  const platz = (await ziel.innerText()).trim(), wert = (await ziel.getAttribute("value"))!;
  await expect(fz.getByTestId("fahrzeug-platz-2")).not.toHaveText(platz);
  const um = await fuehreAus(page, [{ id: "fahrzeug-umsetzen", wert }]);
  await page.getByTestId("menu-fahrzeuge").click();
  await expect(fz.getByTestId("fahrzeug-platz-2")).toHaveText(platz);
  expect(jeSchritt(um)).toEqual([1]);

  await fz.getByTestId("fahrzeug-2").click();
  const konto = page.getByTestId("kontostand"), vorher = await konto.innerText();
  const weg = await fuehreAus(page, [{ id: "fahrzeug-verkaufen" }, { id: "fahrzeug-verkaufen-ja" }]);
  await page.getByTestId("menu-fahrzeuge").click();
  await expect(fz.getByTestId("fahrzeug-1")).toBeVisible();
  await expect(fz.getByTestId("fahrzeug-2")).toHaveCount(0);
  await expect(konto).not.toHaveText(vorher);
  expect(jeSchritt(weg)).toEqual([0, 1]);
  expect(fehler).toEqual([]);
});

test("Schnell hintereinander: jeder Stand geht einmal und in der richtigen Reihenfolge an den Speicher, der letzte bleibt", async ({ page }) => {
  test.setTimeout(240000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await nurSofort(page);
  await spielMitHofUndBus(page, "Folge Test");
  const fz = page.getByTestId("fenster-fahrzeuge"), markt = await oeffneMarkt(page);

  // Gebraucht: Ein Klick, der nichts kauft, speichert auch nichts
  await markt.getByTestId("markt-reiter-gebraucht").click();
  const inspektion = markt.locator("[data-testid^='angebot-inspektion-']:enabled").first(), id = (await inspektion.getAttribute("data-testid"))!;
  expect(jeSchritt(await fuehreAus(page, [{ id }], false))).toEqual([1]);
  const angebote = await markt.locator("[data-testid^='angebot-kaufen-']").evaluateAll((l) => l.map((x) => x.getAttribute("data-testid")!));
  const gebraucht = await fuehreAus(page, angebote.map((a) => ({ id: a })), false), staende = gebraucht.flat();
  expect(staende.length).toBeGreaterThan(0);
  expect(Math.max(...jeSchritt(gebraucht))).toBe(1);
  expect(staende.map((x) => x.busse.length)).toEqual(staende.map((_, i) => i + 2));

  // Lackieren, umsetzen, verkaufen ohne Pause, dann sofort neu laden
  await page.getByTestId("menu-fahrzeuge").click();
  await fz.getByTestId("fahrzeug-2").evaluate((el: HTMLElement) => el.click());
  await fuehreAus(page, [{ id: "fahrzeug-verkaufen" }, { id: "fahrzeug-verkaufen-ja" }], false);
  await fz.getByTestId("fahrzeug-1").evaluate((el: HTMLElement) => el.click());
  const ziel = (await fz.getByTestId("fahrzeug-umsetzen").locator("option").last().getAttribute("value"))!;
  const je = await fuehreAus(page, [{ id: "fahrzeug-farbe", wert: "#112233" }, { id: "fahrzeug-lackieren" }, { id: "fahrzeug-umsetzen", wert: ziel }, { id: "fahrzeug-farbe", wert: "#445566" }, { id: "fahrzeug-lackieren" }]);
  expect(jeSchritt(je)).toEqual([0, 1, 1, 0, 1]);
  const bus = je.flat().map((x) => x.busse.find((b) => b.id === 1)!);
  expect(bus.map((b) => b.farbe)).toEqual(["#112233", "#112233", "#445566"]);
  expect(bus.map((b) => b.platz === ziel)).toEqual([false, true, true]);
  await page.getByTestId("menu-fahrzeuge").click();
  await fz.getByTestId("fahrzeug-1").click();
  await expect(fz.getByTestId("fahrzeug-farbe")).toHaveValue("#445566");
  await expect(fz.getByTestId("fahrzeug-detail")).toContainText("#445566");
  await expect(fz.getByTestId("fahrzeug-2")).toHaveCount(0);

  // Kauf im Editor: ein Speichern, nicht je eines für Plan und Konto
  await page.getByTestId("menu-betriebshof").click();
  expect(jeSchritt(await fuehreAus(page, [{ id: "werkzeug-lager" }], false))).toEqual([0]);
  for (const [feld, v] of [["e-x", 10], ["e-y", 24], ["e-b", 4], ["e-t", 4]] as const) await page.getByTestId(feld).fill(String(v));
  expect(jeSchritt(await fuehreAus(page, [{ id: "editor-bauen" }, { id: "plan-kaufen" }], false))).toEqual([1, 1]);
  expect(fehler).toEqual([]);
});
