import { describe, expect, it } from "vitest";
import { bauen, neuerHof, pruefeBau, type HofKontext } from "../src/depot/hof";
import type { Aufstellung, Reihen } from "../src/depot/stellflaeche";
import { zieheOhneWeg } from "../src/depot/ziehen";
import { config } from "../src/config";

// A3d-28, Editor: Beim Ziehen einer Fläche ohne Weg rastet die Tiefe auf eine oder zwei Reihen ein.
const GRUND = { x: 0, y: 0, b: 100, t: 80 };
const ziehe = (start: [number, number], zeiger: [number, number], o: { raster?: number; lang?: number; aufstellung?: Aufstellung; vorher?: Reihen } = {}) =>
  zieheOhneWeg({ start, zeiger, raster: o.raster ?? 1, platzLangM: o.lang ?? 15, aufstellung: o.aufstellung ?? "senkrecht", grund: GRUND, vorher: o.vorher ?? null });
const r = (x: number, y: number, b: number, t: number) => ({ x, y, b, t });

describe("Fläche ohne Weg ziehen", () => {
  it("die Tiefe rastet auf die nähere von einer oder zwei Reihen ein, die Länge folgt dem Raster", () => {
    for (const [t, soll] of [[1, 15], [15, 15], [22, 15], [22.4, 15], [22.6, 30], [30, 30], [36, 30]]) expect(ziehe([10, 10], [50.3, 10 + t]), `${t}`).toEqual({ r: r(10, 10, 40, soll), reihen: "x" });
    for (const [t, soll] of [[20.9, 14], [21.1, 28]]) expect(ziehe([10, 10], [50, 10 + t], { lang: 13.7 }).r, `${t}`).toEqual(r(10, 10, 40, soll));
  });

  it("die Ecke, an der das Ziehen begann, bleibt stehen, in alle vier Richtungen", () => {
    expect(ziehe([60, 60], [20, 48]).r).toEqual(r(20, 45, 40, 15));
    expect(ziehe([60, 60], [20, 32]).r).toEqual(r(20, 30, 40, 30));
    expect(ziehe([60, 20], [20, 31]).r).toEqual(r(20, 20, 40, 15));
    expect(ziehe([20, 60], [60, 48]).r).toEqual(r(20, 45, 40, 15));
    // Nord-Süd gezogen: Die Tiefe liegt von West nach Ost
    expect(ziehe([60, 60], [48, 10])).toEqual({ r: r(45, 10, 15, 50), reihen: "y" });
    expect(ziehe([60, 60], [34, 10])).toEqual({ r: r(30, 10, 30, 50), reihen: "y" });
  });

  it("die Tiefe geht dem Raster vor, nur die Länge rastet am Raster ein", () => {
    for (const [raster, b] of [[2, 42], [5, 40], [10, 40]]) expect(ziehe([10, 10], [51, 24], { raster, lang: 13.7 }).r, `${raster}`).toEqual(r(10, 10, b, 14));
  });

  it("die Richtung folgt dem Zeiger, nicht dem eingerasteten Rechteck, und springt nahe der Diagonale nicht hin und her", () => {
    // 26 × 24 gezogen wird 26 × 30: höher als breit, die Reihen laufen trotzdem weiter von West nach Ost
    expect(ziehe([10, 10], [36, 34])).toEqual({ r: r(10, 10, 26, 30), reihen: "x" });
    let vorher: Reihen | undefined, wechsel = 0;
    for (let i = 0; i < 40; i++) {
      const e = ziehe([10, 10], [30 + (i % 2 ? 0.4 : -0.4), 30], { vorher });
      if (vorher && e.reihen !== vorher) wechsel++;
      vorher = e.reihen;
    }
    expect(wechsel).toBe(0);
    // Erst wenn die andere Seite um mehr als eine Rasterweite länger ist, drehen die Reihen
    expect([ziehe([10, 10], [30, 30.9], { vorher: "x" }).reihen, ziehe([10, 10], [30, 31.1], { vorher: "x" }).reihen]).toEqual(["x", "y"]);
    expect([ziehe([10, 10], [30, 34], { vorher: "x", raster: 5 }).reihen, ziehe([10, 10], [30, 36], { vorher: "x", raster: 5 }).reihen]).toEqual(["x", "y"]);
    // Die andere Aufstellung legt die Reihen an die kürzere Seite
    expect(ziehe([10, 10], [50, 30], { aufstellung: "laengs" })).toEqual({ r: r(10, 10, 45 - 15, 20), reihen: "y" });
  });

  it("passen zwei Reihen nicht aufs Grundstück, bleibt es bei einer; passt auch eine nicht, steht der freie Platz dabei", () => {
    expect(ziehe([10, 60], [50, 88])).toEqual({ r: r(10, 60, 40, 15), reihen: "x" });
    expect(ziehe([10, 25], [50, -10])).toEqual({ r: r(10, 10, 40, 15), reihen: "x" });
    expect(ziehe([10, 50], [50, 78]).r).toEqual(r(10, 50, 40, 30));
    expect(ziehe([10, 72], [50, 79])).toEqual({ r: r(10, 72, 40, 15), reihen: "x", freiM: 8 });
    expect(ziehe([10, 6], [50, 1])).toEqual({ r: r(10, -9, 40, 15), reihen: "x", freiM: 6 });
    // Außerhalb begonnen: Dafür gibt es schon den allgemeinen Grund
    expect(ziehe([10, 85], [50, 95])).not.toHaveProperty("freiM");
  });

  it("jedes gezogene Rechteck ohne eigenen Grund ist baubar oder scheitert nur an der Breite", () => {
    const ctx: HofKontext = { cfg: config.betriebshof, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }] };
    let s = 7;
    const z = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), (s >>> 8) % n);
    let gebaut = 0;
    for (let i = 0; i < 400; i++) {
      const raster = [1, 2, 5, 10][z(4)], lang = [15, 13.7, 20][z(3)], aufstellung = (["senkrecht", "laengs"] as const)[z(2)];
      const e = ziehe([z(100 / raster) * raster, z(80 / raster) * raster], [z(1000) / 10, z(800) / 10], { raster, lang, aufstellung });
      if (e.freiM !== undefined || !e.r.b || !e.r.t) continue;
      const hof = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: { ...GRUND }, preisEurM2: 200, kaufpreisEur: 0 });
      const wahl = { platzKurzM: 3.45, platzLangM: lang, aufstellung, ohneWeg: e.reihen }, grund = pruefeBau(hof, "stellflaeche", e.r, ctx, wahl);
      expect([null, "zuKlein"], JSON.stringify(e)).toContain(grund);
      expect(bauen(hof, { kontostandEur: 1e9 }, "stellflaeche", e.r, ctx, wahl).ok).toBe(grund === null);
      if (!grund) gebaut++;
    }
    expect(gebaut).toBeGreaterThan(200);
  });
});
