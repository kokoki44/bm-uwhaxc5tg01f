import { expect, test, type Page } from "@playwright/test";
import config from "../src/config/config.json" with { type: "json" };
import { spielMitHofUndBus } from "./hilfen";

// Nachbesserung des Editors, Schritt 3: Klick auf eine freie Zelle füllt "Bauen mit Eingabe" (A3d-23).
const z = config.betriebshof.zeichnung;

/** Bildschirmpunkt eines Hofpunkts (m) in der Draufsicht. */
async function hofPunkt(page: Page, x: number, y: number) {
  return page.getByTestId("editor-flaeche").evaluate((svg, [px, py]) => {
    const p = new DOMPoint(px, py).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
    return { x: p.x, y: p.y };
  }, [x, y] as const);
}

test("Klick auf eine freie Zelle: Lage eintragen, Vorschau läuft mit, Maße tippen, Enter baut genau dort", async ({ page }, info) => {
  test.setTimeout(180000);
  const fehler: string[] = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  page.on("console", (m) => m.type() === "error" && fehler.push(m.text()));
  await spielMitHofUndBus(page, "Zelle Test");
  await page.getByTestId("menu-betriebshof").click();
  await page.getByTestId("zukauf-seite").selectOption("s");
  await page.getByTestId("zukauf-meter").fill("60");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("50 × 100");

  const feld = (id: "x" | "y" | "b" | "t") => page.getByTestId(`e-${id}`);
  const vorschau = page.getByTestId("vorschau"), muster = page.getByTestId("vorschau-muster"), marke = page.getByTestId("zelle");
  const kosten = page.getByTestId("editor-baukosten"), auswahl = page.getByTestId("editor-auswahl"), teile = page.locator("[data-bauteil]");
  const mass = (r = vorschau) => r.evaluate((e) => ["x", "y", "width", "height"].map((a) => Number(e.getAttribute(a))));
  const klick = async (x: number, y: number) => {
    const p = await hofPunkt(page, x, y);
    await page.mouse.click(p.x, p.y);
  };
  const lage = async (x: number, y: number) => {
    await expect(feld("x")).toHaveValue(String(x));
    await expect(feld("y")).toHaveValue(String(y));
  };
  /** Tippt Breite und Tiefe ohne weiteren Klick und baut mit Enter. */
  const tippeUndBaue = async (x: number, y: number, b: number, t: number) => {
    await expect(feld("b")).toBeFocused();
    await page.keyboard.type(String(b));
    await page.keyboard.press("Tab");
    await page.keyboard.type(String(t));
    expect(await mass()).toEqual([x, y, b, t]);
    await page.keyboard.press("Enter");
    await expect(auswahl).toContainText(`Lage x ${x} m, y ${y} m, Größe ${b} × ${t} m`);
    await expect(vorschau).toHaveCount(0);
  };
  const ausschnitt = () => page.getByTestId("editor-flaeche").getAttribute("viewBox");
  let anzahl = await teile.count();

  // Raster 1 m: die Zelle unter dem Zeiger, nicht die nächste Linie; die Vorschau steht gleich da, gebaut ist noch nichts
  await page.getByTestId("werkzeug-lager").check();
  const [b0, t0] = [Number(await feld("b").inputValue()), Number(await feld("t").inputValue())];
  await klick(20.9, 60.9);
  await lage(20, 60);
  expect(await mass()).toEqual([20, 60, b0, t0]);
  await expect(teile).toHaveCount(anzahl);
  await tippeUndBaue(20, 60, 6, 7);
  // Raster 5 m
  await page.getByTestId("editor-raster").selectOption("5");
  await klick(34.9, 64.9);
  await lage(30, 60);
  await tippeUndBaue(30, 60, 5, 5);
  await page.getByTestId("editor-raster").selectOption("1");
  await expect(teile).toHaveCount((anzahl += 2));

  // Gezoomt und verschoben: ebenso genau, der Ausschnitt bleibt
  const p = await hofPunkt(page, 22, 66);
  await page.mouse.move(p.x, p.y);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -100);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(p.x + 40, p.y - 60, { steps: 4 });
  await page.mouse.up({ button: "right" });
  const nah = await ausschnitt();
  expect(Number(nah!.split(" ")[3])).toBeLessThan(20);
  await klick(20.9, 67.9);
  await lage(20, 67);
  await tippeUndBaue(20, 67, 5, 4);
  await expect(teile).toHaveCount(++anzahl);
  expect(await ausschnitt()).toBe(nah);

  // Verwackelter Klick über eine Rasterlinie bleibt ein Klick auf die Zelle, in der er begann
  const w = await hofPunkt(page, 29, 70);
  await page.mouse.move(w.x - 1, w.y - 1);
  await page.mouse.down();
  await page.mouse.move(w.x + z.zoom.klickToleranzPx - 2, w.y + 1);
  await expect(vorschau).toHaveCount(0);
  await page.mouse.up();
  await lage(28, 69);
  await expect(feld("b")).toBeFocused();
  await expect(teile).toHaveCount(anzahl);
  // Absichtlich gezogen und zurück auf den Anfang: baut nichts und trägt auch nichts ein
  const zieheVon = async (x: number, y: number, x2: number, y2: number, zurueck = false) => {
    const a = await hofPunkt(page, x, y), b = await hofPunkt(page, x2, y2);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 3 });
    if (zurueck) await page.mouse.move(a.x, a.y, { steps: 3 });
    await page.mouse.up();
  };
  await zieheVon(26.1, 67.1, 27, 68, true);
  await lage(28, 69);
  await expect(vorschau).toHaveCount(0);
  await expect(teile).toHaveCount(anzahl);
  // Ein absichtlich gezogenes Rechteck von 1 × 1 m baut weiter (Anbau an das Lager, A3d-19)
  await zieheVon(26.1, 60.1, 27, 61);
  await expect(auswahl).toContainText("Lage x 26 m, y 60 m, Größe 1 × 1 m");
  await expect(teile).toHaveCount(++anzahl);
  await page.getByTestId("zoom-ganz").click();

  // Stellplatzfläche: Plätze, Gassen und Kosten laufen beim Tippen mit
  await page.getByTestId("werkzeug-stellflaeche").check();
  await klick(5.5, 40.5);
  await page.keyboard.type("40");
  await page.keyboard.press("Tab");
  await page.keyboard.type("19");
  expect(await mass()).toEqual([5, 40, 40, 19]);
  await expect(muster.getByTestId("flaeche-gasse")).toHaveCount(1);
  const n = await muster.getByTestId("flaeche-platz").count();
  expect(n).toBeGreaterThan(5);
  await expect(kosten).toContainText(`Plätze: ${n}, Fahrgassen: 1.`);
  await page.screenshot({ path: info.outputPath("zelle-flaeche.png") });
  // Platzgröße und Aufstellung ändern die gezeigten Plätze
  await page.getByTestId("flaeche-aufstellung").selectOption("laengs");
  await expect(muster.getByTestId("flaeche-platz")).not.toHaveCount(n);
  await expect(kosten).toContainText(`Plätze: ${await muster.getByTestId("flaeche-platz").count()}, `);
  await page.getByTestId("flaeche-aufstellung").selectOption("senkrecht");
  await expect(muster.getByTestId("flaeche-platz")).toHaveCount(n);
  await page.getByTestId("flaeche-platzgroesse").selectOption("bauart:Mini");
  await expect(muster.getByTestId("flaeche-platz")).not.toHaveCount(n);
  await page.getByTestId("flaeche-platzgroesse").selectOption("fuhrpark");
  // Ungültige Lage: rot, schraffiert, Grund als Text; ein leeres Feld zeigt keinen Rahmen
  await feld("y").fill("20");
  await expect(vorschau).toHaveAttribute("fill", "url(#schraffur)");
  await expect(vorschau).toHaveAttribute("stroke", z.farben.nichtVerbunden);
  await expect(muster.getByTestId("flaeche-platz")).toHaveCount(0);
  await expect(kosten).toContainText("⚠ Das Bauteil überlappt ein anderes.");
  await page.screenshot({ path: info.outputPath("zelle-ungueltig.png") });
  await feld("b").fill("");
  await expect(vorschau).toHaveCount(0);
  await expect(feld("b")).toHaveValue("");
  await feld("b").fill("40");
  await feld("y").fill("40");
  await expect(vorschau).toHaveAttribute("stroke", z.farben.text);
  await expect(kosten).not.toContainText("⚠");
  await feld("y").press("Enter");
  await expect(auswahl).toContainText("Lage x 5 m, y 40 m, Größe 40 × 19 m");
  await expect(page.getByTestId("flaeche-muster").getByTestId("flaeche-platz")).toHaveCount(n);
  await expect(teile).toHaveCount(++anzahl);

  // Klick auf ein Bauteil wählt es aus, die Felder bleiben und der Fokus springt nicht
  await page.getByTestId("werkzeug-lager").check();
  await klick(40.5, 80.5);
  await expect(vorschau).toHaveCount(1);
  await klick(22, 62);
  await expect(auswahl).toContainText("Lage x 20 m, y 60 m");
  await expect(vorschau).toHaveCount(0);
  await lage(40, 80);
  await expect(feld("b")).not.toBeFocused();
  // Klick außerhalb des Grundstücks trägt nichts ein
  await klick(-1.5, 50);
  await lage(40, 80);
  await expect(vorschau).toHaveCount(0);
  await expect(feld("b")).not.toBeFocused();

  // "Auswählen": Lage und dezente Markierung, kein Bauteil, kein Sprung; beim Wechsel des Werkzeugs bleibt die Stelle
  await page.getByTestId("werkzeug-auswahl").check();
  await page.getByTestId("editor-raster").selectOption("5");
  await klick(13, 88);
  await lage(10, 85);
  expect(await mass(marke)).toEqual([10, 85, 5, 5]);
  await expect(vorschau).toHaveCount(0);
  await expect(feld("b")).not.toBeFocused();
  await expect(teile).toHaveCount(anzahl);
  await page.screenshot({ path: info.outputPath("zelle-markiert.png") });
  await page.getByTestId("werkzeug-buero").check();
  await lage(10, 85);
  await expect(marke).toHaveCount(0);
  expect((await mass()).slice(0, 2)).toEqual([10, 85]);
  await page.getByTestId("werkzeug-auswahl").check();
  await klick(22, 62);
  await expect(marke).toHaveCount(0);
  await expect(auswahl).toContainText("Lage x 20 m, y 60 m");
  // Verschieben mit der linken Taste trägt nichts ein
  await page.getByTestId("zoom-plus").click();
  await zieheVon(35, 75, 30, 70);
  await lage(10, 85);
  await page.getByTestId("zoom-ganz").click();

  // Nur Tastatur: wie bisher Feld für Feld, Enter baut
  await page.getByTestId("werkzeug-buero").check();
  await feld("x").focus();
  for (const v of [40, 85, 6, 5]) {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(String(v));
    if (v !== 5) await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Enter");
  await expect(auswahl).toContainText("Lage x 40 m, y 85 m, Größe 6 × 5 m");
  await expect(teile).toHaveCount(++anzahl);

  // Zukauf im Westen um 7 m, Raster 5 m: Das Feld zwischen den gezeichneten Linien ist auch die Zelle
  await page.getByTestId("zukauf-seite").selectOption("w");
  await page.getByTestId("zukauf-meter").fill("7");
  await page.getByTestId("zukauf-kaufen").click();
  await expect(page.getByTestId("editor-grundstueck")).toContainText("57 × 100");
  const linien = await page.getByTestId("raster").locator("line").evaluateAll((l) => l.filter((e) => e.getAttribute("x1") === e.getAttribute("x2")).map((e) => Number(e.getAttribute("x1"))));
  expect(linien.slice(0, 3)).toEqual([-5, 0, 5]);
  await klick(-1, 72);
  await lage(-5, 70);
  expect(fehler).toEqual([]);
});
