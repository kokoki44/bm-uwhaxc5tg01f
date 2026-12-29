import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, fuhrparkGrenze } from "../src/depot/analyse";
import { berechneWege } from "../src/depot/wege";
import { abreissen, bauen, ladeHof, neuerHof, serialisiereHof, standardFlaeche, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { stellflaechenMuster } from "../src/depot/stellflaeche";
import { abrissErlaubt, aendereFlaeche, anbauVerschiebtBelegte, freiePlaetze, platzFrei, platzNummer, type Belegung } from "../src/fleet/plaetze";
import { ladeFuhrpark, serialisiereFuhrpark } from "../src/fleet/speichern";
import type { Fuhrpark } from "../src/fleet/fuhrpark";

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

  describe("Nummern laufen Reihe für Reihe ab Nordwest (A3d-11)", () => {
    const muster = (b: number, t: number, a: "senkrecht" | "laengs") => {
      const m = stellflaechenMuster({ x: 0, y: 0, b, t }, 3.45, 13.5, a, G);
      // lückenlos ab 1, in der Reihenfolge der Liste
      expect(m.plaetze.map((p) => p.nr)).toEqual(m.plaetze.map((_, i) => i + 1));
      return (nr: number) => {
        const p = m.plaetze.find((x) => x.nr === nr)!;
        return [p.x, Math.round(p.y * 100) / 100];
      };
    };

    it("60 × 40 längs: Reihen von Nord nach Süd, die Nummern springen nicht über die Gasse", () => {
      const platz = muster(60, 40, "laengs");
      expect([platz(1), platz(2), platz(11)]).toEqual([[0, 0], [0, 3.45], [0, 34.5]]);
      // zweite Reihe hinter der Gasse (13,5 + 3,5), dritte Reihe nach dem Modul (30,5)
      expect([platz(12), platz(22), platz(23), platz(33)]).toEqual([[17, 0], [17, 34.5], [30.5, 0], [30.5, 34.5]]);
    });

    it("40 × 60 senkrecht: dieselbe Regel, zwei Reihen zu 17 von Nord nach Süd; 30 × 40 senkrecht: eine Reihe zu 11", () => {
      const platz = muster(40, 60, "senkrecht");
      expect([platz(2), platz(17), platz(18), platz(34)]).toEqual([[0, 3.45], [0, 55.2], [17, 0], [17, 55.2]]);
      const klein = muster(30, 40, "senkrecht");
      expect([klein(2), klein(11)]).toEqual([[0, 3.45], [0, 34.5]]);
    });

    it("60 × 40 senkrecht: Reihen von West nach Ost, die Nummern bleiben wie bisher", () => {
      const platz = muster(60, 40, "senkrecht");
      expect([platz(1), platz(2), platz(17), platz(18), platz(34)]).toEqual([[0, 0], [3.45, 0], [16 * 3.45, 0], [0, 17], [16 * 3.45, 17]]);
    });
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

describe("Platzzuweisung, Umsetzen, Abriss, Änderung (A3d-11 bis A3d-13, A3d-17)", () => {
  /** Tor, Querweg (y 40 bis 47), Zubringer westlich (x 16 bis 20), Fläche 60 × 40 bei x 20 senkrecht: 34 Plätze. */
  function hofMitFlaeche(teilen = false) {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    const a = baue(h, k, "stellflaeche", teilen ? { x: 20, y: 0, b: 30, t: 40 } : { x: 20, y: 0, b: 60, t: 40 }, SOLO_PLATZ);
    const b = teilen ? baue(h, k, "stellflaeche", { x: 50, y: 0, b: 30, t: 40 }, SOLO_PLATZ) : null;
    return { h, k, a, b };
  }
  const bus = (busId: number, x: number, y: number, id: number): Belegung => ({ busId, platz: { art: "flaeche", id, x, y }, mass: SOLO });

  it("kleinster passender freier Platz: Flächenplatz (46,6 m²) vor Einzelstellplatz (56 m²), dann nach Nummer", () => {
    const { h, k, a } = hofMitFlaeche();
    baue(h, k, "stellplatz", { x: 100, y: 26, b: 4, t: 14 });
    const an = analysiereHof(h, ctx);
    const frei = freiePlaetze(h, an, [], SOLO, cfg);
    expect(frei).toHaveLength(35);
    expect(frei[0]).toMatchObject({ platz: { art: "flaeche", id: a.id, x: 20, y: 0 }, nr: 1 });
    expect(frei[34].platz.art).toBe("stellplatz");
    const belegt = [bus(1, 20, 0, a.id)];
    expect(freiePlaetze(h, an, belegt, SOLO, cfg)[0]).toMatchObject({ nr: 2 });
    expect(platzNummer(an, { art: "flaeche", id: a.id, x: 20 + 3.45 * 16, y: 17 })).toBe(34);
    // Umsetzen: auf einen freien Platz ja, auf einen belegten nein
    expect(platzFrei(h, an, belegt, SOLO, { art: "flaeche", id: a.id, x: 20, y: 17 }, cfg, 2)).toBe(true);
    expect(platzFrei(h, an, belegt, SOLO, { art: "flaeche", id: a.id, x: 20, y: 0 }, cfg, 2)).toBe(false);
    // Gelenkbus passt nicht auf Plätze für Solobusse
    expect(freiePlaetze(h, an, [], { laengeM: 18.1, breiteM: 2.55, bauart: "Gelenk" }, cfg).filter((f) => f.platz.art === "flaeche")).toEqual([]);
  });

  it("Teilabriss einer verschmolzenen Fläche: gesperrt, wenn ein Bus danach keinen Platz hätte (A3d-13)", () => {
    const { h, a, b } = hofMitFlaeche(true);
    // Verbund 60 × 40: Platz 17 liegt bei x 75,2 im Teil b
    expect(abrissErlaubt(h, b!.id, [bus(1, 20 + 3.45 * 16, 0, a.id)], ctx)).toBe(false);
    // Bus auf Platz 1 (Ecke 20, 0): Teil a allein hat dort ebenfalls einen Platz, an der Gasse im Süden angeschlossen
    expect(abrissErlaubt(h, b!.id, [bus(1, 20, 0, a.id)], ctx)).toBe(true);
  });

  it("Platzgröße oder Aufstellung ändern: gesperrt, wenn ein Bus seinen Platz verlöre, sonst für den ganzen Verbund", () => {
    const { h, a } = hofMitFlaeche();
    const laengs = { ...SOLO_PLATZ, aufstellung: "laengs" as const };
    // Platz 18 (Ecke 20, 17) gibt es längs nicht
    expect(aendereFlaeche(h, a.id, laengs, [bus(1, 20, 17, a.id)], ctx)).toBe(false);
    expect(h.bauteile.find((x) => x.id === a.id)!.aufstellung).toBe("senkrecht");
    expect(aendereFlaeche(h, a.id, laengs, [], ctx)).toBe(true);
    expect(h.bauteile.find((x) => x.id === a.id)!.aufstellung).toBe("laengs");
  });

  it("A3d-17: Anbau, der einen belegten Platz verschieben würde, bleibt eigenständig", () => {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    // Fahrweg im Westen: verschmolzen sind die Gassen in x angeschlossen (sonst verschmölze die Fläche nach B1 nicht)
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    const a = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 30, t: 40 }, SOLO_PLATZ);
    // Teil a allein: eine Reihe, Tiefe in x; zweiter Platz bei (20, 3,45)
    const belegt = [bus(1, 20, 3.45, a.id)];
    expect(platzFrei(h, analysiereHof(h, ctx), belegt, SOLO, belegt[0].platz, cfg, 1)).toBe(true);
    const b = baue(h, k, "stellflaeche", { x: 50, y: 0, b: 30, t: 40 }, SOLO_PLATZ);
    // verschmolzen (60 × 40 senkrecht) gäbe es den Platz bei (20, 3,45) nicht mehr
    expect(anbauVerschiebtBelegte(h, b.id, belegt, ctx)).toBe(true);
    b.eigenstaendig = true;
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(b.id)!.teile).toEqual([b.id]);
    expect(an.nichtVerschmolzenGrund.get(b.id)).toBe("belegt");
    expect(ladeHof(serialisiereHof(h)).bauteile.find((x) => x.id === b.id)!.eigenstaendig).toBe(true);
    // ohne Busse verschmilzt ein Anbau
    expect(anbauVerschiebtBelegte(h, b.id, [], ctx)).toBe(false);
  });

  it("Fuhrpark speichern mit Flächenplatz; zwei Busse auf demselben Flächenplatz werden abgelehnt", () => {
    const b0 = {
      id: 1, modellId: "m1", flottennummer: "1", kennzeichen: "SE-A 1", herkunft: "neu" as const, baujahr: 2026, alterBeiKaufJahre: 0, kaufzeit: 0, kaufpreisEur: 1, neupreisKonfigEur: 1,
      laufleistungKm: 0, zustand: 100, batterieZustand: null, huBis: 0, konfig: { batterieKwh: null, lackierung: "#ffffff", optionen: [] }, sitzplaetze: 30, stehplaetze: 50,
      platz: { art: "flaeche" as const, id: 7, x: 23.45, y: 0 },
    };
    const f: Fuhrpark = { version: 1, busse: [b0], angebote: [], naechsteBusId: 3, naechsteFlottennummer: 3, naechsteAngebotId: 1 };
    expect(ladeFuhrpark(serialisiereFuhrpark(f))).toEqual(f);
    const doppelt = { ...f, busse: [b0, { ...b0, id: 2, flottennummer: "2", kennzeichen: "SE-A 2" }] };
    expect(() => ladeFuhrpark(serialisiereFuhrpark(doppelt))).toThrow(/Flächenplatz/);
  });
});
