import { expect, test } from "@playwright/test";
import { spielMitHofUndBus } from "./hilfen";

// Koko, Frage 5 nach 3d (A3d-17): Gehen durch einen Bau erreichbare Plätze verloren, baut erst "Ja, trotzdem bauen".
test("Anbau zur L-Form: Rückfrage mit beiden Zahlen, sie verfällt bei jeder Änderung und lässt sich mit der Tastatur bestätigen", async ({ page }) => {
  test.setTimeout(150000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Verlust Test");
  await page.getByTestId("menu-betriebshof").click();
  const meldung = page.getByTestId("editor-meldung"), ja = page.getByTestId("editor-bauen-ja"), svg = page.getByTestId("editor-flaeche"), vorschau = page.getByTestId("vorschau");
  const eintraege = page.getByTestId("editor-liste").locator("button"), plaetze = page.getByTestId("sum-abstellplaetze"), flaechen = eintraege.filter({ hasText: /^Stellplatzfläche \d/ });
  const felder = async (r: number[]) => {
    for (const [i, id] of ["e-x", "e-y", "e-b", "e-t"].entries()) await page.getByTestId(id).fill(String(r[i]));
  };
  const baue = async (typ: string, r: number[]) => {
    const vorher = await eintraege.count();
    await page.getByTestId(`werkzeug-${typ}`).check();
    await felder(r);
    await page.getByTestId("e-t").press("Enter");
    await expect(eintraege).toHaveCount(vorher + 1);
    await expect(ja).toBeHidden();
  };
  const punkt = (x: number, y: number) =>
    svg.evaluate((el, [px, py]) => {
      const p = new DOMPoint(px, py).matrixTransform((el as unknown as SVGSVGElement).getScreenCTM()!);
      return [p.x, p.y] as [number, number];
    }, [x, y]);
  const lage = () => vorschau.evaluate((v) => ["x", "y", "width", "height"].map((n) => Number(v.getAttribute(n))));

  // Zwei Flächen nebeneinander, der Fahrweg liegt nur im Westen: Einzeln wäre kein Platz erreichbar
  await page.getByTestId("zukauf-seite").selectOption("o");
  await page.getByTestId("zukauf-meter").fill("46");
  await page.getByTestId("zukauf-kaufen").click();
  await baue("fahrweg", [50, 0, 4, 40]);
  await baue("stellflaeche", [54, 0, 18, 20]);
  await baue("stellflaeche", [72, 0, 18, 20]);
  const summe = Number((await plaetze.textContent())!.match(/\d+/)![0]);
  expect(summe).toBeGreaterThan(4);
  const frage = `Durch diesen Bau gehen erreichbare Abstellplätze verloren. Bisher erreichbar: ${summe}, davon danach noch: 4.`;
  const anzahl = await eintraege.count(), L = [54, 20, 18, 20];
  const offen = async () => {
    await expect(meldung).toContainText(frage);
    await expect(ja).toBeFocused();
    expect(await lage()).toEqual(L);
    await expect(eintraege).toHaveCount(anzahl);
  };
  const verfallen = async () => {
    await expect(ja).toBeHidden();
    await expect(meldung).not.toContainText("verloren");
    await expect(eintraege).toHaveCount(anzahl);
  };
  const frageMitEingabe = async () => {
    await page.getByTestId("werkzeug-stellflaeche").check();
    await felder(L);
    await page.getByTestId("e-t").press("Enter");
    await offen();
  };

  // Lage, Platzgröße, Werkzeug, Auswahl und Plan: Jede Änderung nimmt die Frage zurück
  await frageMitEingabe();
  await page.getByTestId("e-x").fill("55");
  await verfallen();
  await frageMitEingabe();
  await page.getByTestId("flaeche-aufstellung").selectOption("laengs");
  await verfallen();
  await page.getByTestId("flaeche-aufstellung").selectOption("senkrecht");
  await frageMitEingabe();
  await page.getByTestId("flaeche-weg").selectOption("ohne");
  await verfallen();
  await page.getByTestId("flaeche-weg").selectOption("mit");
  await frageMitEingabe();
  await page.getByTestId("werkzeug-lager").check();
  await verfallen();
  await frageMitEingabe();
  await flaechen.first().click();
  await verfallen();
  await frageMitEingabe();
  await page.getByTestId("plan-zurueck").click();
  await expect(ja).toBeHidden();
  await expect(flaechen).toHaveCount(1);
  await baue("stellflaeche", [72, 0, 18, 20]);

  // Aufziehen fragt ebenso; die Vorschau bleibt stehen, auch wenn die Maus weiterwandert
  await page.getByTestId("werkzeug-stellflaeche").check();
  await page.mouse.move(...(await punkt(54.1, 20.1)));
  await page.mouse.down();
  await page.mouse.move(...(await punkt(72.1, 39.9)), { steps: 6 });
  await page.mouse.up();
  await offen();
  await page.mouse.move(...(await punkt(80, 30)), { steps: 3 });
  await offen();
  // Ein Druck in die Draufsicht beginnt etwas Neues
  await page.mouse.click(...(await punkt(80, 30)));
  await verfallen();

  // Tastatur: Enter im Feld fragt, Enter auf dem Knopf baut genau das Gezeigte
  await frageMitEingabe();
  await page.keyboard.press("Enter");
  await expect(eintraege).toHaveCount(anzahl + 1);
  await expect(ja).toBeHidden();
  await expect(meldung).toContainText(/^Stellplatzfläche \d+ geplant für/);
  await expect(page.getByTestId("e-t")).toBeFocused();
  await expect(plaetze).toContainText(/^4 /);
  await page.getByTestId("plan-zurueck").click();
  await expect(plaetze).toContainText(new RegExp(`^${summe} `));
  expect(fehler).toEqual([]);
});
