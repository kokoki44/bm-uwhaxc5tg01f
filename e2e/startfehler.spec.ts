import { expect, test, type Page, type Route } from "@playwright/test";

// Koko, Frage 8 nach 3d (A3d-33): Antwortet ein Programmteil beim Start nicht, sagt das Spiel es und bietet einen neuen Versuch an.
type Teil = "welt" | "simulation";
/** Fängt die Dateien der beiden Programmteile ab: zuerst lädt das Spiel den Teil für die Welt, danach den für die Simulation. */
async function fangeAb(page: Page, tun: (teil: Teil, versuch: number, r: Route) => Promise<unknown>) {
  const dateien: string[] = [], versuche: Record<Teil, number> = { welt: 0, simulation: 0 };
  await page.route(/\/assets\/worker-[^/]+\.js$/, async (r) => {
    const url = r.request().url();
    if (!dateien.includes(url)) dateien.push(url);
    const teil: Teil = dateien.indexOf(url) === 0 ? "welt" : "simulation";
    await tun(teil, ++versuche[teil], r);
  });
  return versuche;
}
async function beginne(page: Page, firma: string) {
  await page.goto("./?test");
  await expect(page.locator("#s-name")).toBeFocused();
  await page.keyboard.type(firma);
  await page.keyboard.press("Enter");
}
const imSpiel = async (page: Page, firma: string) => {
  await expect(page.locator("#kopfleiste")).toContainText(firma, { timeout: 60000 });
  await expect(page.getByTestId("laden")).toHaveCount(0);
  await expect(page.locator("#kopfleiste")).toHaveCount(1);
};

for (const teil of ["welt", "simulation"] as Teil[])
  test(`Datei für ${teil} blockiert: Meldung, der zweite Versuch startet das Spiel einmal`, async ({ page }) => {
    test.setTimeout(120000);
    const versuche = await fangeAb(page, (t, n, r) => (t === teil && n === 1 ? r.abort() : r.continue()));
    await beginne(page, "Start Test");
    const laden = page.getByTestId("laden"), erneut = laden.getByTestId("laden-erneut");
    await expect(laden.getByRole("alert")).toContainText("Ein Teil des Spiels konnte nicht geladen werden", { timeout: 60000 });
    await expect(laden.getByRole("button", { name: "Zurück zur Einrichtung" })).toBeVisible();
    await erneut.dblclick();
    await imSpiel(page, "Start Test");
    expect(versuche[teil]).toBe(2);
    // Die Simulation läuft: Die Uhr geht weiter
    const uhr = page.getByTestId("uhrzeit"), vorher = await uhr.textContent();
    await page.keyboard.press("5");
    await expect(uhr).not.toHaveText(vorher!, { timeout: 20000 });
  });

test("Eigene Datei: Der zweite Versuch hat sie noch", async ({ page }) => {
  test.setTimeout(120000);
  await fangeAb(page, (t, n, r) => (t === "welt" && n === 1 ? r.abort() : r.continue()));
  await page.goto("./?test");
  await page.locator("#g-datei").check();
  await page.locator("#g-dateiwahl").setInputFiles("public/data/norderstedt/norderstedt.osm.json.gz");
  await page.locator("#s-name").fill("Datei Test");
  await page.getByTestId("setup-starten").click();
  await page.getByTestId("laden-erneut").click({ timeout: 60000 });
  await imSpiel(page, "Datei Test");
});

test("Weiterspielen ohne Simulation: Zurück zur Einrichtung, der Spielstand bleibt und lässt sich danach laden", async ({ page }) => {
  test.setTimeout(120000);
  let sperren = false;
  await fangeAb(page, (t, _n, r) => (sperren && t === "simulation" ? r.abort() : r.continue()));
  await beginne(page, "Stand Test");
  await imSpiel(page, "Stand Test");
  await page.evaluate(() => (window as unknown as { __spieltest: { speichern(): Promise<boolean> } }).__spieltest.speichern());
  sperren = true;
  await page.reload();
  await page.getByTestId("setup-weiter").click({ timeout: 60000 });
  await page.getByTestId("laden").getByRole("button", { name: "Zurück zur Einrichtung" }).click({ timeout: 60000 });
  sperren = false;
  await page.getByTestId("setup-weiter").click();
  await imSpiel(page, "Stand Test");
});

test("30 s ohne Fortschritt: Hinweis mit Knopf, das Laden läuft weiter und wird fertig", async ({ page }) => {
  test.setTimeout(120000);
  await page.clock.install();
  let weiter = () => {};
  const frei = new Promise<void>((ok) => (weiter = ok));
  const versuche = await fangeAb(page, async (t, _n, r) => {
    if (t === "welt") await frei;
    await r.continue();
  });
  await beginne(page, "Warte Test");
  const laden = page.getByTestId("laden"), hinweis = laden.getByTestId("laden-hinweis");
  await expect(laden).toBeVisible();
  await expect(hinweis).toBeHidden();
  await page.clock.fastForward(31000);
  await expect(hinweis).toContainText("Seit 30 Sekunden gibt es keinen Fortschritt. Das Laden läuft weiter.");
  await expect(laden.getByTestId("laden-erneut")).toBeVisible();
  weiter();
  await expect(hinweis).toBeHidden({ timeout: 30000 });
  await imSpiel(page, "Warte Test");
  expect(versuche.welt).toBe(1);
});
