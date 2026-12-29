import { describe, expect, it } from "vitest";
import { civil } from "../src/calendar/civil";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import {
  abreissen, bauen, baueLadestation, baueLadestationAus, baukostenEur, ladeHof, neuerHof, serialisiereHof, setzeLadeleistung,
  type BauteilTyp, type BusMass, type HofKontext, type Kasse,
} from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { berechneWege } from "../src/depot/wege";
import { freiePlaetze, platzFrei, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import {
  geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planBaue, planBaueLadestation, planBaueLadestationAus, planKosten, planLeer, planReisseAb, planSetzeLadeleistung,
  planUnterschied, planZurueck, serialisierePlan, type PlanKontext,
} from "../src/fleet/plan";
import { neuesSpiel, pruefeSetup, type SpielZustand } from "../src/game/setup";
import { ladeSpielstand, spielstandDaten, type LadeHinweis } from "../src/game/spielstand";
import type { World } from "../src/world/world";

// Nachbesserung des Editors, Schritt 6: Ladestation am einzelnen Stellplatz (A3d-25).
const cfg = config.betriebshof;
const { min, max, standard } = cfg.ladeleistungKw;
const STATION = 75_000, PLATZ = 60 * 120; // Stellplatz 4 × 15 m zu 120 € je m²
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const platz = (x: number): [BauteilTyp, Rechteck] => ["stellplatz", r(x, 5, 4, 15)];
const cent = (x: number) => Math.round(x * 100) / 100;

/** Gebauter Hof 100 × 60 m, Tor im Westen, Fahrweg y 20 bis 27, dazu die genannten Teile; `mit`: Stellplätze mit gekaufter Station. */
function welt(teile: [BauteilTyp, Rechteck][] = [platz(4)], mit: number[] = []) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 100, 60), preisEurM2: 200, kaufpreisEur: 1000 });
  const ids = ([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 96, 7)], ...teile] as [BauteilTyp, Rechteck][]).map(([typ, x]) => {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx);
    if (!e.ok) throw new Error(`${typ}: ${e.fehler}`);
    return e.bauteil.id;
  }).slice(2);
  for (const i of mit) expect(baueLadestation(gebaut, { kontostandEur: 1e9 }, ids[i], cfg).ok).toBe(true);
  const busse: { id: number; platz: PlatzRef }[] = [];
  const kasse: Kasse = { kontostandEur: 1_000_000 };
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((b): Belegung => ({ busId: b.id, platz: b.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, ids, busse, kasse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
const kosten = (w: Welt) => planKosten(w.plan, w.gebaut, cfg);
const soll = (neuEur: number, erstattungEur: number) => ({ neuEur, zukaufEur: 0, erstattungEur, summeEur: cent(neuEur - erstattungEur) });
const ein = (w: Welt, id = w.ids[0]) => planBaueLadestation(w.plan, w.k, id);
const aus = (w: Welt, id = w.ids[0]) => planBaueLadestationAus(w.plan, w.k, id);
const kw = (h: Welt["gebaut"], id: number) => h.bauteile.find((b) => b.id === id)!.ladeleistungKw;
function neuerPlatz(w: Welt, x: number): number {
  const e = planBaue(w.plan, w.k, ...platz(x));
  if (!e.ok) throw new Error(e.fehler);
  return e.bauteil.id;
}

describe("Ladestation: Kosten im Plan", () => {
  it("kostet 75.000 € wie der Ladepunkt von 150 kW bisher", () => {
    expect(cfg.ladestationEur).toBe(STATION);
  });

  it("Einbau in einen gebauten Platz kostet die Station, gebucht wird beim Kauf", () => {
    const w = welt(), id = w.ids[0];
    expect(ein(w)).toEqual({ ok: true, kostenEur: STATION });
    expect(kosten(w)).toEqual(soll(STATION, 0));
    expect(planUnterschied(w.plan, w.gebaut)).toEqual({ neu: [], entfernt: [], geaendert: [id] });
    expect([kw(w.plan.hof, id), kw(w.gebaut, id), w.kasse.kontostandEur]).toEqual([standard, undefined, 1_000_000]);
    expect(kaufePlan(w.plan, w.kasse, w.busse, w.k).ok).toBe(true);
    expect([kw(w.gebaut, id), w.kasse.kontostandEur]).toEqual([standard, 1_000_000 - STATION]);
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
  });

  it("Einbau in einen geplanten Platz: Platz und Station; Entfernen des Platzes nimmt beide kostenlos weg", () => {
    const w = welt(), id = neuerPlatz(w, 8);
    expect(ein(w, id)).toEqual({ ok: true, kostenEur: STATION });
    expect(kosten(w)).toEqual(soll(PLATZ + STATION, 0));
    expect(planReisseAb(w.plan, w.k, id)).toMatchObject({ ok: true, geplant: true, erstattungEur: 0 });
    expect(kosten(w)).toEqual(soll(0, 0));
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
  });

  it("Ausbau: eine gekaufte Station bringt die Hälfte, eine nur geplante nichts", () => {
    const w = welt([platz(4), platz(8)], [0]), [mit, ohne] = w.ids;
    expect(aus(w, mit)).toEqual({ ok: true, geplant: false, erstattungEur: STATION / 2 });
    expect(kosten(w)).toEqual(soll(0, STATION / 2));
    ein(w, ohne);
    expect(kosten(w)).toEqual(soll(STATION, STATION / 2));
    expect(aus(w, ohne)).toEqual({ ok: true, geplant: true, erstattungEur: 0 });
    expect(kosten(w)).toEqual(soll(0, STATION / 2));
    kaufePlan(w.plan, w.kasse, w.busse, w.k);
    expect([kw(w.gebaut, mit), w.kasse.kontostandEur]).toEqual([undefined, 1_000_000 + STATION / 2]);
  });

  it("Ein- und Ausbau ohne Kauf dazwischen kostet nichts, ebenso Aus- und Wiedereinbau einer gekauften, auch mit eigener Leistung", () => {
    const w = welt();
    ein(w), aus(w);
    expect(kosten(w)).toEqual(soll(0, 0));
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
    for (const leistung of [standard, 300]) {
      const v = welt([platz(4)], [0]);
      expect(setzeLadeleistung(v.gebaut, v.ids[0], leistung, cfg)).toBe(true);
      v.plan = neuerPlan(v.gebaut);
      aus(v);
      expect(ein(v)).toEqual({ ok: true, kostenEur: 0 });
      expect(kosten(v)).toEqual(soll(0, 0));
      expect(kw(v.plan.hof, v.ids[0])).toBe(leistung);
      expect(planLeer(v.plan, v.gebaut)).toBe(true);
    }
  });

  it("die Leistung zu ändern kostet nichts und gilt als Änderung", () => {
    const w = welt([platz(4)], [0]);
    expect(planSetzeLadeleistung(w.plan, w.k, w.ids[0], max)).toBe(true);
    expect(kosten(w)).toEqual(soll(0, 0));
    expect(planLeer(w.plan, w.gebaut)).toBe(false);
    ein(w, neuerPlatz(w, 8));
    for (const leistung of [min, max]) {
      planSetzeLadeleistung(w.plan, w.k, w.plan.hof.bauteile.at(-1)!.id, leistung);
      expect(kosten(w)).toEqual(soll(PLATZ + STATION, 0));
    }
  });

  it("Abriss: Hälfte von Platz und gekaufter Station; eine nur geplante Station bringt nichts", () => {
    const w = welt([platz(4), platz(8)], [0]), [mit, ohne] = w.ids;
    expect(planReisseAb(w.plan, w.k, mit)).toMatchObject({ ok: true, geplant: false, erstattungEur: (PLATZ + STATION) / 2 });
    expect(kosten(w)).toEqual(soll(0, (PLATZ + STATION) / 2));
    ein(w, ohne);
    expect(planReisseAb(w.plan, w.k, ohne)).toMatchObject({ ok: true, geplant: false, erstattungEur: PLATZ / 2 });
    expect(kosten(w)).toEqual(soll(0, PLATZ + STATION / 2));
    // Erst ausbauen, dann abreißen: dasselbe Geld
    const v = welt([platz(4)], [0]);
    aus(v), planReisseAb(v.plan, v.k, v.ids[0]);
    expect(kosten(v)).toEqual(soll(0, (PLATZ + STATION) / 2));
  });

  it("direkt gebucht kostet jeder Schritt dasselbe wie im Plan, auch bei krummen Preisen", () => {
    for (const c of [cfg, { ...cfg, ladestationEur: 74_999.99, bauteile: { ...cfg.bauteile, stellplatz: { ...cfg.bauteile.stellplatz, kostenEurM2: 119.837 } } }]) {
      const x: HofKontext = { ...ctx, cfg: c }, kasse = { kontostandEur: 1e6 };
      const h = neuerHof({ standortId: 1, standortName: "T", ursprung: [10, 53.7], flaeche: r(0, 0, 100, 60), preisEurM2: 200, kaufpreisEur: 0 });
      const leer = structuredClone(h), kontext = (gebaut: typeof h): PlanKontext => ({ gebaut, belegung: [], ctx: x, grundstueck: config.grundstueck });
      const p = neuerPlan(leer);
      const b = bauen(h, kasse, ...platz(4), x), q = planBaue(p, kontext(leer), ...platz(4));
      if (!b.ok || !q.ok) throw new Error();
      expect(baueLadestation(h, kasse, b.bauteil.id, c)).toEqual(planBaueLadestation(p, kontext(leer), q.bauteil.id));
      expect(p.hof).toEqual(h);
      expect(planKosten(p, leer, c).summeEur).toBe(cent(1e6 - kasse.kontostandEur));
      // Zurück: einmal ausbauen und abreißen, einmal nur abreißen
      for (const erstAus of [true, false]) {
        const gebaut = structuredClone(h), d = structuredClone(h), konto = { kontostandEur: 0 }, plan = neuerPlan(gebaut), id = b.bauteil.id;
        if (erstAus) expect(baueLadestationAus(d, konto, id, c)).toBe(cent(c.ladestationEur / 2)), planBaueLadestationAus(plan, kontext(gebaut), id);
        abreissen(d, konto, id, c), planReisseAb(plan, kontext(gebaut), id);
        expect(planKosten(plan, gebaut, c).summeEur).toBe(-konto.kontostandEur);
      }
    }
  });

  it("Einbau geht nur einmal, nur am Stellplatz und direkt nur mit genug Geld; Ausbau nur mit Station", () => {
    const w = welt([platz(4), ["ladeplatz", r(8, 5, 4, 15)], ["lager", r(20, 27, 5, 8)]], [0]), vorher = structuredClone(w.plan);
    expect(ein(w)).toEqual({ ok: false, fehler: "vorhanden" });
    for (const id of [w.ids[1], w.ids[2], 999]) {
      expect(ein(w, id)).toEqual({ ok: false, fehler: "unbekannt" });
      expect(aus(w, id)).toEqual({ ok: false, fehler: "unbekannt" });
    }
    expect(w.plan).toEqual(vorher);
    const v = welt(), arm = { kontostandEur: STATION - 0.01 };
    expect(aus(v)).toEqual({ ok: false, fehler: "unbekannt" });
    expect(baueLadestation(v.gebaut, arm, v.ids[0], cfg)).toEqual({ ok: false, fehler: "geldFehlt" });
    expect([kw(v.gebaut, v.ids[0]), arm.kontostandEur]).toEqual([undefined, STATION - 0.01]);
    // Der Ladeplatz bleibt, wie er war: Station im Preis je m²
    expect(planReisseAb(w.plan, w.k, w.ids[1])).toMatchObject({ erstattungEur: baukostenEur("ladeplatz", { b: 4, t: 15 }, cfg) / 2 });
  });

  it("Zufallsprobe: Summe auf den Cent, Kauf bucht sie, Rückgängig und Laden mitten im Plan", () => {
    let s = 2026, kaeufe = 0, stationen = 0;
    const z = (n: number) => ((s = (s * 48271) % 2147483647), s % n);
    for (let lauf = 0; lauf < 60; lauf++) {
      const w = welt([platz(4), platz(8), platz(12), platz(16), ["lager", r(20, 27, 5, 8)]], [0, 1, 2, 3].filter(() => z(2)));
      if (z(2)) w.busse.push({ id: 1, platz: { art: "stellplatz", id: w.ids[z(4)] } });
      const staende = [structuredClone(w.plan.hof)];
      for (let i = 0; i < 25; i++) {
        const plaetze = w.plan.hof.bauteile.filter((b) => b.typ === "stellplatz"), id = plaetze[z(plaetze.length)]?.id ?? 0, n = w.plan.schritte.length;
        const was = z(12);
        if (was < 4) ein(w, id);
        else if (was < 7) aus(w, id);
        else if (was < 9) planSetzeLadeleistung(w.plan, w.k, id, min + z(max - min));
        else if (was < 10) planReisseAb(w.plan, w.k, id);
        else planBaue(w.plan, w.k, ...platz(4 + 4 * z(12)));
        if (w.plan.schritte.length > n) staende.push(structuredClone(w.plan.hof));
        if (z(6) === 0) w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
        // Unabhängig gerechnet: je Id, was vorher und nachher da ist
        let neu = 0, zurueck = 0;
        const alt = new Map(w.gebaut.bauteile.map((b) => [b.id, b])), jetzt = new Map(w.plan.hof.bauteile.map((b) => [b.id, b]));
        for (const teilId of new Set([...alt.keys(), ...jetzt.keys()])) {
          const a = alt.get(teilId), b = jetzt.get(teilId);
          if ((a ?? b)!.typ !== "stellplatz") continue;
          if (!a) neu += PLATZ;
          if (!b) zurueck += PLATZ / 2;
          const sa = a?.ladeleistungKw !== undefined, sb = b?.ladeleistungKw !== undefined;
          if (sb && !sa) (neu += STATION), stationen++;
          if (sa && !sb) zurueck += STATION / 2;
        }
        expect(kosten(w)).toEqual(soll(neu, zurueck));
      }
      if (lauf % 2) {
        const summe = kosten(w).summeEur, ziel = structuredClone(w.plan.hof), leer = planLeer(w.plan, w.gebaut);
        w.kasse.kontostandEur = 5e6;
        expect(kaufePlan(w.plan, w.kasse, w.busse, w.k).ok).toBe(!leer);
        if (leer) continue;
        kaeufe++;
        expect([w.gebaut, w.kasse.kontostandEur]).toEqual([ziel, cent(5e6 - summe)]);
      } else {
        for (const h of staende.slice(0, -1).reverse()) {
          expect(planZurueck(w.plan)).toBe(true);
          expect(w.plan.hof.bauteile).toEqual(h.bauteile);
        }
        expect(planLeer(w.plan, w.gebaut)).toBe(true);
      }
    }
    expect([kaeufe > 20, stationen > 100]).toEqual([true, true]);
  });
});

describe("Ladestation: Leistung, Rückgängig, Speichern und Laden", () => {
  it("Leistung nur in den Grenzen und nur mit Station", () => {
    const w = welt([platz(4), platz(8)], [0]), [mit, ohne] = w.ids;
    for (const x of [min, max, 222.4]) expect(setzeLadeleistung(w.gebaut, mit, x, cfg)).toBe(true);
    expect(kw(w.gebaut, mit)).toBe(222);
    for (const x of [min - 1, max + 1, NaN, 0]) {
      expect(setzeLadeleistung(w.gebaut, mit, x, cfg)).toBe(false);
      expect(planSetzeLadeleistung(w.plan, w.k, mit, x)).toBe(false);
    }
    expect(setzeLadeleistung(w.gebaut, ohne, standard, cfg)).toBe(false);
    expect([kw(w.gebaut, mit), kw(w.gebaut, ohne), w.plan.schritte.length]).toEqual([222, undefined, 0]);
  });

  it("Einbau, Leistung, Ausbau und Abriss einzeln zurücknehmen", () => {
    const w = welt(), id = w.ids[0], staende = [structuredClone(w.plan.hof)];
    for (const f of [() => ein(w), () => planSetzeLadeleistung(w.plan, w.k, id, 300), () => aus(w), () => ein(w), () => planReisseAb(w.plan, w.k, id)]) {
      f();
      staende.push(structuredClone(w.plan.hof));
    }
    expect(w.plan.schritte).toHaveLength(5);
    w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
    for (const h of staende.slice(0, -1).reverse()) {
      planZurueck(w.plan);
      expect(w.plan.hof).toEqual(h);
    }
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
  });

  const rec = (s: SpielZustand, aendern: (d: { betriebshof: string; hofplan: string }) => void = () => {}) => {
    const payload = JSON.parse(JSON.stringify(spielstandDaten(s)));
    aendern(payload);
    return { version: config.storage.saveVersion, payload } as unknown as Parameters<typeof ladeSpielstand>[0];
  };
  function spiel(w: Welt): SpielZustand {
    const setup = pruefeSetup({ gemeinde: { art: "norderstedt" }, startkapital: "1000000", firmenname: "Laden", firmenfarbe: "#123456" }, config.setup);
    if (!setup.ok) throw new Error();
    const s = neuesSpiel(setup.werte, { gemeinde: { name: "Norderstedt", region: "DE-SH" }, gebiete: [{ id: "g1" }] } as unknown as World, civil(2026, 11, 25, 8), 42);
    return Object.assign(s, { betriebshof: w.gebaut, hofplan: w.plan });
  }

  it("der Spielstand behält Stationen im gebauten Hof und im Plan; ein alter Stand ohne das Feld hat keine", () => {
    const w = welt([platz(4), platz(8), ["ladeplatz", r(12, 5, 4, 15)]], [0]);
    setzeLadeleistung(w.gebaut, w.ids[0], 88, cfg);
    w.plan = neuerPlan(w.gebaut);
    ein(w, w.ids[1]);
    const s = spiel(w), geladen = ladeSpielstand(rec(s));
    expect(geladen).toEqual(s);
    expect(kosten({ ...w, gebaut: geladen.betriebshof!, plan: geladen.hofplan! })).toEqual(soll(STATION, 0));
    const alt = welt(), h = ladeHof(serialisiereHof(alt.gebaut));
    expect(h).toEqual(alt.gebaut);
    expect("ladeleistungKw" in h.bauteile.at(-1)!).toBe(false);
    expect(analysiereHof(h, ctx).summe.ladepunkte).toBe(0);
  });

  it("eine ungültige Leistung wird beim Laden abgelehnt: im gebauten Hof der Stand, im Plan nur der Plan", () => {
    const w = welt([platz(4), ["ladeplatz", r(12, 5, 4, 15)]], [0]);
    for (const falsch of [min - 1, max + 1, "150", null]) for (const id of w.ids) {
      const h = JSON.parse(serialisiereHof(w.gebaut));
      h.bauteile.find((b: { id: number }) => b.id === id).ladeleistungKw = falsch;
      expect(() => ladeHof(h), String(falsch)).toThrow(/Ladeleistung ungültig/);
    }
    aus(w), ein(w), planSetzeLadeleistung(w.plan, w.k, w.ids[0], 200);
    const s = spiel(w), hinweise: LadeHinweis[] = [];
    const geladen = ladeSpielstand(rec(s, (d) => (d.hofplan = d.hofplan.replace('"ladeleistungKw":200', '"ladeleistungKw":9999'))), undefined, hinweise);
    expect([geladen.betriebshof, geladen.hofplan, hinweise]).toEqual([w.gebaut, undefined, ["planVerworfen"]]);
    // Auch ein Wert, der nur im Verlauf steht
    const verlauf = ladeSpielstand(rec(s, (d) => {
      const p = JSON.parse(d.hofplan);
      p.schritte.at(-1).alt[0][1].ladeleistungKw = 1;
      d.hofplan = JSON.stringify(p);
    }));
    expect(verlauf.hofplan).toBeUndefined();
  });

  it("der Vergleich mit dem gebauten Hof sieht auch in Listen und Objekte hinein (für Schritt 7)", () => {
    const w = welt(), teil = (h: Welt["gebaut"]) => h.bauteile.at(-1)! as unknown as { probe?: { x: number; kw: number }[] };
    teil(w.gebaut).probe = [{ x: 1, kw: 150 }];
    w.plan = neuerPlan(w.gebaut);
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
    neuerPlatz(w, 8);
    expect(w.plan.schritte[0].alt).toEqual([]);
    teil({ ...w.plan.hof, bauteile: w.plan.hof.bauteile.slice(0, -1) }).probe![0].kw = 151;
    expect(planUnterschied(w.plan, w.gebaut).geaendert).toEqual(w.ids);
  });
});

describe("Ladestation: Übersicht, Wege und Busse", () => {
  it("Ladepunkte zählen Ladeplätze und Stationen, nur an erreichbaren Plätzen", () => {
    // Der Platz bei y 40 hat keinen Fahrweg
    const w = welt([platz(4), platz(8), ["ladeplatz", r(12, 5, 4, 15)], ["stellplatz", r(30, 40, 4, 15)]], [0, 3]);
    const { summe, kapazitaet, verbunden } = analysiereHof(w.gebaut, ctx);
    expect(verbunden.has(w.ids[3])).toBe(false);
    expect(summe).toMatchObject({ ladepunkte: 2, stellplaetze: 2, abstellplaetze: 2 });
    expect(kapazitaet.get(w.ids[0])).toEqual({ art: "stellplatz", busse: 1, maxLaengeM: 13.5, maxBreiteM: 4 - cfg.seitenabstandM, ladeleistungKw: standard });
    expect(kapazitaet.get(w.ids[1])).not.toHaveProperty("ladeleistungKw");
  });

  it("mittlerer Weg: Ladeplatz und Station zusammen, jeder Platz einmal; der Weg zum Abstellplatz bleibt gleich", () => {
    const wege = (w: Welt) => berechneWege(w.gebaut, analysiereHof(w.gebaut, ctx), cfg);
    const teile: [BauteilTyp, Rechteck][] = [platz(4), platz(40), ["ladeplatz", r(80, 5, 4, 15)]];
    const ohne = welt(teile), mit = welt(teile, [1]), a = wege(ohne), b = wege(mit);
    const s = (i: number) => b.je.get(mit.ids[i])!.fahrzeitS;
    expect(a.pauschal.zumLadeplatzS).toBeCloseTo(s(2), 9);
    expect(b.pauschal.zumLadeplatzS).toBeCloseTo((s(1) + s(2)) / 2, 9);
    expect(b.pauschal.zumAbstellplatzS).toBeCloseTo((s(0) + s(1)) / 2, 9);
    expect({ ...b.pauschal, zumLadeplatzS: 0 }).toEqual({ ...a.pauschal, zumLadeplatzS: 0 });
    expect(wege(welt([platz(4)], [0])).pauschal.zumLadeplatzS).toBeCloseTo(s(0), 9);
    expect(wege(welt([platz(4)])).pauschal.zumLadeplatzS).toBeNull();
  });

  it("ein Bus bleibt beim Ein- und Ausbau stehen, freie und belegte Plätze ändern sich nicht", () => {
    const w = welt([platz(4), platz(8)]), id = w.ids[0];
    w.busse.push({ id: 1, platz: { art: "stellplatz", id } });
    const frei = (h: Welt["gebaut"]) => freiePlaetze(h, analysiereHof(h, ctx), w.k.belegung, SOLO, cfg);
    const vorher = { frei: frei(w.gebaut), summe: { ...analysiereHof(w.gebaut, ctx).summe, ladepunkte: 0 } };
    for (const f of [ein, aus, ein]) {
      expect(f(w).ok).toBe(true);
      const a = analysiereHof(w.plan.hof, ctx);
      expect(w.plan.umzuege).toEqual([]);
      expect(geplanteBelegung(w.plan, w.k)).toEqual(w.k.belegung);
      expect(platzFrei(w.plan.hof, a, w.k.belegung, SOLO, w.busse[0].platz, cfg, 1)).toBe(true);
      expect({ frei: frei(w.plan.hof), summe: { ...a.summe, ladepunkte: 0 } }).toEqual(vorher);
      expect(kaufePlan(w.plan, w.kasse, w.busse, w.k).ok).toBe(true);
      expect(w.busse).toEqual([{ id: 1, platz: { art: "stellplatz", id } }]);
    }
    // Der Platz mit Bus lässt sich auch mit Station nicht abreißen
    expect(planReisseAb(w.plan, w.k, id)).toEqual({ ok: false, fehler: "belegterPlatz" });
  });
});
