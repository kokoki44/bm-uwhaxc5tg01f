import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, analysierePlaetze, fuhrparkGrenze, platzErreichbar, type AnalyseSpeicher, type HofAnalyse } from "../src/depot/analyse";
import { bauen, baueLadestation, HofLadeFehler, ladeHof, neuerHof, serialisiereHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import { ueberlappt, type Rechteck, type Seite } from "../src/depot/rechteck";
import { tiefenOhneWeg, type Reihen } from "../src/depot/stellflaeche";
import { berechneWege } from "../src/depot/wege";
import { aendereFlaeche, freiePlaetze, planeFlaechenAenderung, platzFrei, platzVon, schuetzeNachLaden, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import {
  geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planAendereFlaeche, planBaue, planBaueLadestation, planBaueLadestationAus, planKaufeZu, planReisseAb, planZurueck, pruefePlanKauf, serialisierePlan, type PlanKontext,
} from "../src/fleet/plan";

// A3d-28: Stellplatzfläche ohne Weg, eine Reihe oder zwei Rücken an Rücken, jeder Platz mit der Stirnseite am Rand der Fläche.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const MIT: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" };
/** Reihen von West nach Ost, die Busse stehen in Nord-Süd-Richtung. */
const X: FlaechenWahl = { ...MIT, ohneWeg: "x" }, Y: FlaechenWahl = { ...MIT, ohneWeg: "y" };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const an = (h: Betriebshof) => analysiereHof(h, ctx);
const reich = () => ({ kontostandEur: 1e9 });
const auf = (id: number, x: number, y: number): PlatzRef => ({ art: "flaeche", id, x, y });
type Teil = [BauteilTyp, Rechteck, FlaechenWahl?];
/** Grundstück von (-100, -100) bis (200, 200). Fahrweg nur mit `wege`, Tor am Westrand. */
const neu = () => neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
function hof(teile: Teil[]): Betriebshof {
  const h = neu();
  for (const [typ, x, wahl] of teile) {
    const e = bauen(h, reich(), typ, x, ctx, wahl ?? MIT);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
  }
  return h;
}
function welt(teile: Teil[], plaetze: PlatzRef[] = [], stationen: { x: number; y: number }[] = []) {
  const gebaut = hof(teile);
  for (const s of stationen) expect(baueLadestation(gebaut, reich(), s, cfg).ok).toBe(true);
  const busse = plaetze.map((platz, i) => ({ id: i + 1, platz }));
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, busse, k, plan: neuerPlan(gebaut) };
}
const teil = (h: Betriebshof, id: number) => h.bauteile.find((b) => b.id === id)!;
const codes = (h: Betriebshof, id: number) => { const a = an(h), von = (l: { code: string; bauteil?: number }[]) => l.filter((m) => m.bauteil === id).map((m) => m.code); return { fehler: von(a.fehler), warnungen: von(a.warnungen) }; };
/** Tor im Westen und Fahrweg bis x 12 (Ids 1 und 2), die Flächen beginnen bei Id 3. */
const WEG: Teil[] = [["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 8, 120)]];
/** Nummern der erreichbaren Plätze. */
const erreichbare = (h: Betriebshof, id: number) => { const fl = an(h).flaechen.get(id)!; return fl.muster.plaetze.filter((pl) => platzErreichbar(fl, pl)).map((pl) => pl.nr); };

describe("Fläche ohne Weg: Muster und Tiefe", () => {
  it("passende Tiefen: eine oder zwei Platzlängen, auf ganze Meter aufgerundet", () => {
    expect([15, 13.7, 12.2 + 1.5, 13.5, 14, 19.5].map(tiefenOhneWeg)).toEqual([[15, 30], [14, 28], [14, 28], [14, 27], [14, 28], [20, 39]]);
  });

  it("eine Reihe: 11 Plätze auf 40 × 15 m, beide Stirnseiten am Rand, keine Gasse; keine Gassenbreite gespeichert", () => {
    const h = hof([...WEG, ["stellflaeche", r(20, 0, 40, 15), X]]), fl = an(h).flaechen.get(3)!;
    expect(teil(h, 3)).toMatchObject({ ohneWeg: "x" });
    expect(teil(h, 3)).not.toHaveProperty("gasseM");
    expect([fl.reihen, fl.muster.gassen, fl.muster.plaetze.length]).toEqual(["x", [], 11]);
    expect(fl.muster.plaetze[1]).toMatchObject({ nr: 2, y: 0, b: 3.45, t: 15 });
    expect(fl.muster.ungenutzt).toHaveLength(1);
    expect(an(h).kapazitaet.get(3)).toEqual({ art: "stellflaeche", plaetze: 11, platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" });
  });

  it("zwei Reihen Rücken an Rücken, in beiden Richtungen; Plätze werden nur um die Rundung länger", () => {
    const zwei = an(hof([...WEG, ["stellflaeche", r(20, 0, 40, 28), { ...X, platzLangM: 13.7 }]])).flaechen.get(3)!.muster.plaetze;
    expect(zwei).toHaveLength(22);
    expect([zwei[0], zwei[11]]).toMatchObject([{ x: 20, y: 0, b: 3.45, t: 14, stirn: "n", nr: 1 }, { x: 20, y: 14, b: 3.45, t: 14, stirn: "s", nr: 12 }]);
    const eine = an(hof([...WEG, ["stellflaeche", r(20, 0, 14, 40), { ...Y, platzLangM: 13.7 }]])).flaechen.get(3)!;
    expect(eine.reihen).toBe("y");
    expect(eine.muster.plaetze[10]).toMatchObject({ x: 20, b: 14, t: 3.45, nr: 11 });
  });

  it("andere Tiefen lehnt der Bau ab, mit eigenem Grund und ohne Kosten", () => {
    for (const t of [15, 30]) expect(bauen(neu(), reich(), "stellflaeche", r(0, 0, 40, t), ctx, X).ok, `${t}`).toBe(true);
    for (const t of [14, 16, 20, 45]) {
      const h = neu(), kasse = reich();
      expect(bauen(h, kasse, "stellflaeche", r(0, 0, 40, t), ctx, X), `${t}`).toEqual({ ok: false, fehler: "tiefe" });
      expect(bauen(h, kasse, "stellflaeche", r(0, 0, t, 40), ctx, Y), `${t}`).toEqual({ ok: false, fehler: "tiefe" });
      expect([h, kasse]).toEqual([neu(), reich()]);
    }
    // Es zählt die Tiefe quer zu den Reihen, nicht die kurze Seite
    expect(bauen(neu(), reich(), "stellflaeche", r(0, 0, 14, 15), ctx, X).ok).toBe(true);
    expect(bauen(neu(), reich(), "stellflaeche", r(0, 0, 14, 15), ctx, Y)).toEqual({ ok: false, fehler: "tiefe" });
    const w = welt(WEG);
    expect(planBaue(w.plan, w.k, "stellflaeche", r(20, 0, 40, 20), X)).toEqual({ ok: false, fehler: "tiefe" });
    expect(w.plan.schritte).toEqual([]);
  });
});

describe("Fläche ohne Weg: Erreichbarkeit", () => {
  /** Fläche 40 × t bei (40, 40), Ring aus Fahrwegen um sie herum nur an den genannten Seiten, immer mit dem Tor verbunden. */
  const um = (t: number, seiten: Seite[], wahl = X) => {
    const b = 40, wege: Record<Seite, Rechteck> = { n: r(12, 36, 28 + b, 4), s: r(12, 40 + t, 28 + b, 4), w: r(36, 40, 4, t), o: r(40 + b, 40, 4, t) };
    const teile = wahl === X ? r(40, 40, b, t) : r(40, 40, t, b);
    // Der Weg im Westen hängt über einen Zubringer am Tor, der im Osten über einen Umweg weit im Norden
    const zu: Partial<Record<Seite, Teil[]>> = { w: [["fahrweg", r(12, 40, 24, 4)]], o: [["fahrweg", r(12, 20, 68 + 4, 4)], ["fahrweg", r(80, 24, 4, 16)]] };
    return hof([...WEG, ["stellflaeche", teile, wahl], ...seiten.flatMap((s): Teil[] => [["fahrweg", wege[s]], ...(zu[s] ?? [])])]);
  };
  const reihe = (von: number, bis: number) => Array.from({ length: bis - von + 1 }, (_, i) => von + i);

  it("eine Reihe: Es genügt eine der beiden Stirnseiten, die Längsseiten zählen nicht", () => {
    for (const s of ["n", "s"] as const) expect(erreichbare(um(15, [s]), 3), s).toEqual(reihe(1, 11));
    for (const s of ["w", "o"] as const) expect(erreichbare(um(15, [s]), 3), s).toEqual([]);
  });

  it("zwei Reihen: jede nur von ihrer äußeren Seite", () => {
    expect(erreichbare(um(30, ["n"]), 3)).toEqual(reihe(1, 11));
    expect(erreichbare(um(30, ["s"]), 3)).toEqual(reihe(12, 22));
    expect(erreichbare(um(30, ["n", "s"]), 3)).toEqual(reihe(1, 22));
    for (const s of ["w", "o"] as const) expect(erreichbare(um(30, [s]), 3), s).toEqual([]);
  });

  it("Reihen von Nord nach Süd: Weg im Westen oder Osten", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 30, 40), Y], ["stellflaeche", r(12, 50, 15, 40), Y]]);
    expect(erreichbare(h, 3)).toEqual(reihe(1, 11));
    expect(erreichbare(h, 4)).toEqual(reihe(1, 11));
    expect(bauen(h, reich(), "fahrweg", r(12, 45, 34, 4), ctx).ok && bauen(h, reich(), "fahrweg", r(42, 0, 4, 45), ctx).ok).toBe(true);
    expect(erreichbare(h, 3)).toEqual(reihe(1, 22));
  });

  it("Weg nur an einem Teil der Reihe: Es zählen die Plätze, deren ganze Stirnseite daran liegt; zwei Fahrwege zusammen auch", () => {
    // Plätze zu 3,45 m ab x 40: Bis x 60 sind 5 ganz am Weg (57,25), der sechste nur zum Teil
    const mit = (...wege: Rechteck[]) => hof([...WEG, ["stellflaeche", r(40, 40, 40, 15), X], ...wege.map((x): Teil => ["fahrweg", x])]);
    const h = mit(r(12, 36, 48, 4));
    expect(erreichbare(h, 3)).toEqual(reihe(1, 5));
    expect(an(h).summe).toMatchObject({ flaechenplaetze: 5, abstellplaetze: 5 });
    expect(fuhrparkGrenze(h, an(h), SOLO, cfg)).toBe(5);
    expect(freiePlaetze(h, an(h), [], SOLO, cfg).map((p) => p.nr)).toEqual(reihe(1, 5));
    expect(codes(h, 3)).toEqual({ fehler: [], warnungen: ["plaetzeOhneZufahrt"] });
    expect(erreichbare(mit(r(12, 36, 48, 4), r(60, 34, 20, 6)), 3)).toEqual(reihe(1, 11));
    // Der Fahrweg selbst muss am Tor hängen
    expect(erreichbare(mit(r(40, 36, 40, 4)), 3)).toEqual([]);
  });

  it("der Weg führt vom Tor bis vor die Stirnseite am Fahrweg und in die Mitte des Platzes, auch mit Weg an beiden Seiten", () => {
    for (const [seiten, t] of [[["n"], 15], [["s"], 15], [["n", "s"], 15], [["n", "s"], 30]] as const) {
      const h = um(t, [...seiten]), a = an(h), w = berechneWege(h, a, cfg).flaechenPlaetze;
      expect(w.size).toBe(a.flaechen.get(3)!.erreichbar);
      for (const pl of a.flaechen.get(3)!.muster.plaetze) {
        const { punkte, laengeM } = w.get(`3:${pl.nr}`)!, ende = punkte[punkte.length - 1], vor = punkte[punkte.length - 2];
        expect(punkte[0][0]).toBe(0);
        expect(ende).toEqual([pl.x + pl.b / 2, pl.y + pl.t / 2]);
        expect(vor[0] > pl.x - 1e-9 && vor[0] < pl.x + pl.b + 1e-9).toBe(true);
        const nord = Math.abs(vor[1] - (pl.y - 0.5)) < 1e-9, sued = Math.abs(vor[1] - (pl.y + pl.t + 0.5)) < 1e-9;
        expect(nord ? (seiten as readonly Seite[]).includes("n") : sued && (seiten as readonly Seite[]).includes("s")).toBe(true);
        expect(laengeM).toBeGreaterThan(40);
      }
    }
    expect(berechneWege(um(15, ["w"]), an(um(15, ["w"])), cfg).flaechenPlaetze.size).toBe(0);
  });
});

describe("Fläche ohne Weg: Planen und Kaufen", () => {
  it("ohne Fahrweg gekauft: Warnung statt Fehler, kein Platz, keine Station; mit dem späteren Weg zählen sie", () => {
    const w = welt([...WEG]);
    expect(planBaue(w.plan, w.k, "stellflaeche", r(40, 40, 40, 15), X, an(w.plan.hof)).ok).toBe(true);
    const a = an(w.plan.hof);
    expect(codes(w.plan.hof, 3)).toEqual({ fehler: [], warnungen: ["flaecheOhneZufahrt"] });
    expect([a.gueltig, a.summe.flaechenplaetze]).toEqual([true, 0]);
    expect(planBaueLadestation(w.plan, w.k, { x: 40, y: 40 })).toEqual({ ok: false, fehler: "nichtErreichbar" });
    expect(freiePlaetze(w.plan.hof, a, [], SOLO, cfg)).toEqual([]);
    expect(kaufePlan(w.plan, reich(), w.busse, w.k).ok).toBe(true);
    expect(platzFrei(w.gebaut, an(w.gebaut), [], SOLO, auf(3, 40, 40), cfg)).toBe(false);
    expect(planBaue(w.plan, w.k, "fahrweg", r(12, 55, 68, 4)).ok).toBe(true);
    expect([an(w.plan.hof).summe.flaechenplaetze, codes(w.plan.hof, 3)]).toEqual([11, { fehler: [], warnungen: [] }]);
    expect(planBaueLadestation(w.plan, w.k, { x: 40, y: 40 }).ok).toBe(true);
    expect(kaufePlan(w.plan, reich(), w.busse, w.k).ok).toBe(true);
    expect([an(w.gebaut).summe.flaechenplaetze, an(w.gebaut).summe.ladepunkte]).toEqual([11, 1]);
  });

  it("eine ausgebaute Station kommt zurück, auch wenn der Platz gerade nicht erreichbar ist", () => {
    const w = welt([...WEG, ["fahrweg", r(12, 55, 68, 4)], ["stellflaeche", r(40, 40, 40, 15), X]], [], [{ x: 40, y: 40 }]);
    expect(planReisseAb(w.plan, w.k, 3).ok).toBe(true);
    expect(planBaueLadestationAus(w.plan, w.k, { x: 40, y: 40 }).ok).toBe(true);
    expect(planBaueLadestation(w.plan, w.k, { x: 40, y: 40 })).toEqual({ ok: true, kostenEur: 0 });
  });

  it("verschmilzt nie, auch nicht untereinander, und zeigt keinen Hinweis dazu; Teile unter dem Mindestmaß gibt es nicht", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 40, 15), X], ["stellflaeche", r(12, 15, 40, 15), X], ["stellflaeche", r(12, 30, 40, 34), MIT], ["stellflaeche", r(12, 64, 40, 15), { ...X, aufstellung: "laengs" }]]);
    const a = an(h);
    expect(a.verbuende.map((v) => v.teile)).toEqual([1, 2, 3, 4, 5, 6].map((id) => [id]));
    expect([a.nichtVerschmolzen, a.nichtVerschmolzenGrund.size]).toEqual([[], 0]);
    const w = welt([...WEG, ["stellflaeche", r(12, 0, 40, 15), X]]);
    for (const wahl of [X, MIT]) expect(planBaue(w.plan, w.k, "stellflaeche", r(52, 0, 2, 15), wahl)).toEqual({ ok: false, fehler: "zuKlein" });
    for (const wahl of [X, MIT]) expect(bauen(w.gebaut, reich(), "stellflaeche", r(52, 0, 2, 15), ctx, wahl)).toEqual({ ok: false, fehler: "zuKlein" });
  });

  it("der Zwischenspeicher der Analyse unterscheidet Flächen mit und ohne Weg", () => {
    const mit = hof([...WEG, ["stellflaeche", r(12, 0, 40, 30), MIT], ["stellflaeche", r(12, 30, 40, 30), MIT]]), speicher: AnalyseSpeicher = new Map();
    const mitFeld = (ids: number[], ohneWeg: Reihen) => ({ ...mit, bauteile: mit.bauteile.map((b) => (ids.includes(b.id) ? { ...b, ohneWeg } : b)) });
    for (const h of [mit, mitFeld([4], "x"), mitFeld([3, 4], "x"), mit]) expect(analysierePlaetze(h, ctx, speicher)).toEqual(analysierePlaetze(h, ctx));
  });
});

describe("Fläche ohne Weg: Platzgröße und Aufstellung ändern", () => {
  it("gesperrt, wenn die Tiefe nicht mehr passt, mit den passenden Werten; sonst geändert, ohne Gassenbreite", () => {
    const w = welt([...WEG, ["fahrweg", r(12, 15, 40, 4)], ["stellflaeche", r(12, 0, 40, 15), X]]), stand = structuredClone(w.plan);
    const kurz: FlaechenWahl = { ...MIT, platzLangM: 13.7 };
    expect(planAendereFlaeche(w.plan, w.k, 4, kurz)).toEqual({ ok: false, fehler: "tiefe", tiefen: [14, 28] });
    expect(planeFlaechenAenderung(w.plan.hof, 4, kurz, ctx)).toMatchObject({ gesperrt: true, tiefen: [14, 28] });
    expect(aendereFlaeche(w.plan.hof, 4, kurz, [], ctx)).toBe(false);
    // Die andere Aufstellung dreht die Reihen: Die Tiefe wäre dann 40 m
    expect(planAendereFlaeche(w.plan, w.k, 4, { ...MIT, aufstellung: "laengs" })).toEqual({ ok: false, fehler: "tiefe", tiefen: [15, 30] });
    expect(w.plan).toEqual(stand);
    expect(planAendereFlaeche(w.plan, w.k, 4, { ...MIT, platzLangM: 14.2 }).ok).toBe(true);
    expect(planAendereFlaeche(w.plan, w.k, 4, { ...MIT, platzKurzM: 4 }).ok).toBe(true);
    expect(teil(w.plan.hof, 4)).toMatchObject({ ohneWeg: "x", platzKurzM: 4, platzLangM: 15 });
    expect(teil(w.plan.hof, 4)).not.toHaveProperty("gasseM");
    expect(an(w.plan.hof).flaechen.get(4)!.erreichbar).toBe(10);
  });

  it("die andere Aufstellung dreht die Reihen, wo die Tiefe passt; eine Fläche mit Weg bleibt eine mit Weg", () => {
    const w = welt([...WEG, ["fahrweg", r(12, 30, 30, 4)], ["stellflaeche", r(12, 0, 30, 30), X], ["stellflaeche", r(12, 64, 40, 34), MIT]]);
    expect(erreichbare(w.plan.hof, 4)).toHaveLength(8);
    expect(planAendereFlaeche(w.plan, w.k, 4, { ...MIT, aufstellung: "laengs" }).ok).toBe(true);
    expect([teil(w.plan.hof, 4).ohneWeg, erreichbare(w.plan.hof, 4)]).toEqual(["y", [1, 2, 3, 4, 5, 6, 7, 8]]);
    expect(planAendereFlaeche(w.plan, w.k, 4, MIT).ok).toBe(true);
    expect(teil(w.plan.hof, 4).ohneWeg).toBe("x");
    expect(planAendereFlaeche(w.plan, w.k, 5, X).ok).toBe(true);
    expect(teil(w.plan.hof, 5)).not.toHaveProperty("ohneWeg");
    expect(teil(w.plan.hof, 5).gasseM).toBe(4);
  });

  it("ein Bus oder eine Station sperrt die Änderung, wenn der Platz wegfiele", () => {
    const teile: Teil[] = [...WEG, ["fahrweg", r(12, 15, 40, 4)], ["stellflaeche", r(12, 0, 40, 15), X]], x = 12 + 3.45;
    for (const [w, fehler] of [[welt(teile, [auf(4, x, 0)]), "belegterPlatz"], [welt(teile, [], [{ x, y: 0 }]), "ladestation"]] as const) expect(planAendereFlaeche(w.plan, w.k, 4, { ...MIT, platzKurzM: 4 })).toEqual({ ok: false, fehler });
  });
});

describe("Fläche ohne Weg: Busse", () => {
  const SUEDWEG: Teil = ["fahrweg", r(12, 15, 40, 4)], FL: Teil = ["stellflaeche", r(12, 0, 40, 15), X];

  it("Abriss des einzigen Wegs mit Bus gesperrt; ohne Bus oder mit einem zweiten Weg nicht", () => {
    const w = welt([...WEG, SUEDWEG, FL], [auf(4, 12, 0)]);
    expect(planReisseAb(w.plan, w.k, 3)).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect(planReisseAb(w.plan, w.k, 4)).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect(planReisseAb(welt([...WEG, SUEDWEG, FL]).plan, welt([...WEG, SUEDWEG, FL]).k, 3).ok).toBe(true);
    const zwei = welt([...WEG, SUEDWEG, ["stellflaeche", r(12, 0, 40, 30 - 15), X], ["fahrweg", r(52, 0, 4, 19)]], [auf(4, 12, 0)]);
    expect(planReisseAb(zwei.plan, zwei.k, 5).ok).toBe(true);
    const beide = welt([...WEG, ["fahrweg", r(12, 25, 40, 4)], ["stellflaeche", r(12, 10, 40, 15), X], ["fahrweg", r(12, 6, 40, 4)]], [auf(4, 12, 10)]);
    expect(planReisseAb(beide.plan, beide.k, 3).ok).toBe(true);
    expect(pruefePlanKauf(beide.plan, reich(), beide.k)).toMatchObject({ busse: [], fehler: null });
  });

  it("Zukauf an der Torseite: Der Bus wartet auf seinem Platz, gekauft wird erst mit neuem Tor (A3d-13)", () => {
    const w = welt([...WEG, SUEDWEG, FL], [auf(4, 12, 0)]), platz = platzVon(an(w.gebaut), w.busse[0].platz);
    expect(planKaufeZu(w.plan, w.k, "w", 10).ok).toBe(true);
    expect(pruefePlanKauf(w.plan, reich(), w.k)).toMatchObject({ busse: [1], fehler: "busPlatz" });
    expect(codes(w.plan.hof, 4).fehler).toEqual([]);
    expect(planReisseAb(w.plan, w.k, 1).ok).toBe(true);
    expect(planBaue(w.plan, w.k, "fahrweg", r(-6, 60, 10, 7)).ok && planBaue(w.plan, w.k, "tor", r(-10, 60, 4, 7)).ok).toBe(true);
    expect(kaufePlan(w.plan, reich(), w.busse, w.k).ok).toBe(true);
    expect(platzVon(an(w.gebaut), w.busse[0].platz)).toEqual(platz);
  });

  it("Speichern und Laden: gleicher Hof, gleicher Plan samt Verlauf, der Bus bleibt", () => {
    const w = welt([...WEG, SUEDWEG, FL], [auf(4, 12, 0)], [{ x: 12, y: 0 }]);
    expect(planBaue(w.plan, w.k, "stellflaeche", r(60, 60, 30, 40), Y).ok).toBe(true);
    expect(planReisseAb(w.plan, w.k, 6).ok).toBe(true);
    const h = ladeHof(serialisiereHof(w.gebaut)), plan = ladePlan(serialisierePlan(w.plan), h);
    expect([h, plan]).toEqual([w.gebaut, w.plan]);
    expect([schuetzeNachLaden(h, w.k.belegung, ctx), h]).toEqual([[], w.gebaut]);
    expect(planZurueck(plan)).toBe(true);
    expect(teil(plan.hof, 6)).toMatchObject({ ohneWeg: "y", b: 30, t: 40 });
  });

  it("Laden: Ein ungültiges Feld oder eine unpassende Tiefe wird abgelehnt statt Plätze zu verschieben, im Plan fällt nur der Plan weg", () => {
    const roh = () => JSON.parse(serialisiereHof(hof([...WEG, SUEDWEG, FL])));
    const setze = (feld: Record<string, unknown>, id = 4) => { const h = roh(); Object.assign(h.bauteile[id - 1], feld); return h; };
    for (const feld of [{ ohneWeg: true }, { ohneWeg: null }, { ohneWeg: "z" }, { ohneWeg: "y" }, { t: 14 }, { platzLangM: 13.7 }]) expect(() => ladeHof(setze(feld)), JSON.stringify(feld)).toThrow(HofLadeFehler);
    // An anderen Bauteilen und als Gassenbreite an einer Fläche ohne Weg hat es keine Bedeutung
    expect(ladeHof(setze({ ohneWeg: "x" }, 3))).toEqual(ladeHof(roh()));
    expect(ladeHof(setze({ gasseM: 4 }))).toEqual(ladeHof(roh()));
    const w = welt([...WEG, SUEDWEG, FL]);
    planBaue(w.plan, w.k, "stellflaeche", r(60, 60, 40, 15), X);
    const o = JSON.parse(serialisierePlan(w.plan));
    o.hof.bauteile[4].ohneWeg = "links";
    expect(() => ladePlan(JSON.stringify(o), w.gebaut)).toThrow();
  });

  it("Zufallsprobe: Flächen mit und ohne Weg, kein Schritt nimmt einem Bus Platz oder Zufahrt", () => {
    let s = 20261229;
    const z = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), (s >>> 8) % n);
    const zahl = { bau: 0, abriss: 0, gesperrt: 0, aendern: 0, tiefe: 0, zukauf: 0, kauf: 0, laden: 0, busse: 0, stationen: 0 };
    for (let lauf = 0; lauf < 60; lauf++) {
      const w = welt(WEG);
      let bus = 1;
      const lage = (h: Betriebshof, a: HofAnalyse, belegt: Belegung[]) =>
        new Map(belegt.map((b) => [b.busId, { ohneWeg: !!h.bauteile.find((x) => x.id === b.platz.id)?.ohneWeg, frei: platzFrei(h, a, belegt, SOLO, b.platz, cfg, b.busId), platz: platzVon(a, b.platz) }]));
      // Der Stand nach einem Schritt ist der Stand vor dem nächsten: nur einmal rechnen, und nur neu, wenn sich Hof, Umzüge oder Busse geändert haben
      let gemerkt: { inhalt: string; a: HofAnalyse; belegt: Belegung[]; lage: ReturnType<typeof lage> } | null = null;
      const stand = () => {
        const inhalt = JSON.stringify([w.plan.hof, w.plan.umzuege, w.gebaut, w.busse]);
        if (gemerkt?.inhalt === inhalt) return gemerkt;
        const a = an(w.plan.hof), belegt = geplanteBelegung(w.plan, w.k);
        return (gemerkt = { inhalt, a, belegt, lage: lage(w.plan.hof, a, belegt) });
      };
      for (let i = 0; i < 30; i++) {
        const { a: aVorher, belegt: belegtVorher, lage: vorher } = stand(), h = w.plan.hof, was = z(20);
        const flaechen = h.bauteile.filter((b) => b.typ === "stellflaeche");
        let zukauf = false, abriss = false;
        if (was < 6) {
          const laengs = z(2) === 1, t = [15, 30][z(2)], b = 10 + z(40), wahl = z(4) ? (laengs ? Y : X) : MIT, x = 12 + z(3) * 15, y = z(8) * 15;
          if (planBaue(w.plan, w.k, "stellflaeche", laengs && wahl !== MIT ? r(x, y, t, b) : r(x, y, b, wahl === MIT ? 19 + z(20) : t), wahl).ok) zahl.bau++;
        } else if (was < 9) {
          if (planBaue(w.plan, w.k, "fahrweg", z(2) ? r(12, z(8) * 15 + 15, 20 + z(60), 4) : r(12 + 15 * z(4), z(60), 4, 20 + z(40))).ok) zahl.bau++;
        } else if (was < 13 && h.bauteile.length) {
          const e = planReisseAb(w.plan, w.k, h.bauteile[z(h.bauteile.length)].id);
          if (e.ok) (abriss = true), zahl.abriss++;
          else if (e.fehler === "belegterPlatz") zahl.gesperrt++;
        } else if (was < 14 && flaechen.length) {
          const e = planAendereFlaeche(w.plan, w.k, flaechen[z(flaechen.length)].id, { ...MIT, platzKurzM: z(2) ? 3.45 : 3.75, platzLangM: z(3) ? 15 : 13.7, aufstellung: z(3) ? "senkrecht" : "laengs" });
          if (e.ok) zahl.aendern++;
          else if (e.fehler === "tiefe") zahl.tiefe++;
        } else if (was < 15) {
          zukauf = true;
          if (planKaufeZu(w.plan, w.k, (["n", "o", "s"] as Seite[])[z(3)], 5).ok) zahl.zukauf++;
        } else if (was < 16) {
          const alle = freiePlaetze(h, aVorher, belegtVorher, SOLO, cfg);
          const p = alle.length ? alle[z(alle.length)].platz : null;
          if (p?.art === "flaeche" && planBaueLadestation(w.plan, w.k, p).ok) zahl.stationen++;
        } else if (was < 17) {
          w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
          expect(schuetzeNachLaden(w.plan.hof, geplanteBelegung(w.plan, w.k), ctx)).toEqual([]);
          zahl.laden++;
        } else {
          if (kaufePlan(w.plan, reich(), w.busse, w.k).ok) zahl.kauf++;
          const frei = freiePlaetze(w.gebaut, an(w.gebaut), w.k.belegung, SOLO, cfg).filter((x) => x.platz.art === "flaeche" && !!teil(w.gebaut, x.platz.id).ohneWeg === z(4) > 0);
          if (frei.length && w.busse.length < 8 && planBaue(neuerPlan(w.gebaut), w.k, "buero", r(190, 110, 4, 4)).ok) w.busse.push({ id: bus++, platz: frei[z(frei.length)].platz }), zahl.busse++;
          // Ein neuer Bus kann auf einem Platz stehen, den der offene Plan schon anders vorsieht: Das prüft der Kauf
          w.plan = neuerPlan(w.gebaut);
          continue;
        }
        const { a, lage: nachher } = stand();
        for (const [id, v] of vorher) {
          const n = nachher.get(id)!, was2 = JSON.stringify({ lauf, i, was, id, v, n });
          if (v.frei && !zukauf) expect(n.frei, was2).toBe(true);
          if (v.ohneWeg || !abriss) expect(n.platz && [n.platz.x, n.platz.y], was2).toEqual(v.platz && [v.platz.x, v.platz.y]);
          if (v.ohneWeg) expect(n.platz, was2).toEqual(v.platz);
        }
        // Keine zwei Plätze überlappen, keine Fläche ohne Weg hat Merkmale oder ist Teil eines Verbunds
        const alle = [...a.flaechen.values()].flatMap((f) => f.muster.plaetze);
        if (i % 10 === 0) expect(alle.some((p, j) => alle.some((q, m) => m > j && ueberlappt(p, q)))).toBe(false);
        for (const b of w.plan.hof.bauteile) if (b.ohneWeg) expect([a.verbundVon.get(b.id)!.teile, b.eigenstaendig, b.reihenFest, b.gasseM, a.nichtVerschmolzenGrund.has(b.id)]).toEqual([[b.id], undefined, undefined, undefined, false]);
      }
    }
    expect(Object.entries(zahl).filter(([, v]) => v < 5), JSON.stringify(zahl)).toEqual([]);
  }, 120_000);
});
