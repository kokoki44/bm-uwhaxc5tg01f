import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, analysierePlaetze } from "../src/depot/analyse";
import { bauen, baueLadestation, neuerHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { alleBusseHabenPlatz, platzNummer, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import { geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planBaue, planKaufeZu, planKosten, planReisseAb, planZurueck, pruefePlanKauf, serialisierePlan, type PlanKontext } from "../src/fleet/plan";

// Koko, Frage 1 nach 3d (A3d-13): Liegt ein Tor nach einem Zukauf nicht mehr am Rand, lässt es sich im Plan abreißen.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const an = (h: Betriebshof) => analysiereHof(h, ctx);
/** Nur Anschluss und Plätze, ohne Wege: für viele Proben. */
const schnell = (h: Betriebshof) => analysierePlaetze(h, ctx);
type Teil = [BauteilTyp, Rechteck];

/** Gebauter Hof mit den Teilen in dieser Reihenfolge, Ids ab 1. */
function welt(teile: Teil[], b = 100, t = 100) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, b, t), preisEurM2: 200, kaufpreisEur: 1000 });
  for (const [typ, x] of teile) {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, PLATZ);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
  }
  const busse: { id: number; platz: PlatzRef }[] = [], kasse: Kasse = { kontostandEur: 1e7 };
  const belegung = (): Belegung[] => busse.map((x) => ({ busId: x.id, platz: x.platz, mass: SOLO }));
  const k: PlanKontext = { gebaut, get belegung() { return belegung(); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, busse, kasse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
const stelle = (w: Welt, ...plaetze: PlatzRef[]) => {
  for (const platz of plaetze) w.busse.push({ id: w.busse.length + 1, platz });
  expect(alleBusseHabenPlatz(w.gebaut, an(w.gebaut), w.k.belegung, cfg)).toBe(true);
  return w;
};
const kauf = (w: Welt) => kaufePlan(w.plan, w.kasse, w.busse, w.k);
const gelingt = <T extends { ok: boolean }>(e: T): T => {
  expect(e).toMatchObject({ ok: true });
  return e;
};
const TOR = 1;
/** Tor im Westen, Fahrweg y 20 bis 27, Stellplatz 3, Halle aus 4 und 5, Fläche 6 am Zubringer 7. */
const gemischt = () =>
  welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 96, 7)], ["stellplatz", r(4, 5, 4, 15)], ["halle", r(20, 5, 8, 15)], ["halle", r(28, 5, 8, 15)], ["stellflaeche", r(10, 27, 40, 31)], ["fahrweg", r(4, 27, 6, 31)]]);
const aufGemischt = () => stelle(gemischt(), { art: "stellplatz", id: 3 }, { art: "halle", id: 4 }, { art: "flaeche", id: 6, x: 10, y: 27 });
const zukaufWest = (w: Welt) => gelingt(planKaufeZu(w.plan, w.k, "w", 10));

describe("Altes Tor nach einem Zukauf an der Torseite", () => {
  it("Zukauf, altes Tor weg, Fahrweg, neues Tor, Kauf: Bis das neue Tor steht, ist der Kauf mit allen Bussen gesperrt", () => {
    const w = aufGemischt(), vorher = structuredClone(w.busse), konto = w.kasse.kontostandEur;
    const gesperrt = () => {
      expect(kauf(w)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [1, 2, 3] } });
      // Auch nach Speichern und Laden des offenen Plans
      const geladen = ladePlan(serialisierePlan(w.plan), w.gebaut);
      expect(geladen).toEqual(w.plan);
      expect(pruefePlanKauf(geladen, w.kasse, w.k)).toMatchObject({ fehler: "busPlatz", busse: [1, 2, 3] });
      w.plan = geladen;
    };
    zukaufWest(w);
    gesperrt();
    expect(planReisseAb(w.plan, w.k, TOR)).toMatchObject({ ok: true, geplant: false, erstattungEur: (28 * cfg.bauteile.tor.kostenEurM2) / 2, umgesetzt: 0 });
    gesperrt();
    gelingt(planBaue(w.plan, w.k, "fahrweg", r(-6, 20, 10, 7)));
    gesperrt();
    gelingt(planBaue(w.plan, w.k, "tor", r(-10, 20, 4, 7)));
    const summe = planKosten(w.plan, w.gebaut, cfg).summeEur;
    gelingt(kauf(w));
    expect(w.busse).toEqual(vorher);
    expect(w.kasse.kontostandEur).toBeCloseTo(konto - summe, 2);
    expect([alleBusseHabenPlatz(w.gebaut, an(w.gebaut), w.k.belegung, cfg), an(w.gebaut).gueltig, w.gebaut.bauteile.some((b) => b.id === TOR)]).toEqual([true, true, false]);
  });

  it("erreicht das neue Tor nur einen Teil der Busse, nennt die Sperre genau die übrigen", () => {
    const w = aufGemischt();
    zukaufWest(w);
    gelingt(planReisseAb(w.plan, w.k, TOR));
    // Neues Tor im Süden am Zubringer, der Fahrweg im Norden ist ohne Verbindung dorthin
    gelingt(planReisseAb(w.plan, w.k, 7));
    gelingt(planBaue(w.plan, w.k, "fahrweg", r(4, 31, 6, 65)));
    gelingt(planBaue(w.plan, w.k, "tor", r(4, 96, 6, 4)));
    expect(kauf(w)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [1, 2] } });
  });

  it("Rückgängig bringt das Tor zurück, der Plan ist wieder wie davor", () => {
    const w = aufGemischt();
    zukaufWest(w);
    const vorher = structuredClone(w.plan);
    gelingt(planReisseAb(w.plan, w.k, TOR));
    expect(w.plan).not.toEqual(vorher);
    expect(planZurueck(w.plan)).toBe(true);
    expect(w.plan).toEqual(vorher);
    // Auch nach dem Laden
    gelingt(planReisseAb(w.plan, w.k, TOR));
    const geladen = ladePlan(serialisierePlan(w.plan), w.gebaut);
    expect(planZurueck(geladen)).toBe(true);
    expect(geladen).toEqual(vorher);
  });

  it("ein Tor in Betrieb bleibt gesperrt: ohne Zukauf, nach einem Zukauf an anderer Seite und wenn das neue Tor nur über das alte erreichbar ist", () => {
    const belegt = { ok: false, fehler: "belegterPlatz" };
    const w = aufGemischt();
    expect(planReisseAb(w.plan, w.k, TOR)).toEqual(belegt);
    gelingt(planKaufeZu(w.plan, w.k, "s", 10));
    expect(planReisseAb(w.plan, w.k, TOR)).toEqual(belegt);
    zukaufWest(w);
    gelingt(planBaue(w.plan, w.k, "tor", r(-10, 20, 4, 7)));
    gelingt(planBaue(w.plan, w.k, "fahrweg", r(-6, 20, 6, 7)));
    expect(pruefePlanKauf(w.plan, w.kasse, w.k).fehler).toBeNull();
    const vorher = structuredClone(w.plan);
    expect(planReisseAb(w.plan, w.k, TOR)).toEqual(belegt);
    expect(w.plan).toEqual(vorher);
  });

  it("hat ein Bus noch Zufahrt und ein anderer wartet, schützt der Abriss beide auf ihre Art", () => {
    // Zwei getrennte Netze: Tor im Westen und Tor im Osten, je ein Stellplatz
    const w = stelle(welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 30, 7)], ["stellplatz", r(4, 5, 4, 15)], ["tor", r(96, 20, 4, 7)], ["fahrweg", r(60, 20, 36, 7)], ["stellplatz", r(60, 5, 4, 15)]]), { art: "stellplatz", id: 3 }, { art: "stellplatz", id: 6 });
    zukaufWest(w);
    expect(planReisseAb(w.plan, w.k, 4)).toEqual({ ok: false, fehler: "belegterPlatz" });
    gelingt(planReisseAb(w.plan, w.k, TOR));
    expect(kauf(w)).toMatchObject({ ok: false, pruefung: { busse: [1] } });
  });

  it("der Platz eines wartenden Busses bleibt gesperrt: Stellplatz, Fläche und Halle, wenn der Rest nicht für alle reicht", () => {
    const w = aufGemischt();
    zukaufWest(w);
    gelingt(planReisseAb(w.plan, w.k, TOR));
    const vorher = structuredClone(w.plan);
    for (const id of [3, 6]) expect(planReisseAb(w.plan, w.k, id)).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect(w.plan).toEqual(vorher);
    // Ein Bus in der Halle: Der andere Teil reicht, der Bezug wechselt. Danach ist die Halle fest
    gelingt(planReisseAb(w.plan, w.k, 4));
    expect(geplanteBelegung(w.plan, w.k)[1].platz).toEqual({ art: "halle", id: 5 });
    expect(planReisseAb(w.plan, w.k, 5)).toEqual({ ok: false, fehler: "belegterPlatz" });
    // Drei Busse in der Halle: In einen Teil passen nur zwei
    const v = stelle(gemischt(), { art: "halle", id: 4 }, { art: "halle", id: 4 }, { art: "halle", id: 5 });
    zukaufWest(v);
    gelingt(planReisseAb(v.plan, v.k, TOR));
    for (const id of [4, 5]) expect(planReisseAb(v.plan, v.k, id)).toEqual({ ok: false, fehler: "belegterPlatz" });
  });

  /** Zwei Flächen übereinander, die ohne Anschluss verschmelzen würden (Aufbau aus F1). */
  const stapel = () =>
    welt([["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 4, 67)], ["fahrweg", r(8, 23, 4, 5)], ["fahrweg", r(8, 40, 4, 5)], ["stellflaeche", r(12, 10, 100, 17)], ["stellflaeche", r(12, 27, 100, 31)]], 200, 120);
  const neuesTor = (w: Welt) => {
    gelingt(planBaue(w.plan, w.k, "fahrweg", r(-6, 60, 10, 7)));
    gelingt(planBaue(w.plan, w.k, "tor", r(-10, 60, 4, 7)));
  };

  it("Fläche mit Schutzmerkmal: Tor und Fahrwege dürfen weg, der wartende Bus behält seinen Platz im Muster", () => {
    const w = stelle(stapel(), { art: "flaeche", id: 6, x: 12, y: 44 }), nr = platzNummer(an(w.gebaut), w.busse[0].platz);
    zukaufWest(w);
    gelingt(planReisseAb(w.plan, w.k, TOR));
    gelingt(planReisseAb(w.plan, w.k, 3));
    const da = geplanteBelegung(w.plan, w.k)[0];
    expect([nr, platzNummer(an(w.plan.hof), da.platz)]).toEqual([expect.any(Number), nr]);
    expect(kauf(w)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [1] } });
    neuesTor(w);
    gelingt(kauf(w));
    expect(w.busse[0].platz).toMatchObject({ x: 12, y: 44 });
  });

  it("wartende Ladestation: Das alte Tor darf weg, die Station behält Platz und Id und zählt mit dem neuen Tor wieder", () => {
    const w = stapel();
    gelingt(baueLadestation(w.gebaut, { kontostandEur: 1e9 }, { x: 12, y: 44 }, cfg));
    w.plan = neuerPlan(w.gebaut);
    const stationen = (h: Betriebshof) => h.bauteile.flatMap((b) => (b.stationen ?? []).map((s) => ({ ...s, teil: b.id }))), vorher = stationen(w.gebaut);
    const zaehlt = () => [an(w.plan.hof).summe.ladepunkte, [...an(w.plan.hof).flaechen.values()].flatMap((f) => [...f.stationen.values()]).length];
    zukaufWest(w);
    expect(planReisseAb(w.plan, w.k, TOR)).toMatchObject({ ok: true, stationenVerlegt: 0, stationenEntfernt: 0 });
    expect([stationen(w.plan.hof), zaehlt()]).toEqual([vorher, [0, 1]]);
    neuesTor(w);
    expect([stationen(w.plan.hof), zaehlt()]).toEqual([vorher, [1, 1]]);
  });

  it("Zufallsprobe: Nach Zukauf und beliebigen Abrissen gibt es jeden Platz noch, gekauft wird nur mit Zufahrt für alle", () => {
    let s = 2027, erlaubt = 0, gekauft = 0;
    const z = (n: number) => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return Math.floor((s / 2147483648) * n);
    };
    for (let i = 0; i < 12; i++) {
      const w = aufGemischt();
      zukaufWest(w);
      for (let j = 0; j < 5; j++) {
        const teile = w.plan.hof.bauteile, vor = geplanteBelegung(w.plan, w.k), a = schnell(w.plan.hof);
        const hatte = vor.filter((b) => alleBusseHabenPlatz(w.plan.hof, a, [b], cfg)).map((b) => b.busId);
        if (planReisseAb(w.plan, w.k, teile[z(teile.length)].id).ok) erlaubt++;
        const nach = geplanteBelegung(w.plan, w.k), n = schnell(w.plan.hof), ids = new Set(w.plan.hof.bauteile.map((b) => b.id));
        expect(nach.filter((b) => alleBusseHabenPlatz(w.plan.hof, n, [b], cfg)).map((b) => b.busId)).toEqual(expect.arrayContaining(hatte));
        expect(nach.every((b) => ids.has(b.platz.id))).toBe(true);
        expect(platzNummer(n, nach[2].platz)).not.toBeNull();
        if (z(2)) planBaue(w.plan, w.k, "tor", r(-10, 20, 4, 7));
        if (z(2)) planBaue(w.plan, w.k, "fahrweg", r(-6, 20, z(2) ? 10 : 6, 7));
        const p = pruefePlanKauf(w.plan, w.kasse, w.k), alle = alleBusseHabenPlatz(w.plan.hof, schnell(w.plan.hof), geplanteBelegung(w.plan, w.k), cfg);
        expect(p.fehler).toBe(alle ? null : "busPlatz");
        if (alle) gekauft++;
      }
    }
    expect([erlaubt > 12, gekauft > 0]).toEqual([true, true]);
  });
});
