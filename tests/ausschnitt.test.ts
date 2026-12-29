import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { begrenze, grenzen, radFaktor, verschiebe, zelleAn, zoome, type Grenzen } from "../src/ui/ausschnitt";
import type { Rechteck } from "../src/depot/rechteck";

// Nachbesserung des Editors, Schritt 2: Ausschnitt der Draufsicht (Zoom, Verschieben, Grenzen; A3d-22).
const z = config.betriebshof.zeichnung;
const HOF: Rechteck = { x: 0, y: 0, b: 50, t: 100 };
const g = (hof = HOF, seite = 1.25): Grenzen => grenzen(hof, seite, z);
/** Stelle eines Hofpunkts im Ausschnitt, 0 bis 1 je Achse. */
const stelle = (a: Rechteck, [x, y]: [number, number]) => [(x - a.x) / a.b, (y - a.y) / a.t];
const mitte = (a: Rechteck) => [a.x + a.b / 2, a.y + a.t / 2];
function gueltig(a: Rechteck, gr: Grenzen, hof: Rechteck) {
  expect(a.b / a.t).toBeCloseTo(gr.ganz.b / gr.ganz.t, 9);
  expect(a.x).toBeGreaterThanOrEqual(gr.ganz.x - 1e-9);
  expect(a.y).toBeGreaterThanOrEqual(gr.ganz.y - 1e-9);
  expect(a.x + a.b).toBeLessThanOrEqual(gr.ganz.x + gr.ganz.b + 1e-9);
  expect(a.y + a.t).toBeLessThanOrEqual(gr.ganz.y + gr.ganz.t + 1e-9);
  const [mx, my] = mitte(a);
  expect(mx >= hof.x - 1e-9 && mx <= hof.x + hof.b + 1e-9 && my >= hof.y - 1e-9 && my <= hof.y + hof.t + 1e-9).toBe(true);
}

describe("Zelle unter dem Zeiger (A3d-23)", () => {
  it("nennt die Nordwestecke des Rasterfelds, abgerundet und nicht zur nächsten Linie gerundet", () => {
    expect(zelleAn([20.9, 60.9], 1, HOF)).toEqual([20, 60]);
    expect(zelleAn([34.9, 64.9], 5, HOF)).toEqual([30, 60]);
    expect(zelleAn([9.99, 19.99], 10, HOF)).toEqual([0, 10]);
    // Genau auf der Linie beginnt die nächste Zelle
    expect(zelleAn([30, 60], 5, HOF)).toEqual([30, 60]);
  });
  it("außerhalb des Grundstücks gibt es keine Zelle, der Rand rechts und unten gehört nicht mehr dazu", () => {
    for (const p of [[-0.1, 5], [5, -0.1], [50, 5], [5, 100], [50.1, 100.1]] as const) expect(zelleAn(p, 5, HOF)).toBeNull();
    expect(zelleAn([0, 0], 5, HOF)).toEqual([0, 0]);
    expect(zelleAn([49.99, 99.99], 5, HOF)).toEqual([45, 95]);
  });
  it("nach einem Zukauf im Westen und Norden: Vielfache des Rasters wie beim Ziehen, am Rand beginnt die Zelle am Grundstück", () => {
    const f = { x: -7, y: -3, b: 57, t: 103 };
    expect(zelleAn([-0.5, -0.5], 5, f)).toEqual([-5, -3]);
    expect(zelleAn([-6.5, 12], 5, f)).toEqual([-7, 10]);
    expect(zelleAn([-6.5, -2.5], 1, f)).toEqual([-7, -3]);
  });
});

describe("Ausschnitt der Draufsicht (A3d-22)", () => {
  it("Regression: ganz herausgezoomt ist genau der ganze Hof, ohne Rundungsrest, bei jeder Fenstergröße", () => {
    const { zeichnung: z } = config.betriebshof, k = z.zoom.knopfStufe;
    for (let b = 300; b < 1500; b += 7)
      for (let h = 300; h < 1000; h += 13) {
        const gr = grenzen(HOF, b / h, z), m = [gr.ganz.x + gr.ganz.b / 2, gr.ganz.y + gr.ganz.t / 2] as const;
        expect(zoome(zoome(gr.ganz, m, k, gr), m, 1 / k, gr)).toEqual(gr.ganz);
      }
  });
  it("ganzer Hof: mittig, mit Rand, im Seitenverhältnis der Zeichenfläche", () => {
    // Rand 4 % von 100 m; Höhe 108 m, Breite 1,25 × 108 = 135 m
    expect(g().ganz).toEqual({ x: 25 - 67.5, y: -4, b: 135, t: 108 });
    // Breite Zeichenfläche schmaler als der Hof: Die Breite bestimmt
    const quer = grenzen({ x: 0, y: 0, b: 200, t: 50 }, 1, z).ganz;
    expect([quer.b, quer.t, mitte(quer)]).toEqual([216, 216, [100, 25]]);
  });

  it("Zoom: Der Punkt unter dem Zeiger bleibt stehen, beim Vergrößern an jeder Stelle des Hofs", () => {
    for (const p of [[0, 0], [50, 100], [3, 97], [25, 50], [49, 12]] as [number, number][]) {
      let a = g().ganz;
      const vorher = stelle(a, p);
      for (let i = 0; i < 6; i++) {
        const t = a.t;
        a = zoome(a, p, 1.25, g());
        expect(a.t).toBeCloseTo(t / 1.25, 9);
        stelle(a, p).forEach((v, n) => expect(v).toBeCloseTo(vorher[n], 9));
        gueltig(a, g(), HOF);
      }
    }
  });

  it("Zoomgrenzen: höchstens der ganze Hof, mindestens der kleinste Ausschnitt an der kurzen Seite", () => {
    const nah = zoome(g().ganz, [10, 10], 1000, g());
    expect(Math.min(nah.b, nah.t)).toBeCloseTo(z.zoom.minAusschnittM, 9);
    const hochkant = zoome(g(HOF, 0.5).ganz, [10, 10], 1000, g(HOF, 0.5));
    expect(hochkant.b).toBeCloseTo(z.zoom.minAusschnittM, 9);
    // An der Grenze ändert weiteres Vergrößern nichts, auch nicht die Lage
    expect(zoome(nah, [12, 12], 2, g())).toEqual(nah);
    const weit = zoome(nah, [12, 12], 1e-6, g());
    for (const k of ["x", "y", "b", "t"] as const) expect(weit[k]).toBeCloseTo(g().ganz[k], 9);
    // Ein Hof, der kleiner ist als der kleinste Ausschnitt, lässt sich nicht vergrößern
    const winzig = grenzen({ x: 0, y: 0, b: 6, t: 6 }, 1, z);
    expect(zoome(winzig.ganz, [3, 3], 2, winzig)).toEqual(winzig.ganz);
  });

  it("Verschieben: genau um die Strecke, aber nicht aus dem Hof hinaus", () => {
    const a = zoome(g().ganz, [25, 50], 4, g());
    const b = verschiebe(a, 5, -10, g());
    expect([b.x - a.x, b.y - a.y, b.b, b.t].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([5, -10, a.b, a.t]);
    for (const [dx, dy] of [[1e4, 0], [-1e4, 0], [0, 1e4], [0, -1e4], [1e4, 1e4]]) gueltig(verschiebe(a, dx, dy, g()), g(), HOF);
    // Nach Norden ist beim Rand des ganzen Hofs Schluss, nach Westen, wenn die Mitte am Grundstücksrand liegt
    expect(verschiebe(a, 0, -1e4, g()).y).toBeCloseTo(-4, 9);
    expect(mitte(verschiebe(a, -1e4, 0, g()))[0]).toBeCloseTo(0, 9);
    // Der ganze Hof lässt sich nicht verschieben
    expect(verschiebe(g().ganz, 20, 20, g())).toEqual(g().ganz);
  });

  it("nach einem Zukauf und nach einer anderen Fenstergröße bleibt der Ausschnitt gültig", () => {
    const a = zoome(g().ganz, [25, 90], 5, g());
    const groesser: Rechteck = { x: -10, y: 0, b: 60, t: 160 };
    // Zukauf: derselbe Ausschnitt, er liegt weiter ganz im Hof
    for (const k of ["x", "y", "b", "t"] as const) expect(begrenze(a, g(groesser))[k]).toBeCloseTo(a[k], 9);
    // Andere Zeichenfläche: gleiche Mitte und Höhe, neues Seitenverhältnis
    const schmal = begrenze(a, g(HOF, 0.8));
    expect([schmal.t, schmal.b, ...mitte(schmal)].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([a.t, a.t * 0.8, ...mitte(a)].map((v) => Math.round(v * 1e6) / 1e6));
    gueltig(schmal, g(HOF, 0.8), HOF);
    // Ein ungültiger Ausschnitt wird zurückgeholt
    gueltig(begrenze({ x: 900, y: -900, b: 1, t: 1 }, g()), g(), HOF);
  });

  it("Mausrad und Trackpad: Raste vergrößert um eine Stufe, kleine Schritte entsprechend weniger, Aufziehen stärker", () => {
    const rad = (deltaY: number, deltaMode = 0, ctrlKey = false) => radFaktor({ deltaY, deltaMode, ctrlKey }, z.zoom);
    expect(rad(-100)).toBeCloseTo(z.zoom.radStufe, 9);
    expect(rad(100)).toBeCloseTo(1 / z.zoom.radStufe, 9);
    expect(rad(0)).toBe(1);
    // Zeilen statt Bildpunkten: drei Zeilen sind etwa eine Raste
    expect(rad(-3, 1)).toBeCloseTo(z.zoom.radStufe, 1);
    // Viele kleine Schritte (Wischen) ergeben dasselbe wie ein großer
    expect(rad(-4) ** 25).toBeCloseTo(rad(-100), 9);
    // Aufziehen mit zwei Fingern kommt mit gedrückter Strg-Taste und kleinen Werten
    expect(rad(-2, 0, true)).toBeGreaterThan(rad(-2));
    // Ein einzelnes Ereignis springt nicht beliebig weit
    expect(rad(-1e6)).toBe(rad(-z.zoom.radHoechstPx));
    expect(rad(-1, 2)).toBe(rad(-z.zoom.radHoechstPx));
  });
});
