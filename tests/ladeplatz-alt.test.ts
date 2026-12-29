import { describe, expect, it } from "vitest";
import { civil } from "../src/calendar/civil";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { abreissen, BAUBAR, BAUTEIL_TYPEN, serialisiereHof, setzeLadeleistung, type BusMass, type HofKontext } from "../src/depot/hof";
import { berechneWege } from "../src/depot/wege";
import { kaufePlan, planBaueLadestation, planKosten, planReisseAb, planSetzeLadeleistung, planUnterschied, planZurueck, serialisierePlan, type PlanKontext } from "../src/fleet/plan";
import { neuesSpiel, pruefeSetup, type SpielZustand } from "../src/game/setup";
import { ladeSpielstand, spielstandDaten, type LadeHinweis } from "../src/game/spielstand";
import type { World } from "../src/world/world";

// Nachbesserung des Editors, Schritt 9: Der Ladeplatz ist nicht mehr baubar, schon gebaute und geplante bleiben (A3d-26).
const cfg = config.betriebshof;
const MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const ctx: HofKontext = { cfg, busse: [MINI, { laengeM: 12, breiteM: 2.55, bauart: "Solo" }] };

// Wörtlich vom Code vor Schritt 6 geschrieben (Commit ced6a5f, die damals veröffentlichte Fassung). Gebaut: Tor, Fahrweg, Stellplatz (3),
// Ladeplatz 4 × 15 m mit 300 kW (4) und 5 × 15 m mit 150 kW (5). Geplant: Ladeplatz 4 × 15 m (6), dann auf 88 kW gestellt, dann 5 abgerissen.
const HOF = `{"version":2,"grundstueck":{"standortId":1,"standortName":"Test","ursprung":[10,53.7],"flaeche":{"x":0,"y":0,"b":50,"t":40},"preisEurM2":200,"kaufpreisEur":1000},"bauteile":[{"id":1,"typ":"tor","x":0,"y":16,"b":4,"t":7},{"id":2,"typ":"fahrweg","x":4,"y":16,"b":46,"t":7},{"id":3,"typ":"stellplatz","x":4,"y":1,"b":4,"t":15},{"id":4,"typ":"ladeplatz","x":8,"y":1,"b":4,"t":15,"ladeleistungKw":300},{"id":5,"typ":"ladeplatz","x":12,"y":1,"b":5,"t":15,"ladeleistungKw":150}],"naechsteId":6}`;
const PLAN = `{"hof":{"version":2,"grundstueck":{"standortId":1,"standortName":"Test","ursprung":[10,53.7],"flaeche":{"x":0,"y":0,"b":50,"t":40},"preisEurM2":200,"kaufpreisEur":1000},"bauteile":[{"id":1,"typ":"tor","x":0,"y":16,"b":4,"t":7},{"id":2,"typ":"fahrweg","x":4,"y":16,"b":46,"t":7},{"id":3,"typ":"stellplatz","x":4,"y":1,"b":4,"t":15},{"id":4,"typ":"ladeplatz","x":8,"y":1,"b":4,"t":15,"ladeleistungKw":300},{"id":6,"typ":"ladeplatz","x":20,"y":1,"b":4,"t":15,"ladeleistungKw":88}],"naechsteId":7},"umzuege":[],"schritte":[{"neu":[6],"alt":[]},{"neu":[],"alt":[[5,{"id":6,"typ":"ladeplatz","x":20,"y":1,"b":4,"t":15,"ladeleistungKw":150}]]},{"neu":[],"alt":[[4,{"id":5,"typ":"ladeplatz","x":12,"y":1,"b":5,"t":15,"ladeleistungKw":150}]]}],"basis":{"naechsteId":6,"kaufpreisEur":1000}}`;
const NEU = 60 * 1200, ZURUECK_5 = (75 * 1200) / 2, ZURUECK_4 = NEU / 2;

/** Lädt den alten Stand über denselben Weg wie das Spiel. */
function lade(mitPlan: boolean) {
  const setup = pruefeSetup({ gemeinde: { art: "norderstedt" }, startkapital: "1000000", firmenname: "Alt", firmenfarbe: "#123456" }, config.setup);
  if (!setup.ok) throw new Error();
  const s: SpielZustand = neuesSpiel(setup.werte, { gemeinde: { name: "Norderstedt", region: "DE-SH" }, gebiete: [{ id: "g1" }] } as unknown as World, civil(2026, 11, 25, 8), 42);
  const payload = { ...JSON.parse(JSON.stringify(spielstandDaten(s))), betriebshof: HOF, ...(mitPlan ? { hofplan: PLAN } : {}) };
  const hinweise: LadeHinweis[] = [];
  const g = ladeSpielstand({ version: config.storage.saveVersion, payload } as unknown as Parameters<typeof ladeSpielstand>[0], undefined, hinweise);
  expect(hinweise).toEqual([]);
  const gebaut = g.betriebshof!;
  const k: PlanKontext = { gebaut, belegung: [], ctx, grundstueck: config.grundstueck };
  return { gebaut, plan: g.hofplan!, k, kasse: { kontostandEur: 1_000_000 } };
}
type Stand = ReturnType<typeof lade>;
const kosten = (w: Stand) => planKosten(w.plan, w.gebaut, cfg);

describe("Werkzeugliste ohne Ladeplatz", () => {
  it("alle übrigen Bauteile in unveränderter Reihenfolge, der Typ selbst bleibt bekannt", () => {
    expect(BAUBAR).toEqual([
      "tor", "fahrweg", "stellplatz", "stellflaeche", "halle", "werkstatt", "waschanlage", "lager", "buero", "tankstelle", "toilette", "kueche", "pausenraum",
    ]);
    expect(BAUTEIL_TYPEN.filter((x) => !BAUBAR.includes(x))).toEqual(["ladeplatz"]);
  });
});

describe("Alter Spielstand mit Ladeplatz", () => {
  it("lädt unverändert und zählt: zwei Ladepunkte, kein Abstellplatz, erreichbar mit Weg", () => {
    const { gebaut } = lade(false), a = analysiereHof(gebaut, ctx);
    expect(serialisiereHof(gebaut)).toBe(HOF);
    expect([a.gueltig, a.summe.ladepunkte, a.summe.abstellplaetze]).toEqual([true, 2, 1]);
    expect(a.kapazitaet.get(4)).toMatchObject({ art: "ladeplatz", ladepunkte: 1, ladeleistungKw: 300 });
    expect([a.verbunden.has(4), a.verbunden.has(5)]).toEqual([true, true]);
    expect(berechneWege(gebaut, a, cfg).pauschal.zumLadeplatzS).toBeGreaterThan(0);
  });

  it("die Leistung bleibt einstellbar, der Abriss bringt die Hälfte", () => {
    const { gebaut, kasse } = lade(false);
    expect(setzeLadeleistung(gebaut, 4, 50, cfg)).toBe(true);
    expect(setzeLadeleistung(gebaut, 4, cfg.ladeleistungKw.max + 1, cfg)).toBe(false);
    expect(gebaut.bauteile.find((b) => b.id === 4)!.ladeleistungKw).toBe(50);
    expect(abreissen(gebaut, kasse, 4, cfg)).toBe(ZURUECK_4);
    expect([kasse.kontostandEur, analysiereHof(gebaut, ctx).summe.ladepunkte]).toEqual([1_000_000 + ZURUECK_4, 1]);
  });
});

describe("Alter offener Plan mit Ladeplatz", () => {
  it("lädt unverändert, mit Kosten wie vorher, und lässt sich kaufen", () => {
    const w = lade(true);
    expect(serialisierePlan(w.plan)).toBe(PLAN);
    expect(kosten(w)).toEqual({ neuEur: NEU, zukaufEur: 0, erstattungEur: ZURUECK_5, summeEur: NEU - ZURUECK_5 });
    expect(kaufePlan(w.plan, w.kasse, [], w.k).ok).toBe(true);
    expect(w.kasse.kontostandEur).toBe(1_000_000 - NEU + ZURUECK_5);
    expect(w.gebaut.bauteile.filter((b) => b.typ === "ladeplatz").map((b) => [b.id, b.ladeleistungKw])).toEqual([[4, 300], [6, 88]]);
    expect(analysiereHof(w.gebaut, ctx).summe.ladepunkte).toBe(2);
  });

  it("der geplante Ladeplatz lässt sich einstellen und kostenlos entfernen", () => {
    const w = lade(true);
    expect(planSetzeLadeleistung(w.plan, w.k, 6, 120)).toBe(true);
    expect(kosten(w).neuEur).toBe(NEU);
    expect(planReisseAb(w.plan, w.k, 6).ok).toBe(true);
    expect(kosten(w)).toEqual({ neuEur: 0, zukaufEur: 0, erstattungEur: ZURUECK_5, summeEur: -ZURUECK_5 });
  });

  it("Rückgängig holt den abgerissenen Ladeplatz samt Leistung zurück, danach die übrigen Schritte", () => {
    const w = lade(true);
    planZurueck(w.plan);
    expect(planUnterschied(w.plan, w.gebaut).entfernt).toEqual([]);
    expect(w.plan.hof.bauteile.find((b) => b.id === 5)).toEqual(w.gebaut.bauteile.find((b) => b.id === 5));
    planZurueck(w.plan);
    expect(w.plan.hof.bauteile.find((b) => b.id === 6)!.ladeleistungKw).toBe(150);
    planZurueck(w.plan);
    expect(w.plan.hof.bauteile).toEqual(w.gebaut.bauteile);
    expect(planZurueck(w.plan)).toBe(false);
  });

  it("neben dem alten Ladeplatz lässt sich weiter planen: Ladestation am Stellplatz", () => {
    const w = lade(true);
    expect(planBaueLadestation(w.plan, w.k, 3).ok).toBe(true);
    expect(kosten(w).neuEur).toBe(NEU + cfg.ladestationEur);
    expect(analysiereHof(w.plan.hof, ctx).summe.ladepunkte).toBe(3);
  });
});
