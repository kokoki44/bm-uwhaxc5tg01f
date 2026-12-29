import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { baueStellplatz, spielMitHofUndBus } from "./hilfen";

// Nachbesserung des Editors, Schritt 2: Zoom und Verschieben in der Draufsicht (A3d-22).
const z = config.betriebshof.zeichnung.zoom;

/** Bildschirmpunkt eines Hofpunkts (m) in der Draufsicht. */
async function hofPunkt(page: Page, x: number, y: number) {
  return page.getByTestId("editor-flaeche").evaluate((svg, [px, py]) => {
    const p = new DOMPoint(px, py).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
    return { x: p.x, y: p.y };
  }, [x, y] as const);
}
/** Hofpunkt unter einem Bildschirmpunkt. */
async function unter(page: Page, p: { x: number; y: number }) {
  return page.getByTestId("editor-flaeche").evaluate((svg, q) => {
    const r = new DOMPoint(q.x, q.y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!.inverse());
    return { x: r.x, y: r.y };
  }, p);
}
const ausschnitt = async (page: Page) => {
  const [x, y, b, t] = (await page.getByTestId("editor-flaeche").getAttribute("viewBox"))!.split(" ").map(Number);
  return { x, y, b, t };
};

test("Draufsicht: zoomen, verschieben, und beides trifft beim Bauen und Auswählen genau", async ({ page }, info) => {
  test.setTimeout(120000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await spielMitHofUndBus(page, "Zoom Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");
  const ansicht = page.getByTestId("editor-ansicht"), liste = page.getByTestId("editor-liste").locator("button");
  const ganz = await ausschnitt(page);
  const nahe = (a: { x: number; y: number }, b: { x: number; y: number }, px = 0.6) => {
    expect(Math.abs(a.x - b.x)).toBeLessThan(px);
    expect(Math.abs(a.y - b.y)).toBeLessThan(px);
  };
  const zoomAuf = async (x: number, y: number, rasten: number) => {
    // Radereignisse nennen ganze Bildpunkte
    const q = await hofPunkt(page, x, y), p = { x: Math.round(q.x), y: Math.round(q.y) };
    await page.mouse.move(p.x, p.y);
    for (let i = 0; i < Math.abs(rasten); i++) await page.mouse.wheel(0, rasten > 0 ? -100 : 100);
    return p;
  };

  // Mausrad: vergrößert um den Zeiger, die Stelle darunter bleibt stehen, die Seite scrollt nicht
  const q = await hofPunkt(page, 10, 30), stelle = await unter(page, { x: Math.round(q.x), y: Math.round(q.y) });
  const p = await zoomAuf(10, 30, 4);
  await expect.poll(async () => (await ausschnitt(page)).t).toBeCloseTo(ganz.t / z.radStufe ** 4, 3);
  nahe(await unter(page, p), stelle, 0.01);
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
  await zoomAuf(10, 30, -4);
  await expect.poll(async () => (await ausschnitt(page)).t).toBeCloseTo(ganz.t, 3);

  // Trackpad: Aufziehen kommt je nach Browser als Rad mit Strg oder (WebKit) als Geste mit dem Maßstab seit Beginn
  const melde = (ereignisse: { typ: string; scale?: number; deltaY?: number }[]) =>
    page.getByTestId("editor-flaeche").evaluate((svg, l) => {
      const r = svg.getBoundingClientRect(), clientX = r.x + r.width / 2, clientY = r.y + r.height / 2;
      return l.map((e) => {
        const ev = e.typ === "wheel" ? new WheelEvent("wheel", { deltaY: e.deltaY, ctrlKey: true, clientX, clientY, bubbles: true, cancelable: true }) : Object.assign(new Event(e.typ, { bubbles: true, cancelable: true }), { scale: e.scale, clientX, clientY });
        return !svg.dispatchEvent(ev);
      });
    }, ereignisse);
  expect(await melde([{ typ: "wheel", deltaY: -10 }, { typ: "wheel", deltaY: -10 }])).toEqual([true, true]);
  expect((await ausschnitt(page)).t).toBeCloseTo(ganz.t / z.radStufe ** ((20 * z.aufziehenFaktor) / 100), 3);
  await page.getByTestId("zoom-ganz").click();
  expect(await melde([{ typ: "gesturestart", scale: 1 }, { typ: "gesturechange", scale: 1.5 }, { typ: "gesturechange", scale: 2 }])).toEqual([true, true, true]);
  expect((await ausschnitt(page)).t).toBeCloseTo(ganz.t / 2, 3);
  await page.getByTestId("zoom-ganz").click();

  // Knöpfe, mit Namen für Screenreader
  await page.getByRole("button", { name: "Vergrößern" }).click();
  expect((await ausschnitt(page)).t).toBeCloseTo(ganz.t / z.knopfStufe, 3);
  await page.getByRole("button", { name: "Verkleinern" }).click();
  expect(await ausschnitt(page)).toEqual(ganz);
  for (let i = 0; i < 12; i++) await page.getByTestId("zoom-plus").click();
  const naechster = await ausschnitt(page);
  expect(Math.min(naechster.b, naechster.t)).toBeCloseTo(z.minAusschnittM, 6);
  // Bauteilnamen verdecken auch stark vergrößert nicht alles
  const schrift = await page.getByTestId("editor-flaeche").locator("[data-typ] > text").evaluateAll((l) => l.map((x) => parseFloat(getComputedStyle(x).fontSize) * (x as SVGTextElement).getScreenCTM()!.a));
  expect(Math.max(...schrift)).toBeCloseTo(config.betriebshof.zeichnung.schriftHoechstPx, 1);
  await page.getByRole("button", { name: "Ganzer Hof" }).click();
  expect(await ausschnitt(page)).toEqual(ganz);

  // Tasten wirken nur in der Draufsicht; sie ist mit Tab erreichbar und zeigt den Fokus
  await page.keyboard.press("Tab");
  await expect(ansicht).toBeFocused();
  expect(await ansicht.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  const mitTasten = await ausschnitt(page);
  expect(mitTasten.t).toBeCloseTo(ganz.t / z.knopfStufe ** 2, 3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  let jetzt = await ausschnitt(page);
  expect(jetzt.y - mitTasten.y).toBeCloseTo(mitTasten.t * z.verschiebenAnteil, 3);
  expect(jetzt.x - mitTasten.x).toBeCloseTo(mitTasten.b * z.verschiebenAnteil, 3);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("-");
  expect((await ausschnitt(page)).t).toBeCloseTo(ganz.t / z.knopfStufe, 3);
  // Die Tastenkürzel des Spiels gelten weiter
  await page.keyboard.press("2");
  await expect(page.locator("[aria-pressed=true]", { hasText: "10-fach" })).toHaveCount(1);
  expect((await ausschnitt(page)).t).toBeCloseTo(ganz.t / z.knopfStufe, 3);
  await page.keyboard.press("0");
  expect(await ausschnitt(page)).toEqual(ganz);
  // Im Eingabefeld ändern Pfeiltaste und Ziffer nur das Feld
  await page.getByTestId("e-x").fill("7");
  await page.getByTestId("e-x").press("ArrowUp");
  await page.getByTestId("e-x").press("0");
  await expect(page.getByTestId("e-x")).toHaveValue("80");
  expect(await ausschnitt(page)).toEqual(ganz);

  // Verschieben: rechte und mittlere Taste mit jedem Werkzeug, die linke nur bei "Auswählen"; das Menü des Browsers bleibt zu
  await page.evaluate(() => addEventListener("contextmenu", (e) => ((window as unknown as { menue: boolean[] }).menue ??= []).push(e.defaultPrevented)));
  await zoomAuf(25, 50, 6);
  const ziehe = async (button: "left" | "right" | "middle", dx: number, dy: number) => {
    const c = await hofPunkt(page, 25, 60);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down({ button });
    await page.mouse.move(c.x + dx, c.y + dy, { steps: 5 });
    await page.mouse.up({ button });
    return { x: c.x + dx, y: c.y + dy };
  };
  const anzahl = await liste.count();
  await page.getByTestId("werkzeug-fahrweg").check();
  nahe(await ziehe("right", 60, -40), await hofPunkt(page, 25, 60));
  nahe(await ziehe("middle", -60, 40), await hofPunkt(page, 25, 60));
  expect(await page.evaluate(() => (window as unknown as { menue: boolean[] }).menue)).toEqual([true]);
  await expect(liste).toHaveCount(anzahl);
  await page.getByTestId("werkzeug-auswahl").check();
  nahe(await ziehe("left", 50, 30), await hofPunkt(page, 25, 60));
  await expect(page.getByTestId("editor-auswahl")).toContainText("Kein Bauteil ausgewählt");

  // Gezoomt und verschoben: Ziehen baut genau das Rechteck, der Ausschnitt bleibt
  jetzt = await ausschnitt(page);
  expect(jetzt.t).toBeLessThan(ganz.t / 3);
  await page.getByTestId("werkzeug-fahrweg").check();
  const x0 = Math.ceil(jetzt.x + 6), y0 = Math.ceil(jetzt.y + 4);
  const von = await hofPunkt(page, x0, y0), bis = await hofPunkt(page, x0 + 4, y0 + 15);
  await page.mouse.move(von.x + 2, von.y - 2);
  await page.mouse.down();
  await page.mouse.move(bis.x - 2, bis.y + 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("editor-auswahl")).toContainText(`Lage x ${x0} m, y ${y0} m, Größe 4 × 15 m`);
  expect(await ausschnitt(page)).toEqual(jetzt);
  await page.screenshot({ path: info.outputPath("zoom-gebaut.png") });

  // Einzelner Stellplatz per Klick, rechts neben dem neuen Fahrweg
  await page.getByTestId("werkzeug-stellplatz").check();
  await page.getByTestId("flaeche-platzgroesse").selectOption("standard");
  const k = await hofPunkt(page, x0 + 4 + 7.5, y0 + 6);
  await page.mouse.click(k.x, k.y);
  await expect(page.getByTestId("editor-auswahl")).toContainText(`Lage x ${x0 + 4} m, y ${y0 + 4} m, Größe 15 × 4 m`);
  expect(await ausschnitt(page)).toEqual(jetzt);

  // Auswählen trotz kleiner Bewegung, die Schwelle zählt in Bildpunkten
  await page.getByTestId("werkzeug-auswahl").check();
  const w = await hofPunkt(page, x0 + 2, y0 + 2);
  await page.mouse.move(w.x, w.y);
  await page.mouse.down();
  await page.mouse.move(w.x + z.klickToleranzPx - 1, w.y);
  await page.mouse.up();
  await expect(page.getByTestId("editor-auswahl")).toContainText("Größe 4 × 15 m");
  expect(await ausschnitt(page)).toEqual(jetzt);

  // Auch nach dem Abriss bleibt der Ausschnitt, nach einem Zukauf bleibt er im Hof
  await page.getByTestId("auswahl-abreissen").click();
  await expect(liste).toHaveCount(anzahl + 1);
  expect(await ausschnitt(page)).toEqual(jetzt);
  await page.getByTestId("zukauf-seite").selectOption("o");
  await page.getByTestId("zukauf-meter").fill("10");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("60 × 100");
  expect(await ausschnitt(page)).toEqual(jetzt);
  // Bauen mit Eingabe ändert den Ausschnitt nicht, auch wenn der Platz außerhalb liegt
  await baueStellplatz(page, 30, 1);
  await expect(page.getByTestId("editor-meldung")).toContainText("geplant für");
  expect(await ausschnitt(page)).toEqual(jetzt);
  await page.getByTestId("zoom-ganz").click();
  expect((await ausschnitt(page)).t).toBeCloseTo(ganz.t, 6);
  expect(fehler).toEqual([]);
});
