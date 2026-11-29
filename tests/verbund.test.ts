import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, felderImVerbund, fuhrparkGrenze, teilabrissLaesstMindestmass } from "../src/depot/analyse";
import { abrissErlaubt, freiePlaetze, umzuegeBeimAbriss, type Belegung } from "../src/fleet/plaetze";
import { bauen, neuerHof, type BauteilTyp, type Betriebshof, type BusMass, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";

// Etappe 3d: Bauteil-Verbund (A3d-1 bis A3d-6). Handrechnungen stehen jeweils im Test.
const cfg = config.betriebshof;
const MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [MINI, SOLO] };

function hof(b = 120, t = 80): Betriebshof {
  return neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: { x: 0, y: 0, b, t }, preisEurM2: 200, kaufpreisEur: 0 });
}
const kasse = (): Kasse => ({ kontostandEur: 1e9 });
function baue(h: Betriebshof, k: Kasse, typ: BauteilTyp, r: Rechteck) {
  const e = bauen(h, k, typ, r, ctx);
  if (!e.ok) throw new Error(`${typ} ${JSON.stringify(r)}: ${e.fehler}`);
  return e.bauteil;
}
/** Tor am Westrand und Fahrweg quer über das Grundstück (y 20 bis 27). Südlich davon liegen die Prüflinge. */
function grund() {
  const h = hof(), k = kasse();
  baue(h, k, "tor", { x: 0, y: 20, b: 4, t: 7 });
  baue(h, k, "fahrweg", { x: 4, y: 20, b: 116, t: 7 });
  return { h, k };
}

describe("Verbund erkennen (A3d-1, A3d-2)", () => {
  it("gleicher Typ mit mindestens 1 m gemeinsamer Kante ist ein Verbund, eine Ecke reicht nicht, verschiedene Typen nie", () => {
    const { h, k } = grund();
    const a = baue(h, k, "lager", { x: 10, y: 27, b: 4, t: 4 });
    const b = baue(h, k, "lager", { x: 14, y: 27, b: 4, t: 5 }); // Kante 4 m
    const c = baue(h, k, "lager", { x: 18, y: 31, b: 4, t: 4 }); // b reicht bis y 32: gemeinsame Kante bei x 18 genau 1 m
    const d = baue(h, k, "lager", { x: 22, y: 35, b: 4, t: 4 }); // nur Ecke an c (22, 35)
    const e = baue(h, k, "buero", { x: 6, y: 27, b: 4, t: 4 }); // anderer Typ an a
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(a.id)!.teile).toEqual([a.id, b.id, c.id]);
    expect(an.verbundVon.get(d.id)!.teile).toEqual([d.id]);
    expect(an.verbundVon.get(e.id)!.teile).toEqual([e.id]);
    expect(an.verbundVon.get(c.id)!.id).toBe(a.id);
  });

  it("Stellplätze verschmelzen nie (ein Rechteck, ein Bus)", () => {
    const { h, k } = grund();
    const p1 = baue(h, k, "stellplatz", { x: 10, y: 6, b: 4, t: 14 });
    const p2 = baue(h, k, "stellplatz", { x: 14, y: 6, b: 4, t: 14 });
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(p1.id)!.teile).toEqual([p1.id]);
    expect(an.verbundVon.get(p2.id)!.teile).toEqual([p2.id]);
    expect(an.summe.stellplaetze).toBe(2);
  });
});

describe("Lager und Räume im Verbund (A3d-3, A3d-6)", () => {
  it("Pausenraum: Grundfläche einmal je Verbund; 4 × 4 neben 4 × 4 ergibt 26 statt 10 + 10 Plätze", () => {
    const { h, k } = grund();
    const a = baue(h, k, "pausenraum", { x: 20, y: 27, b: 4, t: 4 });
    baue(h, k, "pausenraum", { x: 24, y: 27, b: 4, t: 4 });
    const an = analysiereHof(h, ctx);
    // einzeln: (16 − 6) / 1 = 10 je Raum; Verbund: (32 − 6) / 1 = 26
    expect(an.kapazitaet.get(a.id)).toEqual({ art: "pausenraum", plaetze: 10 });
    expect(an.verbundKapazitaet.get(a.id)).toEqual({ art: "pausenraum", plaetze: 26 });
    expect(an.summe.pausenPlaetze).toBe(26);
  });

  it("Toiletten 1 + 3: zusammen 4 Toiletten, die Tabelle ergibt 50 Beschäftigte, die Summe der Teile 10 + 50; es gilt der größere Wert", () => {
    const { h, k } = grund();
    const a = baue(h, k, "toilette", { x: 30, y: 27, b: 2, t: 2 }); // 4 m²: 1 Toilette, bis 10 Beschäftigte
    const b = baue(h, k, "toilette", { x: 32, y: 27, b: 3, t: 4 }); // 12 m²: 3 Toiletten, bis 50 Beschäftigte
    const an = analysiereHof(h, ctx);
    expect(an.kapazitaet.get(a.id)).toEqual({ art: "toilette", toiletten: 1, beschaeftigte: 10 });
    expect(an.kapazitaet.get(b.id)).toEqual({ art: "toilette", toiletten: 3, beschaeftigte: 50 });
    expect(an.verbundVon.get(b.id)!.id).toBe(a.id);
    // Verbund: 16 m² = 4 Toiletten, nach der Tabelle 50 Beschäftigte; Summe 60; Grundregel: 60
    expect(an.verbundKapazitaet.get(a.id)).toEqual({ art: "toilette", toiletten: 4, beschaeftigte: 60 });
    expect(an.summe.toilettenBeschaeftigte).toBe(60);
  });

  it("Lager und Küche nach der Gesamtfläche, Büro ohne Kennzahl", () => {
    const { h, k } = grund();
    const l = baue(h, k, "lager", { x: 40, y: 27, b: 4, t: 4 });
    baue(h, k, "lager", { x: 44, y: 27, b: 5, t: 4 });
    const kue = baue(h, k, "kueche", { x: 50, y: 27, b: 3, t: 3 }); // 9 m²: 6 Plätze
    baue(h, k, "kueche", { x: 53, y: 27, b: 3, t: 4 }); // 12 m²: 8 Plätze; zusammen 21 m²: 14 Plätze
    const an = analysiereHof(h, ctx);
    expect(an.verbundKapazitaet.get(l.id)).toEqual({ art: "lager", lagereinheiten: 36 });
    expect(an.verbundKapazitaet.get(kue.id)).toEqual({ art: "kueche", plaetze: 14 });
    expect(an.summe.lagereinheiten).toBe(36);
    expect(an.summe.kuechenPlaetze).toBe(14);
  });

  it("Einzelrechtecke rechnen wie bisher (Verbund aus einem Teil)", () => {
    const { h, k } = grund();
    const p = baue(h, k, "pausenraum", { x: 20, y: 27, b: 4, t: 5 });
    const an = analysiereHof(h, ctx);
    expect(an.verbundKapazitaet.get(p.id)).toEqual(an.kapazitaet.get(p.id));
    expect(an.summe.pausenPlaetze).toBe(14);
  });
});

/** Vorgegebener Stand (wie aus einem Spielstand): Rechteck ohne Prüfung beim Bau. */
function setze(h: Betriebshof, typ: BauteilTyp, r: Rechteck) {
  const b = { id: h.naechsteId++, typ, ...r };
  h.bauteile.push(b);
  return b;
}

describe("Werkstatt und Tankstelle im Verbund (A3d-4)", () => {
  it("3 × 15 neben 3 × 15 ergibt einen Arbeitsplatz, jedes Teil allein keinen (vorgegebener Stand); Zufahrt über den ganzen Verbund", () => {
    const { h } = grund();
    const a = setze(h, "werkstatt", { x: 10, y: 27, b: 3, t: 15 });
    const b = setze(h, "werkstatt", { x: 13, y: 27, b: 3, t: 15 });
    const an = analysiereHof(h, ctx);
    expect([an.kapazitaet.get(a.id), an.kapazitaet.get(b.id)]).toEqual([{ art: "werkstatt", arbeitsplaetze: 0 }, { art: "werkstatt", arbeitsplaetze: 0 }]);
    // Je Teil nur 3 m Zufahrt, zusammen 6 m: der Verbund ist verbunden
    expect(an.verbunden.has(a.id) && an.verbunden.has(b.id)).toBe(true);
    expect(an.verbundKapazitaet.get(a.id)).toEqual({ art: "werkstatt", arbeitsplaetze: 1 });
    expect(an.summe.werkstattArbeitsplaetze).toBe(1);
    expect(an.fehler).toEqual([]);
  });

  it("8 × 15 neben 7 × 15 (zusammen 15 × 15) ergibt 3 statt 1 + 1 Arbeitsplätze", () => {
    const { h, k } = grund();
    const a = baue(h, k, "werkstatt", { x: 10, y: 27, b: 8, t: 15 });
    baue(h, k, "werkstatt", { x: 18, y: 27, b: 7, t: 15 });
    const an = analysiereHof(h, ctx);
    expect(an.kapazitaet.get(a.id)).toEqual({ art: "werkstatt", arbeitsplaetze: 1 });
    expect(an.verbundKapazitaet.get(a.id)).toEqual({ art: "werkstatt", arbeitsplaetze: 3 });
  });

  it("L-Form: 20 × 5 oben, 5 × 15 darunter am linken Ende ergibt 2 (wie die Summe der Teile)", () => {
    const { h, k } = grund();
    const a = baue(h, k, "werkstatt", { x: 10, y: 27, b: 20, t: 5 });
    baue(h, k, "werkstatt", { x: 10, y: 32, b: 5, t: 15 });
    const an = analysiereHof(h, ctx);
    // quer: Feld 5 × 15 bei (10, 32)? Nein: ab Nordwest liegt bei (10, 27) erst ein längs gelegtes Feld 15 × 5;
    // im Arm darunter ein quer liegendes 5 × 15. Größter Durchlauf: 2
    expect(felderImVerbund([{ x: 10, y: 27, b: 20, t: 5 }, { x: 10, y: 32, b: 5, t: 15 }], 5, 15)).toBe(2);
    expect(an.verbundKapazitaet.get(a.id)).toEqual({ art: "werkstatt", arbeitsplaetze: 2 });
  });

  it("vier Durchläufe: für ein Rechteck gleich der bisherigen Regel", () => {
    for (const [b, t] of [[5, 15], [15, 5], [20, 15], [16, 31], [10, 45]]) {
      const alt = Math.max(Math.floor(b / 5) * Math.floor(t / 15), Math.floor(t / 5) * Math.floor(b / 15));
      expect(felderImVerbund([{ x: 0, y: 0, b, t }], 5, 15), `${b} × ${t}`).toBeGreaterThanOrEqual(alt);
    }
    expect(felderImVerbund([{ x: 0, y: 0, b: 5, t: 15 }], 5, 15)).toBe(1);
    expect(felderImVerbund([{ x: 0, y: 0, b: 20, t: 15 }], 5, 15)).toBe(4);
  });

  it("Tankstelle: 2 × 8 neben 2 × 8 ergibt eine Zapfsäule (4 × 8), vorgegebener Stand", () => {
    const { h } = grund();
    const a = setze(h, "tankstelle", { x: 40, y: 27, b: 2, t: 8 });
    setze(h, "tankstelle", { x: 42, y: 27, b: 2, t: 8 });
    const an = analysiereHof(h, ctx);
    expect(an.verbundKapazitaet.get(a.id)).toEqual({ art: "tankstelle", zapfsaeulen: 1 });
    expect(an.summe.zapfsaeulen).toBe(1);
  });
});

describe("Mindestmaß im Verbund (A3d-19, Kokos Entscheidung vom 28.11.2026)", () => {
  it("ein Anbau darf kleiner als das Mindestmaß sein, ein allein stehendes Rechteck nicht", () => {
    const { h, k } = grund();
    expect(bauen(h, k, "werkstatt", { x: 10, y: 27, b: 3, t: 15 }, ctx)).toEqual({ ok: false, fehler: "zuKlein" });
    baue(h, k, "werkstatt", { x: 10, y: 27, b: 7, t: 15 });
    const anbau = bauen(h, k, "werkstatt", { x: 17, y: 27, b: 3, t: 15 }, ctx);
    expect(anbau.ok).toBe(true);
    // 7 × 15 + 3 × 15 = 10 × 15: 2 statt 1 Arbeitsplatz
    const an = analysiereHof(h, ctx);
    expect(an.summe.werkstattArbeitsplaetze).toBe(2);
    // Ecke reicht nicht: ein kleines Rechteck nur an der Ecke ist kein Anbau
    expect(bauen(h, k, "werkstatt", { x: 20, y: 42, b: 3, t: 3 }, ctx)).toEqual({ ok: false, fehler: "zuKlein" });
  });

  it("ein Verbund, in den das Mindestmaß nicht passt, ist ein Fehler im Layout", () => {
    const { h } = grund();
    const a = setze(h, "werkstatt", { x: 10, y: 27, b: 2, t: 15 });
    setze(h, "werkstatt", { x: 12, y: 27, b: 2, t: 15 });
    expect(analysiereHof(h, ctx).fehler).toContainEqual({ code: "verbundZuKlein", bauteil: a.id });
  });

  it("Teilabriss ist gesperrt, wenn ein Teil unter dem Mindestmaß übrig bliebe", () => {
    const { h, k } = grund();
    const gross = baue(h, k, "werkstatt", { x: 10, y: 27, b: 5, t: 15 });
    const anbau = baue(h, k, "werkstatt", { x: 15, y: 27, b: 3, t: 15 });
    expect(teilabrissLaesstMindestmass(h, gross.id, ctx)).toBe(false);
    expect(teilabrissLaesstMindestmass(h, anbau.id, ctx)).toBe(true);
  });
});

describe("Halle im Verbund (A3d-5, A3d-18)", () => {
  /** Zwei Hallen 20 × 15 m nebeneinander südlich des Fahrwegs: 40 m Zufahrt im Norden. */
  function zweiHallen() {
    const { h, k } = grund();
    const a = baue(h, k, "halle", { x: 10, y: 27, b: 20, t: 15 });
    const b = baue(h, k, "halle", { x: 30, y: 27, b: 20, t: 15 });
    return { h, k, a, b };
  }

  it("zwei Hallen 20 × 15 mit 40 m Zufahrt: 11 Solobus-Plätze statt 5 + 5 (Platz 3,45 × 13,5 m)", () => {
    const { h, a, b } = zweiHallen();
    const an = analysiereHof(h, ctx);
    const solo = (id: number) => (an.kapazitaet.get(id) as { jeBauart: Record<string, number> }).jeBauart.Solo;
    // einzeln: ⌊20 / 3,45⌋ = 5 je Halle; Verbund: ⌊40 / 3,45⌋ = 11
    expect([solo(a.id), solo(b.id)]).toEqual([5, 5]);
    expect((an.verbundKapazitaet.get(a.id) as { jeBauart: Record<string, number> }).jeBauart.Solo).toBe(11);
    expect(fuhrparkGrenze(h, an, SOLO, cfg)).toBe(11);
  });

  it("L-Halle mit Zufahrt im Norden und Westen ergibt 10 Solobus-Plätze", () => {
    const { h, k } = grund();
    baue(h, k, "fahrweg", { x: 6, y: 27, b: 4, t: 35 }); // Fahrweg westlich der Hallen, an den Querweg angeschlossen
    const a = baue(h, k, "halle", { x: 10, y: 27, b: 20, t: 15 });
    baue(h, k, "halle", { x: 10, y: 42, b: 15, t: 20 });
    const an = analysiereHof(h, ctx);
    // West: Kante x = 10 von y 27 bis 62 = 35 m: ⌊35 / 3,45⌋ = 10 Streifen 13,5 m tief, alle im Verbund
    // Nord: 5; Summe der Teile: 5 + 5 = 10; Ergebnis 10
    expect((an.verbundKapazitaet.get(a.id) as { jeBauart: Record<string, number> }).jeBauart.Solo).toBe(10);
    expect(fuhrparkGrenze(h, an, SOLO, cfg)).toBe(10);
  });

  it("ein Teil ohne eigene Zufahrt ist über den Verbund erreichbar", () => {
    const { h, k } = grund();
    const a = baue(h, k, "halle", { x: 10, y: 27, b: 20, t: 15 });
    const b = baue(h, k, "halle", { x: 10, y: 42, b: 20, t: 15 }); // nur an Halle a
    const an = analysiereHof(h, ctx);
    expect(an.verbunden.has(b.id)).toBe(true);
    expect(an.fehler).toEqual([]);
    expect(an.verbundVon.get(b.id)!.id).toBe(a.id);
  });

  it("A3d-18: Busse teilen sich die Plätze des Verbunds; neue Busse bekommen die kleinste Id des Verbunds", () => {
    const { h, a, b } = zweiHallen();
    const an = analysiereHof(h, ctx);
    const bel: Belegung[] = Array.from({ length: 10 }, (_, i) => ({ busId: i + 1, platz: { art: "halle", id: i < 5 ? a.id : b.id }, mass: SOLO }));
    const frei = freiePlaetze(h, an, bel, SOLO, cfg);
    expect(frei.map((f) => f.platz)).toEqual([{ art: "halle", id: a.id }]);
    expect(frei[0].flaecheM2).toBeCloseTo(3.45 * 15, 9);
    bel.push({ busId: 11, platz: { art: "halle", id: a.id }, mass: SOLO });
    expect(freiePlaetze(h, an, bel, SOLO, cfg)).toEqual([]);
  });

  it("A3d-18: Abriss des Teils, in dem Busse stehen: Umzug in das verbleibende Teil, sonst gesperrt", () => {
    const { h, a, b } = zweiHallen();
    const drei: Belegung[] = [1, 2, 3].map((i) => ({ busId: i, platz: { art: "halle", id: a.id }, mass: SOLO }));
    expect(umzuegeBeimAbriss(h, a.id, drei, ctx)).toEqual(new Map([[1, { art: "halle", id: b.id }], [2, { art: "halle", id: b.id }], [3, { art: "halle", id: b.id }]]));
    expect(abrissErlaubt(h, a.id, drei, ctx)).toBe(true);
    // Sechs Busse: Halle b allein hat nur 5 Plätze, der Abriss ist gesperrt
    const sechs: Belegung[] = [1, 2, 3, 4, 5, 6].map((i) => ({ busId: i, platz: { art: "halle", id: i <= 3 ? a.id : b.id }, mass: SOLO }));
    expect(umzuegeBeimAbriss(h, a.id, sechs, ctx)).toBeNull();
    expect(abrissErlaubt(h, a.id, sechs, ctx)).toBe(false);
    // Abriss von b mit Bussen nur in a: kein Umzug, a reicht für 3
    expect(abrissErlaubt(h, b.id, drei, ctx)).toBe(true);
  });
});
