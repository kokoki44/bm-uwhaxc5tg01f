import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, fuhrparkGrenze } from "../src/depot/analyse";
import { bauen, neuerHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse, type StationsOrt } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { freiePlaetze, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import {
  kaufePlan, ladePlan, neuerPlan, planBaueLadestation, planBaueLadestationAus, planBaueLadestationen, planKosten, planLeer, planReisseAb, planSetzeLadeleistung, planZurueck,
  pruefeLadestationen, serialisierePlan, stationsPlaetze, type PlanKontext,
} from "../src/fleet/plan";

// A3d-30: mehrere Plätze auf einmal mit Ladestationen ausrüsten.
const cfg = config.betriebshof;
const STATION = cfg.ladestationEur, { min, max, standard } = cfg.ladeleistungKw;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" }, GELENK: BusMass = { laengeM: 18, breiteM: 2.55, bauart: "Gelenk" }, MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const ctx: HofKontext = { cfg, busse: [MINI, SOLO, GELENK] };
const MIT: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
type Teil = [BauteilTyp, Rechteck, FlaechenWahl?];

function welt(teile: Teil[], platz?: PlatzRef) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
  for (const [typ, x, wahl] of teile) {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, wahl ?? MIT);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
  }
  const busse = platz ? [{ id: 1, platz }] : [], kasse: Kasse = { kontostandEur: 1e9 };
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, busse, kasse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
/**
 * Fahrweg von (4, 40) bis (164, 47), nördlich davon zwei Stellplätze (3 und 4) und eine Fläche mit Weg (5), südlich eine ohne
 * Weg mit zwei Reihen (6), von denen nur die nördliche am Fahrweg liegt. Stellplatz 7 und Fläche 8 liegen abseits ohne Zufahrt.
 */
const GEMISCHT: Teil[] = [
  ["tor", r(0, 40, 4, 7)], ["fahrweg", r(4, 40, 160, 7)], ["stellplatz", r(10, 25, 4, 15)], ["stellplatz", r(14, 25, 4, 15)],
  ["stellflaeche", r(30, 6, 30, 34)], ["stellflaeche", r(30, 47, 21, 30), { ...MIT, ohneWeg: "x" }], ["stellplatz", r(190, 100, 4, 15)], ["stellflaeche", r(100, 80, 30, 34)],
];
const alle = (h: Betriebshof) => stationsPlaetze(h, analysiereHof(h, ctx));
const von = (h: Betriebshof, verbund: number) => alle(h).filter((p) => p.verbund === verbund);
const orte = (h: Betriebshof, ...verbuende: number[]): StationsOrt[] => verbuende.flatMap((v) => von(h, v).map((p) => p.ort));
const kosten = (w: Welt) => planKosten(w.plan, w.gebaut, cfg);
const kaufe = (w: Welt) => expect(kaufePlan(w.plan, w.kasse, w.busse, w.k).ok).toBe(true);
const leistungen = (h: Betriebshof) => h.bauteile.flatMap((b) => [...(b.typ === "stellplatz" && b.ladeleistungKw !== undefined ? [b.ladeleistungKw] : []), ...(b.stationen ?? []).map((s) => s.ladeleistungKw)]);

describe("Mehrfachauswahl für Ladestationen (A3d-30)", () => {
  it("Plätze sind einzelne Stellplätze und Plätze der Flächen mit und ohne Weg, auch nicht erreichbare, keine Hallen und Ladeplätze", () => {
    const w = welt([...GEMISCHT, ["halle", r(70, 20, 30, 20)]]), h = w.gebaut, a = analysiereHof(h, ctx);
    h.bauteile.push({ id: 99, typ: "ladeplatz", x: 110, y: 25, b: 4, t: 15, ladeleistungKw: 150 });
    const p = alle(h), je = (v: number) => p.filter((x) => x.verbund === v);
    expect([...new Set(p.map((x) => x.verbund))]).toEqual([3, 4, 5, 6, 7, 8]);
    for (const id of [5, 6, 8]) expect(je(id).map((x) => x.r)).toEqual(a.flaechen.get(id)!.muster.plaetze.map(({ x, y, b, t }) => r(x, y, b, t)));
    expect(je(3)).toEqual([{ ort: 3, r: r(10, 25, 4, 15), verbund: 3, erreichbar: true, ausgeruestet: false }]);
    expect([3, 5, 7, 8].map((id) => [je(id).some((x) => x.erreichbar), je(id).some((x) => !x.erreichbar)])).toEqual([[true, false], [true, false], [false, true], [false, true]]);
    expect([je(6).filter((x) => x.erreichbar).length, je(6).length]).toEqual([6, 12]);
  });

  it("gemischte Auswahl: Stellplätze und Plätze beider Flächenarten, eine Leistung für alle, Kosten auf den Cent, einmal Rückgängig nimmt alles zurück", () => {
    const w = welt(GEMISCHT), vorher = structuredClone(w.plan.hof), n = 2 + von(w.gebaut, 5).length + 6;
    const wahl = orte(w.gebaut, 3, 4, 5, 6), folge = pruefeLadestationen(w.plan, w.k, wahl)!;
    expect([folge.neu.length, folge.zurueck.length, folge.vorhanden, folge.nichtErreichbar, folge.kostenEur]).toEqual([n, 0, 0, 6, n * STATION]);
    expect(w.plan.hof).toEqual(vorher);
    expect(planBaueLadestationen(w.plan, w.k, wahl, 300)).toEqual({ ok: true, ...folge });
    expect(kosten(w)).toEqual({ neuEur: n * STATION, zukaufEur: 0, erstattungEur: 0, summeEur: n * STATION });
    expect(leistungen(w.plan.hof)).toEqual(Array(n).fill(300));
    expect([w.plan.schritte.length, analysiereHof(w.plan.hof, ctx).summe.ladepunkte]).toEqual([1, n]);
    // Jede Station auf der Fläche hat ihre eigene Id
    const ids = w.plan.hof.bauteile.flatMap((b) => (b.stationen ?? []).map((s) => s.id));
    expect(new Set([...ids, ...w.plan.hof.bauteile.map((b) => b.id)]).size).toBe(ids.length + w.plan.hof.bauteile.length);
    expect(ladePlan(serialisierePlan(w.plan), w.gebaut)).toEqual(w.plan);
    expect(planZurueck(w.plan)).toBe(true);
    expect(w.plan.hof.bauteile).toEqual(vorher.bauteile);
    expect([planZurueck(w.plan), planLeer(w.plan, w.gebaut)]).toEqual([false, true]);
  });

  it("Übersprungen je Grund: schon ausgerüstete behalten ihre Leistung, nicht erreichbare bekommen auf keiner Flächenart eine", () => {
    const w = welt(GEMISCHT), [a, b] = orte(w.gebaut, 5);
    for (const o of [3, a, b]) expect(planBaueLadestation(w.plan, w.k, o).ok).toBe(true);
    for (const o of [3, a]) planSetzeLadeleistung(w.plan, w.k, o, 50);
    const summe = kosten(w).neuEur, wahl = orte(w.gebaut, 3, 4, 5, 7, 8), fehlt = von(w.gebaut, 8).length + 1, n = 1 + von(w.gebaut, 5).length - 2;
    expect(planBaueLadestationen(w.plan, w.k, wahl, 200)).toMatchObject({ ok: true, vorhanden: 3, nichtErreichbar: fehlt, kostenEur: n * STATION });
    expect(kosten(w).neuEur).toBe(summe + n * STATION);
    expect(leistungen(w.plan.hof).sort((p, q) => p - q)).toEqual([50, 50, standard, ...Array(n).fill(200)]);
    expect(w.plan.hof.bauteile.filter((x) => [7, 8].includes(x.id)).some((x) => x.stationen || x.ladeleistungKw)).toBe(false);
    // Der einzelne Einbau an einer Fläche mit Weg bleibt auch ohne Zufahrt möglich
    expect(planBaueLadestation(w.plan, w.k, orte(w.gebaut, 8)[0])).toEqual({ ok: true, kostenEur: STATION });
  });

  it("nichts Neues, unbekannter Platz oder Leistung außerhalb der Grenzen: kein Schritt, der Plan bleibt", () => {
    const w = welt(GEMISCHT);
    expect(planBaueLadestationen(w.plan, w.k, orte(w.gebaut, 7, 8), standard)).toEqual({ ok: false, fehler: "nichts" });
    expect(planBaueLadestationen(w.plan, w.k, [], standard)).toEqual({ ok: false, fehler: "nichts" });
    for (const o of [99, 1, 5, { x: 1, y: 1 }]) expect([pruefeLadestationen(w.plan, w.k, [3, o]), planBaueLadestationen(w.plan, w.k, [3, o], standard)]).toEqual([null, { ok: false, fehler: "unbekannt" }]);
    for (const kw of [min - 1, max + 1, NaN, Infinity]) expect(planBaueLadestationen(w.plan, w.k, [3], kw), String(kw)).toEqual({ ok: false, fehler: "leistung" });
    expect([w.plan.schritte, planLeer(w.plan, w.gebaut)]).toEqual([[], true]);
    // Derselbe Platz zweimal zählt einmal
    expect(planBaueLadestationen(w.plan, w.k, [3, 3], max)).toMatchObject({ ok: true, neu: [3], kostenEur: STATION });
  });

  it("geplanter Ausbau gekaufter Stationen: Sie kommen mit Id und Leistung kostenlos zurück, nur die übrigen werden gekauft", () => {
    const w = welt(GEMISCHT), [a, b, c] = orte(w.gebaut, 5), [d] = orte(w.gebaut, 6);
    expect(planBaueLadestationen(w.plan, w.k, [3, a, d], 60).ok).toBe(true);
    kaufe(w);
    const gekauft = structuredClone(w.gebaut.bauteile);
    for (const o of [3, a, d]) expect(planBaueLadestationAus(w.plan, w.k, o)).toEqual({ ok: true, geplant: false, erstattungEur: STATION / 2 });
    expect(kosten(w).summeEur).toBe(-1.5 * STATION);
    const e = planBaueLadestationen(w.plan, w.k, [3, 4, a, b, c, d], 400);
    expect(e).toMatchObject({ ok: true, neu: [4, b, c], vorhanden: 0, nichtErreichbar: 0, kostenEur: 3 * STATION });
    expect(e.ok && e.zurueck.length).toBe(3);
    expect(kosten(w)).toEqual({ neuEur: 3 * STATION, zukaufEur: 0, erstattungEur: 0, summeEur: 3 * STATION });
    expect(leistungen(w.plan.hof).sort((p, q) => p - q)).toEqual([60, 60, 60, 400, 400, 400]);
    planZurueck(w.plan);
    expect(kosten(w).summeEur).toBe(-1.5 * STATION);
    // Nur zurückgenommene: ein Schritt ohne Kosten, danach ist der Hof wieder der gekaufte
    expect(planBaueLadestationen(w.plan, w.k, [3, a, d], 400)).toMatchObject({ ok: true, neu: [], kostenEur: 0 });
    expect([w.plan.hof.bauteile, planLeer(w.plan, w.gebaut)]).toEqual([gekauft, true]);
  });

  it("eine gekaufte Station, deren Platz keine Zufahrt mehr hat, lässt sich auch gemeinsam behalten, eine neue daneben nicht bauen", () => {
    const w = welt([["tor", r(0, 40, 4, 7)], ["fahrweg", r(4, 40, 100, 7)], ["stellplatz", r(10, 25, 4, 15)], ["stellplatz", r(14, 25, 4, 15)], ["stellflaeche", r(30, 6, 30, 34)]]), [a, b] = orte(w.gebaut, 5);
    expect(planBaueLadestationen(w.plan, w.k, [3, a], standard).ok).toBe(true);
    kaufe(w);
    for (const o of [3, a]) planBaueLadestationAus(w.plan, w.k, o);
    expect(planReisseAb(w.plan, w.k, 2).ok).toBe(true);
    expect(planBaueLadestationen(w.plan, w.k, [3, 4, a, b], standard)).toMatchObject({ ok: true, neu: [], nichtErreichbar: 2, kostenEur: 0 });
    expect(leistungen(w.plan.hof)).toHaveLength(2);
  });

  it("eine Station ändert weder die passenden Busse noch die Platzzahl, und ein Bus bleibt stehen", () => {
    const platz: PlatzRef = { art: "stellplatz", id: 3 }, w = welt([...GEMISCHT, ["stellflaeche", r(70, 20, 30, 20), { ...MIT, platzLangM: 19.5, ohneWeg: "x" }]], platz);
    const bild = (h: Betriebshof) => {
      const a = analysiereHof(h, ctx), { ladepunkte: _, ...summe } = a.summe;
      return {
        summe, grenze: [MINI, SOLO, GELENK].map((m) => fuhrparkGrenze(h, a, m, cfg)), plaetze: [...a.flaechen.values()].map((fl) => [fl.erreichbar, fl.muster.plaetze]),
        frei: [MINI, SOLO, GELENK].map((m) => freiePlaetze(h, a, w.k.belegung, m, cfg).map((p) => p.platz)),
        kapazitaet: [...a.kapazitaet].map(([id, x]) => { const { ladeleistungKw: _kw, ...rest } = x as { ladeleistungKw?: number }; return [id, rest]; }),
      };
    };
    const vorher = bild(w.plan.hof);
    expect(vorher.frei.map((x) => x.length > 7)).toEqual([true, true, true]);
    expect(planBaueLadestationen(w.plan, w.k, alle(w.plan.hof).map((p) => p.ort), standard).ok).toBe(true);
    expect(leistungen(w.plan.hof).length).toBeGreaterThan(20);
    expect(bild(w.plan.hof)).toEqual(vorher);
    kaufe(w);
    expect(w.busse[0].platz).toEqual(platz);
  });
});
