import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, neuerHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import type { Belegung, PlatzRef } from "../src/fleet/plaetze";
import { neuerPlan, planBaue, type HofPlan, type PlanKontext } from "../src/fleet/plan";

// Koko, Frage 5 nach 3d (A3d-17): Gehen durch einen Bau erreichbare Abstellplätze verloren, wird erst nach einer Rückfrage gebaut.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });

/** Zwei Flächen 30 × 40 nebeneinander, Fahrweg nur im Westen: verschmolzen 34 Plätze, einzeln keiner. */
function anlage(weitere: [BauteilTyp, Rechteck][] = [], plaetze: PlatzRef[] = []) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
  for (const [typ, x] of [["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 4, 67)], ["stellflaeche", r(8, 0, 30, 40)], ["stellflaeche", r(38, 0, 30, 40)], ...weitere] as [BauteilTyp, Rechteck][])
    expect(bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, PLATZ).ok).toBe(true);
  const k: PlanKontext = { gebaut, belegung: plaetze.map((platz, i): Belegung => ({ busId: i + 1, platz, mass: SOLO })), ctx, grundstueck: config.grundstueck };
  return { plan: neuerPlan(gebaut), k };
}
const an = (h: Betriebshof) => analysiereHof(h, ctx);
const zahl = (h: Betriebshof) => an(h).summe.abstellplaetze;
/** So fragt der Editor beim ersten Klick. */
const ersterKlick = (w: { plan: HofPlan; k: PlanKontext }, typ: BauteilTyp, x: Rechteck) => planBaue(w.plan, w.k, typ, x, PLATZ, an(w.plan.hof));
const L = r(68, 0, 30, 20);

describe("Bau, durch den erreichbare Plätze verloren gehen", () => {
  it("Anbau zur L-Form, 34 auf 0: Der erste Klick baut nicht und nennt beide Zahlen, ohne Prüfung wird genau das gebaut", () => {
    const w = anlage(), vorher = structuredClone(w.plan);
    expect(zahl(w.plan.hof)).toBe(34);
    expect(ersterKlick(w, "stellflaeche", L)).toEqual({ ok: false, fehler: "platzverlust", vorher: 34, nachher: 0 });
    expect(w.plan).toEqual(vorher);
    const e = planBaue(w.plan, w.k, "stellflaeche", L, PLATZ);
    expect(e).toMatchObject({ ok: true, bauteil: { id: vorher.hof.naechsteId, ...L } });
    expect([zahl(w.plan.hof), w.plan.schritte.length]).toEqual([0, 1]);
  });

  it("eigene Plätze des neuen Teils verdecken den Verlust nicht", () => {
    // Die neue Fläche hat 46 Plätze am Fahrweg im Osten, zusammen wären es mehr als vorher
    const w = anlage([["fahrweg", r(8, 60, 144, 4)], ["fahrweg", r(148, 0, 4, 60)]]), neu = r(68, 0, 80, 45);
    expect(ersterKlick(w, "stellflaeche", neu)).toEqual({ ok: false, fehler: "platzverlust", vorher: 34, nachher: 0 });
    expect(planBaue(w.plan, w.k, "stellflaeche", neu, PLATZ).ok).toBe(true);
    expect(zahl(w.plan.hof)).toBe(46);
  });

  it("zählt den ganzen Hof: Ein Stellplatz und eine Halle anderswo bleiben auf beiden Seiten stehen", () => {
    const w = anlage([["stellplatz", r(8, 45, 14, 4)], ["halle", r(8, 50, 20, 15)]]), rest = zahl(w.plan.hof) - 34;
    expect(rest).toBeGreaterThan(1);
    expect(ersterKlick(w, "stellflaeche", L)).toEqual({ ok: false, fehler: "platzverlust", vorher: 34 + rest, nachher: rest });
  });

  it("ohne Verlust wird sofort gebaut: Anbau zum Rechteck, weitere Halle, Anbau an die Halle, Stellplatz, Fahrweg", () => {
    const w = anlage([["halle", r(8, 50, 20, 15)]]);
    for (const [typ, x] of [["stellflaeche", r(68, 0, 30, 40)], ["halle", r(28, 50, 20, 15)], ["halle", r(8, 80, 20, 15)], ["stellplatz", r(8, 45, 14, 4)], ["fahrweg", r(98, 0, 4, 40)], ["buero", r(100, 100, 10, 10)]] as [BauteilTyp, Rechteck][]) {
      const vorher = zahl(w.plan.hof);
      expect(ersterKlick(w, typ, x), typ).toMatchObject({ ok: true });
      expect(zahl(w.plan.hof)).toBeGreaterThanOrEqual(vorher);
    }
  });

  it("belegte Plätze schützt der Bau wie bisher, dann geht nichts verloren und niemand wird gefragt", () => {
    const w = anlage([], [{ art: "flaeche", id: 3, x: 8, y: 0 }]);
    expect(ersterKlick(w, "stellflaeche", L)).toMatchObject({ ok: true, getrennt: [5] });
    expect(zahl(w.plan.hof)).toBe(34);
  });

  it("Sperren gehen vor: Überlappung und Mindestmaß nennen ihren eigenen Grund", () => {
    const w = anlage();
    expect(ersterKlick(w, "stellflaeche", r(60, 0, 30, 20))).toEqual({ ok: false, fehler: "ueberlappung" });
    expect(ersterKlick(w, "stellflaeche", r(68, 0, 2, 2))).toMatchObject({ ok: false, fehler: "zuKlein" });
  });
});
