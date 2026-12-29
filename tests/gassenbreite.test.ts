import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { ladeKatalog, type Bus } from "../src/catalog/katalog";
import { config } from "../src/config";
import { analysiereHof, analysierePlaetze, type AnalyseSpeicher } from "../src/depot/analyse";
import { bauen, baueLadestation, busMasseAusKatalog, ladeHof, neuerHof, serialisiereHof, standardFlaeche, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { berechneWege } from "../src/depot/wege";
import { belegung } from "../src/fleet/fuhrpark";
import { alleBusseHabenPlatz, planeFlaechenAenderung, platzVon, schuetzeNachLaden, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import { geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planAendereFlaeche, planBaue, planKosten, planZurueck, serialisierePlan, verwerfePlan, type HofPlan, type PlanKontext } from "../src/fleet/plan";
import { ladeSpielstand, spielstandDaten } from "../src/game/spielstand";
import type { SaveRecord } from "../src/storage/types";

// A3d-27: Jede Stellplatzfläche speichert ihre Gassenbreite. Neue haben 4 m, Flächen ohne das Feld 3,5 m.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht" };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const an = (h: Betriebshof) => analysiereHof(h, ctx);
const reich = () => ({ kontostandEur: 1e9 });
const auf = (id: number, x: number, y: number): PlatzRef => ({ art: "flaeche", id, x, y });
type Teil = [BauteilTyp, Rechteck, (FlaechenWahl & { alt?: true })?];
/** Fläche aus einem Spielstand ohne das Feld. */
const ALT = { ...PLATZ, alt: true as const };

function hof(teile: Teil[]): Betriebshof {
  const h = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
  for (const [typ, x, wahl] of teile) {
    const { alt, ...w }: FlaechenWahl & { alt?: true } = wahl ?? PLATZ, e = bauen(h, reich(), typ, x, ctx, w);
    if (!e.ok) throw new Error(`${typ}: ${e.fehler}`);
    if (alt) delete e.bauteil.gasseM;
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
/** Tor und Fahrweg im Westen bis x 12, die Flächen beginnen bei Id 3. */
const WEG: Teil[] = [["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 8, 120)]];

describe("Fahrgasse neuer Flächen: 4 m", () => {
  it("die Breite wird gespeichert, mit und ohne Einstellungen", () => {
    const h = hof(WEG);
    for (const [y, wahl] of [[0, undefined], [40, PLATZ]] as const) {
      const e = bauen(h, reich(), "stellflaeche", r(12, y, 40, 34), ctx, wahl);
      expect(e.ok && e.bauteil.gasseM).toBe(4);
      expect(e.ok && an(h).flaechen.get(e.bauteil.id)!.muster.gassen.map((g) => g.t)).toEqual([4]);
    }
    expect(ladeHof(serialisiereHof(h))).toEqual(h);
  });

  it("Standardplatz: eine Reihe braucht 19 m Tiefe, eine Doppelreihe 34 m", () => {
    for (const [t, plaetze] of [[18, 0], [19, 11], [33, 11], [34, 22]] as const)
      expect(an(hof([...WEG, ["stellflaeche", r(12, 0, 40, t), standardFlaeche(cfg)]])).kapazitaet.get(3)).toMatchObject({ plaetze });
  });

  it("für den Anschluss am Gassenende genügen 3,5 m gemeinsame Kante, auch aus zwei Fahrwegen, der Weg führt zum Platz", () => {
    // Gasse y 13,5 bis 17,5
    const mit = (...wege: Rechteck[]) => {
      const h = hof([["tor", r(0, 0, 4, 7)], ["fahrweg", r(4, 0, 4, 40)], ...wege.map((x): Teil => ["fahrweg", x]), ["stellflaeche", r(12, 0, 40, 18)]]), a = an(h), id = 3 + wege.length;
      expect(berechneWege(h, a, cfg).flaechenPlaetze.size).toBe(a.flaechen.get(id)!.erreichbar);
      return a.flaechen.get(id)!.erreichbar;
    };
    expect(mit(r(8, 13, 4, 5))).toBe(11);
    expect(mit(r(8, 10, 4, 7))).toBe(11); // 13,5 bis 17
    expect(mit(r(8, 10, 4, 6))).toBe(0); // 13,5 bis 16
    expect(mit(r(8, 14, 4, 6))).toBe(11); // 14 bis 17,5
    expect(mit(r(8, 15, 4, 6))).toBe(0); // 15 bis 17,5
    expect(mit(r(8, 8, 4, 7), r(8, 15, 4, 6))).toBe(11);
  });
});

describe("Laden", () => {
  const gespeichert = (gasseM?: unknown) => {
    const h = JSON.parse(serialisiereHof(hof([...WEG, ["stellflaeche", r(12, 0, 40, 31), ALT]])));
    if (gasseM !== undefined) h.bauteile[2].gasseM = gasseM;
    return h;
  };

  it("ohne das Feld gelten 3,5 m, es kommt nicht hinzu", () => {
    const h = ladeHof(gespeichert());
    expect(teil(h, 3)).not.toHaveProperty("gasseM");
    expect(an(h).flaechen.get(3)!.muster).toMatchObject({ gassen: [{ y: 13.5, t: 3.5 }] });
    expect(JSON.parse(serialisiereHof(h))).toEqual(gespeichert());
  });

  it("ein ungültiger Wert verhindert das Laden nicht und gilt wie ein fehlender", () => {
    for (const x of ["4", null, 0, -4, 1, true, {}, [4]]) {
      const h = ladeHof(gespeichert(x));
      expect(teil(h, 3)).not.toHaveProperty("gasseM");
      expect(an(h).flaechen.get(3)!.erreichbar).toBe(22);
    }
    expect(teil(ladeHof(gespeichert(4)), 3).gasseM).toBe(4);
    const anders = gespeichert();
    anders.bauteile[1].gasseM = 4;
    expect(teil(ladeHof(anders), 2)).not.toHaveProperty("gasseM");
  });

  it("auch im Verlauf eines offenen Plans", () => {
    const w = welt([...WEG, ["stellflaeche", r(12, 0, 40, 31), ALT]]);
    expect(planAendereFlaeche(w.plan, w.k, 3, { ...PLATZ, platzKurzM: 4 }).ok).toBe(true);
    const o = JSON.parse(serialisierePlan(w.plan));
    o.schritte[0].alt[0][1].gasseM = "breit";
    const plan = ladePlan(JSON.stringify(o), w.gebaut);
    expect(planZurueck(plan)).toBe(true);
    expect(plan.hof.bauteile).toEqual(w.gebaut.bauteile);
  });
});

describe("Verschiedene Gassenbreiten", () => {
  it("verschmelzen nicht, beide Flächen nennen den Grund; gleiche verschmelzen", () => {
    const zwei = (a: Teil[2], b: Teil[2]) => an(hof([...WEG, ["stellflaeche", r(12, 0, 40, 34), a], ["stellflaeche", r(12, 34, 40, 34), b]]));
    for (const [a, b] of [[ALT, PLATZ], [PLATZ, ALT]] as const) {
      const n = zwei(a, b);
      expect(n.verbuende.filter((v) => v.typ === "stellflaeche")).toHaveLength(2);
      expect([...n.nichtVerschmolzenGrund]).toEqual([[3, "gasse"], [4, "gasse"]]);
    }
    for (const x of [ALT, PLATZ]) expect(zwei(x, x).verbundVon.get(3)!.teile).toEqual([3, 4]);
    expect(zwei(ALT, { ...PLATZ, gasseM: 3.5 }).verbundVon.get(3)!.teile).toEqual([3, 4]);
    // Ist auch die Platzgröße verschieden, zählt dieser Grund
    expect(zwei(ALT, { ...PLATZ, platzKurzM: 4 }).nichtVerschmolzenGrund.get(3)).toBe("einstellungen");
  });

  it("ein Teil unter dem Mindestmaß an einer alten Fläche: nicht gebaut, mit eigenem Grund; nach dem Umstellen geht es", () => {
    const w = welt([...WEG, ["stellflaeche", r(12, 0, 40, 34), ALT]]), stand = structuredClone(w.plan), streifen = r(52, 0, 2, 34);
    expect(planBaue(w.plan, w.k, "stellflaeche", streifen, PLATZ)).toEqual({ ok: false, fehler: "zuKleinGasse" });
    expect(w.plan).toEqual(stand);
    // Andere Platzgröße oder kein Nachbar: der bisherige Grund
    expect(planBaue(w.plan, w.k, "stellflaeche", streifen, { ...PLATZ, platzKurzM: 4 })).toEqual({ ok: false, fehler: "zuKlein" });
    expect(planBaue(w.plan, w.k, "stellflaeche", r(80, 0, 2, 34), PLATZ)).toEqual({ ok: false, fehler: "zuKlein" });
    expect(planAendereFlaeche(w.plan, w.k, 3, PLATZ).ok).toBe(true);
    expect(planBaue(w.plan, w.k, "stellflaeche", streifen, PLATZ).ok).toBe(true);
    expect(an(w.plan.hof).verbundVon.get(3)!.teile).toHaveLength(2);
  });

  it("der Zwischenspeicher der Analyse unterscheidet sie", () => {
    const alt = hof([...WEG, ["stellflaeche", r(12, 0, 40, 31), ALT], ["stellflaeche", r(12, 31, 40, 31), ALT]]), speicher: AnalyseSpeicher = new Map();
    const neu = { ...alt, bauteile: alt.bauteile.map((b) => (b.typ === "stellflaeche" ? { ...b, gasseM: 4 } : b)) };
    const halb = { ...alt, bauteile: alt.bauteile.map((b) => (b.id === 4 ? { ...b, gasseM: 4 } : b)) };
    for (const h of [alt, neu, halb, alt]) expect(analysierePlaetze(h, ctx, speicher)).toEqual(analysierePlaetze(h, ctx));
  });
});

describe("Alte Fläche umstellen", () => {
  // 40 × 35: Mit 3,5 und mit 4 m passt eine Doppelreihe; die zweite Reihe rückt von y 17 auf 17,5
  const TEILE: Teil[] = [...WEG, ["stellflaeche", r(12, 0, 40, 35), ALT]], ERSTE = auf(3, 12, 0), ZWEITE = auf(3, 12, 17);

  it("auch bei gleicher Platzgröße, kostenlos, mit Kauf und Zurücknehmen", () => {
    const w = welt(TEILE);
    expect(an(w.gebaut).flaechen.get(3)!.muster.gassen[0].t).toBe(3.5);
    expect(planAendereFlaeche(w.plan, w.k, 3, PLATZ).ok).toBe(true);
    expect(an(w.plan.hof).flaechen.get(3)!.muster.gassen[0].t).toBe(4);
    expect(planKosten(w.plan, w.gebaut, cfg).summeEur).toBe(0);
    expect(planZurueck(w.plan)).toBe(true);
    expect(w.plan.hof.bauteile).toEqual(w.gebaut.bauteile);
    expect(planAendereFlaeche(w.plan, w.k, 3, PLATZ).ok).toBe(true);
    expect(kaufePlan(w.plan, reich(), w.busse, w.k).ok).toBe(true);
    expect(teil(w.gebaut, 3).gasseM).toBe(4);
    // Noch einmal ändert nichts mehr
    expect(planAendereFlaeche(w.plan, w.k, 3, PLATZ).ok).toBe(true);
    expect(w.plan.schritte).toEqual([]);
  });

  it("gesperrt, wenn ein Bus oder eine Ladestation den Platz verlöre, sonst bleibt jeder stehen", () => {
    for (const [plaetze, stationen, fehler] of [[[ZWEITE], [], "belegterPlatz"], [[], [{ x: 12, y: 17 }], "ladestation"]] as const) {
      const w = welt(TEILE, [...plaetze], [...stationen]), stand = structuredClone(w.plan);
      expect(planAendereFlaeche(w.plan, w.k, 3, PLATZ)).toEqual({ ok: false, fehler });
      expect(w.plan).toEqual(stand);
    }
    const w = welt(TEILE, [ERSTE], [{ x: 12, y: 0 }]);
    expect(planAendereFlaeche(w.plan, w.k, 3, PLATZ).ok).toBe(true);
    expect(platzVon(an(w.plan.hof), geplanteBelegung(w.plan, w.k)[0].platz)).toMatchObject({ x: 12, y: 0, t: 13.5 });
  });

  it("fällt eine Reihe weg, wird vorher gefragt; bliebe kein Platz, ist es gesperrt", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 40, 31), { ...ALT, platzLangM: 13.7 }], ["stellflaeche", r(12, 40, 40, 17), ALT]]);
    expect(planeFlaechenAenderung(h, 3, { ...PLATZ, platzLangM: 13.7 }, ctx)).toMatchObject({ vorher: { alle: 22 }, nachher: { alle: 11 }, warnen: true, gesperrt: false });
    expect(planeFlaechenAenderung(h, 4, PLATZ, ctx)).toMatchObject({ gesperrt: true });
  });

  it("festgehaltene Reihen bleiben, wenn sich nur die Gasse ändert", () => {
    // Zwei Flächen 30 × 40 nebeneinander, Fahrweg im Westen und Süden: Ohne das Merkmal drehten sich die Reihen (34 statt 33 Plätze)
    const teile: Teil[] = [...WEG, ["fahrweg", r(12, 40, 60, 6)], ["stellflaeche", r(12, 0, 30, 40), ALT], ["stellflaeche", r(42, 0, 30, 40), ALT]], platz = { x: 12, y: 3.45, b: 13.5, t: 3.45 };
    const w = welt(teile, [auf(4, 12, 3.45)]);
    expect(an(w.gebaut).flaechen.get(4)!.reihen).toBe("x");
    for (const h of [w.gebaut, w.plan.hof]) for (const id of [4, 5]) teil(h, id).reihenFest = "y";
    expect(platzVon(an(w.gebaut), w.busse[0].platz)).toMatchObject(platz);
    expect(planAendereFlaeche(w.plan, w.k, 4, PLATZ).ok).toBe(true);
    expect(an(w.plan.hof).flaechen.get(4)!.muster.gassen[0].b).toBe(4);
    expect(platzVon(an(w.plan.hof), geplanteBelegung(w.plan, w.k)[0].platz)).toMatchObject(platz);
  });
});

describe("Alter Spielstand aus e319a64: Flächen mit 3,5 m", () => {
  let modelle: Map<string, Bus>, alt: HofKontext;
  beforeAll(async () => {
    const kat = await ladeKatalog(readFileSync(config.catalog.fileName), config.catalog);
    modelle = new Map(kat.modelle.map((m) => [m.modell_id!, m]));
    alt = { cfg, busse: busMasseAusKatalog(kat.modelle) };
  });
  const datei = (): SaveRecord => JSON.parse(readFileSync("tests/helpers/spielstand-e319a64.json", "utf8"));
  const lade = (rec = datei()) => {
    const s = ladeSpielstand(rec, new Set(modelle.keys()), []), gebaut = s.betriebshof!, plan = s.hofplan ?? neuerPlan(gebaut);
    expect(schuetzeNachLaden(gebaut, belegung(s.fuhrpark, modelle), alt)).toEqual([]);
    const k: PlanKontext = { gebaut, get belegung() { return belegung(s.fuhrpark, modelle); }, ctx: alt, grundstueck: config.grundstueck };
    return { s, gebaut, plan, k };
  };
  const speichere = (s: ReturnType<typeof lade>["s"]) => lade({ ...datei(), payload: JSON.parse(JSON.stringify(spielstandDaten(s))) });
  /** Jeder Platz der alten Flächen, jede Station und der Platz jedes Busses, in Hofmetern. */
  const bild = (h: Betriebshof, ids: number[], belegt: Belegung[]) => {
    const a = analysiereHof(h, alt);
    expect(alleBusseHabenPlatz(h, a, belegt, cfg)).toBe(true);
    return {
      plaetze: [...new Set(ids.map((id) => a.verbundVon.get(id)!.id))].map((id) => a.flaechen.get(id)!.muster), stationen: ids.map((id) => teil(h, id).stationen),
      busse: belegt.map((b) => [b.busId, b.platz, platzVon(a, b.platz)]),
    };
  };
  const FLAECHEN = [13, 14];

  it("Anbau an die gebaute Fläche, Kauf, Speichern, Laden: Das neue Teil hat 4 m und bleibt getrennt, nichts bewegt sich", () => {
    const { s, gebaut, plan, k } = lade();
    verwerfePlan(plan, gebaut);
    const vorher = bild(gebaut, FLAECHEN, k.belegung);
    expect(vorher.plaetze[0].plaetze).toHaveLength(40);
    const e = planBaue(plan, k, "stellflaeche", r(10, 58, 70, 31), { ...PLATZ, platzLangM: 13.7 });
    expect(e).toMatchObject({ ok: true, getrennt: [], bauteil: { gasseM: 4 } });
    const id = e.ok ? e.bauteil.id : 0;
    expect(analysiereHof(plan.hof, alt).nichtVerschmolzenGrund.get(id)).toBe("gasse");
    expect(bild(plan.hof, FLAECHEN, geplanteBelegung(plan, k))).toEqual(vorher);
    s.kontostandEur = 1e7;
    expect(kaufePlan(plan, s, s.fuhrpark.busse, k).ok).toBe(true);
    const danach = speichere(s);
    for (const w of [{ gebaut, k }, danach]) expect(bild(w.gebaut, FLAECHEN, w.k.belegung)).toEqual(vorher);
    expect([...FLAECHEN, id].map((x) => teil(danach.gebaut, x).gasseM)).toEqual([undefined, undefined, 4]);
  });

  it("offener Plan samt Verlauf: weiterplanen, zurücknehmen und kaufen bewegt nichts", () => {
    const stand = (plan: HofPlan, k: PlanKontext, ids: number[]) => bild(plan.hof, ids, geplanteBelegung(plan, k));
    const { s, gebaut, plan, k } = lade(), geplant = [...FLAECHEN, 21], vorher = stand(plan, k, geplant), verlauf = structuredClone(plan.schritte);
    expect(planBaue(plan, k, "stellflaeche", r(10, 76, 70, 18), { ...PLATZ, platzLangM: 13.7 })).toMatchObject({ ok: true, getrennt: [] });
    expect(stand(plan, k, geplant)).toEqual(vorher);
    const neu = speichere(s);
    expect(stand(neu.plan, neu.k, geplant)).toEqual(vorher);
    expect(neu.plan.schritte.slice(0, -1)).toEqual(verlauf);
    neu.s.kontostandEur = 1e7;
    expect(kaufePlan(neu.plan, neu.s, neu.s.fuhrpark.busse, neu.k).ok).toBe(true);
    const danach = speichere(neu.s);
    expect(bild(danach.gebaut, geplant, danach.k.belegung)).toEqual(vorher);
    // Der Verlauf führt weiter bis zum gebauten Hof, dort stehen alle wie vor dem Plan
    const soll = bild(gebaut, FLAECHEN, k.belegung);
    while (planZurueck(plan));
    expect(plan.hof.bauteile).toEqual(gebaut.bauteile);
    expect(stand(plan, k, FLAECHEN)).toEqual(soll);
  });
});
