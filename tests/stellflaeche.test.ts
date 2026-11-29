import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, fuhrparkGrenze } from "../src/depot/analyse";
import { berechneWege } from "../src/depot/wege";
import { abreissen, bauen, ladeHof, neuerHof, serialisiereHof, standardFlaeche, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { stellflaechenMuster } from "../src/depot/stellflaeche";

// Etappe 3d: Stellplatzfläche (A3d-7, A3d-9, A3d-9a, A3d-14, A3d-15). Handrechnungen im Test.
const cfg = config.betriebshof;
const MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [MINI, SOLO] };
const G = cfg.stellflaeche.gassenbreiteM;
const SOLO_PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht" };

function hof(b = 200, t = 120): Betriebshof {
  return neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: { x: 0, y: 0, b, t }, preisEurM2: 200, kaufpreisEur: 0 });
}
const kasse = (): Kasse => ({ kontostandEur: 1e9 });
function baue(h: Betriebshof, k: Kasse, typ: BauteilTyp, r: Rechteck, f?: FlaechenWahl) {
  const e = bauen(h, k, typ, r, ctx, f);
  if (!e.ok) throw new Error(`${typ} ${JSON.stringify(r)}: ${e.fehler}`);
  return e.bauteil;
}

describe("Muster der Stellplatzfläche (A3d-9)", () => {
  it("60 × 40 m, Solobus (Platz 3,45 × 13,5 m, Gasse 3,5 m): senkrecht 34 Plätze", () => {
    const m = stellflaechenMuster({ x: 0, y: 0, b: 60, t: 40 }, 3.45, 13.5, "senkrecht", G);
    // Busse quer zur langen Seite (60 m in x): Tiefe 40 m in y; ein Modul 2 × 13,5 + 3,5 = 30,5 m, Rest 9,5 m < 17 m;
    // 2 Reihen × ⌊60 / 3,45⌋ = 17 Plätze
    expect(m.plaetze).toHaveLength(34);
    expect(m.gassen).toEqual([{ x: 0, y: 13.5, b: 60, t: 3.5 }]);
    expect(m.plaetze[0]).toMatchObject({ x: 0, y: 0, b: 3.45, t: 13.5, nr: 1, stirn: "s", gasse: 0 });
    expect(m.plaetze[17]).toMatchObject({ x: 0, y: 17, nr: 18, stirn: "n" });
    expect(m.ungenutzt).toContainEqual({ x: 0, y: 30.5, b: 60, t: 9.5 });
  });

  it("60 × 40 m längs: 33 Plätze (Tiefe 60 m: ein Modul, Rest 29,5 m reicht für eine Reihe mit Gasse)", () => {
    const m = stellflaechenMuster({ x: 0, y: 0, b: 60, t: 40 }, 3.45, 13.5, "laengs", G);
    // 3 Reihen × ⌊40 / 3,45⌋ = 11 Plätze; Rest 60 − 30,5 − 17 = 12,5 m ungenutzt
    expect(m.plaetze).toHaveLength(33);
    expect(m.gassen).toEqual([{ x: 13.5, y: 0, b: 3.5, t: 40 }, { x: 44, y: 0, b: 3.5, t: 40 }]);
    expect(m.ungenutzt).toContainEqual({ x: 47.5, y: 0, b: 12.5, t: 40 });
    expect(m.plaetze.map((p) => p.nr)).toEqual(Array.from({ length: 33 }, (_, i) => i + 1));
  });

  it("zu flache Fläche hat keinen Platz; das Muster ist deterministisch", () => {
    expect(stellflaechenMuster({ x: 0, y: 0, b: 60, t: 16 }, 3.45, 13.5, "senkrecht", G).plaetze).toEqual([]);
    const a = stellflaechenMuster({ x: 5, y: 7, b: 61, t: 44 }, 3.45, 13.5, "senkrecht", G);
    expect(stellflaechenMuster({ x: 5, y: 7, b: 61, t: 44 }, 3.45, 13.5, "senkrecht", G)).toEqual(a);
  });
});

describe("Stellplatzfläche als Bauteil (A3d-7, A3d-14, A3d-15)", () => {
  it("Bau mit Platzgröße und Aufstellung, Kapazität nach dem Muster, Kosten 120 €/m², Erstattung 50 %", () => {
    const h = hof(), k = kasse();
    const vorher = k.kontostandEur;
    const f = baue(h, k, "stellflaeche", { x: 20, y: 20, b: 60, t: 40 }, SOLO_PLATZ);
    // 2.400 m² × 120 € = 288.000 €
    expect(vorher - k.kontostandEur).toBe(288000);
    expect(f).toMatchObject({ typ: "stellflaeche", platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht" });
    expect(analysiereHof(h, ctx).kapazitaet.get(f.id)).toEqual({ art: "stellflaeche", plaetze: 34, platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht" });
    expect(abreissen(h, k, f.id, cfg)).toBe(144000);
  });

  it("Standard bei leerem Fuhrpark: 12.000 × 2.550 mm, also Platz 3,45 × 13,5 m (A3d-7)", () => {
    const s = standardFlaeche(cfg);
    expect(s.aufstellung).toBe("senkrecht");
    expect(s.platzKurzM).toBeCloseTo(3.45, 9);
    expect(s.platzLangM).toBeCloseTo(13.5, 9);
    const h = hof(), k = kasse();
    const f = baue(h, k, "stellflaeche", { x: 20, y: 20, b: 60, t: 40 });
    expect(f.platzLangM).toBeCloseTo(13.5, 9);
  });

  it("Verbund (A3d-9a): zwei Flächen 30 × 40 nebeneinander mit gleichen Einstellungen werden 60 × 40 mit 34 Plätzen (einzeln 11 + 11)", () => {
    const h = hof(), k = kasse();
    const a = baue(h, k, "stellflaeche", { x: 20, y: 20, b: 30, t: 40 }, SOLO_PLATZ);
    const b = baue(h, k, "stellflaeche", { x: 50, y: 20, b: 30, t: 40 }, SOLO_PLATZ);
    const an = analysiereHof(h, ctx);
    // einzeln: lange Seite 40 m in y, Busse quer dazu, Tiefe 30 m in x: eine Reihe mit Gasse, ⌊40 / 3,45⌋ = 11
    expect([an.kapazitaet.get(a.id), an.kapazitaet.get(b.id)].map((x) => (x as { plaetze: number }).plaetze)).toEqual([11, 11]);
    expect(an.verbundVon.get(b.id)!.teile).toEqual([a.id, b.id]);
    expect((an.verbundKapazitaet.get(a.id) as { plaetze: number }).plaetze).toBe(34);
    expect(an.nichtVerschmolzen).toEqual([]);
  });

  it("nicht verschmolzen: L-Form, verschiedene Platzgröße oder Aufstellung", () => {
    const h = hof(), k = kasse();
    const a = baue(h, k, "stellflaeche", { x: 20, y: 20, b: 60, t: 40 }, SOLO_PLATZ);
    const l = baue(h, k, "stellflaeche", { x: 20, y: 60, b: 30, t: 40 }, SOLO_PLATZ); // L-Form mit a
    const c = baue(h, k, "stellflaeche", { x: 80, y: 20, b: 40, t: 40 }, { ...SOLO_PLATZ, aufstellung: "laengs" });
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(a.id)!.teile).toEqual([a.id]);
    expect(an.verbundVon.get(l.id)!.teile).toEqual([l.id]);
    expect(an.verbundVon.get(c.id)!.teile).toEqual([c.id]);
    expect(an.nichtVerschmolzen).toEqual([a.id, l.id]);
  });
});

describe("Speichern (A3d-14)", () => {
  it("Betriebshof Version 2 mit Stellplatzfläche; Version 1 lädt unverändert; ungültige Fläche wird abgelehnt", () => {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 0, b: 4, t: 7 });
    baue(h, k, "stellflaeche", { x: 20, y: 20, b: 60, t: 40 }, SOLO_PLATZ);
    expect(h.version).toBe(2);
    expect(ladeHof(serialisiereHof(h))).toEqual(h);
    const alt = { ...JSON.parse(serialisiereHof(h)), version: 1, bauteile: [h.bauteile[0]] };
    expect(ladeHof(alt)).toEqual({ ...h, bauteile: [h.bauteile[0]] });
    const kaputt = JSON.parse(serialisiereHof(h));
    kaputt.bauteile[1].aufstellung = "quer";
    expect(() => ladeHof(kaputt)).toThrow(/Stellplatzfläche ungültig/);
  });
});

describe("Anbindung und Wege (A3d-10, A3d-16)", () => {
  /** Tor im Westen, Fahrweg quer (y 40 bis 47). Nördlich davon die Fläche 60 × 40 bei x 20. */
  function grund(fahrwegBisX = 200) {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: fahrwegBisX - 4, t: 7 });
    return { h, k };
  }

  it("senkrecht: die Gasse läuft in x und endet an einem Fahrweg im Westen, alle 34 Plätze erreichbar und gezählt", () => {
    const { h, k } = grund();
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 }); // Zubringer westlich der Fläche, an den Querweg angeschlossen
    const f = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, SOLO_PLATZ);
    const an = analysiereHof(h, ctx);
    expect(an.fehler).toEqual([]);
    expect(an.flaechen.get(f.id)).toMatchObject({ angeschlossen: [true], erreichbar: 34 });
    expect(an.verbunden.has(f.id)).toBe(true);
    expect(an.summe.flaechenplaetze).toBe(34);
    expect(an.summe.abstellplaetze).toBe(34);
    expect(fuhrparkGrenze(h, an, SOLO, cfg)).toBe(34);
    // Wege: zu jedem Platz einer, über den Zubringer in die Gasse; der erste Platz liegt am Westende der Gasse
    const w = berechneWege(h, an, cfg);
    expect(w.flaechenPlaetze.size).toBe(34);
    const p1 = w.flaechenPlaetze.get(`${f.id}:1`)!;
    expect(p1.punkte[p1.punkte.length - 1]).toEqual([21.725, 6.75]);
    expect(p1.fahrzeitS).toBeGreaterThan(0);
    // Pauschalwert zum Abstellplatz: Mittel über alle Plätze der Fläche
    const mittel = [...w.flaechenPlaetze.values()].reduce((s, x) => s + x.fahrzeitS, 0) / 34;
    expect(w.pauschal.zumAbstellplatzS).toBeCloseTo(mittel, 9);
  });

  it("Fläche ohne angeschlossene Gasse: Fehler, keine Plätze gezählt", () => {
    const { h, k } = grund();
    const f = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, SOLO_PLATZ); // Gasse endet bei x 20 und x 80, dort kein Fahrweg
    const an = analysiereHof(h, ctx);
    expect(an.fehler).toContainEqual({ code: "flaecheNichtErreichbar", bauteil: f.id });
    expect(an.summe.flaechenplaetze).toBe(0);
  });

  it("längs: zwei Gassen enden im Süden am Querweg; reicht der Querweg nur bis zur ersten, Warnung und nur deren 22 Plätze", () => {
    const voll = grund();
    const f = baue(voll.h, voll.k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, { ...SOLO_PLATZ, aufstellung: "laengs" });
    expect(analysiereHof(voll.h, ctx).flaechen.get(f.id)).toMatchObject({ angeschlossen: [true, true], erreichbar: 33 });
    const teil = grund(50); // Querweg bis x 50: erste Gasse (x 33,5 bis 37) angeschlossen, zweite (x 64 bis 67,5) nicht
    const g = baue(teil.h, teil.k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, { ...SOLO_PLATZ, aufstellung: "laengs" });
    const an = analysiereHof(teil.h, ctx);
    expect(an.flaechen.get(g.id)).toMatchObject({ angeschlossen: [true, false], erreichbar: 22 });
    expect(an.warnungen).toContainEqual({ code: "gasseOhneAnschluss", bauteil: g.id });
    expect(an.fehler).toEqual([]);
    expect(berechneWege(teil.h, an, cfg).flaechenPlaetze.size).toBe(22);
  });
});
