import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { civil } from "../src/calendar/civil";
import { analysiereHof, teilabrissLaesstMindestmass } from "../src/depot/analyse";
import {
  abreissen, bauen, baukostenEur, neuerHof, setzeLadeleistung, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse,
} from "../src/depot/hof";
import {
  geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planAendereFlaeche, planBaue, planKaufeZu, planKosten, planLeer, planReisseAb, planSetzeLadeleistung, planUnterschied,
  planZurueck, pruefePlanKauf, serialisierePlan, verwerfePlan, type HofPlan, type PlanKontext,
} from "../src/fleet/plan";
import type { Rechteck, Seite } from "../src/depot/rechteck";
import {
  aendereFlaeche, alleBusseHabenPlatz, baueMitBelegung, freiePlaetze, loeseMerkmale, planeAbriss, planeFlaechenAenderung, platzFrei, wendeSchutzAn, zukaufenMitBelegung,
  type Belegung, type PlatzRef,
} from "../src/fleet/plaetze";
import { neuesSpiel, pruefeSetup, type SpielZustand } from "../src/game/setup";
import { ladeSpielstand, spielstandDaten, type LadeHinweis } from "../src/game/spielstand";
import type { World } from "../src/world/world";

// Nachbesserung des Editors, Schritt 4: Planen an einer Kopie des Hofs und einmal kaufen (A3d-24).
const cfg = config.betriebshof;
const MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [MINI, SOLO] };
const SOLO_PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const LAENGS: FlaechenWahl = { ...SOLO_PLATZ, aufstellung: "laengs" };
const cent = (x: number) => Math.round(x * 100) / 100;
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });

interface Bus {
  id: number;
  platz: PlatzRef;
}
/** Gebauter Hof 100 × 60 m mit Tor im Westen, Fahrweg y 20 bis 27 und den genannten Teilen. */
function welt(teile: [BauteilTyp, Rechteck, FlaechenWahl?][] = [], preisEurM2 = 200) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 100, 60), preisEurM2, kaufpreisEur: 1000 });
  const ids = ([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 96, 7)], ...teile] as [BauteilTyp, Rechteck, FlaechenWahl?][]).map(([typ, x, f]) => {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, f);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
    return e.bauteil.id;
  });
  const busse: Bus[] = [];
  const kasse: Kasse = { kontostandEur: 1_000_000 };
  const belegung = (): Belegung[] => busse.map((b) => ({ busId: b.id, platz: b.platz, mass: SOLO }));
  const k: PlanKontext = { gebaut, get belegung() { return belegung(); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, ids: ids.slice(2), busse, kasse, belegung, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
const kaufe = (w: Welt) => kaufePlan(w.plan, w.kasse, w.busse, w.k);
const summe = (w: Welt) => planKosten(w.plan, w.gebaut, cfg).summeEur;
/** Muss gelingen; liefert die Id des neuen Teils. */
function baue(w: Welt, typ: BauteilTyp, x: Rechteck, f?: FlaechenWahl): number {
  const e = planBaue(w.plan, w.k, typ, x, f);
  if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
  return e.bauteil.id;
}
const ohneZaehler = (h: Betriebshof) => ({ ...h, naechsteId: 0 });
const stand = (w: Welt) => structuredClone({ gebaut: w.gebaut, busse: w.busse, kasse: w.kasse, plan: w.plan });
/** Stellplatz an der Nordseite des Fahrwegs. */
const platz = (x: number): [BauteilTyp, Rechteck] => ["stellplatz", r(x, 5, 4, 15)];

function zufall(s: number) {
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
}

describe("Plan: Kosten aus dem Vergleich mit dem gebauten Hof", () => {
  it("bauen und wieder entfernen kostet nichts, der Hof ist wieder wie gebaut", () => {
    const w = welt([platz(4)]);
    const id = baue(w, "lager", r(20, 27, 5, 8));
    expect(planKosten(w.plan, w.gebaut, cfg)).toEqual({ neuEur: 40 * 600, zukaufEur: 0, erstattungEur: 0, summeEur: 40 * 600 });
    expect(planUnterschied(w.plan, w.gebaut)).toMatchObject({ neu: [{ id }], entfernt: [], geaendert: [] });
    const e = planReisseAb(w.plan, w.k, id);
    expect(e).toMatchObject({ ok: true, geplant: true, erstattungEur: 0 });
    expect(summe(w)).toBe(0);
    expect(ohneZaehler(w.plan.hof)).toEqual(ohneZaehler(w.gebaut));
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
    expect(w.plan.hof.naechsteId).toBe(id + 1);
  });

  it("Abriss von Gekauftem bringt die Hälfte, Neubau an derselben Stelle kostet voll", () => {
    const w = welt([["lager", r(20, 27, 5, 8)]]);
    expect(planReisseAb(w.plan, w.k, w.ids[0])).toMatchObject({ ok: true, geplant: false, erstattungEur: 12000 });
    expect(planKosten(w.plan, w.gebaut, cfg)).toEqual({ neuEur: 0, zukaufEur: 0, erstattungEur: 12000, summeEur: -12000 });
    const neu = baue(w, "lager", r(20, 27, 5, 8));
    expect(neu).not.toBe(w.ids[0]);
    expect(planKosten(w.plan, w.gebaut, cfg)).toEqual({ neuEur: 24000, zukaufEur: 0, erstattungEur: 12000, summeEur: 12000 });
    expect(planLeer(w.plan, w.gebaut)).toBe(false);
  });

  it("Zukauf in mehreren Schritten und Richtungen kostet dasselbe wie direkt, auch bei krummem Preis je m²", () => {
    for (const preis of [200, 151.337]) {
      const w = welt([], preis), direkt = structuredClone(w.gebaut), kasse = { kontostandEur: 1e9 };
      let kosten = 0;
      for (const [s, m] of [["s", 7], ["w", 3], ["n", 1], ["o", 11], ["s", 1], ["w", 5]] as [Seite, number][]) {
        const d = zukaufenMitBelegung(direkt, kasse, s, m, config.grundstueck, [], ctx), p = planKaufeZu(w.plan, w.k, s, m);
        if (!d.ok || !p.ok) throw new Error();
        expect(p.kostenEur).toBe(d.kostenEur);
        kosten = cent(kosten + d.kostenEur);
        expect(planKosten(w.plan, w.gebaut, cfg)).toEqual({ neuEur: 0, zukaufEur: kosten, erstattungEur: 0, summeEur: kosten });
      }
      expect(w.plan.hof).toEqual(direkt);
      expect(cent(1e9 - kasse.kontostandEur)).toBe(kosten);
    }
    expect(planKaufeZu(welt().plan, welt().k, "s", 0)).toEqual({ ok: false, fehler: "ungueltig" });
  });

  it("Platzgröße, Aufstellung und Ladeleistung kosten nichts und gelten als Änderung", () => {
    const w = welt([["stellflaeche", r(10, 27, 40, 17), SOLO_PLATZ], ["ladeplatz", r(4, 5, 4, 15)]]);
    expect(planAendereFlaeche(w.plan, w.k, w.ids[0], { ...SOLO_PLATZ, platzKurzM: 4 })).toMatchObject({ ok: true });
    expect(planSetzeLadeleistung(w.plan, w.k, w.ids[1], 300)).toBe(true);
    expect(planSetzeLadeleistung(w.plan, w.k, w.ids[1], 9999)).toBe(false);
    expect(summe(w)).toBe(0);
    expect(planUnterschied(w.plan, w.gebaut)).toEqual({ neu: [], entfernt: [], geaendert: w.ids });
    expect(planLeer(w.plan, w.gebaut)).toBe(false);
    expect(kaufe(w).ok).toBe(true);
    expect(w.gebaut.bauteile.find((b) => b.id === w.ids[1])!.ladeleistungKw).toBe(300);
    expect(w.kasse.kontostandEur).toBe(1_000_000);
    // Auf dieser Fläche passte kein Platz mehr hinein
    expect(planAendereFlaeche(w.plan, w.k, w.ids[0], { ...SOLO_PLATZ, platzLangM: 20 })).toEqual({ ok: false, fehler: "keinPlatz" });
    expect(w.plan.schritte).toEqual([]);
  });

  /** Direkter Weg des heutigen Editors: Aktion, dann Merkmale lösen. Liefert die Buchung (Kosten positiv) oder null. */
  function direkt(h: Betriebshof, k: Kasse, belegt: Belegung[], a: Aktion): number | null {
    const vorher = k.kontostandEur;
    let schutz: { getrennt?: number[]; fest?: Map<number, unknown> } = {};
    if (a.art === "bau") {
      const e = baueMitBelegung(h, k, a.typ, a.r, belegt, ctx, a.wahl);
      if (!e.ok) return null;
      schutz = e;
    } else if (a.art === "zukauf") {
      const e = zukaufenMitBelegung(h, k, a.s, a.m, config.grundstueck, belegt, ctx);
      if (!e.ok) return null;
      schutz = e;
    } else if (a.art === "abriss") {
      const p = planeAbriss(h, a.id, belegt, ctx);
      if (!p || !teilabrissLaesstMindestmass(h, a.id, ctx)) return null;
      for (const b of belegt) b.platz = p.umzug.get(b.busId) ?? b.platz;
      wendeSchutzAn(h, p);
      abreissen(h, k, a.id, cfg);
      schutz = p;
    } else {
      if (planeFlaechenAenderung(h, a.id, a.wahl, ctx)!.gesperrt || !aendereFlaeche(h, a.id, a.wahl, belegt, ctx)) return null;
    }
    loeseMerkmale(h, belegt, ctx, new Set([...(schutz.getrennt ?? []), ...(schutz.fest?.keys() ?? [])]));
    return cent(vorher - k.kontostandEur);
  }
  type Aktion =
    | { art: "bau"; typ: BauteilTyp; r: Rechteck; wahl?: FlaechenWahl }
    | { art: "zukauf"; s: Seite; m: number }
    | { art: "abriss"; id: number }
    | { art: "flaeche"; id: number; wahl: FlaechenWahl };
  function aktion(z: (n: number) => number, h: Betriebshof): Aktion {
    const was = z(10);
    if (was < 5) {
      const typ = (["stellflaeche", "stellflaeche", "halle", "lager", "stellplatz", "fahrweg"] as BauteilTyp[])[z(6)];
      const oben = z(2) === 0;
      const m = typ === "stellplatz" ? [4, 14] : typ === "lager" ? [4 + z(5), 4 + z(5)] : typ === "fahrweg" ? [4, 10 + z(10)] : [14 + z(16), 15 + z(5)];
      return { art: "bau", typ, r: r(5 * z(18), oben ? 20 - m[1] : 27, m[0], m[1]), wahl: typ === "stellflaeche" ? (z(4) ? SOLO_PLATZ : LAENGS) : undefined };
    }
    if (was < 7) return { art: "zukauf", s: (["n", "o", "s", "w"] as Seite[])[z(z(3) ? 3 : 4)], m: 1 + z(9) };
    const teile = h.bauteile.filter((b) => (was === 7 ? b.typ === "stellflaeche" : true));
    if (!teile.length) return { art: "zukauf", s: "s", m: 1 };
    const id = teile[z(teile.length)].id;
    return was === 7 ? { art: "flaeche", id, wahl: z(2) ? SOLO_PLATZ : LAENGS } : { art: "abriss", id };
  }
  const imPlan = (w: Welt, a: Aktion): boolean => {
    const { plan: p, k } = w;
    if (a.art === "bau") return planBaue(p, k, a.typ, a.r, a.wahl).ok;
    if (a.art === "zukauf") return planKaufeZu(p, k, a.s, a.m).ok;
    if (a.art === "abriss") return planReisseAb(p, k, a.id).ok;
    return planAendereFlaeche(p, k, a.id, a.wahl).ok;
  };
  /** Hof mit zwei Flächen, Halle und zufällig verteilten Bussen. */
  function zufallsWelt(z: (n: number) => number): Welt {
    // Stichweg im Westen an den Gassen der Flächen
    const w = welt([
      ["fahrweg", r(4, 27, 6, 33)], ["stellflaeche", r(10, 27, 30, 17), SOLO_PLATZ], ["stellflaeche", r(40, 27, 20, 17), SOLO_PLATZ],
      ["halle", r(70, 5, 12, 15)], ["halle", r(82, 5, 8, 15)], platz(10), platz(14),
    ], 151.337);
    for (let i = 1 + z(8); i > 0; i--) {
      const frei = freiePlaetze(w.gebaut, analysiereHof(w.gebaut, ctx), w.belegung(), SOLO, cfg);
      if (frei.length) w.busse.push({ id: w.busse.length + 1, platz: frei[z(frei.length)].platz });
    }
    return w;
  }

  it("Zufallsprobe: Plansumme, Hof und Umzüge gleichen den heutigen Sofortbuchungen, auf den Cent", () => {
    const z = zufall(4711);
    let schritte = 0, umzuege = 0, kaeufe = 0;
    for (let n = 0; n < 30; n++) {
      const w = zufallsWelt(z), vorher = stand(w);
      const h = structuredClone(w.gebaut), kasse = { kontostandEur: 1e8 }, belegt = structuredClone(w.belegung());
      const gekauft = new Set(w.gebaut.bauteile.map((b) => b.id));
      for (let i = 0; i < 10; i++) {
        const a = aktion(z, h);
        // Geplantes zu entfernen ist im Plan absichtlich billiger als heute
        if (a.art === "abriss" && !gekauft.has(a.id)) continue;
        const d = direkt(h, kasse, belegt, a);
        expect(imPlan(w, a)).toBe(d !== null);
        if (d !== null) schritte++;
        expect(w.plan.hof).toEqual(h);
        expect(geplanteBelegung(w.plan, w.k)).toEqual(belegt);
        expect(summe(w)).toBe(cent(1e8 - kasse.kontostandEur));
      }
      umzuege += w.plan.umzuege.length;
      // Der gebaute Hof, die Busse und das Konto bleiben beim Planen unberührt
      expect({ ...stand(w), plan: 0 }).toEqual({ ...vorher, plan: 0 });
      w.kasse.kontostandEur = 1e8;
      // Der Kauf verlangt, dass kein Bus seinen Platz verliert; das trifft nur einen Zukauf im Westen ohne neues Tor
      const e = kaufe(w);
      if (alleBusseHabenPlatz(h, analysiereHof(h, ctx), belegt, cfg) && !planLeer({ ...w.plan, hof: h }, vorher.gebaut)) {
        expect(e.ok).toBe(true);
        kaeufe++;
        expect([w.gebaut, w.belegung(), w.kasse]).toEqual([h, belegt, kasse]);
      }
    }
    expect([schritte > 100, umzuege > 3, kaeufe > 10]).toEqual([true, true, true]);
  });

  it("Zufallsprobe: Rückgängig nimmt jeden Schritt genau zurück, bis zum Anfang", () => {
    const z = zufall(815);
    for (let n = 0; n < 20; n++) {
      const w = zufallsWelt(z);
      const staende = [stand(w)];
      for (let i = 0; i < 12; i++) {
        const zahl = w.plan.schritte.length;
        // Hier auch der Abriss von Geplantem; ein abgelehnter oder wirkungsloser Schritt steht nicht im Verlauf
        const vorher = structuredClone(w.plan);
        if (!imPlan(w, aktion(z, w.plan.hof))) expect(w.plan).toEqual(vorher);
        if (w.plan.schritte.length > zahl) staende.push(stand(w));
      }
      // Zwischendurch gespeichert und geladen geht es genauso weiter
      if (n % 2) w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
      for (const s of staende.slice(0, -1).reverse()) {
        expect(planZurueck(w.plan)).toBe(true);
        expect(ohneZaehler(w.plan.hof)).toEqual(ohneZaehler(s.plan.hof));
        expect(w.plan.umzuege).toEqual(s.plan.umzuege);
      }
      expect(planLeer(w.plan, w.gebaut)).toBe(true);
      expect(planZurueck(w.plan)).toBe(false);
    }
  });

  it("Zufallsprobe: Busse zwischendurch gekauft, verkauft, umgesetzt: gesperrt mit genau den betroffenen Bussen, sonst behält jeder seinen Platz", () => {
    const z = zufall(99);
    let gekauft = 0, gesperrt = 0;
    for (let n = 0; n < 60; n++) {
      const w = zufallsWelt(z);
      w.kasse.kontostandEur = 1e8;
      let naechste = 100;
      for (let i = 0; i < 10; i++) {
        const an = analysiereHof(w.gebaut, ctx);
        const was = z(7);
        if (was < 4) imPlan(w, aktion(z, w.plan.hof));
        else if (was === 4 && w.busse.length) w.busse.splice(z(w.busse.length), 1);
        else {
          const b = was === 5 && w.busse.length ? w.busse[z(w.busse.length)] : null;
          const frei = freiePlaetze(w.gebaut, an, w.belegung(), SOLO, cfg, b?.id);
          if (!frei.length) continue;
          const ziel = frei[z(frei.length)].platz;
          if (b) b.platz = ziel;
          else w.busse.push({ id: naechste++, platz: ziel });
        }
      }
      const vorher = stand(w), kosten = planKosten(w.plan, w.gebaut, cfg), leer = planLeer(w.plan, w.gebaut);
      expect(alleBusseHabenPlatz(w.gebaut, analysiereHof(w.gebaut, ctx), w.belegung(), cfg)).toBe(true);
      const nachher = geplanteBelegung(w.plan, w.k), an = analysiereHof(w.plan.hof, ctx);
      const ohne = nachher.filter((b) => !platzFrei(w.plan.hof, an, nachher, b.mass, b.platz, cfg, b.busId)).map((b) => b.busId);
      const e = kaufe(w);
      if (e.ok) {
        gekauft++;
        expect(ohne).toEqual([]);
        expect(alleBusseHabenPlatz(w.gebaut, analysiereHof(w.gebaut, ctx), w.belegung(), cfg)).toBe(true);
        expect(ohneZaehler(w.gebaut)).toEqual(ohneZaehler(vorher.plan.hof));
        expect(w.kasse.kontostandEur).toBe(cent(1e8 - kosten.summeEur));
      } else {
        expect(e.fehler).toBe(leer ? "leer" : "busPlatz");
        expect(leer ? [] : e.pruefung.busse).toEqual(leer ? [] : ohne);
        if (!leer) gesperrt++;
        expect(stand(w)).toEqual(vorher);
      }
    }
    expect([gekauft > 20, gesperrt > 5]).toEqual([true, true]);
  });
});

describe("Plan: Kauf", () => {
  it("bucht die Summe genau einmal, der gebaute Hof entspricht dem Plan, danach ist der Plan leer", () => {
    const w = welt([["lager", r(20, 27, 5, 8)]]);
    const hof = w.gebaut;
    planReisseAb(w.plan, w.k, w.ids[0]);
    baue(w, "halle", r(20, 27, 10, 15));
    planKaufeZu(w.plan, w.k, "s", 10);
    const kosten = planKosten(w.plan, w.gebaut, cfg), soll = structuredClone(w.plan.hof);
    expect(kosten).toEqual({ neuEur: baukostenEur("halle", { b: 10, t: 15 }, cfg), zukaufEur: 200_000, erstattungEur: 12_000, summeEur: baukostenEur("halle", { b: 10, t: 15 }, cfg) + 188_000 });
    expect(pruefePlanKauf(w.plan, w.kasse, w.k)).toEqual({ kosten, fehltEur: 0, busse: [], fehler: null });
    expect(kaufe(w)).toMatchObject({ ok: true, kosten });
    expect(w.kasse.kontostandEur).toBe(1_000_000 - kosten.summeEur);
    expect(w.gebaut).toEqual(soll);
    // Dasselbe Objekt, damit Karte und Fenster keinen alten Hof behalten; der Plan teilt sich nichts mit ihm
    expect(w.gebaut).toBe(hof);
    expect(w.plan).toEqual(neuerPlan(w.gebaut));
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
    expect(planZurueck(w.plan)).toBe(false);
    baue(w, "lager", r(50, 27, 5, 8));
    expect(w.gebaut).toEqual(soll);
    planZurueck(w.plan);
    expect(kaufe(w)).toMatchObject({ ok: false, fehler: "leer" });
    expect(w.kasse.kontostandEur).toBe(1_000_000 - kosten.summeEur);
  });

  it("überwiegt die Erstattung, steigt der Kontostand; das geht auch bei einem Konto im Minus", () => {
    const w = welt([["lager", r(20, 27, 5, 8)]]);
    w.kasse.kontostandEur = -50_000.25;
    planReisseAb(w.plan, w.k, w.ids[0]);
    baue(w, "lager", r(30, 27, 4, 4)); // 9.600 €, zusammen 2.400 € zurück
    expect(kaufe(w).ok).toBe(true);
    expect(w.kasse.kontostandEur).toBe(-47_600.25);
  });

  it("fehlt Geld, wird nichts gebucht und nichts geändert, der fehlende Betrag stimmt auf den Cent; reicht es genau, geht der Kauf", () => {
    const w = welt();
    baue(w, "lager", r(20, 27, 5, 8)); // 24.000 €
    for (const [konto, fehlt] of [[23_999.99, 0.01], [100.1, 23_899.9], [-10.55, 24_010.55]]) {
      w.kasse.kontostandEur = konto;
      const vorher = stand(w);
      expect(kaufe(w)).toMatchObject({ ok: false, fehler: "geldFehlt", pruefung: { fehltEur: fehlt } });
      expect(stand(w)).toEqual(vorher);
    }
    w.kasse.kontostandEur = 24_000;
    expect(kaufe(w).ok).toBe(true);
    expect(w.kasse.kontostandEur).toBe(0);
  });

  it("geplant werden darf über den Kontostand hinaus", () => {
    const w = welt();
    w.kasse.kontostandEur = 0;
    baue(w, "halle", r(20, 27, 30, 20));
    expect(planKaufeZu(w.plan, w.k, "s", 20).ok).toBe(true);
    expect(pruefePlanKauf(w.plan, w.kasse, w.k)).toMatchObject({ fehler: "geldFehlt", fehltEur: summe(w) });
  });

  it("Plan verwerfen: wieder der gebaute Hof, ohne Verlauf", () => {
    const w = welt([platz(4)]);
    baue(w, "lager", r(20, 27, 5, 8));
    planReisseAb(w.plan, w.k, w.ids[0]);
    verwerfePlan(w.plan, w.gebaut);
    expect(w.plan).toEqual(neuerPlan(w.gebaut));
    expect(planZurueck(w.plan)).toBe(false);
  });

  it("wurde der gebaute Hof am Plan vorbei geändert, passt der Plan nicht mehr und lässt sich nicht kaufen", () => {
    const aendern: ((w: Welt) => void)[] = [
      (w) => void bauen(w.gebaut, { kontostandEur: 1e9 }, "lager", r(50, 27, 5, 8), ctx), // dieselbe Id wie das geplante Teil
      (w) => void abreissen(w.gebaut, { kontostandEur: 0 }, w.ids[0], cfg),
      (w) => void zukaufenMitBelegung(w.gebaut, { kontostandEur: 1e9 }, "s", 5, config.grundstueck, [], ctx),
    ];
    for (const f of aendern) {
      const w = welt([platz(4)]);
      baue(w, "lager", r(20, 27, 5, 8));
      f(w);
      const vorher = stand(w);
      expect(kaufe(w)).toMatchObject({ ok: false, fehler: "hofGeaendert" });
      expect(stand(w)).toEqual(vorher);
      expect(() => ladePlan(serialisierePlan(w.plan), w.gebaut)).toThrow();
    }
    // Merkmale und Ladeleistung sind keine Teile: Sie stören den Plan nicht
    const w = welt([platz(4)]);
    baue(w, "lager", r(20, 27, 5, 8));
    w.gebaut.bauteile[2].eigenstaendig = true;
    expect(kaufe(w).ok).toBe(true);
  });
});

describe("Plan: Rückgängig nach jeder Art von Schritt", () => {
  it("Bau, Abriss, Zukauf, Platzgröße, Ladeleistung; ein wirkungsloser Schritt zählt nicht", () => {
    const w = welt([["stellflaeche", r(10, 27, 40, 17), SOLO_PLATZ], ["ladeplatz", r(4, 5, 4, 15)], ["lager", r(60, 27, 5, 8)]]);
    const [flaeche, laden, lager] = w.ids;
    const schritte: (() => unknown)[] = [
      () => baue(w, "halle", r(70, 27, 10, 15)),
      () => planReisseAb(w.plan, w.k, lager),
      () => planKaufeZu(w.plan, w.k, "n", 5),
      () => planAendereFlaeche(w.plan, w.k, flaeche, { ...SOLO_PLATZ, platzKurzM: 4 }),
      () => planSetzeLadeleistung(w.plan, w.k, laden, 77),
    ];
    const staende: Betriebshof[] = [];
    for (const [i, f] of schritte.entries()) {
      staende.push(structuredClone(w.plan.hof));
      f();
      expect(w.plan.schritte).toHaveLength(i + 1);
      expect(ohneZaehler(w.plan.hof)).not.toEqual(ohneZaehler(staende[i]));
    }
    planSetzeLadeleistung(w.plan, w.k, laden, 77);
    planAendereFlaeche(w.plan, w.k, flaeche, { ...SOLO_PLATZ, platzKurzM: 4 });
    expect(w.plan.schritte).toHaveLength(5);
    for (const s of staende.reverse()) {
      expect(planZurueck(w.plan)).toBe(true);
      expect(ohneZaehler(w.plan.hof)).toEqual(ohneZaehler(s));
    }
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
  });

  it("eine Id wird auch nach Rückgängig nicht zweimal vergeben", () => {
    const w = welt();
    const a = baue(w, "lager", r(20, 27, 5, 8));
    planZurueck(w.plan);
    const b = baue(w, "halle", r(20, 27, 10, 15));
    expect(b).toBe(a + 1);
    w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
    planZurueck(w.plan);
    expect(baue(w, "lager", r(20, 27, 5, 8))).toBe(b + 1);
    kaufe(w);
    expect(baue(w, "lager", r(40, 27, 5, 8))).toBe(b + 2);
  });

  it("der Verlauf ist begrenzt: Ältere Schritte fallen weg, der Plan bleibt", () => {
    const w = welt([["ladeplatz", r(4, 5, 4, 15)]]);
    baue(w, "lager", r(20, 27, 5, 8));
    for (let i = 0; i < cfg.planSchritteMax + 5; i++) planSetzeLadeleistung(w.plan, w.k, w.ids[0], 100 + (i % 2));
    expect(w.plan.schritte).toHaveLength(cfg.planSchritteMax);
    while (planZurueck(w.plan));
    expect(summe(w)).toBe(24_000);
  });
});

describe("Plan: Busse", () => {
  const an = (h: Betriebshof) => analysiereHof(h, ctx);
  /** Zwei Hallenteile nebeneinander, ein Bus im zweiten. */
  function halle() {
    const w = welt([["halle", r(10, 5, 8, 15)], ["halle", r(18, 5, 8, 15)]]);
    w.busse.push({ id: 1, platz: { art: "halle", id: w.ids[1] } });
    return w;
  }

  it("geplante Umzüge gelten erst mit dem Kauf", () => {
    const w = halle(), [a, b] = w.ids;
    expect(planReisseAb(w.plan, w.k, b)).toMatchObject({ ok: true, umgesetzt: 0 });
    expect(w.busse[0].platz).toEqual({ art: "halle", id: b });
    expect(geplanteBelegung(w.plan, w.k)[0].platz).toEqual({ art: "halle", id: a });
    expect(kaufe(w)).toMatchObject({ ok: true });
    expect(w.busse[0].platz).toEqual({ art: "halle", id: a });
    expect(w.plan.umzuege).toEqual([]);
  });

  it("ein Bus auf dem abzureißenden Platz sperrt den Schritt wie heute", () => {
    const w = welt([platz(4), platz(8)]);
    w.busse.push({ id: 1, platz: { art: "stellplatz", id: w.ids[0] } });
    expect(planReisseAb(w.plan, w.k, w.ids[0])).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect(planReisseAb(w.plan, w.k, 999)).toEqual({ ok: false, fehler: "unbekannt" });
    expect(w.plan).toEqual(neuerPlan(w.gebaut));
  });

  it("nach dem Planen auf einen abgerissenen Platz gestellt: Kauf gesperrt und Bus genannt, nach dem Umsetzen oder Verkaufen frei", () => {
    for (const loesung of ["umsetzen", "verkaufen", "zurueck"]) {
      const w = welt([platz(4), platz(8)]);
      expect(planReisseAb(w.plan, w.k, w.ids[0]).ok).toBe(true);
      w.busse.push({ id: 7, platz: { art: "stellplatz", id: w.ids[1] } }, { id: 9, platz: { art: "stellplatz", id: w.ids[0] } });
      const vorher = stand(w);
      expect(kaufe(w)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [9] } });
      expect(stand(w)).toEqual(vorher);
      if (loesung === "zurueck") {
        planZurueck(w.plan);
        expect(pruefePlanKauf(w.plan, w.kasse, w.k).busse).toEqual([]);
        continue;
      }
      if (loesung === "verkaufen") w.busse.pop();
      else {
        w.busse.shift();
        w.busse[0].platz = { art: "stellplatz", id: w.ids[1] };
      }
      expect(kaufe(w).ok).toBe(true);
    }
  });

  it("ein geplanter Umzug gilt nicht mehr, wenn der Bus inzwischen woanders steht", () => {
    const w = halle();
    const p = bauen(w.gebaut, { kontostandEur: 1e9 }, ...platz(40), ctx);
    if (!p.ok) throw new Error();
    w.plan = neuerPlan(w.gebaut);
    planReisseAb(w.plan, w.k, w.ids[1]);
    w.busse[0].platz = { art: "stellplatz", id: p.bauteil.id };
    expect(kaufe(w).ok).toBe(true);
    expect(w.busse[0].platz).toEqual({ art: "stellplatz", id: p.bauteil.id });
  });

  it("neuer Bus in der Halle, dessen Teil der Plan abreißt: Er wechselt in das andere Teil, bis es voll ist", () => {
    const w = halle(), [a, b] = w.ids;
    planReisseAb(w.plan, w.k, b);
    // In das Teil a passen zwei Solobusse nebeneinander (8 m)
    w.busse.push({ id: 2, platz: { art: "halle", id: b } });
    expect(pruefePlanKauf(w.plan, w.kasse, w.k).busse).toEqual([]);
    w.busse.push({ id: 3, platz: { art: "halle", id: b } });
    expect(pruefePlanKauf(w.plan, w.kasse, w.k).busse).toEqual([3]);
    w.busse.pop();
    expect(kaufe(w).ok).toBe(true);
    expect(w.busse.map((x) => x.platz)).toEqual([{ art: "halle", id: a }, { art: "halle", id: a }]);
  });

  it("neuer Bus auf einer Fläche, deren Plätze der Plan verschiebt: Kauf gesperrt", () => {
    const w = welt([["stellflaeche", r(10, 27, 40, 17), SOLO_PLATZ], ["fahrweg", r(4, 27, 6, 17)]]);
    planAendereFlaeche(w.plan, w.k, w.ids[0], { ...SOLO_PLATZ, platzKurzM: 5 });
    const frei = freiePlaetze(w.gebaut, an(w.gebaut), [], SOLO, cfg);
    w.busse.push({ id: 1, platz: frei[3].platz });
    expect(kaufe(w)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [1] } });
    // Der erste Platz liegt in beiden Mustern an derselben Stelle
    w.busse[0].platz = frei[0].platz;
    expect(kaufe(w).ok).toBe(true);
  });

  it("Zukauf an der Torseite: planbar, kaufbar erst mit neuem Tor", () => {
    const w = welt([platz(4)]);
    w.busse.push({ id: 1, platz: { art: "stellplatz", id: w.ids[0] } });
    expect(planKaufeZu(w.plan, w.k, "w", 8).ok).toBe(true);
    expect(kaufe(w)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [1] } });
    baue(w, "tor", r(-8, 20, 8, 7));
    expect(kaufe(w).ok).toBe(true);
  });
});

describe("Plan speichern und laden", () => {
  function spiel(): SpielZustand {
    const setup = pruefeSetup({ gemeinde: { art: "norderstedt" }, startkapital: "1000000", firmenname: "Plan", firmenfarbe: "#123456" }, config.setup);
    if (!setup.ok) throw new Error();
    const s = neuesSpiel(setup.werte, { gemeinde: { name: "Norderstedt", region: "DE-SH" }, gebiete: [{ id: "g1" }] } as unknown as World, civil(2026, 11, 25, 8), 42);
    s.betriebshof = welt([platz(4), ["halle", r(10, 5, 8, 15)], ["halle", r(18, 5, 8, 15)]]).gebaut;
    return s;
  }
  const rec = (s: SpielZustand, aendern: (d: Record<string, unknown>) => void = () => {}) => {
    const payload = JSON.parse(JSON.stringify(spielstandDaten(s)));
    aendern(payload);
    return { version: config.storage.saveVersion, payload } as unknown as Parameters<typeof ladeSpielstand>[0];
  };
  const kontext = (s: SpielZustand): PlanKontext => ({ gebaut: s.betriebshof!, belegung: [], ctx, grundstueck: config.grundstueck });
  function mitPlan(): SpielZustand {
    const s = spiel();
    s.hofplan = neuerPlan(s.betriebshof!);
    const k = { ...kontext(s), belegung: [{ busId: 1, platz: { art: "halle", id: 5 }, mass: SOLO }] as Belegung[] };
    expect(planReisseAb(s.hofplan, k, 5).ok).toBe(true);
    expect(planBaue(s.hofplan, k, "lager", r(20, 27, 5, 8)).ok).toBe(true);
    expect(planKaufeZu(s.hofplan, k, "s", 4).ok).toBe(true);
    expect(s.hofplan.umzuege).toHaveLength(1);
    return s;
  }

  it("mit offenem Plan samt Verlauf und Umzügen; ohne Plan steht nichts im Stand", () => {
    const s = mitPlan(), hinweise: LadeHinweis[] = [];
    expect(ladeSpielstand(rec(s), undefined, hinweise)).toEqual(s);
    expect(hinweise).toEqual([]);
    const ohne = spiel();
    expect(Object.keys(spielstandDaten(ohne))).not.toContain("hofplan");
    expect(ladeSpielstand(rec(ohne))).toEqual(ohne);
    expect("hofplan" in ladeSpielstand(rec(ohne))).toBe(false);
    // Ein leerer Plan wird nicht gespeichert
    ohne.hofplan = neuerPlan(ohne.betriebshof!);
    expect(Object.keys(spielstandDaten(ohne))).not.toContain("hofplan");
  });

  it("ein beschädigter Plan fällt weg, der Spielstand lädt trotzdem und meldet es", () => {
    const s = mitPlan();
    const { hofplan: _weg, ...ohne } = s;
    type P = Omit<HofPlan, "schritte"> & { schritte: Record<string, unknown>[] };
    const kaputt: [string, (p: P) => unknown][] = [
      ["kein JSON", () => "{kaputt"],
      ["null", () => "null"],
      ["Zahl", () => 5],
      ["ohne Hof", (p) => ({ ...p, hof: undefined })],
      ["Hofversion", (p) => ((p.hof.version = 9 as 1), p)],
      ["Teil doppelt", (p) => (p.hof.bauteile.push(p.hof.bauteile[0]), p)],
      ["gebautes Teil verschoben", (p) => ((p.hof.bauteile[0].x += 1), p)],
      ["gebautes Teil anderer Art", (p) => ((p.hof.bauteile[0].typ = "lager"), p)],
      ["Teil unbekannter Herkunft", (p) => ((p.hof.bauteile.at(-1)!.id = 3), p)],
      ["krumme Lage", (p) => ((p.hof.bauteile.at(-1)!.b = 5.5), p)],
      ["Kaufpreis des Grundstücks", (p) => ((p.hof.grundstueck.kaufpreisEur -= 1000), p)],
      ["Preis je m²", (p) => ((p.hof.grundstueck.preisEurM2 = 1), p)],
      ["kleineres Grundstück", (p) => ((p.hof.grundstueck.flaeche.b = 50), p)],
      ["Basis", (p) => ((p.basis.naechsteId = 2), p)],
      ["Umzüge", (p) => ({ ...p, umzuege: [{ busId: "1" }] })],
      ["Umzug ohne Lage", (p) => ({ ...p, umzuege: [{ busId: 1, von: { art: "flaeche", id: 3 }, nach: { art: "halle", id: 4 } }] })],
      ["Verlauf keine Liste", (p) => ({ ...p, schritte: 3 })],
      ["Verlauf mit Unsinn", (p) => ({ ...p, schritte: [{ neu: [1], alt: "x" }] })],
      ["Verlauf mit falschem Teil", (p) => (((p.schritte[0].alt as [number, { x: number }][])[0][1].x += 1), p)],
    ];
    for (const [name, f] of kaputt) {
      const hinweise: LadeHinweis[] = [];
      const p = f(JSON.parse(serialisierePlan(s.hofplan!)) as P);
      const geladen = ladeSpielstand(rec(s, (d) => (d.hofplan = typeof p === "string" ? p : JSON.stringify(p))), undefined, hinweise);
      expect(geladen, name).toEqual(ohne);
      expect(hinweise, name).toEqual(["planVerworfen"]);
    }
    // Ohne gebauten Hof gibt es nichts zu planen
    const hinweise: LadeHinweis[] = [];
    expect(ladeSpielstand(rec(s, (d) => (d.betriebshof = null)), undefined, hinweise).hofplan).toBeUndefined();
    expect(hinweise).toEqual(["planVerworfen"]);
  });

  it("nach dem Laden gehen Kauf und Rückgängig wie vorher", () => {
    const s = ladeSpielstand(rec(mitPlan())), k = kontext(s);
    const soll = structuredClone(s.hofplan!.hof);
    expect(planZurueck(s.hofplan!)).toBe(true);
    expect(planKaufeZu(s.hofplan!, k, "s", 4).ok).toBe(true);
    expect(kaufePlan(s.hofplan!, s, [], k).ok).toBe(true);
    expect(s.betriebshof).toEqual(soll);
  });

  it("der Verlauf bleibt klein: 200 Schritte unter 100 KB", () => {
    const w = welt();
    planKaufeZu(w.plan, w.k, "s", 140);
    w.kasse.kontostandEur = 1e9;
    kaufe(w);
    for (let i = 0; i < 100; i++) bauen(w.gebaut, { kontostandEur: 1e9 }, "lager", r(4 + (i % 20) * 4, 40 + Math.floor(i / 20) * 4, 4, 4), ctx);
    w.plan = neuerPlan(w.gebaut);
    const ohneVerlauf = serialisierePlan(w.plan).length;
    for (let i = 0; i < 100; i++) {
      planReisseAb(w.plan, w.k, w.plan.hof.bauteile.at(-1)!.id);
      baue(w, "lager", r(84 + 4 * (i % 4), 40 + 4 * Math.floor(i / 4), 4, 4));
    }
    expect(w.plan.schritte.length).toBe(200);
    expect(serialisierePlan(w.plan).length - ohneVerlauf).toBeLessThan(100_000);
  }, 60_000);

  it("setzeLadeleistung ändert den gebauten Hof nicht über den Plan", () => {
    const w = welt([["ladeplatz", r(4, 5, 4, 15)]]);
    const vorher = structuredClone(w.gebaut);
    planSetzeLadeleistung(w.plan, w.k, w.ids[0], 60);
    expect(w.gebaut).toEqual(vorher);
    expect(setzeLadeleistung(w.gebaut, w.ids[0], 60, cfg)).toBe(true);
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
  });
});
