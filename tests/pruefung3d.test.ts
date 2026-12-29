import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, teilabrissLaesstMindestmass } from "../src/depot/analyse";
import { abreissen, bauen, ladeHof, laengsterBus, neuerHof, serialisiereHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { berechneWege } from "../src/depot/wege";
import { stellflaechenMuster, ungenutztM2 } from "../src/depot/stellflaeche";
import { abrissErlaubt, alleBusseHabenPlatz, baueMitBelegung, planeAbriss, schuetzeNachLaden, trenneTeile, umzuegeBeimAbriss, type Belegung } from "../src/fleet/plaetze";
import { t } from "../src/i18n";
import { beispielHof, katalogModelle } from "./helpers/markt";

// Regressionstests zu den Befunden der unabhängigen Prüfung am Ende von Etappe 3d (B1 bis B8, V3).
const cfg = config.betriebshof;
const MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [MINI, SOLO] };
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
const bus = (busId: number, x: number, y: number, id: number): Belegung => ({ busId, platz: { art: "flaeche", id, x, y }, mass: SOLO });

/**
 * Aufbau der Prüfung (B1): Tor im Westen, Stammweg x 4 bis 8, Stichwege nach Osten an die Flächen. Fläche A 100 × 17
 * (eine Reihe, Gasse y 23,5 bis 27), Fläche B 100 × 31 (ein Modul, Gasse y 40,5 bis 44). Mit `dritterStich` gibt es
 * auch einen Stichweg an der Gasse des Verbunds bei y 54 bis 57,5.
 */
function stapel(dritterStich: boolean) {
  const h = hof(), k = kasse();
  baue(h, k, "tor", { x: 0, y: 60, b: 4, t: 7 });
  baue(h, k, "fahrweg", { x: 4, y: 0, b: 4, t: 67 });
  baue(h, k, "fahrweg", { x: 8, y: 23, b: 4, t: 5 });
  baue(h, k, "fahrweg", { x: 8, y: 40, b: 4, t: 5 });
  if (dritterStich) baue(h, k, "fahrweg", { x: 8, y: 53, b: 4, t: 5 });
  const a = baue(h, k, "stellflaeche", { x: 12, y: 10, b: 100, t: 17 }, SOLO_PLATZ);
  const b = baue(h, k, "stellflaeche", { x: 12, y: 27, b: 100, t: 31 }, SOLO_PLATZ);
  return { h, k, a, b };
}

describe("B1: Verschmelzen senkt die erreichbaren Plätze nie (A3d-3, Kriterium 5)", () => {
  it("Verbund hätte nur 56 statt 28 + 56 erreichbare Plätze: die Flächen bleiben getrennt, 84 Plätze", () => {
    const { h, a, b } = stapel(false);
    // Handrechnung: A 28 Plätze (eine Reihe), B 56 (ein Modul); der Verbund 100 × 48 hätte 84 Plätze, davon nur 56 an angeschlossenen Gassen
    const ganz = stellflaechenMuster({ x: 12, y: 10, b: 100, t: 48 }, 3.45, 13.5, "senkrecht", cfg.stellflaeche.gassenbreiteM);
    expect(ganz.plaetze).toHaveLength(84);
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(a.id)!.teile).toEqual([a.id]);
    expect(an.verbundVon.get(b.id)!.teile).toEqual([b.id]);
    expect([an.flaechen.get(a.id)!.erreichbar, an.flaechen.get(b.id)!.erreichbar]).toEqual([28, 56]);
    expect(an.summe.flaechenplaetze).toBe(84);
    expect(an.warnungen.filter((w) => w.code === "gasseOhneAnschluss")).toEqual([]);
    expect(an.nichtVerschmolzenGrund.get(a.id)).toBe("form");
  });

  it("mit Anschluss an jeder Gasse des Verbunds verschmelzen die Flächen weiter: 84 Plätze, alle erreichbar", () => {
    const { h, a, b } = stapel(true);
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(b.id)!.teile).toEqual([a.id, b.id]);
    expect(an.flaechen.get(a.id)!.erreichbar).toBe(84);
    expect(an.summe.flaechenplaetze).toBe(84);
  });
});

describe("B2: Anbau, der eine verschmolzene Fläche zerlegen würde, bleibt eigenständig (A3d-17)", () => {
  it("Bus auf Platz 17 des Verbunds 60 × 40 behält seinen Platz, der L-förmige Anbau verschmilzt nicht", () => {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    const a = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 30, t: 40 }, SOLO_PLATZ);
    const b = baue(h, k, "stellflaeche", { x: 50, y: 0, b: 30, t: 40 }, SOLO_PLATZ);
    const belegt = [bus(1, 20 + 3.45 * 16, 0, a.id)];
    expect(analysiereHof(h, ctx).verbundVon.get(b.id)!.teile).toEqual([a.id, b.id]);
    const e = baueMitBelegung(h, k, "stellflaeche", { x: 80, y: 0, b: 30, t: 20 }, belegt, ctx, SOLO_PLATZ);
    expect(e.ok && e.eigenstaendig).toBe(true);
    const an = analysiereHof(h, ctx);
    expect(an.verbundVon.get(a.id)!.teile).toEqual([a.id, b.id]);
    expect(alleBusseHabenPlatz(h, an, belegt, cfg)).toBe(true);
    // ohne Busse wäre derselbe Anbau nicht eigenständig
    const h2 = hof(), k2 = kasse();
    for (const x of h.bauteile.filter((x) => x.id <= b.id)) baue(h2, k2, x.typ, x, x.typ === "stellflaeche" ? SOLO_PLATZ : undefined);
    const e2 = baueMitBelegung(h2, k2, "stellflaeche", { x: 80, y: 0, b: 30, t: 20 }, [], ctx, SOLO_PLATZ);
    expect(e2.ok && e2.eigenstaendig).toBe(false);
  });
});

describe("B3: Teilabriss des Teils mit der kleinsten Id einer verschmolzenen Fläche (A3d-11, A3d-13)", () => {
  it("Bus auf (12, 27) mit Bezug A: B allein hat dort einen Platz, der Abriss von A ist erlaubt und der Bezug wechselt auf B", () => {
    const { h, a, b } = stapel(true);
    const belegt = [bus(1, 12, 27, a.id)];
    expect(alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg)).toBe(true);
    expect(abrissErlaubt(h, a.id, belegt, ctx)).toBe(true);
    expect(umzuegeBeimAbriss(h, a.id, belegt, ctx)!.get(1)).toEqual({ art: "flaeche", id: b.id, x: 12, y: 27 });
    // Bus auf (12, 10): den Platz gibt es ohne A nicht mehr, der Abriss bleibt gesperrt
    expect(abrissErlaubt(h, a.id, [bus(1, 12, 10, a.id)], ctx)).toBe(false);
    // Abriss von B: der Bezug A bleibt, wenn A allein den Platz hat
    expect(umzuegeBeimAbriss(h, b.id, [bus(1, 12, 10, a.id)], ctx)!.size).toBe(0);
  });
});

describe("B4: Anbau unter dem Mindestmaß nur, wenn er tatsächlich verschmilzt (A3d-19)", () => {
  function flaeche60() {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    baue(h, k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, SOLO_PLATZ);
    return { h, k };
  }

  it("2 m breiter Streifen mit anderer Aufstellung verschmilzt nicht: zuKlein, nichts gebaut, nichts abgebucht", () => {
    const { h, k } = flaeche60();
    const vorher = { n: h.bauteile.length, konto: k.kontostandEur };
    expect(baueMitBelegung(h, k, "stellflaeche", { x: 80, y: 0, b: 2, t: 40 }, [], ctx, { ...SOLO_PLATZ, aufstellung: "laengs" })).toEqual({ ok: false, fehler: "zuKlein" });
    expect({ n: h.bauteile.length, konto: k.kontostandEur }).toEqual(vorher);
  });

  it("derselbe Streifen mit gleichen Einstellungen verschmilzt und wird gebaut", () => {
    const { h, k } = flaeche60();
    const e = baueMitBelegung(h, k, "stellflaeche", { x: 80, y: 0, b: 2, t: 40 }, [], ctx, SOLO_PLATZ);
    expect(e.ok).toBe(true);
    if (e.ok) expect(analysiereHof(h, ctx).verbundVon.get(e.bauteil.id)!.teile).toHaveLength(2);
  });

  it("ein Anbau, der wegen belegter Plätze eigenständig bliebe, darf nicht unter dem Mindestmaß sein", () => {
    const neu = () => {
      const h = hof(), k = kasse();
      baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
      baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
      // Fahrweg im Osten: die Gasse in x (y 13,5 bis 17) endet dort, mit und ohne Streifen im Westen
      baue(h, k, "fahrweg", { x: 80, y: 0, b: 4, t: 40 });
      const a = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, SOLO_PLATZ);
      return { h, k, a };
    };
    const streifen = { x: 18, y: 0, b: 2, t: 40 };
    // Verbund 62 × 40 beginnt bei x 18: die Plätze liegen bei 18 + 3,45 × n, der Platz (20, 0) gäbe es nicht mehr
    const { h, k, a } = neu();
    const vorher = h.bauteile.length;
    expect(baueMitBelegung(h, k, "stellflaeche", streifen, [bus(1, 20, 0, a.id)], ctx, SOLO_PLATZ)).toEqual({ ok: false, fehler: "zuKlein" });
    expect(h.bauteile).toHaveLength(vorher);
    // ohne Busse verschmilzt der Streifen: 34 Plätze, alle erreichbar
    const o = neu();
    const e = baueMitBelegung(o.h, o.k, "stellflaeche", streifen, [], ctx, SOLO_PLATZ);
    expect(e.ok && e.eigenstaendig).toBe(false);
    const an = analysiereHof(o.h, ctx);
    expect(an.verbundVon.get(o.a.id)!.teile).toHaveLength(2);
    expect(an.flaechen.get(o.a.id)!.erreichbar).toBe(34);
  });
});

describe("V3: Teilabriss und Mindestmaß sehen dieselben Verbünde wie die Analyse", () => {
  it("ein schmaler Anbau an A bleibt nach dem Abriss von A nicht mit B mit anderer Aufstellung verbunden", () => {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    const a = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 60, t: 40 }, SOLO_PLATZ);
    const c = baueMitBelegung(h, k, "stellflaeche", { x: 80, y: 0, b: 2, t: 40 }, [], ctx, SOLO_PLATZ);
    expect(c.ok).toBe(true);
    baue(h, k, "stellflaeche", { x: 82, y: 0, b: 40, t: 40 }, { ...SOLO_PLATZ, aufstellung: "laengs" });
    // Ohne A stünde der 2-m-Streifen allein; ohne die Bedingungen der Fläche sähe die Prüfung ihn im Verbund mit B
    expect(teilabrissLaesstMindestmass(h, a.id, ctx)).toBe(false);
  });
});

describe("Schutz belegter Plätze bei jeder Änderung am Hof (A3d-17, Korrektur nach der Abnahme von 3d)", () => {
  const stich = { x: 8, y: 53, b: 4, t: 5 };

  it("Fahrwegbau, durch den zwei Flächen verschmelzen würden: der Bus auf (12, 44) behält seinen Platz", () => {
    const { h, k, a, b } = stapel(false);
    const belegt = [bus(1, 12, 44, b.id)];
    expect(alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg)).toBe(true);
    const e = baueMitBelegung(h, k, "fahrweg", stich, belegt, ctx);
    expect(e.ok).toBe(true);
    const an = analysiereHof(h, ctx);
    expect(alleBusseHabenPlatz(h, an, belegt, cfg)).toBe(true);
    // nur eine der beiden Flächen trägt das Merkmal, beide bleiben ganz erreichbar
    expect(h.bauteile.filter((x) => x.eigenstaendig).map((x) => x.id)).toEqual([b.id]);
    expect([an.flaechen.get(a.id)!.erreichbar, an.flaechen.get(b.id)!.erreichbar]).toEqual([28, 56]);
    expect(e.ok && e.getrennt).toEqual([b.id]);
  });

  it("derselbe Fahrweg ohne Busse, oder mit einem Bus, dessen Platz bleibt: die Flächen verschmelzen, kein Merkmal", () => {
    for (const plaetze of [[], [[12, 10]]] as [number, number][][]) {
      const { h, k, a, b } = stapel(false);
      const belegt = plaetze.map(([x, y], i) => bus(i + 1, x, y, a.id));
      expect(baueMitBelegung(h, k, "fahrweg", stich, belegt, ctx).ok).toBe(true);
      expect(h.bauteile.some((x) => x.eigenstaendig)).toBe(false);
      expect(analysiereHof(h, ctx).verbundVon.get(b.id)!.teile).toEqual([a.id, b.id]);
    }
  });

  /** A und B (je 30 × 40) verschmelzen nur ohne D: Mit D bilden die drei Teile ein L und bleiben getrennt. */
  function lForm() {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    const a = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 30, t: 40 }, SOLO_PLATZ);
    const b = baue(h, k, "stellflaeche", { x: 50, y: 0, b: 30, t: 40 }, SOLO_PLATZ);
    const d = baue(h, k, "stellflaeche", { x: 80, y: 0, b: 30, t: 20 }, SOLO_PLATZ);
    return { h, k, a, b, d };
  }

  it("Abriss des leeren dritten Teils einer L-Form ist erlaubt, der Bus auf A behält seinen Platz", () => {
    const { h, k, a, b, d } = lForm();
    const belegt = [bus(1, 20, 3.45, a.id)];
    expect(alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg)).toBe(true);
    expect(abrissErlaubt(h, d.id, belegt, ctx)).toBe(true);
    // Die Prüfung selbst ändert nichts am Hof
    expect(h.bauteile.some((x) => x.eigenstaendig)).toBe(false);
    const plan = planeAbriss(h, d.id, belegt, ctx)!;
    expect(plan.umzug.size).toBe(0);
    expect(plan.getrennt).toEqual([b.id]);
    // So reißt der Editor ab: Merkmale setzen, dann das Teil entfernen
    trenneTeile(h, plan.getrennt);
    abreissen(h, k, d.id, cfg);
    const an = analysiereHof(h, ctx);
    expect(alleBusseHabenPlatz(h, an, belegt, cfg)).toBe(true);
    expect(an.verbundVon.get(a.id)!.teile).toEqual([a.id]);
    // ohne Bus auf A oder B wird nichts getrennt
    const frei = lForm();
    expect(planeAbriss(frei.h, frei.d.id, [], ctx)).toEqual({ umzug: new Map(), getrennt: [] });
  });

  it("ein Fahrweg, der eine belegte Fläche zerlegen würde, wird abgelehnt: nichts gebaut, nichts abgebucht", () => {
    // Nur der Stichweg bei y 53: verschmolzen sind 28 Plätze erreichbar, einzeln keiner. Mit dem Stichweg bei y 40
    // wären es einzeln 56, die Flächen trennen sich, und den Platz (12, 40,5) gäbe es nicht mehr.
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 60, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 4, t: 67 });
    baue(h, k, "fahrweg", stich);
    const a = baue(h, k, "stellflaeche", { x: 12, y: 10, b: 100, t: 17 }, SOLO_PLATZ);
    baue(h, k, "stellflaeche", { x: 12, y: 27, b: 100, t: 31 }, SOLO_PLATZ);
    const belegt = [bus(1, 12, 40.5, a.id)];
    expect(alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg)).toBe(true);
    const vorher = { bauteile: structuredClone(h.bauteile), konto: k.kontostandEur };
    expect(baueMitBelegung(h, k, "fahrweg", { x: 8, y: 40, b: 4, t: 5 }, belegt, ctx)).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect({ bauteile: h.bauteile, konto: k.kontostandEur }).toEqual(vorher);
    expect(t("editor.baufehler.belegterPlatz")).toContain("Bus");
    // Ein Bus, der schon vorher keinen gültigen Platz hatte, verhindert das Bauen nicht
    expect(baueMitBelegung(h, k, "fahrweg", { x: 8, y: 40, b: 4, t: 5 }, [bus(1, 13, 11, a.id)], ctx).ok).toBe(true);
  });
});

describe("Fehler 1: Gasse endet an der Fuge zweier aneinanderstoßender Fahrwege (A3d-10, A3d-16)", () => {
  /** Fläche 40 × 17 bei (20, 0), Gasse y 13,5 bis 17. Zubringer im Westen aus einem oder zwei Teilen, Fuge bei y. */
  function mitFuge(fuge: number, zweiter = true) {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 0, b: 4, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 12, t: 4 });
    const oben = baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: fuge });
    const unten = zweiter ? baue(h, k, "fahrweg", { x: 16, y: fuge, b: 4, t: 40 - fuge }) : null;
    const f = baue(h, k, "stellflaeche", { x: 20, y: 0, b: 40, t: 17 }, SOLO_PLATZ);
    return { h, k, f, oben, unten };
  }

  it("Fuge bei y 15 und bei y 14: alle 11 Plätze sind erreichbar und haben einen Weg", () => {
    for (const y of [15, 14]) {
      const { h, f, oben, unten } = mitFuge(y);
      const an = analysiereHof(h, ctx);
      expect(an.flaechen.get(f.id)!.erreichbar).toBe(11);
      expect(an.flaechen.get(f.id)!.anschlussAn).toEqual([[oben.id, unten!.id]]);
      expect(an.fehler).toEqual([]);
      expect(an.summe.flaechenplaetze).toBe(11);
      const wege = berechneWege(h, an, cfg).flaechenPlaetze;
      expect(wege.size).toBe(11);
      expect([...wege.values()].every((w) => Number.isFinite(w.laengeM))).toBe(true);
    }
  });

  it("die Wendewarnung nennt beide Fahrwege an der Fuge", () => {
    const { h, oben, unten } = mitFuge(15);
    const ids = analysiereHof(h, ctx).warnungen.filter((w) => w.code === "keineWendemoeglichkeit").map((w) => w.bauteil);
    expect(ids).toContain(oben.id);
    expect(ids).toContain(unten!.id);
  });

  it("ein durchgehender Fahrweg bleibt der einzige Anschluss", () => {
    const { h, f, oben } = mitFuge(40, false);
    expect(analysiereHof(h, ctx).flaechen.get(f.id)!.anschlussAn).toEqual([[oben.id]]);
  });

  it("nur 1,5 m Kontakt: weiter nicht angeschlossen", () => {
    const { h, f } = mitFuge(15, false);
    const an = analysiereHof(h, ctx);
    expect(an.flaechen.get(f.id)!.erreichbar).toBe(0);
    expect(an.fehler).toContainEqual({ code: "flaecheNichtErreichbar", bauteil: f.id });
  });

  it("West- und Ostende je nur teilweise gedeckt (1,5 m und 2 m): werden nicht zusammengezählt", () => {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 0, b: 4, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 64, t: 4 });
    // Gasse y 17,5 bis 21: Westen bis y 19, Osten ab y 19
    baue(h, k, "fahrweg", { x: 16, y: 4, b: 4, t: 15 });
    baue(h, k, "fahrweg", { x: 64, y: 4, b: 4, t: 27 });
    const ost = baue(h, k, "fahrweg", { x: 60, y: 19, b: 4, t: 4 });
    const f = baue(h, k, "stellflaeche", { x: 20, y: 4, b: 40, t: 17 }, SOLO_PLATZ);
    const an = analysiereHof(h, ctx);
    expect(an.verbunden.has(ost.id)).toBe(true);
    expect(an.flaechen.get(f.id)!.erreichbar).toBe(0);
  });

  /** Wie `stapel`, der dritte Stichweg besteht aber aus zwei Teilen mit der Fuge bei y 55 (Gasse des Verbunds y 54 bis 57,5). */
  function alterStand() {
    const s = stapel(false);
    baue(s.h, s.k, "fahrweg", { x: 8, y: 50, b: 4, t: 5 });
    baue(s.h, s.k, "fahrweg", { x: 8, y: 55, b: 4, t: 4 });
    return { ...s, h: ladeHof(serialisiereHof(s.h)) };
  }

  it("alter Spielstand, dessen Flächen jetzt verschmelzen würden: der Bus auf (12, 44) behält seinen Platz", () => {
    const { h, a, b } = alterStand();
    const belegt = [bus(1, 12, 44, b.id)];
    // ohne Schutz verschmelzen die Flächen, und den Platz gibt es nicht mehr
    expect(analysiereHof(h, ctx).verbundVon.get(b.id)!.teile).toEqual([a.id, b.id]);
    expect(alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg)).toBe(false);
    expect(schuetzeNachLaden(h, belegt, ctx)).toEqual([b.id]);
    const an = analysiereHof(h, ctx);
    expect(alleBusseHabenPlatz(h, an, belegt, cfg)).toBe(true);
    expect(an.summe.flaechenplaetze).toBe(84);
    // ein zweites Laden ändert nichts mehr
    expect(schuetzeNachLaden(ladeHof(serialisiereHof(h)), belegt, ctx)).toEqual([]);
  });

  it("ein Bus ohne gültigen Platz verhindert den Schutz der übrigen nicht; ist nichts zu schützen, bleibt der Hof gleich", () => {
    const verloren = bus(1, 13, 11, 1);
    const { h, a, b } = alterStand();
    verloren.platz.id = a.id;
    expect(schuetzeNachLaden(h, [verloren, bus(2, 12, 44, b.id)], ctx)).toEqual([b.id]);
    expect(alleBusseHabenPlatz(h, analysiereHof(h, ctx), [bus(2, 12, 44, b.id)], cfg)).toBe(true);
    for (const belegt of [[], [verloren], [bus(3, 12, 10, a.id)]]) {
      const x = alterStand().h, vorher = structuredClone(x);
      expect(schuetzeNachLaden(x, belegt, ctx)).toEqual([]);
      expect(x).toEqual(vorher);
    }
  });
});

describe("B5 bis B8: Hinweise, Beispielhof, Platzgröße, Texte", () => {
  it("B5: ungenutzte Restfläche 60 × 40 senkrecht: 2.400 − 34 × 3,45 × 13,5 − 60 × 3,5 = 606 m²", () => {
    const m = stellflaechenMuster({ x: 0, y: 0, b: 60, t: 40 }, 3.45, 13.5, "senkrecht", cfg.stellflaeche.gassenbreiteM);
    expect(ungenutztM2(m.ungenutzt)).toBe(606);
    expect(t("editor.flaeche.restHinweis", { m: "606" })).toContain("606 m²");
  });

  it("B6: Beispielhof unverändert: jedes Bauteil ein eigener Verbund, gültig, 7 Abstellplätze", async () => {
    const M = await katalogModelle();
    const h = beispielHof(M);
    const an = analysiereHof(h, { cfg, busse: [MINI, SOLO] });
    expect(an.verbuende.every((v) => v.teile.length === 1)).toBe(true);
    expect(an.verbuende).toHaveLength(h.bauteile.length);
    expect([an.gueltig, an.betriebsbereit]).toEqual([true, true]);
    expect(an.summe.flaechenplaetze).toBe(0);
    expect(an.summe.abstellplaetze).toBe(an.summe.stellplaetze + an.summe.hallenplaetze);
  });

  it("B7: längster Bus im Fuhrpark: Maße dieses Busses, bei gleicher Länge der breiteste", () => {
    expect(laengsterBus([])).toBeNull();
    expect(laengsterBus([{ laengeM: 12, breiteM: 2.55 }, { laengeM: 10.5, breiteM: 2.6 }])).toEqual({ laengeM: 12, breiteM: 2.55 });
    expect(laengsterBus([{ laengeM: 12, breiteM: 2.5 }, { laengeM: 12, breiteM: 2.55 }])).toEqual({ laengeM: 12, breiteM: 2.55 });
  });

  it("B8: unbekannte Platznummer kommt aus der Sprachdatei", () => {
    expect(t("platz.nrUnbekannt")).toBe("?");
  });
});
