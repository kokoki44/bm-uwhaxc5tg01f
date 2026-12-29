import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, hallenPlaetze, hallenPlaetzeImVerbund, hallenStreifenImVerbund, teilabrissLaesstMindestmass, verbundHallenPlaetze } from "../src/depot/analyse";
import { abreissen, bauen, busMasseAusKatalog, groessterJeBauart, ladeHof, laengsterBus, neuerHof, passtBus, platzbedarf, serialisiereHof, standardFlaeche, zukaufen, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import { enthaelt, ueberlappt, vereinige, type Rechteck, type Seite } from "../src/depot/rechteck";
import { berechneWege } from "../src/depot/wege";
import { stellflaechenMuster, ungenutztM2 } from "../src/depot/stellflaeche";
import { abrissErlaubt, aendereFlaeche, alleBusseHabenPlatz, anzahlUmgesetzt, baueMitBelegung, freiePlaetze, hallenplatzJeBus, loeseMerkmale, planeAbriss, planeFlaechenAenderung, schuetzeNachLaden, trenneTeile, platzNummer, platzVon, umzuegeBeimAbriss, wendeSchutzAn, zukaufenMitBelegung, type Belegung } from "../src/fleet/plaetze";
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
    // Kokos Entscheidung zu Schritt 8: A und B verschmelzen, ihre Reihen bleiben von Nord nach Süd (33 statt einzeln 22 Plätze)
    expect(plan.getrennt).toEqual([]);
    expect([...plan.fest!]).toEqual([[a.id, "y"], [b.id, "y"]]);
    // So reißt der Editor ab: Merkmale setzen, dann das Teil entfernen
    wendeSchutzAn(h, plan);
    abreissen(h, k, d.id, cfg);
    const an = analysiereHof(h, ctx);
    expect(alleBusseHabenPlatz(h, an, belegt, cfg)).toBe(true);
    expect(an.verbundVon.get(a.id)!.teile).toEqual([a.id, b.id]);
    expect(an.flaechen.get(a.id)!.erreichbar).toBe(33);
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

describe("Fehler 2: Teilabriss, Busse auf dem Rest rücken auf den nächsten freien Platz (A3d-13)", () => {
  /** Flächen 30 × 40 nebeneinander ab x 20, Fahrweg im Westen und Süden: verschmolzen Plätze alle 3,45 m bei y 0 und 17. */
  function reihe(anzahl = 2) {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
    baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 40 });
    const teile = Array.from({ length: anzahl }, (_, i) => baue(h, k, "stellflaeche", { x: 20 + 30 * i, y: 0, b: 30, t: 40 }, SOLO_PLATZ));
    expect(analysiereHof(h, ctx).verbundVon.get(teile[0].id)!.teile).toHaveLength(anzahl);
    return { h, k, teile };
  }
  const xVon = (spalte: number) => 20 + 3.45 * spalte;
  /** Plätze des Verbunds, die ganz zwischen x = von und x = bis liegen, erst die Nordreihe, dann die Südreihe. */
  const plaetzeZwischen = (von: number, bis: number) =>
    [0, 17].flatMap((y) => Array.from({ length: 26 }, (_, i) => xVon(i)).filter((x) => x >= von && x + 3.45 <= bis).map((x) => [x, y] as const));
  /** Hof und Belegung nach dem Abriss, wie im Editor. */
  function nachAbriss(h: Betriebshof, id: number, belegt: Belegung[]) {
    const plan = planeAbriss(h, id, belegt, ctx);
    if (!plan) return null;
    const danach: Betriebshof = { ...h, bauteile: h.bauteile.filter((b) => b.id !== id) };
    trenneTeile(danach, plan.getrennt);
    const neu = belegt.map((b) => ({ ...b, platz: plan.umzug.get(b.busId) ?? b.platz }));
    expect(alleBusseHabenPlatz(danach, analysiereHof(danach, ctx), neu, cfg)).toBe(true);
    expect(new Set(neu.map((b) => JSON.stringify(b.platz))).size).toBe(belegt.length);
    return { plan, neu };
  }

  it("Bus ganz auf dem Rest: Abriss erlaubt, der Bus rückt auf den nächsten freien Platz", () => {
    const { h, teile: [a, c] } = reihe();
    const e = nachAbriss(h, a.id, [bus(1, xVon(9), 0, a.id)])!; // x 51,05
    expect(e.plan.umzug.get(1)).toEqual({ art: "flaeche", id: c.id, x: 50, y: 0 });
    expect(e.plan.getrennt).toEqual([]);
    expect(anzahlUmgesetzt(e.plan.umzug, [bus(1, xVon(9), 0, a.id)])).toBe(1);
    // auch in die andere Richtung: jeder der 16 Plätze ganz auf A
    const aufA = plaetzeZwischen(20, 50);
    expect(aufA).toHaveLength(16);
    for (const [x, y] of aufA) expect(abrissErlaubt(h, c.id, [bus(1, x, y, a.id)], ctx), `${x}, ${y}`).toBe(true);
  });

  it("11 Busse auf dem Rest finden alle einen Platz, für 12 reicht er nicht", () => {
    const { h, teile: [a] } = reihe();
    const belegt = plaetzeZwischen(50, 80).map(([x, y], i) => bus(i + 1, x, y, a.id));
    expect(nachAbriss(h, a.id, belegt.slice(0, 11))).not.toBeNull();
    expect(planeAbriss(h, a.id, belegt.slice(0, 12), ctx)).toBeNull();
  });

  it("Bus über der Fuge oder auf dem abgerissenen Teil: gesperrt, obwohl auf dem Rest Plätze frei sind", () => {
    const { h, teile: [a, c] } = reihe();
    const ueberFuge = [bus(1, xVon(8), 0, a.id)]; // x 47,6 bis 51,05
    expect(abrissErlaubt(h, a.id, ueberFuge, ctx)).toBe(false);
    expect(abrissErlaubt(h, c.id, ueberFuge, ctx)).toBe(false);
    expect(abrissErlaubt(h, c.id, [bus(1, xVon(12), 17, a.id)], ctx)).toBe(false);
  });

  it("ein Bus mit deckungsgleichem Platz bleibt stehen und wird nicht verdrängt, egal welche Nummer er hat", () => {
    const { h, teile: [a, c] } = reihe();
    // A allein hat Plätze bei (20, 3,45 × n). Bus 2 steht auf (20, 0) und bleibt; Bus 1 auf (23,45, 0) käme sonst dorthin
    const belegt = [bus(1, xVon(1), 0, a.id), bus(2, 20, 0, a.id)];
    const e = nachAbriss(h, c.id, belegt)!;
    expect(e.plan.umzug.has(2)).toBe(false);
    expect(e.plan.umzug.get(1)).toMatchObject({ x: 20, y: 3.45 });
    expect(anzahlUmgesetzt(e.plan.umzug, belegt)).toBe(1);
  });

  it("die Reihenfolge der Belegung ändert das Ergebnis nicht", () => {
    const { h, teile: [a] } = reihe();
    const belegt = plaetzeZwischen(50, 80).slice(0, 11).map(([x, y], i) => bus(i + 1, x, y, a.id));
    const sortiert = (m: Map<number, unknown>) => [...m].sort(([p], [q]) => p - q);
    expect(sortiert(planeAbriss(h, a.id, [...belegt].reverse(), ctx)!.umzug)).toEqual(sortiert(planeAbriss(h, a.id, belegt, ctx)!.umzug));
  });

  it("der Rest zerfällt in zwei Flächen: alle 22 Plätze lassen sich füllen, 23 Busse nicht", () => {
    const { h, teile: [a, m, c] } = reihe(3);
    // Frei gewählt liefen die Reihen seit Schritt 8 von Nord nach Süd (55 statt 52 Plätze); der Test braucht das Muster von `reihe`
    for (const x of [a, m, c]) x.reihenFest = "x";
    const aufA = plaetzeZwischen(20, 50), aufC = plaetzeZwischen(80, 110);
    expect([aufA.length, aufC.length]).toEqual([16, 16]);
    // 16 Busse auf A, 6 auf C: Fünf Busse müssen von A nach C wechseln, erst dann passen alle
    const belegt = [...aufA, ...aufC.slice(0, 7)].map(([x, y], i) => bus(i + 1, x, y, a.id));
    const e = nachAbriss(h, m.id, belegt.slice(0, 22))!;
    const je = (id: number) => e.neu.filter((b) => b.platz.id === id).length;
    expect([je(a.id), je(c.id)]).toEqual([11, 11]);
    expect(planeAbriss(h, m.id, belegt, ctx)).toBeNull();
  });

  it("ein Bus, der auf keinen Platz des Rests passt, sperrt den Abriss", () => {
    const { h, teile: [a] } = reihe();
    const gelenk: Belegung = { ...bus(1, xVon(10), 0, a.id), mass: { laengeM: 18.1, breiteM: 2.55, bauart: "Gelenk" } };
    expect(planeAbriss(h, a.id, [gelenk], ctx)).toBeNull();
  });

  it("Meldung: nur Busse mit neuer Lage zählen; Einzahl und Mehrzahl", () => {
    // B3: Der Bezug wechselt auf B, der Bus bleibt stehen
    const { h, a } = stapel(true);
    const steht = [bus(1, 12, 27, a.id)];
    const umzug = planeAbriss(h, a.id, steht, ctx)!.umzug;
    expect(umzug.size).toBe(1);
    expect(anzahlUmgesetzt(umzug, steht)).toBe(0);
    // Halle: Dort hat ein Bus keinen festen Platz, nur das Teil wechselt (A3d-18)
    expect(anzahlUmgesetzt(new Map([[1, { art: "halle", id: 2 }]]), [{ busId: 1, platz: { art: "halle", id: 1 }, mass: SOLO }])).toBe(0);
    expect(t("editor.umgesetztEins")).toBe("1 Bus wurde auf einen anderen Platz umgesetzt.");
    expect(t("editor.umgesetzt", { n: 3 })).toBe("3 Busse wurden auf andere Plätze umgesetzt.");
  });
});

describe("Fehler 3: Platzgröße oder Aufstellung ändern, Plätze vorher und nachher (A3d-13)", () => {
  const GROSS: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 16.5, aufstellung: "senkrecht" }; // 15-m-Bus
  /** Tor im Westen, Stammweg x 16 bis 20 (auf Wunsch weggelassen), Flächen nach Vorgabe. */
  function mit(flaechen: [Rechteck, FlaechenWahl][], anschluss = true) {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 60, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 60, b: 196, t: 7 });
    if (anschluss) baue(h, k, "fahrweg", { x: 16, y: 0, b: 4, t: 60 });
    return { h, k, f: flaechen.map(([r, w]) => baue(h, k, "stellflaeche", r, w)) };
  }
  const zahlen = (n: number, erreichbar = n) => ({ alle: n, erreichbar });

  it("Verbund 40 × 17 aus zwei Teilen auf 15-m-Busse: 11 auf 0, gesperrt, der Hof bleibt unverändert", () => {
    const { h, f } = mit([[{ x: 20, y: 0, b: 20, t: 17 }, SOLO_PLATZ], [{ x: 40, y: 0, b: 20, t: 17 }, SOLO_PLATZ]]);
    const vorher = structuredClone(h);
    for (const b of f) expect(planeFlaechenAenderung(h, b.id, GROSS, ctx)).toEqual({ vorher: zahlen(11), nachher: zahlen(0), gesperrt: true, warnen: false });
    expect(h).toEqual(vorher);
  });

  it("40 × 34 auf 15-m-Busse: 22 auf 11, Warnung; zurück auf 12 m: 11 auf 22, keine Warnung", () => {
    const { h, f: [a] } = mit([[{ x: 20, y: 0, b: 40, t: 34 }, SOLO_PLATZ]]);
    expect(planeFlaechenAenderung(h, a.id, GROSS, ctx)).toEqual({ vorher: zahlen(22), nachher: zahlen(11), gesperrt: false, warnen: true });
    expect(aendereFlaeche(h, a.id, GROSS, [], ctx)).toBe(true);
    expect(planeFlaechenAenderung(h, a.id, SOLO_PLATZ, ctx)).toEqual({ vorher: zahlen(11), nachher: zahlen(22), gesperrt: false, warnen: false });
    // unverändert: keine Warnung
    expect(planeFlaechenAenderung(h, a.id, GROSS, ctx)).toMatchObject({ gesperrt: false, warnen: false });
  });

  it("Fläche ohne Anschluss: Muster 22 auf 11, erreichbar 0 vorher und nachher: nicht gesperrt, Warnung", () => {
    const { h, f: [a] } = mit([[{ x: 20, y: 0, b: 40, t: 34 }, SOLO_PLATZ]], false);
    expect(planeFlaechenAenderung(h, a.id, GROSS, ctx)).toEqual({ vorher: zahlen(22, 0), nachher: zahlen(11, 0), gesperrt: false, warnen: true });
  });

  it("alle Gassen verlieren ihren Anschluss (Aufstellung längs, Fahrweg nur im Westen): gesperrt, obwohl Plätze hineinpassen", () => {
    const { h, f: [a] } = mit([[{ x: 20, y: 0, b: 40, t: 34 }, SOLO_PLATZ]]);
    expect(planeFlaechenAenderung(h, a.id, { ...SOLO_PLATZ, aufstellung: "laengs" }, ctx)).toEqual({ vorher: zahlen(22), nachher: zahlen(18, 0), gesperrt: true, warnen: false });
  });

  it("verschmilzt die Fläche durch die Änderung mit dem Nachbarn, zählt der Nachbar vorher und nachher", () => {
    // A 30 × 40 für 12 m und C 30 × 40 für 15 m, je 11 Plätze, Gassen von Nord nach Süd; verschmolzen 34
    const { h, k, f: [, c] } = mit([[{ x: 20, y: 0, b: 30, t: 40 }, SOLO_PLATZ], [{ x: 50, y: 0, b: 30, t: 40 }, GROSS]]);
    baue(h, k, "fahrweg", { x: 20, y: 40, b: 60, t: 4 });
    expect(planeFlaechenAenderung(h, c.id, SOLO_PLATZ, ctx)).toEqual({ vorher: zahlen(22), nachher: zahlen(34), gesperrt: false, warnen: false });
  });

  it("zerlegt die Änderung den Verbund des Nachbarn, zählt dessen Verlust mit: Warnung", () => {
    // A und B verschmolzen (34 Plätze). D (30 × 20, 8 Plätze) hat andere Plätze; mit gleichen entsteht eine L-Form
    const { h, k, f: [a, b, d] } = mit([[{ x: 20, y: 0, b: 30, t: 40 }, SOLO_PLATZ], [{ x: 50, y: 0, b: 30, t: 40 }, SOLO_PLATZ], [{ x: 80, y: 0, b: 30, t: 20 }, GROSS]]);
    baue(h, k, "fahrweg", { x: 20, y: 40, b: 60, t: 4 });
    baue(h, k, "fahrweg", { x: 110, y: 0, b: 4, t: 60 });
    expect(analysiereHof(h, ctx).verbundVon.get(b.id)!.teile).toEqual([a.id, b.id]);
    expect(planeFlaechenAenderung(h, d.id, SOLO_PLATZ, ctx)).toEqual({ vorher: zahlen(42), nachher: zahlen(30), gesperrt: false, warnen: true });
  });

  it("andere Bauteile haben keine Platzgröße", () => {
    const { h } = mit([]);
    expect(planeFlaechenAenderung(h, h.bauteile[0].id, GROSS, ctx)).toBeNull();
  });
});

describe("Verschmelzen mit Wahl der Ausrichtung (A3d-9a, A3d-17, Korrektur nach der Abnahme von 3d)", () => {
  const STANDARD: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" };
  type Seiten = { n?: boolean; w?: boolean; s?: boolean };
  /** Fahrweg im Westen der Flächen (x 16 bis 20), am Querweg im Norden angeschlossen. */
  const WEST: Rechteck = { x: 16, y: 4, b: 4, t: 150 };
  /**
   * Tor im Nordwesten, Stammweg x 4 bis 8, Flächen ab (20, 10). Fahrwege liegen nur an den genannten Seiten der Flächen an.
   * Der Weg im Norden reicht bis an die Flächen (y 4 bis 10), der im Süden liegt direkt unter ihnen.
   */
  function anlage(teile: Rechteck[], seiten: Seiten, wahl: FlaechenWahl = SOLO_PLATZ) {
    const h = hof(200, 170), k = kasse();
    baue(h, k, "tor", { x: 0, y: 0, b: 4, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 16, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 4, b: 4, t: 150 });
    if (seiten.w) baue(h, k, "fahrweg", WEST);
    if (seiten.n) baue(h, k, "fahrweg", { x: 20, y: 0, b: 60, t: 10 });
    const f = teile.map((r) => baue(h, k, "stellflaeche", r, wahl));
    const unten = Math.max(...teile.map((r) => r.y + r.t));
    if (seiten.s) baue(h, k, "fahrweg", { x: seiten.w ? 20 : 8, y: unten, b: seiten.w ? 60 : 72, t: 4 });
    return { h, k, f };
  }
  const uebereinander = (n: number): Rechteck[] => Array.from({ length: n }, (_, i) => ({ x: 20, y: 10 + 40 * i, b: 40, t: 40 }));
  const nebeneinander: Rechteck[] = [{ x: 20, y: 10, b: 30, t: 40 }, { x: 50, y: 10, b: 30, t: 40 }];
  /** Teile je Verbund und erreichbare Plätze des ganzen Hofs. */
  const ergebnis = (h: Betriebshof) => {
    const an = analysiereHof(h, ctx);
    return [[...an.flaechen.keys()].map((id) => an.verbundVon.get(id)!.teile.length), an.summe.flaechenplaetze];
  };
  const alleDa = (h: Betriebshof, belegt: Belegung[]) => alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg);

  it("40 × 40 übereinander, Fahrweg nur im Westen: eine Fläche mit 55 Plätzen, mit Standardplätzen 44", () => {
    // Reihen von West nach Ost, Tiefe 80 m: 2 × 30,5 + 17 = 78 m, 5 Reihen zu 11; mit 15 m: 2 × 33,5 = 67 m, 4 Reihen zu 11
    expect(ergebnis(anlage(uebereinander(2), { w: true }).h)).toEqual([[2], 55]);
    expect(ergebnis(anlage(uebereinander(2), { w: true }, STANDARD).h)).toEqual([[2], 44]);
  });

  it("30 × 40 nebeneinander, Fahrweg nur im Süden: 33 statt 22 Plätze, bei beiden Platzgrößen", () => {
    // Reihen von Nord nach Süd, Tiefe 60 m: 30,5 + 17 = 47,5 m, mit 15 m 33,5 + 18,5 = 52 m, je 3 Reihen zu 11
    for (const w of [SOLO_PLATZ, STANDARD]) expect(ergebnis(anlage(nebeneinander, { s: true }, w).h)).toEqual([[2], 33]);
  });

  it("drei 40 × 40 übereinander, Fahrweg im Westen: eine Fläche mit 77 Plätzen", () => {
    expect(ergebnis(anlage(uebereinander(3), { w: true }).h)).toEqual([[3], 77]);
  });

  it("Gegenproben: 30 × 40 nebeneinander mit Fahrweg im Westen bleibt bei 34, 40 × 40 übereinander mit Fahrweg im Süden bei 46", () => {
    expect(ergebnis(anlage(nebeneinander, { w: true }).h)).toEqual([[2], 34]);
    expect(ergebnis(anlage(uebereinander(2), { s: true }).h)).toEqual([[2], 46]);
  });

  it("die Baureihenfolge ändert nichts; Teile mit verschiedener eigener Ausrichtung kennen nur die der langen Seite des Ganzen", () => {
    expect(ergebnis(anlage(uebereinander(3).reverse(), { w: true }).h)).toEqual([[3], 77]);
    expect(ergebnis(anlage(nebeneinander.slice().reverse(), { s: true }).h)).toEqual([[2], 33]);
    // 40 × 20 (Reihen von West nach Ost) über 40 × 60 (Reihen von Nord nach Süd): kein gemeinsamer Vorschlag, mit Weg im Westen
    // hätte das Ganze (Reihen von Nord nach Süd) keinen erreichbaren Platz, die Teile bleiben getrennt
    expect(ergebnis(anlage([{ x: 20, y: 10, b: 40, t: 20 }, { x: 20, y: 30, b: 40, t: 60 }], { w: true }).h)).toEqual([[1, 1], 11]);
  });

  it("Kapazität, Muster und Wege nutzen dieselbe Ausrichtung", () => {
    const { h, f: [a] } = anlage(uebereinander(2), { w: true });
    const an = analysiereHof(h, ctx);
    expect(an.flaechen.get(a.id)!.muster.gassen.every((g) => g.b === 40 && g.t === 3.5)).toBe(true);
    expect((an.verbundKapazitaet.get(a.id) as { plaetze: number }).plaetze).toBe(55);
    expect(berechneWege(h, an, cfg).flaechenPlaetze.size).toBe(55);
  });

  it("alter Stand 40 × 40 übereinander mit Fahrweg im Westen und Süden, Bus belegt: beim Laden bleiben 46 Plätze und der Bus", () => {
    const { h: neu, f: [a, b] } = anlage(uebereinander(2), { w: true, s: true });
    expect(ergebnis(neu)).toEqual([[2], 55]);
    // Bisherige Reihen von Nord nach Süd: Platz 2 bei (20, 13,45), ein Platz der zweiten Reihe im Teil b bei (37, 10 + 20 × 3,45)
    for (const belegt of [[bus(1, 20, 13.45, a.id)], [bus(1, 20, 13.45, a.id), bus(2, 37, 79, a.id)]]) {
      const h = ladeHof(serialisiereHof(neu));
      expect(alleDa(h, belegt)).toBe(false);
      expect(schuetzeNachLaden(h, belegt, ctx)).toEqual([]);
      expect(h.bauteile.filter((x) => x.reihenFest).map((x) => [x.id, x.reihenFest])).toEqual([[a.id, "y"], [b.id, "y"]]);
      expect([ergebnis(h), alleDa(h, belegt)]).toEqual([[[2], 46], true]);
      // Speichern und Laden mit Feld; ein zweites Laden ändert nichts mehr
      const wieder = ladeHof(serialisiereHof(h));
      expect(wieder).toEqual(h);
      schuetzeNachLaden(wieder, belegt, ctx);
      expect(wieder).toEqual(h);
    }
    // ohne Bus kein Merkmal
    const leer = ladeHof(serialisiereHof(neu));
    schuetzeNachLaden(leer, [], ctx);
    expect(leer).toEqual(neu);
  });

  it("alter Stand mit zwei getrennten Flächen, die heute verschmelzen: eine bleibt eigenständig, der Bus bleibt", () => {
    const { h, f: [, b] } = anlage(uebereinander(2), { w: true });
    // Teil b allein beginnt bei y 50, verschmolzen liegen die Reihen bei 10, 27, 40,5, 57,5 und 71
    const belegt = [bus(1, 20, 50, b.id)];
    expect(alleDa(h, belegt)).toBe(false);
    expect(schuetzeNachLaden(h, belegt, ctx)).toEqual([b.id]);
    expect(h.bauteile.some((x) => x.reihenFest)).toBe(false);
    expect([ergebnis(h), alleDa(h, belegt)]).toEqual([[[1, 1], 44], true]);
  });

  it("mehrere Flächen beim Laden: jede bekommt den Schutz, der ihr hilft", () => {
    // Links wie oben (Reihen festhalten), rechts zwei Flächen, die bisher getrennt waren (eine bleibt eigenständig)
    const { h, k, f: [a, b] } = anlage(uebereinander(2), { w: true, s: true });
    baue(h, k, "fahrweg", { x: 80, y: 0, b: 4, t: 150 });
    const c = baue(h, k, "stellflaeche", { x: 84, y: 10, b: 40, t: 40 }, SOLO_PLATZ);
    const d = baue(h, k, "stellflaeche", { x: 84, y: 50, b: 40, t: 40 }, SOLO_PLATZ);
    const belegt = [bus(1, 20, 13.45, a.id), bus(2, 84, 50, d.id)];
    expect(schuetzeNachLaden(h, belegt, ctx)).toEqual([d.id]);
    expect(h.bauteile.filter((x) => x.reihenFest).map((x) => x.id)).toEqual([a.id, b.id]);
    expect(alleDa(h, belegt)).toBe(true);
    expect(analysiereHof(h, ctx).verbundVon.get(c.id)!.teile).toEqual([c.id]);
  });

  it("Fahrwegbau, der das Muster drehen würde: Der Bus bleibt, die Fläche bleibt verschmolzen; ohne Bus dreht es sich", () => {
    const { h, k, f: [a, b] } = anlage(uebereinander(2), { n: true });
    const belegt = [bus(1, 20, 13.45, a.id)];
    expect([ergebnis(h), alleDa(h, belegt)]).toEqual([[[2], 46], true]);
    const e = baueMitBelegung(h, k, "fahrweg", WEST, belegt, ctx);
    expect(e.ok && [e.getrennt, [...e.fest!]]).toEqual([[], [[a.id, "y"], [b.id, "y"]]]);
    expect([ergebnis(h), alleDa(h, belegt)]).toEqual([[[2], 46], true]);
    const leer = anlage(uebereinander(2), { n: true });
    const o = baueMitBelegung(leer.h, leer.k, "fahrweg", WEST, [], ctx);
    expect(o.ok && o.fest).toBeUndefined();
    expect(ergebnis(leer.h)).toEqual([[2], 55]);
  });

  it("Abriss eines Fahrwegs, der das Muster drehen würde: erlaubt, die Reihen bleiben", () => {
    // Stichwege im Westen an den drei Gassen der Reihen von West nach Ost (55 Plätze), dazu ein Weg im Norden (46). Ohne den
    // dritten Stichweg sind es 44, das Muster würde sich drehen; einzeln wären es nur 22.
    const { h, k, f: [a, b] } = anlage(uebereinander(2), { n: true });
    const [, , dritter] = [23, 53, 84].map((y) => baue(h, k, "fahrweg", { x: 8, y, b: 12, t: 5 }));
    expect(ergebnis(h)).toEqual([[2], 55]);
    const belegt = [bus(1, 20, 27, a.id)];
    expect(alleDa(h, belegt)).toBe(true);
    const plan = planeAbriss(h, dritter.id, belegt, ctx)!;
    expect(plan).toEqual({ umzug: new Map(), getrennt: [], fest: new Map([[a.id, "x"], [b.id, "x"]]) });
    wendeSchutzAn(h, plan);
    abreissen(h, k, dritter.id, cfg);
    expect([ergebnis(h), alleDa(h, belegt)]).toEqual([[[2], 44], true]);
  });

  it("Abriss des Teils, das die Form zum L macht: Verschöbe das neue Rechteck den Bus, bleiben die Flächen getrennt", () => {
    const { h, k, f: [a, b] } = anlage([...uebereinander(2), { x: 60, y: 50, b: 20, t: 40 }], { n: true, w: true });
    expect(ergebnis(h)).toEqual([[1, 1, 1], 44]);
    const dritte = h.bauteile[h.bauteile.length - 1];
    const belegt = [bus(1, 20, 50, b.id)];
    expect(alleDa(h, belegt)).toBe(true);
    const plan = planeAbriss(h, dritte.id, belegt, ctx)!;
    expect(plan.umzug.size).toBe(0);
    wendeSchutzAn(h, plan);
    abreissen(h, k, dritte.id, cfg);
    expect([ergebnis(h), alleDa(h, belegt), a.eigenstaendig ?? b.eigenstaendig]).toEqual([[[1, 1], 44], true, true]);
  });

  it("Abriss des Fahrwegs, an dem die Reihen hängen, bleibt gesperrt; der andere darf weg", () => {
    const { h, k, f: [a] } = anlage(uebereinander(2), { n: true });
    const belegt = [bus(1, 20, 13.45, a.id)];
    baueMitBelegung(h, k, "fahrweg", WEST, belegt, ctx);
    const [nord, west] = [h.bauteile.find((x) => x.typ === "fahrweg" && x.t === 10)!, h.bauteile.find((x) => x.typ === "fahrweg" && x.x === 16)!];
    expect(abrissErlaubt(h, nord.id, belegt, ctx)).toBe(false);
    expect(abrissErlaubt(h, west.id, belegt, ctx)).toBe(true);
  });

  it("ein neues Teil ohne Merkmal richtet sich nach den Teilen mit Merkmal; nur innerhalb eines Verbunds hat es Wirkung", () => {
    const { h, k, f: [a, b] } = anlage(uebereinander(2), { n: true });
    const belegt = [bus(1, 20, 13.45, a.id)];
    baueMitBelegung(h, k, "fahrweg", WEST, belegt, ctx);
    const e = baueMitBelegung(h, k, "stellflaeche", { x: 20, y: 90, b: 40, t: 40 }, belegt, ctx, SOLO_PLATZ);
    // 2 Reihen zu ⌊120 / 3,45⌋ = 34, mindestens so viele wie einzeln (66); frei gewählt wären es 77
    expect(e.ok && [e.eigenstaendig, e.fest, e.bauteil.reihenFest]).toEqual([false, undefined, undefined]);
    expect([ergebnis(h), alleDa(h, belegt)]).toEqual([[[3], 68], true]);
    // einander widersprechende Merkmale gelten nicht
    b.reihenFest = "x";
    expect(ergebnis(h)).toEqual([[3], 77]);
    // Ein Teil allein folgt seiner eigenen langen Seite
    const allein = anlage(uebereinander(1), { w: true });
    allein.f[0].reihenFest = "y";
    expect(ergebnis(allein.h)).toEqual([[1], 22]);
  });

  it("neue Aufstellung oder Platzgröße löst die festgehaltenen Reihen, dieselbe Wahl nicht", () => {
    const { h, k, f: [a] } = anlage(uebereinander(2), { n: true });
    baueMitBelegung(h, k, "fahrweg", WEST, [bus(1, 20, 13.45, a.id)], ctx);
    expect(aendereFlaeche(h, a.id, SOLO_PLATZ, [bus(1, 20, 13.45, a.id)], ctx)).toBe(true);
    expect(ergebnis(h)).toEqual([[2], 46]);
    expect(planeFlaechenAenderung(h, a.id, STANDARD, ctx)).toMatchObject({ vorher: { erreichbar: 46 }, nachher: { erreichbar: 46 } });
    expect(aendereFlaeche(h, a.id, STANDARD, [], ctx)).toBe(true);
    expect(h.bauteile.some((x) => "reihenFest" in x)).toBe(false);
  });

  it("Speichern: Feld fehlt, wenn es nicht gesetzt ist; ungültiger Wert wird abgelehnt; Version bleibt 2", () => {
    const { h, f: [a] } = anlage(uebereinander(2), { w: true });
    expect(serialisiereHof(h)).not.toContain("reihenFest");
    expect(ladeHof(serialisiereHof(h))).toEqual(h);
    a.reihenFest = "x";
    expect(ladeHof(serialisiereHof(h))).toEqual(h);
    expect(h.version).toBe(2);
    const kaputt = JSON.parse(serialisiereHof(h));
    kaputt.bauteile.find((x: { id: number }) => x.id === a.id).reihenFest = "quer";
    expect(() => ladeHof(kaputt)).toThrow(/Stellplatzfläche ungültig/);
  });

  /** Grundregel A3d-3: Ein Verbund hat mindestens so viele erreichbare Plätze wie seine Teile einzeln, auch mit festen Reihen. */
  const mindestensDieTeile = (h: Betriebshof) => {
    const an = analysiereHof(h, ctx);
    const einzeln = analysiereHof({ ...h, bauteile: h.bauteile.map((b) => ({ ...b, eigenstaendig: true })) }, ctx).flaechen;
    for (const [id, fl] of an.flaechen)
      expect(fl.erreichbar).toBeGreaterThanOrEqual(an.verbundVon.get(id)!.teile.reduce((n, x) => n + einzeln.get(x)!.erreichbar, 0));
    return an.summe.flaechenplaetze;
  };

  it("Zufallsprobe: Bau und Abriss nehmen keinem Bus seinen Platz", () => {
    let s = 11;
    const z = (n: number) => {
      s = (s + 0x6d2b79f5) | 0;
      let x = Math.imul(s ^ (s >>> 15), 1 | s);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % n;
    };
    let fest = 0, gedreht = 0;
    for (let i = 0; i < 40; i++) {
      const [sp, ze, B, T] = [1 + z(2), 1 + z(3), 24 + z(22), 20 + z(25)];
      const teile = Array.from({ length: sp * ze }, (_, j) => ({ x: 20 + B * (j % sp), y: 10 + T * Math.floor(j / sp), b: B, t: T })).filter((r) => r.y + r.t <= 150);
      const { h, k } = anlage(teile, { n: true }, { ...SOLO_PLATZ, aufstellung: z(2) ? "senkrecht" : "laengs" });
      const richtung = () => [...analysiereHof(h, ctx).flaechen.values()].map((x) => x.reihen).join();
      const frei = freiePlaetze(h, analysiereHof(h, ctx), [], SOLO, cfg).filter(() => i % 4 > 0 && z(6) === 0); // jeder vierte Hof ist leer
      let belegt: Belegung[] = frei.map((p, j) => ({ busId: j + 1, platz: p.platz, mass: SOLO }));
      const vorher = richtung(), plaetzeVorher = mindestensDieTeile(h);
      const e = baueMitBelegung(h, k, "fahrweg", WEST, belegt, ctx);
      // Ein neuer Fahrweg senkt die Zahl der erreichbaren Plätze nie
      expect(mindestensDieTeile(h)).toBeGreaterThanOrEqual(plaetzeVorher);
      if (e.ok && e.fest) fest++;
      if (richtung() !== vorher) gedreht++;
      expect(alleDa(h, belegt)).toBe(true);
      const weg = h.bauteile[1 + z(h.bauteile.length - 1)];
      const plan = planeAbriss(h, weg.id, belegt, ctx);
      if (!plan) continue;
      wendeSchutzAn(h, plan);
      belegt = belegt.map((b) => ({ ...b, platz: plan.umzug.get(b.busId) ?? b.platz }));
      abreissen(h, k, weg.id, cfg);
      expect(alleDa(h, belegt)).toBe(true);
      mindestensDieTeile(h);
    }
    // Die Probe trifft beide Fälle
    expect([fest > 0, gedreht > 0]).toEqual([true, true]);
  });

  describe("Merkmale lösen, sobald kein belegter Platz mehr verschoben würde (A3d-17)", () => {
    const nichts = { verschmolzen: [], gedreht: [] };
    const merkmale = (h: Betriebshof) => h.bauteile.filter((b) => b.eigenstaendig || b.reihenFest).map((b) => b.id);
    /** Zwei Flächen 30 × 40 nebeneinander mit Fahrweg im Westen, die zweite eigenständig. */
    function getrennte() {
      const { h, k, f: [a, b] } = anlage(nebeneinander, { w: true, s: true });
      b.eigenstaendig = true;
      expect(ergebnis(h)).toEqual([[1, 1], 22]);
      return { h, k, a, b };
    }

    it("Bus auf einem Platz, der verschoben würde: Das Merkmal bleibt, der Hof ist unverändert", () => {
      const { h, a } = getrennte();
      const vorher = structuredClone(h);
      // a allein hat Plätze alle 3,45 m nach Süden; verschmolzen (Reihen von West nach Ost) gibt es (20, 13,45) nicht
      expect(loeseMerkmale(h, [bus(1, 20, 13.45, a.id)], ctx)).toEqual(nichts);
      expect(h).toEqual(vorher);
    });

    it("ohne Bus oder mit einem Bus, dessen Platz bleibt: ein Verbund mit 34 Plätzen; ein zweites Mal ändert nichts", () => {
      for (const ecke of [false, true]) {
        const { h, a, b } = getrennte();
        const belegt = ecke ? [bus(1, 20, 10, a.id)] : [];
        expect(alleDa(h, belegt)).toBe(true);
        expect(loeseMerkmale(h, belegt, ctx)).toEqual({ verschmolzen: [b.id], gedreht: [] });
        expect([ergebnis(h), alleDa(h, belegt), merkmale(h)]).toEqual([[[2], 34], true, []]);
        expect(h.bauteile.some((x) => "eigenstaendig" in x)).toBe(false);
        const danach = structuredClone(h);
        expect(loeseMerkmale(h, belegt, ctx)).toEqual(nichts);
        expect(h).toEqual(danach);
      }
    });

    it("festgehaltene Reihen: bleiben mit Bus, drehen sich ohne ihn von 46 auf 55 Plätze", () => {
      const { h, k, f: [a, b] } = anlage(uebereinander(2), { n: true });
      const belegt = [bus(1, 20, 13.45, a.id)];
      baueMitBelegung(h, k, "fahrweg", WEST, belegt, ctx);
      const vorher = structuredClone(h);
      expect(loeseMerkmale(h, belegt, ctx)).toEqual(nichts);
      expect(h).toEqual(vorher);
      expect(merkmale(h)).toEqual([a.id, b.id]);
      expect(loeseMerkmale(h, [], ctx)).toEqual({ verschmolzen: [], gedreht: [a.id] });
      expect([ergebnis(h), merkmale(h)]).toEqual([[[2], 55], []]);
      expect(loeseMerkmale(h, [], ctx)).toEqual(nichts);
    });

    it("ein wirkungsloses Merkmal fällt still weg", () => {
      const { h, f: [a, b] } = anlage([uebereinander(1)[0], { x: 20, y: 60, b: 40, t: 40 }], { w: true });
      a.eigenstaendig = true;
      b.reihenFest = "y";
      expect(loeseMerkmale(h, [bus(1, 20, 27, a.id)], ctx)).toEqual(nichts);
      expect(merkmale(h)).toEqual([]);
    });

    it("im selben Schritt gesetzte Merkmale bleiben", () => {
      const { h, b } = getrennte();
      expect(loeseMerkmale(h, [], ctx, new Set([b.id]))).toEqual(nichts);
      expect(merkmale(h)).toEqual([b.id]);
    });

    it("zwei Merkmale, die nur gemeinsam wegfallen können: aus vier Flächen wird eine", () => {
      // Oben zwei verschmolzene Teile, unten zwei eigenständige. Fiele nur eins weg, ergäbe sich ein L, und oben zerfiele
      const teile = [0, 1, 2, 3].map((i) => ({ x: 20 + 30 * (i % 2), y: 10 + 40 * Math.floor(i / 2), b: 30, t: 40 }));
      const { h, f } = anlage(teile, { w: true, n: true });
      f[2].eigenstaendig = f[3].eigenstaendig = true;
      const vorher = analysiereHof(h, ctx).summe.flaechenplaetze;
      expect(ergebnis(h)[0]).toEqual([2, 1, 1]);
      expect(loeseMerkmale(h, [], ctx)).toEqual({ verschmolzen: [f[3].id], gedreht: [] });
      expect(ergebnis(h)[0]).toEqual([4]);
      expect(analysiereHof(h, ctx).summe.flaechenplaetze).toBeGreaterThanOrEqual(vorher);
    });

    it("das Lösen zerlegt keine verschmolzene Fläche und senkt die Zahl der erreichbaren Plätze nicht", () => {
      // L-Form: Ohne das Merkmal am dritten Teil zerfielen die beiden anderen, 44 statt 55 erreichbare Plätze
      const { h, f: [, , c] } = anlage([...uebereinander(2), { x: 60, y: 10, b: 20, t: 40 }], { w: true });
      c.eigenstaendig = true;
      expect(ergebnis(h)).toEqual([[2, 1], 55]);
      expect(loeseMerkmale(h, [], ctx)).toEqual(nichts);
      expect([ergebnis(h), merkmale(h)]).toEqual([[[2, 1], 55], [c.id]]);
    });

    it("ein Bus ohne gültigen Platz blockiert das Lösen nicht, und sein Platzbezug bleibt", () => {
      const { h, a, b } = getrennte();
      const verloren = bus(1, 21, 11, a.id);
      expect(loeseMerkmale(h, [verloren], ctx)).toEqual({ verschmolzen: [b.id], gedreht: [] });
      expect(verloren).toEqual(bus(1, 21, 11, a.id));
    });

    it("andere Typen: Halle und Werkstatt verschmelzen wieder, wenn alle Busse in den Hallen Platz behalten", () => {
      const bau = () => {
        const h = hof(), k = kasse();
        baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
        baue(h, k, "fahrweg", { x: 4, y: 40, b: 196, t: 7 });
        const h1 = baue(h, k, "halle", { x: 10, y: 20, b: 8, t: 20 }), h2 = baue(h, k, "halle", { x: 18, y: 20, b: 8, t: 20 });
        const w1 = baue(h, k, "werkstatt", { x: 60, y: 25, b: 8, t: 15 }), w2 = baue(h, k, "werkstatt", { x: 68, y: 25, b: 7, t: 15 });
        h2.eigenstaendig = w2.eigenstaendig = true;
        return { h, h1, h2, w1, w2 };
      };
      const inHalle = (busId: number, id: number, mass: BusMass): Belegung => ({ busId, platz: { art: "halle", id }, mass });
      const BREIT: BusMass = { laengeM: 12, breiteM: 3.1, bauart: "Solo" }; // nur für die Rechnung: 4,0 m je Platz
      // Einzeln je 2 Plätze, zusammen 16 m Tor: 4 Plätze für Solobusse. Mit einem 12-m-Bus je Halle passt alles
      const { h, h1, h2, w1, w2 } = bau();
      const vorher = analysiereHof(h, ctx).summe;
      const belegt = [inHalle(1, h1.id, SOLO), inHalle(2, h1.id, SOLO), inHalle(3, h2.id, SOLO), inHalle(4, h2.id, SOLO)];
      expect(alleDa(h, belegt)).toBe(true);
      expect(loeseMerkmale(h, belegt, ctx)).toEqual({ verschmolzen: [h2.id, w2.id], gedreht: [] });
      const an = analysiereHof(h, ctx);
      expect([an.verbundVon.get(h1.id)!.teile, an.verbundVon.get(w1.id)!.teile]).toEqual([[h1.id, h2.id], [w1.id, w2.id]]);
      expect(alleDa(h, belegt)).toBe(true);
      expect(an.summe.werkstattArbeitsplaetze).toBeGreaterThan(vorher.werkstattArbeitsplaetze);
      expect(an.summe.hallenplaetze).toBeGreaterThanOrEqual(vorher.hallenplaetze);
      // Kleine Busse in der einen, breite in der anderen Halle: Zusammen zählt der breiteste, dann reicht es nicht mehr
      const z = bau();
      const gemischt = [...[1, 2, 3, 4].map((i) => inHalle(i, z.h1.id, { ...MINI, breiteM: 1.1 })), inHalle(5, z.h2.id, BREIT)];
      expect(alleDa(z.h, gemischt)).toBe(true);
      expect(loeseMerkmale(z.h, gemischt, ctx)).toEqual({ verschmolzen: [z.w2.id], gedreht: [] });
      expect(merkmale(z.h)).toEqual([z.h2.id]);
      expect(alleDa(z.h, gemischt)).toBe(true);
    });

    it("Zufallsprobe: Setzen und Lösen pendeln nicht, kein Bus verliert seinen Platz, keine Fläche zerfällt", () => {
      let s = 5;
      const z = (n: number) => {
        s = (s + 0x6d2b79f5) | 0;
        let x = Math.imul(s ^ (s >>> 15), 1 | s);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return ((x ^ (x >>> 14)) >>> 0) % n;
      };
      let gesetzt = 0, geloest = 0;
      for (let i = 0; i < 30; i++) {
        const [B, T] = [22 + z(20), 22 + z(20)];
        const teil = (j: number): Rechteck => ({ x: 20 + B * (j % 2), y: 10 + T * Math.floor(j / 2), b: B, t: T });
        const { h, k } = anlage([teil(2)], { w: z(3) > 0, n: z(2) > 0 });
        const frei = () => freiePlaetze(h, analysiereHof(h, ctx), [], SOLO, cfg);
        const f = frei();
        const belegt = f.length ? [{ busId: 1, platz: f[z(f.length)].platz, mass: SOLO }] : [];
        for (const j of [0, 3, 1]) {
          const e = baueMitBelegung(h, k, "stellflaeche", teil(j), belegt, ctx, SOLO_PLATZ);
          if (!e.ok) continue;
          if (e.getrennt!.length || e.fest) gesetzt++;
          loeseMerkmale(h, belegt, ctx, new Set([...e.getrennt!, ...(e.fest?.keys() ?? [])]));
          expect(alleDa(h, belegt)).toBe(true);
        }
        // Ohne den Bus fallen die Merkmale weg, soweit nichts zerfällt; Wiederholen und Laden ändern danach nichts mehr
        const vorher = analysiereHof(h, ctx);
        const g = loeseMerkmale(h, [], ctx);
        geloest += g.verschmolzen.length + g.gedreht.length;
        const nachher = analysiereHof(h, ctx);
        expect(nachher.summe.flaechenplaetze).toBeGreaterThanOrEqual(vorher.summe.flaechenplaetze);
        for (const v of vorher.verbuende) expect(v.teile.every((id) => nachher.verbundVon.get(id) === nachher.verbundVon.get(v.id))).toBe(true);
        const danach = structuredClone(h);
        const platz = frei()[0];
        schuetzeNachLaden(h, platz ? [{ busId: 1, platz: platz.platz, mass: SOLO }] : [], ctx);
        expect(loeseMerkmale(h, [], ctx)).toEqual(nichts);
        expect(h).toEqual(danach);
      }
      expect([gesetzt > 0, geloest > 0]).toEqual([true, true]);
    });

    it("Texte der Meldungen", () => {
      expect(t("editor.geloest.flaeche", { name: "Stellplatzfläche Nr. 5" })).toBe("Stellplatzfläche Nr. 5 ist jetzt mit der Nachbarfläche verschmolzen.");
      expect(t("editor.geloest.teil", { name: "Halle Nr. 5" })).toBe("Halle Nr. 5 ist jetzt mit dem Nachbarteil verschmolzen.");
      expect(t("editor.geloest.reihen", { name: "Stellplatzfläche Nr. 5", n: 55 })).toBe("Stellplatzfläche Nr. 5: Die Reihen sind neu ausgerichtet, 55 Plätze erreichbar.");
    });
  });

  it("Texte: Form nennt auch die erreichbaren Plätze, festgehaltene Reihen haben einen eigenen Text", () => {
    expect(t("editor.nichtVerschmolzen.form")).toBe("Nicht verschmolzen: Die Flächen bilden zusammen kein Rechteck, oder zusammen wären weniger Plätze vorhanden oder erreichbar.");
    expect(t("editor.reihenFest")).toBe("Die Reihen bleiben, wie sie sind: Sonst würden belegte Plätze ihre Lage ändern.");
  });
});

describe("F1: Zukauf an der Torseite, ohne Anschluss behalten die Busse ihren Platz (A3d-17)", () => {
  const STANDARD: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" };
  const alleDa = (h: Betriebshof, belegt: Belegung[]) => alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg);
  /** Bau wie im Editor: mit Schutz, danach überflüssige Merkmale lösen. */
  function editorBau(h: Betriebshof, k: Kasse, typ: BauteilTyp, r: Rechteck, belegt: Belegung[], f?: FlaechenWahl) {
    const e = baueMitBelegung(h, k, typ, r, belegt, ctx, f);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(r)}: ${e.fehler}`);
    loeseMerkmale(h, belegt, ctx, new Set([...e.getrennt!, ...(e.fest?.keys() ?? [])]));
    return e;
  }

  it("Beispiel A: Das Merkmal am Anbau bleibt, solange kein Platz erreichbar ist; mit dem neuen Tor steht der Bus wieder richtig", () => {
    const h = hof(48, 54), k = kasse();
    baue(h, k, "tor", { x: 0, y: 20, b: 4, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 4, t: 54 });
    const a = baue(h, k, "stellflaeche", { x: 8, y: 25, b: 40, t: 25 }, STANDARD);
    const belegt = [bus(1, 8, 25, a.id)];
    expect(alleDa(h, belegt)).toBe(true);
    const b = editorBau(h, k, "stellflaeche", { x: 8, y: 0, b: 40, t: 25 }, belegt, STANDARD);
    expect([b.eigenstaendig, analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 22]);
    expect(zukaufen(h, k, "w", 10, config.grundstueck).ok).toBe(true);
    expect(loeseMerkmale(h, belegt, ctx)).toEqual({ verschmolzen: [], gedreht: [] });
    editorBau(h, k, "tor", { x: -10, y: 20, b: 10, t: 4 }, belegt);
    expect([alleDa(h, belegt), analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 22]);
  });

  it("Beispiel B: Das neue Tor dreht die Reihen nicht, wenn ein Bus darauf wartet", () => {
    const h = hof(84, 84), k = kasse();
    baue(h, k, "tor", { x: 80, y: 20, b: 4, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 76, t: 4 });
    baue(h, k, "fahrweg", { x: 76, y: 4, b: 4, t: 20 });
    const a = baue(h, k, "stellflaeche", { x: 20, y: 4, b: 40, t: 40 }, SOLO_PLATZ);
    baue(h, k, "stellflaeche", { x: 20, y: 44, b: 40, t: 40 }, SOLO_PLATZ);
    const belegt = [bus(1, 20, 7.45, a.id)];
    expect([alleDa(h, belegt), analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 46]);
    expect(zukaufen(h, k, "o", 10, config.grundstueck).ok).toBe(true);
    loeseMerkmale(h, belegt, ctx);
    editorBau(h, k, "fahrweg", { x: 16, y: 4, b: 4, t: 80 }, belegt);
    editorBau(h, k, "tor", { x: 84, y: 20, b: 10, t: 4 }, belegt);
    expect([alleDa(h, belegt), analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 46]);
  });

  /** Zukauf wie im Editor. */
  function editorZukauf(h: Betriebshof, k: Kasse, s: Seite, m: number, belegt: Belegung[]) {
    const e = zukaufenMitBelegung(h, k, s, m, config.grundstueck, belegt, ctx);
    if (!e.ok) throw new Error(e.fehler);
    loeseMerkmale(h, belegt, ctx, new Set([...(e.getrennt ?? []), ...(e.fest?.keys() ?? [])]));
    return e;
  }
  const nummern = (h: Betriebshof, belegt: Belegung[]) => belegt.map((b) => platzNummer(analysiereHof(h, ctx), b.platz));

  it("schon der Zukauf ließe Flächen verschmelzen, weil dann alle 0 Plätze erreichen: Sie bleiben getrennt, auch über Speichern und Laden", () => {
    const { h, k, a, b } = stapel(false);
    const belegt = [bus(1, 12, 44, b.id)];
    expect(alleDa(h, belegt)).toBe(true);
    const vorher = nummern(h, belegt);
    const ohne = structuredClone(h);
    zukaufen(ohne, k, "w", 10, config.grundstueck);
    expect([analysiereHof(ohne, ctx).verbundVon.get(a.id)!.teile, nummern(ohne, belegt)]).toEqual([[a.id, b.id], [null]]);
    expect(editorZukauf(h, k, "w", 10, belegt).getrennt).toEqual([b.id]);
    expect([alleDa(h, belegt), nummern(h, belegt)]).toEqual([false, vorher]);
    const geladen = ladeHof(serialisiereHof(h));
    expect(schuetzeNachLaden(geladen, belegt, ctx)).toEqual([]);
    expect(geladen).toEqual(h);
    editorBau(geladen, k, "tor", { x: -10, y: 60, b: 10, t: 7 }, belegt);
    expect([alleDa(geladen, belegt), analysiereHof(geladen, ctx).summe.flaechenplaetze]).toEqual([true, 84]);
    // Ein Stand, der ohne diesen Schutz gespeichert wurde, bekommt ihn beim Laden
    expect(schuetzeNachLaden(ohne, belegt, ctx)).toHaveLength(1);
    expect(nummern(ohne, belegt)).toEqual(vorher);
  });

  it("schon der Zukauf drehte die Reihen: Sie bleiben fest, bis das neue Tor steht", () => {
    const h = hof(100, 100), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 4 });
    baue(h, k, "fahrweg", { x: 4, y: 10, b: 4, t: 80 });
    const [a, b] = [10, 50].map((y) => baue(h, k, "stellflaeche", { x: 8, y, b: 40, t: 40 }, SOLO_PLATZ));
    const belegt = [bus(1, 8, 27, a.id)];
    expect([alleDa(h, belegt), analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 55]);
    expect(editorZukauf(h, k, "w", 10, belegt).fest).toEqual(new Map([[a.id, "x"], [b.id, "x"]]));
    expect(nummern(h, belegt)).not.toContain(null);
    // Umbauten ohne Anschluss: Fahrweg im Osten und zweiter Zukauf ändern daran nichts, das Tor kommt zuletzt
    editorBau(h, k, "fahrweg", { x: 48, y: 10, b: 4, t: 80 }, belegt);
    editorZukauf(h, k, "n", 6, belegt);
    editorBau(h, k, "tor", { x: -10, y: 40, b: 10, t: 4 }, belegt);
    expect([alleDa(h, belegt), analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 55]);
    // Mit Anschluss ergibt sich die Richtung wieder von selbst
    expect(h.bauteile.filter((x) => x.eigenstaendig || x.reihenFest)).toEqual([]);
  });

  it("Hallen ohne Anschluss: Eine neue Halle verbindet zwei besetzte nur, wenn es danach für alle reicht", () => {
    const BREIT: BusMass = { laengeM: 12, breiteM: 3.1, bauart: "Solo" }; // nur für die Rechnung: 4,0 m je Platz
    const inHalle = (busId: number, id: number, mass: BusMass): Belegung => ({ busId, platz: { art: "halle", id }, mass });
    const h = hof(60, 60), k = kasse();
    baue(h, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 40, b: 50, t: 7 });
    const [h1, h2] = [{ x: 10, y: 20, b: 16, t: 20 }, { x: 34, y: 20, b: 8, t: 20 }].map((r) => baue(h, k, "halle", r));
    // Acht schmale Busse in 16 m, zwei breite in 8 m. Zusammen zählt der breiteste: 32 m reichen nur für 8 von 10
    const belegt = [...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => inHalle(i, h1.id, { ...MINI, breiteM: 1.1 })), inHalle(9, h2.id, BREIT), inHalle(10, h2.id, BREIT)];
    expect(alleDa(h, belegt)).toBe(true);
    editorZukauf(h, k, "w", 10, belegt);
    expect(alleDa(h, belegt)).toBe(false);
    expect(editorBau(h, k, "halle", { x: 26, y: 20, b: 8, t: 20 }, belegt).eigenstaendig).toBe(true);
    editorBau(h, k, "tor", { x: -10, y: 40, b: 10, t: 7 }, belegt);
    expect(alleDa(h, belegt)).toBe(true);
    // Eine Halle ohne Zufahrt, in der ein Bus wartet, bekommt sie über eine neue Halle
    const g = hof(60, 60);
    baue(g, k, "tor", { x: 0, y: 40, b: 4, t: 7 });
    baue(g, k, "fahrweg", { x: 4, y: 40, b: 50, t: 7 });
    const [hinten, vorn] = [{ x: 10, y: 0, b: 20, t: 10 }, { x: 10, y: 20, b: 20, t: 20 }].map((r) => baue(g, k, "halle", r));
    const zwei = [inHalle(1, hinten.id, SOLO), inHalle(2, vorn.id, SOLO)];
    expect(alleDa(g, zwei)).toBe(false);
    expect(editorBau(g, k, "halle", { x: 10, y: 10, b: 20, t: 10 }, zwei).eigenstaendig).toBe(false);
    expect(alleDa(g, zwei)).toBe(true);
  });

  it("Zielkonflikt: Lässt sich der Platz mit keinem Merkmal halten, wird das neue Tor trotzdem gebaut", () => {
    // Nur ein Stichweg bei y 23: Der Verbund hat 56 erreichbare Plätze, die Teile einzeln 28. Der zweite Stichweg bei y 40
    // ergibt einzeln 84, der Verbund zerfällt. Mit Anschluss wird er gebaut, weil der Platz des Busses auf dem zweiten Teil an
    // derselben Stelle liegt (Kokos Beschluss vom 29.12.2026), ohne Anschluss ist die Folge erst beim Tor da
    const aufbau = () => {
      const h = hof(), k = kasse();
      baue(h, k, "tor", { x: 0, y: 60, b: 4, t: 7 });
      baue(h, k, "fahrweg", { x: 4, y: 0, b: 4, t: 67 });
      baue(h, k, "fahrweg", { x: 8, y: 23, b: 4, t: 5 });
      const a = baue(h, k, "stellflaeche", { x: 12, y: 10, b: 100, t: 17 }, SOLO_PLATZ);
      baue(h, k, "stellflaeche", { x: 12, y: 27, b: 100, t: 31 }, SOLO_PLATZ);
      const belegt = [bus(1, 12, 27, a.id)];
      expect([alleDa(h, belegt), analysiereHof(h, ctx).summe.flaechenplaetze]).toEqual([true, 56]);
      return { h, k, belegt };
    };
    const STICH: Rechteck = { x: 8, y: 40, b: 4, t: 5 };
    const mit = aufbau();
    const [alt] = mit.belegt, stelle = platzVon(analysiereHof(mit.h, ctx), alt.platz)!;
    const gebaut = baueMitBelegung(mit.h, mit.k, "fahrweg", STICH, mit.belegt, ctx);
    expect(gebaut).toMatchObject({ ok: true, getrennt: [] });
    const neu = { ...alt, platz: gebaut.zugeordnet!.get(1)! }, danach = analysiereHof(mit.h, ctx), { x, y, b, t } = stelle;
    expect(neu.platz).toMatchObject({ x: 12, y: 27 });
    expect(platzVon(danach, neu.platz)).toMatchObject({ x, y, b, t });
    expect([alleDa(mit.h, [neu]), danach.summe.flaechenplaetze]).toEqual([true, 84]);
    const { h, k, belegt } = aufbau();
    editorZukauf(h, k, "w", 10, belegt);
    editorBau(h, k, "fahrweg", STICH, belegt);
    expect(nummern(h, belegt)).not.toContain(null);
    expect(baueMitBelegung(h, k, "tor", { x: -10, y: 60, b: 10, t: 7 }, belegt, ctx).ok).toBe(true);
    expect(analysiereHof(h, ctx).summe.flaechenplaetze).toBe(84);
  });

  it("Zufallsprobe: Zukauf, Umbau, Laden und neues Tor nehmen keinem Bus den Platz im Muster", () => {
    let s = 2026;
    const z = (n: number) => {
      s = (s + 0x6d2b79f5) | 0;
      let x = Math.imul(s ^ (s >>> 15), 1 | s);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % n;
    };
    let gewartet = 0, wieder = 0;
    for (let i = 0; i < 25; i++) {
      const [B, T] = [24 + z(20), 20 + z(20)], [sp, ze] = [1 + z(2), 1 + z(2)];
      let h = hof(24 + B * 2, 24 + T * 2);
      const k = kasse();
      baue(h, k, "tor", { x: 0, y: 14, b: 6, t: 4 });
      baue(h, k, "fahrweg", { x: 6, y: 10, b: 4, t: 4 + 2 * T });
      const teil = (j: number): Rechteck => ({ x: 10 + B * (j % 2), y: 14 + T * Math.floor(j / 2), b: B, t: T });
      for (const j of [0, 1, 2, 3]) if (j % 2 < sp && j < 2 * ze) baue(h, k, "stellflaeche", teil(j), SOLO_PLATZ);
      const f = freiePlaetze(h, analysiereHof(h, ctx), [], SOLO, cfg);
      if (!f.length) continue;
      const belegt = [{ busId: 1, platz: f[z(f.length)].platz, mass: SOLO }];
      editorZukauf(h, k, "w", 8, belegt);
      for (let n = 0; n < 3; n++) {
        const was = z(4);
        if (was === 0) {
          const j = z(4);
          if (!h.bauteile.some((x) => ueberlappt(x, teil(j)))) editorBau(h, k, "stellflaeche", teil(j), belegt, SOLO_PLATZ);
        } else if (was === 1) {
          const r = { x: 10, y: 10, b: 2 * B, t: 4 };
          if (!h.bauteile.some((x) => ueberlappt(x, r))) editorBau(h, k, "fahrweg", r, belegt);
        } else if (was === 2) editorZukauf(h, k, (["n", "o", "s"] as Seite[])[z(3)], 5, belegt);
        else {
          h = ladeHof(serialisiereHof(h));
          schuetzeNachLaden(h, belegt, ctx);
        }
        expect(nummern(h, belegt)).not.toContain(null);
        if (!alleDa(h, belegt)) gewartet++;
      }
      editorBau(h, k, "tor", { x: -8, y: 14, b: 8, t: 4 }, belegt);
      expect(alleDa(h, belegt)).toBe(true);
      wieder++;
    }
    expect([gewartet > 20, wieder > 10]).toEqual([true, true]);
  });
});

describe("Zeichnung der Busse in Hallen: Streifen aus derselben Rechnung wie die Platzzahl (A3d-5, A3d-18)", () => {
  /** Hallen mitten auf dem Hof, Ringweg außen herum, Zubringer nur dort, wo ein Fall sie nennt. */
  function mitHallen(hallen: Rechteck[], wege: Rechteck[]) {
    const h = hof(), k = kasse();
    baue(h, k, "tor", { x: 0, y: 0, b: 4, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 0, b: 90, t: 7 });
    baue(h, k, "fahrweg", { x: 4, y: 7, b: 6, t: 80 });
    baue(h, k, "fahrweg", { x: 88, y: 7, b: 6, t: 80 });
    baue(h, k, "fahrweg", { x: 10, y: 81, b: 78, t: 6 });
    for (const r of wege) baue(h, k, "fahrweg", r);
    return { h, k, f: hallen.map((r) => baue(h, k, "halle", r)) };
  }
  /** Prüft alle Streifen des ersten Hallen-Verbunds für diesen Bus und liefert sie. */
  function pruefe(h: Betriebshof, id: number, bus: BusMass) {
    const an = analysiereHof(h, ctx);
    const teile = an.verbundVon.get(id)!.teile.map((x) => h.bauteile.find((b) => b.id === x)!);
    const streifen = hallenStreifenImVerbund(teile, an.zugang, bus, cfg);
    expect(streifen).toHaveLength(hallenPlaetzeImVerbund(teile, an.zugang, bus, cfg));
    streifen.forEach((s, i) => {
      const [kurz, lang] = [bus.breiteM + cfg.seitenabstandM, bus.laengeM + cfg.rangierraumM];
      const hoch = s.stirn === "n" || s.stirn === "s";
      expect([hoch ? s.b : s.t, hoch ? s.t : s.b]).toEqual([kurz, lang]);
      // ganz im Verbund: Die Teile überlappen sich nicht, also ist die Summe der Schnittflächen die Fläche des Streifens
      const innen = teile.reduce((f, t) => f + Math.max(0, Math.min(s.x + s.b, t.x + t.b) - Math.max(s.x, t.x)) * Math.max(0, Math.min(s.y + s.t, t.y + t.t) - Math.max(s.y, t.y)), 0);
      expect(innen).toBeCloseTo(kurz * lang, 6);
      for (const u of streifen.slice(i + 1)) expect(ueberlappt(s, u)).toBe(false);
      // Stirnseite in ganzer Breite an der Zufahrt
      const lage = (r: Rechteck) => ({ n: r.y, s: r.y + r.t, w: r.x, o: r.x + r.b })[s.stirn];
      const kanten = vereinige(teile.filter((t) => Math.abs(lage(t) - lage(s)) < 1e-6).flatMap((t) => an.zugang.get(t.id)!.filter((z) => z.seite === s.stirn).map((z): [number, number] => [z.von, z.bis])));
      const [von, bis] = hoch ? [s.x, s.x + s.b] : [s.y, s.y + s.t];
      expect(kanten.some(([p, q]) => p <= von + 1e-6 && q >= bis - 1e-6)).toBe(true);
    });
    return streifen;
  }
  const seiten = (s: { stirn: Seite }[]) => [...new Set(s.map((x) => x.stirn))].join("");

  it("Hallen 15 × 20 und 20 × 15 mit Zufahrt an jeder der vier Seiten", () => {
    // Zubringer je Seite für eine Halle, die bei (30, 30) beginnt; er reicht bis an den Ringweg
    const zubringer = (s: Seite, b: number, t: number): Rechteck =>
      s === "n" ? { x: 30, y: 7, b, t: 23 } : s === "s" ? { x: 30, y: 30 + t, b, t: 81 - 30 - t } : s === "w" ? { x: 10, y: 30, b: 20, t } : { x: 30 + b, y: 30, b: 88 - 30 - b, t };
    for (const [b, t] of [[15, 20], [20, 15]])
      for (const s of ["n", "o", "s", "w"] as Seite[]) {
        const { h, f: [a] } = mitHallen([{ x: 30, y: 30, b, t }], [zubringer(s, b, t)]);
        const streifen = pruefe(h, a.id, SOLO);
        // 15 m Breite: 4 Streifen, 20 m Breite: 5 Streifen zu 3,45 m; beide Tiefen reichen für 13,5 m
        expect([streifen.length, seiten(streifen)], `${b} × ${t} ${s}`).toEqual([Math.floor((s === "n" || s === "s" ? b : t) / 3.45), s]);
      }
  });

  it("zwei Hallen 20 × 15 nebeneinander: 11 Streifen, einer über der Fuge", () => {
    const { h, f: [a, b] } = mitHallen([{ x: 20, y: 30, b: 20, t: 15 }, { x: 40, y: 30, b: 20, t: 15 }], [{ x: 20, y: 7, b: 40, t: 23 }]);
    const streifen = pruefe(h, a.id, SOLO);
    expect([streifen.length, seiten(streifen)]).toEqual([11, "n"]);
    expect(streifen.filter((s) => s.x < b.x && s.x + s.b > b.x)).toHaveLength(1);
  });

  it("L-Halle aus den Tests zum Verbund: 10 Streifen", () => {
    const { h, f: [a] } = mitHallen([{ x: 20, y: 27, b: 20, t: 15 }, { x: 20, y: 42, b: 15, t: 20 }], [{ x: 20, y: 7, b: 20, t: 20 }, { x: 10, y: 27, b: 10, t: 35 }]);
    expect(pruefe(h, a.id, SOLO)).toHaveLength(10);
  });

  it("Summe der Teile größer als die Rechnung über den Verbund: Streifen je Teil (A3d-3)", () => {
    // Obere Halle nur von Norden, untere nur von Westen erreichbar: 5 + 5 einzeln, über den Verbund in einer Richtung nur 5
    const { h, f: [a, b] } = mitHallen([{ x: 20, y: 27, b: 20, t: 15 }, { x: 20, y: 42, b: 15, t: 20 }], [{ x: 20, y: 7, b: 20, t: 20 }, { x: 10, y: 42, b: 10, t: 20 }]);
    const an = analysiereHof(h, ctx);
    expect(verbundHallenPlaetze([a, b], an.zugang, SOLO, cfg)).toBe(5);
    expect([a, b].map((x) => hallenPlaetze(x, an.zugang.get(x.id)!, SOLO, cfg))).toEqual([5, 5]);
    const streifen = pruefe(h, a.id, SOLO);
    expect([a, b].map((x) => streifen.filter((s) => enthaelt(x, s)).map((s) => s.stirn).join(""))).toEqual(["nnnnn", "wwwww"]);
  });

  it("verschiedene Busse: Streifen nach den größten Maßen im Verbund, jeder Bus hat seinen eigenen, nach Bus-Id", () => {
    const { h, f: [a, b] } = mitHallen([{ x: 20, y: 30, b: 20, t: 15 }, { x: 40, y: 30, b: 20, t: 15 }], [{ x: 20, y: 7, b: 40, t: 23 }]);
    const an = analysiereHof(h, ctx);
    const inHalle = (busId: number, id: number, mass: BusMass): Belegung => ({ busId, platz: { art: "halle", id }, mass });
    const belegt = [inHalle(7, b.id, MINI), inHalle(2, a.id, SOLO), inHalle(3, b.id, MINI), inHalle(11, a.id, SOLO), inHalle(5, a.id, MINI), bus(9, 0, 0, 99)];
    expect(alleBusseHabenPlatz(h, an, belegt.slice(0, 5), cfg)).toBe(true);
    const je = hallenplatzJeBus(h, an, belegt, cfg);
    const streifen = pruefe(h, a.id, SOLO);
    expect([...je]).toEqual([2, 3, 5, 7, 11].map((id, i) => [id, streifen[i]]));
    for (const x of belegt.slice(0, 5)) expect(passtBus(x.mass, je.get(x.busId)!, cfg)).toBe(true);
    // Die Reihenfolge der Belegung ändert nichts
    expect([...hallenplatzJeBus(h, an, [...belegt].reverse(), cfg)]).toEqual([...je]);
    // Voll belegt: elf Busse, elf Streifen
    const voll = Array.from({ length: 11 }, (_, i) => inHalle(i + 1, i % 2 ? a.id : b.id, SOLO));
    expect(alleBusseHabenPlatz(h, an, voll, cfg)).toBe(true);
    expect(new Set(hallenplatzJeBus(h, an, voll, cfg).values()).size).toBe(11);
  });
});

describe("Standardplatz für Solobusse bis 13,5 m (A3d-7)", () => {
  const platz = (w: Pick<FlaechenWahl, "platzKurzM" | "platzLangM">) => ({ b: w.platzKurzM, t: w.platzLangM });
  const solo = (laengeM: number): BusMass => ({ laengeM, breiteM: 2.55, bauart: "Solo" });

  it("ein Bus mit 13,5 m passt auf den Standardplatz, einer mit 14,435 m nicht", () => {
    expect(passtBus(solo(13.5), platz(standardFlaeche(cfg)), cfg)).toBe(true);
    expect(passtBus(solo(14.435), platz(standardFlaeche(cfg)), cfg)).toBe(false);
  });

  it("Fläche ohne Angabe einer Platzgröße: 40 × 19 ergibt 11 Plätze, 40 × 18 keinen, 40 × 34 ergibt 22", () => {
    // Platz 3,45 × 15,0 m: eine Reihe mit Gasse braucht 18,5 m, eine Doppelreihe 33,5 m Tiefe; ⌊40 / 3,45⌋ = 11 je Reihe
    const plaetze = (t: number) => {
      const h = hof();
      const f = baue(h, kasse(), "stellflaeche", { x: 20, y: 20, b: 40, t });
      expect(f.aufstellung).toBe("senkrecht");
      return analysiereHof(h, ctx).flaechen.get(f.id)!.muster.plaetze.length;
    };
    expect([19, 18, 34].map(plaetze)).toEqual([11, 0, 22]);
  });

  it("Katalog: 92 von 106 Solobussen passen, die 14 übrigen sind länger als 14 m und passen auf \"Größter Bus Solo\"", async () => {
    const alle = busMasseAusKatalog([...(await katalogModelle()).values()]);
    const solobusse = alle.filter((m) => m.bauart === "Solo");
    const passtNicht = solobusse.filter((m) => !passtBus(m, platz(standardFlaeche(cfg)), cfg));
    expect([solobusse.length, solobusse.length - passtNicht.length, passtNicht.length]).toEqual([106, 92, 14]);
    expect(passtNicht.every((m) => m.laengeM > 14)).toBe(true);
    const g = platzbedarf(groessterJeBauart(alle).Solo, cfg);
    expect(solobusse.every((m) => passtBus(m, { b: g.kurz, t: g.lang }, cfg))).toBe(true);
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
