import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, baukostenEur, ladeHof, neuerHof, serialisiereHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck, Seite } from "../src/depot/rechteck";
import { berechneWege } from "../src/depot/wege";
import { freiePlaetze, schuetzeNachLaden, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import {
  abrissErstattungEur, geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planBaue, planBaueLadestation, planBaueLadestationAus, planKaufeZu, planKosten, planLeer, planReisseAb,
  planSetzeHallenStationen, planSetzeLadeleistung, planZurueck, serialisierePlan, type PlanKontext,
} from "../src/fleet/plan";

// Nachbesserung des Editors, Schritt 8: Ladestationen in der Halle als Anzahl je Hallen-Verbund (A3d-25).
const cfg = config.betriebshof;
const STATION = cfg.ladestationEur, HALB = STATION / 2, { min, max, standard } = cfg.ladeleistungKw;
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
// Der kleinste Bus braucht 2,893 m Breite: 8 m Zufahrt sind 2 Plätze, 12 m 4, 14 m 4, 16 m 5, 24 m 8, 30 m 10
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht" };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const cent = (x: number) => Math.round(x * 100) / 100;

function welt(teile: [BauteilTyp, Rechteck][], b = 160, t = 80) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, b, t), preisEurM2: 200, kaufpreisEur: 1000 });
  const ids = teile.map(([typ, x]) => {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, typ === "stellflaeche" ? PLATZ : undefined);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
    return e.bauteil.id;
  });
  const busse: { id: number; platz: PlatzRef }[] = [], kasse: Kasse = { kontostandEur: 1e8 };
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, ids, h: ids.filter((_, i) => teile[i][0] === "halle"), busse, kasse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
/** Tor und Fahrweg von West nach Ost, Hallen an seiner Südseite: [x, Breite], 15 m tief. */
const H = (x: number, b: number): Rechteck => r(x, 27, b, 15);
const hallen = (...l: [number, number][]) => welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 150, 7)], ...l.map(([x, b]): [BauteilTyp, Rechteck] => ["halle", H(x, b)])]);
const halb = (b: number, t = 15) => baukostenEur("halle", { b, t }, cfg) / 2;

const analyse = (h: Betriebshof) => analysiereHof(h, ctx);
/** Anzahl und Leistung je Hallen-Verbund, nach seiner Id. */
const stand = (h: Betriebshof) => { const a = analyse(h); return a.verbuende.filter((v) => v.typ === "halle").map((v) => { const s = a.hallenStationen.get(v.id); return s ? [s.anzahl, s.ladeleistungKw] : [0]; }); };
const punkte = (h: Betriebshof) => analyse(h).summe.ladepunkte;
const kosten = (w: Welt) => planKosten(w.plan, w.gebaut, cfg);
const soll = (neuEur: number, erstattungEur: number) => ({ neuEur, zukaufEur: 0, erstattungEur, summeEur: cent(neuEur - erstattungEur) });
const setze = (w: Welt, id: number, n: number) => planSetzeHallenStationen(w.plan, w.k, id, n);
const kaufe = (w: Welt) => expect(kaufePlan(w.plan, w.kasse, w.busse, w.k).ok).toBe(true);
/** Kauft Stationen in der Halle i, auf Wunsch mit Leistung. */
function mit(w: Welt, ...je: [i: number, n: number, kw?: number][]) {
  for (const [i, n, kw] of je) {
    expect(setze(w, w.h[i], n).ok).toBe(true);
    if (kw) expect(planSetzeLadeleistung(w.plan, w.k, w.h[i], kw)).toBe(true);
  }
  kaufe(w);
  return w;
}
const alleIds = (h: Betriebshof) => h.bauteile.flatMap((b) => [...(b.hallenStationen ?? []), ...(b.stationen ?? []).map((s) => s.id)]);

describe("Ladestationen in der Halle: Anzahl und Leistung", () => {
  it("erhöhen und verringern: 75.000 € je Station, Ausbau einer gekauften bringt die Hälfte, ohne Kauf dazwischen kostet nichts", () => {
    const w = hallen([10, 12]), id = w.h[0];
    expect(setze(w, id, 3)).toEqual({ ok: true, anzahl: 3, kostenEur: 3 * STATION, erstattungEur: 0 });
    expect(kosten(w)).toEqual(soll(3 * STATION, 0));
    expect(stand(w.plan.hof)).toEqual([[3, standard]]);
    expect([punkte(w.plan.hof), punkte(w.gebaut)]).toEqual([3, 0]);
    expect(setze(w, id, 1)).toEqual({ ok: true, anzahl: 1, kostenEur: -2 * STATION, erstattungEur: 0 });
    expect(setze(w, id, 0).ok).toBe(true);
    expect([kosten(w), planLeer(w.plan, w.gebaut)]).toEqual([soll(0, 0), true]);
    setze(w, id, 4);
    const konto = w.kasse.kontostandEur;
    kaufe(w);
    expect(w.kasse.kontostandEur).toBe(konto - 4 * STATION);
    // Gekaufte: drei ausbauen, zwei davon doch behalten, eine neue gibt es dafür nicht
    expect(setze(w, id, 1)).toEqual({ ok: true, anzahl: 1, kostenEur: 0, erstattungEur: 3 * HALB });
    expect(setze(w, id, 3)).toEqual({ ok: true, anzahl: 3, kostenEur: 0, erstattungEur: -2 * HALB });
    expect(kosten(w)).toEqual(soll(0, HALB));
    setze(w, id, 4);
    expect([kosten(w), planLeer(w.plan, w.gebaut)]).toEqual([soll(0, 0), true]);
  });

  it("nach dem Kauf des Ausbaus kostet ein neuer Einbau wieder voll", () => {
    const w = mit(hallen([10, 12]), [0, 3]);
    setze(w, w.h[0], 1), kaufe(w), setze(w, w.h[0], 3);
    expect(kosten(w)).toEqual(soll(2 * STATION, 0));
  });

  it("höchstens so viele wie Plätze, ohne Plätze keine, und nur ganze Zahlen ab 0", () => {
    // Die zweite Halle liegt nicht am Fahrweg und hat 0 Plätze
    const w = welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 150, 7)], ["halle", H(10, 12)], ["halle", r(60, 50, 12, 15)]]);
    const [nah, fern] = w.h;
    expect(setze(w, nah, 5)).toEqual({ ok: false, fehler: "zuViele", hoechstens: 4 });
    expect(setze(w, fern, 1)).toEqual({ ok: false, fehler: "zuViele", hoechstens: 0 });
    expect(setze(w, fern, 0)).toEqual({ ok: true, anzahl: 0, kostenEur: 0, erstattungEur: 0 });
    for (const n of [-1, 1.5, NaN, Infinity]) expect(setze(w, nah, n)).toEqual({ ok: false, fehler: "ungueltig" });
    for (const id of [999, w.ids[1]]) expect(setze(w, id, 1)).toEqual({ ok: false, fehler: "unbekannt" });
    expect([planLeer(w.plan, w.gebaut), w.plan.schritte.length]).toEqual([true, 0]);
    expect(setze(w, nah, 4).ok).toBe(true);
  });

  it("die Obergrenze gilt für den ganzen Verbund, egal welches Teil gewählt ist", () => {
    const w = hallen([10, 12], [22, 12]);
    expect(analyse(w.gebaut).summe.hallenplaetze).toBe(8);
    expect(setze(w, w.h[1], 9)).toEqual({ ok: false, fehler: "zuViele", hoechstens: 8 });
    setze(w, w.h[1], 8);
    expect(setze(w, w.h[0], 6)).toMatchObject({ ok: true, anzahl: 6 });
    expect(stand(w.plan.hof)).toEqual([[6, standard]]);
  });

  it("Leistung: kostet nichts, gilt für alle, bleibt beim Erhöhen; ohne Station gibt es keine", () => {
    const w = hallen([10, 12], [22, 12]), [a, b] = w.h;
    expect(planSetzeLadeleistung(w.plan, w.k, a, 100)).toBe(false);
    setze(w, a, 5);
    const vorher = kosten(w);
    expect(planSetzeLadeleistung(w.plan, w.k, b, max)).toBe(true);
    expect([stand(w.plan.hof), kosten(w)]).toEqual([[[5, max]], vorher]);
    for (const kw of [min - 1, max + 1, NaN]) expect(planSetzeLadeleistung(w.plan, w.k, b, kw)).toBe(false);
    setze(w, a, 8);
    expect(stand(w.plan.hof)).toEqual([[8, max]]);
    kaufe(w);
    // Alle ausgebaut und wieder zurückgenommen: die gekaufte Leistung
    setze(w, a, 0);
    expect(w.plan.hof.bauteile.some((x) => "hallenStationen" in x || (x.typ === "halle" && "ladeleistungKw" in x))).toBe(false);
    setze(w, a, 8);
    expect([stand(w.plan.hof), planLeer(w.plan, w.gebaut)]).toEqual([[[8, max]], true]);
  });

  it("Hallenplätze bleiben normale Plätze, Busse bleiben stehen, die Halle zählt beim mittleren Weg zum Ladepunkt", () => {
    const w = hallen([10, 12], [60, 12]), [a, b] = w.h;
    w.busse.push({ id: 1, platz: { art: "halle", id: a } }, { id: 2, platz: { art: "halle", id: a } });
    const vorher = analyse(w.gebaut), frei = freiePlaetze(w.gebaut, vorher, w.k.belegung, SOLO, cfg);
    setze(w, b, 2);
    const a2 = analyse(w.plan.hof), wege = berechneWege(w.plan.hof, a2, cfg);
    expect(wege.pauschal.zumLadeplatzS).toBe(wege.je.get(b)!.fahrzeitS);
    expect(berechneWege(w.gebaut, vorher, cfg).pauschal.zumLadeplatzS).toBeNull();
    expect({ ...a2.summe, ladepunkte: 0 }).toEqual(vorher.summe);
    setze(w, a, 4);
    expect(freiePlaetze(w.plan.hof, analyse(w.plan.hof), w.k.belegung, SOLO, cfg)).toEqual(frei);
    kaufe(w);
    expect(w.busse.map((x) => x.platz)).toEqual([{ art: "halle", id: a }, { art: "halle", id: a }]);
  });
});

describe("Ladestationen in der Halle: Verschmelzen und Trennen", () => {
  it("ein drittes Teil verbindet zwei Hallen: Die Summe bleibt, es gilt die Leistung der Halle mit mehr Stationen, bezahlt wird nur das Teil", () => {
    const w = mit(hallen([10, 12], [34, 12]), [0, 2, 100], [1, 3, 200]);
    const e = planBaue(w.plan, w.k, "halle", H(22, 12));
    expect(e).toMatchObject({ ok: true });
    expect("hallenStationen" in e).toBe(false);
    expect([stand(w.plan.hof), kosten(w)]).toEqual([[[5, 200]], soll(2 * halb(12), 0)]);
    // Wieder getrennt hat jede Halle ihre eigenen
    expect(planReisseAb(w.plan, w.k, e.ok ? e.bauteil.id : 0)).toMatchObject({ ok: true, erstattungEur: 0 });
    expect([stand(w.plan.hof), kosten(w)]).toEqual([[[2, 200], [3, 200]], soll(0, 0)]);
    planZurueck(w.plan), planZurueck(w.plan);
    expect([stand(w.plan.hof), planLeer(w.plan, w.gebaut)]).toEqual([[[2, 100], [3, 200]], true]);
  });

  it("bei gleich vielen Stationen gilt die Leistung der älteren Halle; ein Anbau ohne Station ändert nichts", () => {
    const w = mit(hallen([34, 12], [10, 12]), [0, 2, 300], [1, 2, 100]);
    planBaue(w.plan, w.k, "halle", H(22, 12));
    expect(stand(w.plan.hof)).toEqual([[4, 300]]);
    const v = mit(hallen([10, 12]), [0, 4, 60]);
    planBaue(v.plan, v.k, "halle", H(22, 12));
    expect(stand(v.plan.hof)).toEqual([[4, 60]]);
    expect(setze(v, v.h[0], 8)).toMatchObject({ ok: true, kostenEur: 4 * STATION });
  });

  it("Zerfallen in zwei Hallen: Stationen des abgerissenen Teils füllen die Reste, solange Platz ist", () => {
    // 12 + 8 + 12 m = 11 Plätze; einzeln bleiben 4 und 4
    const w = mit(hallen([10, 12], [22, 8], [30, 12]), [0, 7, 80]);
    expect(planReisseAb(w.plan, w.k, w.h[1])).toMatchObject({ ok: true, erstattungEur: halb(8) });
    const s = stand(w.plan.hof);
    expect(s.map(([n]) => n).reduce((p, q) => p + q)).toBe(7);
    expect(s.every(([n, kw]) => n <= 4 && kw === 80)).toBe(true);
    expect(kosten(w)).toEqual(soll(0, halb(8)));
    // Dieselben Stationen, nur anders verteilt
    expect(alleIds(w.plan.hof).sort()).toEqual(alleIds(w.gebaut).sort());
  });

  it("Zerfallen ohne genug Platz: Der Rest wird erstattet, mit Anzahl und Betrag", () => {
    const w = mit(hallen([10, 12], [22, 8], [30, 12]), [0, 11]);
    const vorschau = abrissErstattungEur(w.plan, w.k, w.h[1], analyse(w.plan.hof));
    expect(planReisseAb(w.plan, w.k, w.h[1])).toMatchObject({ ok: true, erstattungEur: halb(8) + 3 * HALB, hallenStationen: { entfernt: 3, erstattungEur: 3 * HALB } });
    expect([stand(w.plan.hof), kosten(w), vorschau]).toEqual([[[4, standard], [4, standard]], soll(0, halb(8) + 3 * HALB), halb(8) + 3 * HALB]);
  });

  it("nie größer als nötig: Ein Rest ohne Zufahrt nimmt erst Stationen, wenn die erreichbaren voll sind", () => {
    // Das südliche Teil hängt nur an der Halle; ohne die nördlichen hat es keine Zufahrt
    const w = welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 150, 7)], ["halle", r(10, 42, 12, 15)], ["halle", H(10, 12)], ["halle", H(22, 12)]]);
    mit(w, [0, 5]);
    expect(planReisseAb(w.plan, w.k, w.h[1]).ok).toBe(true);
    expect([stand(w.plan.hof), punkte(w.plan.hof)]).toEqual([[[1, standard], [4, standard]], 4]);
  });
});

describe("Ladestationen in der Halle: Schrumpfen", () => {
  it("Teilabriss: Überzählige werden zur Hälfte erstattet, nur geplante bringen nichts und gehen zuerst", () => {
    const w = mit(hallen([10, 12], [22, 12]), [0, 5]);
    setze(w, w.h[0], 7);
    expect(planReisseAb(w.plan, w.k, w.h[1])).toMatchObject({ ok: true, erstattungEur: halb(12) + HALB, hallenStationen: { entfernt: 3, erstattungEur: HALB } });
    expect([stand(w.plan.hof), kosten(w)]).toEqual([[[4, standard]], soll(0, halb(12) + HALB)]);
    // Ein neuer Anbau schafft wieder Platz: Die gekaufte kommt kostenlos zurück, die nächste kostet
    planBaue(w.plan, w.k, "halle", H(22, 12));
    expect(setze(w, w.h[0], 6)).toEqual({ ok: true, anzahl: 6, kostenEur: STATION, erstattungEur: -HALB });
    expect(kosten(w)).toEqual(soll(2 * halb(12) + STATION, halb(12)));
  });

  it("Teilabriss mit genug Platz: keine Meldung, nichts erstattet, auch wenn die Stationen auf dem abgerissenen Teil gezählt wurden", () => {
    for (const weg of [0, 1]) {
      const w = mit(hallen([10, 12], [22, 12]), [0, 4]);
      const e = planReisseAb(w.plan, w.k, w.h[weg]);
      expect(e).toMatchObject({ ok: true, erstattungEur: halb(12) });
      expect("hallenStationen" in e).toBe(false);
      expect(stand(w.plan.hof)).toEqual([[4, standard]]);
    }
  });

  it("Abriss der ganzen Halle erstattet alle gekauften, geplante nichts", () => {
    const w = mit(hallen([10, 12]), [0, 2]);
    setze(w, w.h[0], 4);
    expect(abrissErstattungEur(w.plan, w.k, w.h[0], analyse(w.plan.hof))).toBe(halb(12) + 2 * HALB);
    expect(planReisseAb(w.plan, w.k, w.h[0])).toMatchObject({ ok: true, erstattungEur: halb(12) + 2 * HALB, hallenStationen: { entfernt: 4, erstattungEur: 2 * HALB } });
    // An derselben Stelle neu gebaut ist es eine neue Halle
    const neu = planBaue(w.plan, w.k, "halle", H(10, 12));
    expect(setze(w, neu.ok ? neu.bauteil.id : 0, 1)).toMatchObject({ ok: true, kostenEur: STATION });
  });

  /** Halle 30 m breit an zwei Fahrwegen, Grenze bei x 24: 10 Plätze, ohne den östlichen 4. */
  const anZweien = () => welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 20, 7)], ["fahrweg", r(24, 20, 20, 7)], ["halle", H(10, 30)]]);

  it("ein Fahrweg fällt weg und die Halle hat weniger Plätze: Überzählige werden erstattet, ein neuer Fahrweg bringt sie nicht von selbst zurück", () => {
    const w = mit(anZweien(), [0, 6]);
    expect(planReisseAb(w.plan, w.k, w.ids[2])).toMatchObject({ ok: true, hallenStationen: { entfernt: 2, erstattungEur: 2 * HALB } });
    expect(stand(w.plan.hof)).toEqual([[4, standard]]);
    expect(planBaue(w.plan, w.k, "fahrweg", r(24, 20, 20, 7)).ok).toBe(true);
    expect(stand(w.plan.hof)).toEqual([[4, standard]]);
    // Von Hand kostenlos zurück
    expect(setze(w, w.h[0], 6)).toMatchObject({ ok: true, kostenEur: 0, erstattungEur: -2 * HALB });
  });

  it("ein neuer Fahrweg oder ein anderes Bauteil ändert die Anzahl nicht", () => {
    const w = mit(anZweien(), [0, 10]);
    for (const [typ, x] of [["fahrweg", r(4, 42, 40, 7)], ["lager", r(44, 27, 6, 8)]] as [BauteilTyp, Rechteck][]) {
      const e = planBaue(w.plan, w.k, typ, x);
      expect([e.ok, "hallenStationen" in e]).toEqual([true, false]);
    }
    expect(stand(w.plan.hof)).toEqual([[10, standard]]);
  });

  it("Halle nicht mehr erreichbar: Stationen bleiben, zählen nicht, lassen sich verringern, aber nicht erhöhen; wieder erreichbar zählen sie", () => {
    const w = mit(anZweien(), [0, 6]), id = w.h[0];
    const e = planReisseAb(w.plan, w.k, w.ids[1]);
    expect([e.ok, "hallenStationen" in e]).toEqual([true, false]);
    expect([stand(w.plan.hof), punkte(w.plan.hof)]).toEqual([[[6, standard]], 0]);
    expect(setze(w, id, 7)).toEqual({ ok: false, fehler: "zuViele", hoechstens: 6 });
    expect(setze(w, id, 5)).toMatchObject({ ok: true, anzahl: 5 });
    planBaue(w.plan, w.k, "fahrweg", r(4, 20, 20, 7));
    expect([stand(w.plan.hof), punkte(w.plan.hof)]).toEqual([[[5, standard]], 5]);
  });

  it("Zukauf an der Torseite: Ohne Tor am Rand bleiben alle Stationen, mit dem neuen Tor zählen sie wieder", () => {
    const w = mit(hallen([10, 12]), [0, 4]);
    const e = planKaufeZu(w.plan, w.k, "w", 5);
    expect([e.ok, "hallenStationen" in e, stand(w.plan.hof), punkte(w.plan.hof)]).toEqual([true, false, [[4, standard]], 0]);
    planBaue(w.plan, w.k, "tor", r(-5, 20, 5, 7));
    expect([stand(w.plan.hof), punkte(w.plan.hof)]).toEqual([[[4, standard]], 4]);
  });

  it("Zukauf, durch den nur eins von zwei Toren wegfällt: Die Halle verliert Plätze, Überzählige werden erstattet", () => {
    // Zwei getrennte Fahrwege, jeder mit eigenem Tor; die Halle liegt mit 14 m am westlichen und mit 14 m am östlichen
    const w = welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 20, 7)], ["fahrweg", r(26, 20, 130, 7)], ["tor", r(156, 20, 4, 7)], ["halle", H(10, 30)]]);
    mit(w, [0, 8]);
    expect(planKaufeZu(w.plan, w.k, "w", 5)).toMatchObject({ ok: true, hallenStationen: { entfernt: 4, erstattungEur: 4 * HALB } });
    expect(stand(w.plan.hof)).toEqual([[4, standard]]);
  });

  it("ein unerreichbarer Rest hält höchstens so viele, wie er mit Zufahrt Plätze hätte", () => {
    const w = welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 150, 7)], ["halle", H(10, 30)], ["halle", r(10, 42, 30, 8)]]);
    mit(w, [0, 10]);
    // Der Rest ist 30 × 8 m groß und hätte von Norden 10 Plätze, einer mit 8 × 15 m hätte 5
    expect(planReisseAb(w.plan, w.k, w.h[0]).ok).toBe(true);
    expect([stand(w.plan.hof), punkte(w.plan.hof)]).toEqual([[[10, standard]], 0]);
    const v = welt([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 150, 7)], ["halle", H(10, 30)], ["halle", r(10, 42, 8, 15)]]);
    mit(v, [0, 10]);
    expect(planReisseAb(v.plan, v.k, v.h[0])).toMatchObject({ ok: true, hallenStationen: { entfernt: 5, erstattungEur: 5 * HALB } });
  });
});

describe("Ladestationen in der Halle: Rückgängig, Speichern, Laden", () => {
  it("Rückgängig nimmt jeden Schritt genau zurück, auch nach Speichern und Laden", () => {
    const w = mit(hallen([10, 12], [22, 12]), [0, 5, 90]);
    const staende = [structuredClone(w.plan.hof.bauteile)];
    for (const tun of [() => setze(w, w.h[0], 8), () => planSetzeLadeleistung(w.plan, w.k, w.h[1], 40), () => planReisseAb(w.plan, w.k, w.h[0]), () => setze(w, w.h[1], 1)])
      tun(), staende.push(structuredClone(w.plan.hof.bauteile));
    w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
    for (; staende.length > 1; planZurueck(w.plan)) expect(w.plan.hof.bauteile).toEqual(staende.pop());
    expect([w.plan.hof.bauteile, planLeer(w.plan, w.gebaut)]).toEqual([staende[0], true]);
  });

  it("Hof speichern und laden; ein alter Stand ohne Feld lädt unverändert", () => {
    const w = mit(hallen([10, 12], [60, 12]), [0, 3, 75]);
    expect(ladeHof(serialisiereHof(w.gebaut))).toEqual(w.gebaut);
    const alt = hallen([10, 12]).gebaut;
    expect(serialisiereHof(alt)).not.toContain("hallenStationen");
    expect(ladeHof(serialisiereHof(alt))).toEqual(alt);
  });

  it("mehr Stationen als Plätze im Stand: Er lädt, es zählen nur so viele wie Plätze, der nächste Schritt erstattet den Rest", () => {
    const w = mit(hallen([10, 12]), [0, 4]), b = w.gebaut.bauteile.find((x) => x.id === w.h[0])!;
    b.hallenStationen!.push(w.gebaut.naechsteId++, w.gebaut.naechsteId++);
    const hof = ladeHof(serialisiereHof(w.gebaut));
    expect(hof).toEqual(w.gebaut);
    schuetzeNachLaden(hof, [], ctx);
    expect([stand(hof), punkte(hof)]).toEqual([[[6, standard]], 4]);
    w.plan = neuerPlan(w.gebaut);
    expect(planBaue(w.plan, w.k, "halle", H(60, 12))).toMatchObject({ ok: true, hallenStationen: { entfernt: 2, erstattungEur: 2 * HALB } });
    expect(stand(w.plan.hof)[0]).toEqual([4, standard]);
  });

  it("ungültige Angaben werden abgelehnt", () => {
    const w = mit(hallen([10, 12], [60, 12]), [0, 2], [1, 1]), [a, b] = w.h;
    const lade = (aendern: (h: Betriebshof, teil: (id: number) => Betriebshof["bauteile"][number]) => void) => () => {
      const h = structuredClone(w.gebaut);
      aendern(h, (id) => h.bauteile.find((x) => x.id === id)!);
      return ladeHof(serialisiereHof(h));
    };
    expect(lade(() => {})).not.toThrow();
    const s = alleIds(w.gebaut);
    const falsch: [string, Parameters<typeof lade>[0]][] = [
      ["dieselbe Id zweimal", (_, t) => (t(a).hallenStationen = [s[0], s[0]])],
      ["dieselbe Id in zwei Hallen", (_, t) => t(b).hallenStationen!.push(s[0])],
      ["Id eines Bauteils", (_, t) => (t(a).hallenStationen = [b])],
      ["Id noch nicht vergeben", (h, t) => (t(a).hallenStationen = [h.naechsteId])],
      ["keine ganze Zahl", (_, t) => (t(a).hallenStationen = [1.5])],
      ["Zahl statt Liste", (_, t) => (t(a).hallenStationen = 2 as unknown as number[])],
      ["ohne Leistung", (_, t) => delete t(a).ladeleistungKw],
      ["Leistung zu hoch", (_, t) => (t(a).ladeleistungKw = max + 1)],
      ["an einem Fahrweg", (_, t) => (t(w.ids[1]).hallenStationen = t(a).hallenStationen!.splice(0))],
    ];
    for (const [name, f] of falsch) expect(lade(f), name).toThrow(/Ladestation ungültig/);
  });

  it("ein Plan darf keine Station mit alter Id enthalten, die nicht in einer Halle gekauft ist", () => {
    const w = mit(hallen([10, 12]), [0, 2]);
    setze(w, w.h[0], 3);
    expect(() => ladePlan(serialisierePlan(w.plan), w.gebaut)).not.toThrow();
    const ohne = structuredClone(w.gebaut);
    ohne.bauteile.find((b) => b.id === w.h[0])!.hallenStationen!.pop();
    expect(() => ladePlan(serialisierePlan(w.plan), ohne)).toThrow(/passt nicht/);
  });
});

describe("Ladestationen in der Halle: Zufallsprobe", () => {
  it("Hallen, Flächen und Stellplätze gemischt: Nie mehr als Plätze, verloren geht nur, was nirgends mehr Platz hat, die Summe stimmt auf den Cent", () => {
    let s = 808;
    const z = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), (s >>> 8) % n);
    const krumm: HofKontext = { ...ctx, cfg: { ...cfg, ladestationEur: 74_999.99 } };
    const zahl = { rauf: 0, runter: 0, zurueck: 0, verschmolzen: 0, geteilt: 0, entfallen: 0, unerreichbar: 0, kauf: 0, fahrwegWeg: 0 };
    for (let lauf = 0; lauf < 45; lauf++) {
      // Fahrweg in Stücken, südlich davon Hallenteile lückenlos, nördlich eine Fläche und ein Stellplatz
      const breiten = Array.from({ length: 5 }, () => 8 + z(9)), xs = breiten.map((_, i) => 6 + breiten.slice(0, i).reduce((p, q) => p + q, 0));
      const stuecke = [r(4, 20, 20, 7), r(24, 20, 14, 7), r(38, 20, 12, 7), r(50, 20, 60, 7)], teil = (i: number) => H(xs[i], breiten[i]), unten = (i: number) => r(xs[i], 42, breiten[i], 8 + 7 * (i % 2));
      const w = welt([["tor", r(0, 20, 4, 7)], ...stuecke.map((x): [BauteilTyp, Rechteck] => ["fahrweg", x]), ...[0, 1, 2, 3, 4].filter(() => z(4)).map((i): [BauteilTyp, Rechteck] => ["halle", teil(i)]),
        ["stellflaeche", r(24, 0, 30, 20)], ["stellplatz", r(60, 5, 4, 15)]], 120, 80);
      w.k.ctx = krumm, w.kasse.kontostandEur = 1e9;
      let bus = 1, west = 0;
      for (let i = 0; i < 25; i++) {
        const vorher = structuredClone(w.plan.hof), av = analyse(vorher), was = z(18), hv = vorher.bauteile.filter((b) => b.typ === "halle");
        const eine = hv[z(hv.length || 1)];
        let hand = false, zurueck = false;
        if (was < 6 && eine) {
          const v = av.verbundVon.get(eine.id)!, plaetze = av.summe.hallenplaetze && (av.verbundKapazitaet.get(v.id) as { plaetze: number }).plaetze, jetzt = av.hallenStationen.get(v.id)?.anzahl ?? 0;
          const n = z(12), e = planSetzeHallenStationen(w.plan, w.k, eine.id, n);
          expect(e.ok).toBe(n <= plaetze || (!plaetze && n <= jetzt));
          if (e.ok) (hand = true), zahl[n > jetzt ? "rauf" : "runter"]++, expect(analyse(w.plan.hof).hallenStationen.get(v.id)?.anzahl ?? 0).toBe(n);
        } else if (was < 7 && eine) planSetzeLadeleistung(w.plan, w.k, eine.id, min + z(max - min));
        else if (was < 9) {
          // Gern eine Lücke zwischen zwei Hallen, damit sie verschmelzen
          const fehlt = [0, 1, 2, 3, 4].filter((j) => !hv.some((b) => b.x === xs[j] && b.y === 27));
          planBaue(w.plan, w.k, "halle", fehlt.length && z(4) ? teil(fehlt[z(fehlt.length)]) : unten(z(5)));
        }
        else if (was < 12 && eine) planReisseAb(w.plan, w.k, eine.id);
        else if (was < 13) {
          const f = vorher.bauteile.filter((b) => b.typ === "fahrweg"), b = f[z(f.length || 1)];
          if (b && planReisseAb(w.plan, w.k, b.id).ok) zahl.fahrwegWeg++;
        } else if (was < 14) for (const x of stuecke) planBaue(w.plan, w.k, "fahrweg", x);
        else if (was < 15) {
          const a = analyse(w.plan.hof), pl = [...a.flaechen.values()].flatMap((fl) => fl.muster.plaetze), sp = vorher.bauteile.find((b) => b.typ === "stellplatz");
          const ort = sp && z(4) === 0 ? sp.id : pl[z(pl.length || 1)];
          if (ort !== undefined) (hand = true), planBaueLadestation(w.plan, w.k, ort).ok || planBaueLadestationAus(w.plan, w.k, ort);
        } else if (was < 16) {
          if (z(3) === 0 && planKaufeZu(w.plan, w.k, (["w", "s", "o"] as Seite[])[z(3)], 5).ok) west = -w.plan.hof.grundstueck.flaeche.x;
          else if (west) planBaue(w.plan, w.k, "tor", r(-west, 20, west, 7));
          const f = freiePlaetze(w.gebaut, analyse(w.gebaut), w.k.belegung, SOLO, cfg);
          if (f.length && w.busse.length < 4) w.busse.push({ id: bus++, platz: f[z(f.length)].platz });
        } else if (was < 17) {
          if (z(2)) (zurueck = true), planZurueck(w.plan);
          else {
            w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
            schuetzeNachLaden(w.plan.hof, geplanteBelegung(w.plan, w.k), krumm);
          }
        } else {
          const summe = planKosten(w.plan, w.gebaut, krumm.cfg).summeEur, konto = w.kasse.kontostandEur;
          if (kaufePlan(w.plan, w.kasse, w.busse, w.k).ok) zahl.kauf++, expect(w.kasse.kontostandEur).toBe(cent(konto - summe));
        }
        const h = w.plan.hof, a = analyse(h), ids = alleIds(h), da = new Set(ids);
        expect(new Set([...ids, ...h.bauteile.map((b) => b.id)]).size).toBe(ids.length + h.bauteile.length);
        let zaehlt = [...a.flaechen.values()].reduce((n, fl) => n + fl.muster.plaetze.filter((pl) => fl.stationen.has(pl.nr) && fl.angeschlossen[pl.gasse]).length, 0) + h.bauteile.filter((b) => b.typ === "stellplatz" && b.ladeleistungKw && a.verbunden.has(b.id)).length;
        const voll = new Set<number>();
        for (const v of a.verbuende.filter((x) => x.typ === "halle")) {
          const teile = h.bauteile.filter((b) => v.teile.includes(b.id)), n = teile.reduce((p, b) => p + (b.hallenStationen?.length ?? 0), 0), plaetze = (a.verbundKapazitaet.get(v.id) as { plaetze: number }).plaetze;
          if (plaetze) expect(n).toBeLessThanOrEqual(plaetze), (zaehlt += n);
          else if (n) zahl.unerreichbar++;
          if (n >= plaetze) for (const id of v.teile) voll.add(id);
          expect(new Set(teile.filter((b) => b.hallenStationen).map((b) => b.ladeleistungKw)).size).toBeLessThanOrEqual(1);
        }
        expect(a.summe.ladepunkte).toBe(zaehlt);
        if (!hand && !zurueck)
          for (const v of av.verbuende.filter((x) => x.typ === "halle")) {
            const st = vorher.bauteile.filter((b) => v.teile.includes(b.id)).flatMap((b) => b.hallenStationen ?? []), weg = st.filter((x) => !da.has(x)), rest = v.teile.filter((id) => a.verbundVon.has(id));
            const ziele = new Set(rest.map((id) => a.verbundVon.get(id)!.id));
            if (st.length && ziele.size > 1) zahl.geteilt++;
            if (st.length && av.verbuende.some((x) => x !== v && x.typ === "halle" && av.hallenStationen.has(x.id) && x.teile.some((id) => rest.some((y) => a.verbundVon.get(y) === a.verbundVon.get(id))))) zahl.verschmolzen++;
            if (!weg.length) continue;
            // Verloren nur, wenn jeder Rest der Halle voll ist, und dann die neuesten
            zahl.entfallen++;
            expect(rest.every((id) => voll.has(id))).toBe(true);
            expect(Math.min(...weg)).toBeGreaterThan(Math.max(0, ...st.filter((x) => da.has(x))));
          }
        if (zurueck) zahl.zurueck++;
        // Summe unabhängig: je Id, was vor und nach dem Kauf da ist
        const g = w.gebaut, gekauft = new Set(alleIds(g));
        const einzeln = (x: Betriebshof) => new Set(x.bauteile.filter((b) => b.typ === "stellplatz" && b.ladeleistungKw).map((b) => b.id));
        let soll = h.grundstueck.kaufpreisEur - g.grundstueck.kaufpreisEur;
        for (const b of h.bauteile) if (!g.bauteile.some((x) => x.id === b.id)) soll += cent(b.b * b.t * cfg.bauteile[b.typ].kostenEurM2);
        for (const b of g.bauteile) if (!h.bauteile.some((x) => x.id === b.id)) soll -= cent((b.b * b.t * cfg.bauteile[b.typ].kostenEurM2) / 2);
        for (const [neu, alt] of [[da, gekauft], [einzeln(h), einzeln(g)]]) {
          for (const id of neu) if (!alt.has(id)) soll += 74_999.99;
          for (const id of alt) if (!neu.has(id)) soll -= 37_500;
        }
        expect(planKosten(w.plan, g, krumm.cfg).summeEur).toBe(cent(soll));
      }
    }
    expect(Object.entries(zahl).filter(([, v]) => v < 5), JSON.stringify(zahl)).toEqual([]);
  }, 120_000);
});
