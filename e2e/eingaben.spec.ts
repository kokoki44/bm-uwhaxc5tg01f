import { expect, test, type Page } from "@playwright/test";
import { baueStellplatz, kaufePlan, spielMitHofUndBus } from "./hilfen";

// Regressionstests zu zwei Fehlern, die nur auf langsamen Rechnern auffielen. Beide Tests erzwingen die Reihenfolge, statt auf sie zu hoffen.
const baue = async (page: Page, typ: string, r: [number, number, number, number]) => {
  await page.getByTestId(`werkzeug-${typ}`).check();
  for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
  await page.getByTestId("e-t").press("Enter");
};
type Halter = { __halten: boolean; __weiter: () => void };

test("Rechte Spalte: Was nach einer Änderung eingegeben wird, übersteht das verzögerte Neuzeichnen", async ({ page }) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  // Aufträge ohne Wartezeit lassen sich anhalten: Dazwischen liegt dann jede Eingabe, die der Test macht
  await page.addInitScript(() => {
    const w = window as unknown as Halter, echt = window.setTimeout.bind(window), wartend: (() => void)[] = [];
    window.setTimeout = ((f: () => void, ms?: number, ...a: unknown[]) => (w.__halten && !ms ? (wartend.push(f), 0) : echt(f, ms, ...a))) as typeof window.setTimeout;
    w.__weiter = () => ((w.__halten = false), wartend.splice(0).forEach((f) => f()));
  });
  const halte = () => page.evaluate(() => void ((window as unknown as Halter).__halten = true));
  const weiter = () => page.evaluate(() => (window as unknown as Halter).__weiter());
  await spielMitHofUndBus(page, "Eingaben Test");
  await page.getByTestId("menu-fahrzeuge").click();
  const fz = page.getByTestId("fenster-fahrzeuge");
  await fz.getByTestId("fahrzeug-1").click();
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await baue(page, "fahrweg", [46, 23, 4, 77]);
  await baue(page, "stellflaeche", [6, 65, 40, 32]);
  await page.getByTestId("werkzeug-auswahl").check();
  const platz = page.getByTestId("auswahl-platz"), aufstellung = page.getByTestId("auswahl-flaeche-aufstellung"), groesse = page.getByTestId("auswahl-flaeche-groesse");
  const kw = page.getByTestId("auswahl-ladeleistung"), ja = page.getByTestId("auswahl-flaeche-aendern-ja"), zeichen = page.getByTestId("station-zeichen");

  // Platz wählen und sofort die Aufstellung, beides im selben Vorgang
  const danach = await page.evaluate(async () => {
    const liste = (id: string) => document.querySelector<HTMLSelectElement>(`[data-testid=${id}]`)!;
    const waehle = (l: HTMLSelectElement, i: number) => ((l.selectedIndex = i), l.dispatchEvent(new Event("change", { bubbles: true })));
    waehle(liste("auswahl-platz"), 5);
    waehle(liste("auswahl-flaeche-aufstellung"), 1);
    await new Promise((f) => setTimeout(f, 200));
    return [liste("auswahl-platz").selectedIndex, liste("auswahl-flaeche-aufstellung").value];
  });
  expect(danach).toEqual([5, "laengs"]);
  await expect(page.getByTestId("auswahl-platz-weg")).toContainText("Platz 5");

  // Leistung übernommen, das Neuzeichnen steht noch aus: neue Wahl darunter, danach eine halb getippte Zahl
  await aufstellung.selectOption("senkrecht");
  await page.getByTestId("station-einbauen").click();
  await halte();
  await kw.fill("200");
  await kw.press("Enter");
  await expect(zeichen).toContainText("200 kW");
  await aufstellung.selectOption("laengs");
  await weiter();
  await expect(platz.locator("option:checked")).toContainText("200 kW");
  await expect(aufstellung).toHaveValue("laengs");
  await expect(kw).toHaveValue("200");
  await halte();
  await kw.fill("30");
  await kw.press("Enter");
  await expect(zeichen).toContainText("30 kW");
  await kw.press("End");
  await kw.press("Backspace");
  await kw.press("ArrowLeft");
  await weiter();
  // Die Schreibmarke steht noch vor der 3: Aus "3" wird "23", nicht "2" oder "32"
  await page.keyboard.type("2");
  await expect(kw).toHaveValue("23");
  await expect(kw).toBeFocused();
  await kw.press("Tab");
  await expect(zeichen).toContainText("23 kW");
  await expect(platz.locator("option:checked")).toContainText("23 kW");
  // Eine abgelehnte Leistung gehört zu Platz 5, nicht zum nächsten
  await kw.fill("999");
  await kw.press("Tab");
  await expect(page.getByTestId("editor-meldung")).toContainText("zwischen 22 und 450 kW");
  await platz.selectOption({ label: "Platz 6" });
  await page.getByTestId("station-einbauen").click();
  await platz.selectOption({ index: 5 });
  await expect(kw).toHaveValue("23");
  await kw.fill("999");
  await kw.press("Tab");
  await platz.selectOption({ index: 6 });
  await expect(kw).toHaveValue("150");
  await page.getByTestId("station-ausbauen").click();
  await platz.selectOption({ index: 5 });
  await page.getByTestId("station-ausbauen").click();

  // Offene Rückfrage: Sie bleibt, wenn der gewählte Platz wechselt oder ein Verkauf die Auswahl neu zeichnet
  await groesse.selectOption({ label: await groesse.locator("option", { hasText: "Größter Bus Solo (" }).innerText() });
  await halte();
  await platz.selectOption({ index: 4 });
  await page.getByTestId("auswahl-flaeche-aendern").click();
  await expect(ja).toBeFocused();
  await weiter();
  await expect(page.getByTestId("auswahl-platz-weg")).toContainText("Platz 4");
  await expect(ja).toBeVisible();
  await expect(ja).toBeFocused();
  await expect(groesse.locator("option").first()).toContainText("Längster Bus im Fuhrpark");
  // Ohne Maus, weil der Editor das Fenster überdeckt
  for (const id of ["fahrzeug-verkaufen", "fahrzeug-verkaufen-ja"]) await fz.getByTestId(id).evaluate((el: HTMLElement) => el.click());
  await expect(groesse.locator("option").first()).toContainText("Bisherige Größe");
  await expect(groesse.locator("option:checked")).toContainText("Größter Bus Solo (");
  await expect(ja).toBeVisible();
  await ja.click();
  await expect(page.getByTestId("editor-meldung")).toContainText("geändert.");
  expect(fehler).toEqual([]);
});

test("Neuladen im selben Augenblick wie der letzte Schritt im Plan: Der Schritt ist gespeichert", async ({ page }) => {
  test.setTimeout(180000);
  await page.goto("./?test");
  await expect(page.locator("#s-name")).toBeFocused();
  await page.keyboard.type("Neuladen Test");
  await page.keyboard.press("Enter");
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click({ timeout: 60000 });
  await page.getByTestId("fenster-standorte").locator("tbody button").first().click();
  await page.getByTestId("fenster-grundstueck").getByTestId("grundstueck-kaufen").click();
  await baueStellplatz(page, 4, 1);
  await kaufePlan(page);
  await page.getByTestId("werkzeug-lager").check();
  for (const [id, v] of [["e-x", 10], ["e-y", 24], ["e-b", 4], ["e-t", 4]] as const) await page.getByTestId(id).fill(String(v));
  // Langsamer Rechner: Die Seite ist weg, bevor der Browser ihr das Schreiben melden kann
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await Promise.all([
    page.waitForEvent("load", { timeout: 60000 }),
    page.evaluate(() => {
      document.querySelector<HTMLElement>("[data-testid=editor-bauen]")!.click();
      location.reload();
    }),
  ]);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.getByTestId("setup-weiter").click({ timeout: 60000 });
  await page.getByTestId("fenster-katalog").getByTestId("fenster-schliessen").click({ timeout: 60000 });
  await page.getByTestId("menu-betriebshof").click();
  await expect(page.getByTestId("editor-liste")).toContainText(/Lager \d/);
  await expect(page.getByTestId("plan-kaufen")).toBeEnabled();
});
