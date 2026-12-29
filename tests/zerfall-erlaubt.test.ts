import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, baueLadestation, neuerHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import { stellflaechenMuster, type FlaechenPlatz } from "../src/depot/stellflaeche";
import { ueberlappt, type Rechteck, type Seite } from "../src/depot/rechteck";
import { alleBusseHabenPlatz, freiePlaetze, platzVon, stationAn, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import { geplanteBelegung, kaufePlan, neuerPlan, planBaue, planKaufeZu, planReisseAb, planZurueck, type PlanKontext } from "../src/fleet/plan";

// Koko, Beschluss vom 29.12.2026 (A3d-17): Ein Schritt, durch den eine Fläche zerfällt, ist erlaubt, wenn alle Busse und Ladestationen stehen bleiben.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht" };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const an = (h: Betriebshof) => analysiereHof(h, ctx);
const auf = (id: number, x: number, y: number): PlatzRef => ({ art: "flaeche", id, x, y });
const reich = () => ({ kontostandEur: 1e9 });

function welt(teile: [BauteilTyp, Rechteck][], plaetze: PlatzRef[], stationen: { x: number; y: number }[] = []) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
  for (const [typ, x] of teile) expect(bauen(gebaut, reich(), typ, x, ctx, PLATZ).ok).toBe(true);
  for (const s of stationen) expect(baueLadestation(gebaut, reich(), s, cfg).ok).toBe(true);
  const busse = plaetze.map((platz, i) => ({ id: i + 1, platz }));
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, busse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
/** Lage, Größe und Ausrichtung der Plätze aller Busse im Plan. */
const stellen = (w: Welt) => geplanteBelegung(w.plan, w.k).map((b) => platzVon(an(w.plan.hof), b.platz)).map((p) => p && [p.x, p.y, p.b, p.t]);
const alleDa = (w: Welt) => alleBusseHabenPlatz(w.plan.hof, an(w.plan.hof), geplanteBelegung(w.plan, w.k), cfg);

const [A, B] = [4, 5], STICH = r(8, 40, 4, 5), X2 = 12 + 3.45;
/** A 100 × 17 (Reihe bei y 10) und B 100 × 31 (Reihen bei 27 und 44) sind verschmolzen (Reihen bei 10, 27 und 40,5). Mit `STICH` zerfallen sie, 84 statt 56 Plätze. */
const TEILE: [BauteilTyp, Rechteck][] = [["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 4, 67)], ["fahrweg", r(8, 23, 4, 5)], ["stellflaeche", r(12, 10, 100, 17)], ["stellflaeche", r(12, 27, 100, 31)]];

describe("Schritte, durch die eine Fläche zerfällt", () => {
  it("Bau: erlaubt, wenn jeder Bus stehen bleibt; Meldung wie bei jeder zerfallenen Fläche, Kauf und Zurücknehmen", () => {
    const w = welt(TEILE, [auf(A, 12, 10), auf(A, 12, 27), auf(A, X2, 27)], [{ x: 12, y: 27 }]), vorher = stellen(w), alt = structuredClone(w.busse);
    const e = planBaue(w.plan, w.k, "fahrweg", STICH, undefined, an(w.plan.hof));
    expect(e).toMatchObject({ ok: true, getrennt: [], zugeordnet: 2 });
    expect(stellen(w)).toEqual(vorher);
    expect([alleDa(w), an(w.plan.hof).summe.flaechenplaetze, stationAn(an(w.plan.hof), auf(B, 12, 27))]).toEqual([true, 84, cfg.ladeleistungKw.standard]);
    expect(w.busse).toEqual(alt);
    expect(planZurueck(w.plan)).toBe(true);
    expect([stellen(w), w.plan.umzuege]).toEqual([vorher, []]);
    expect(planBaue(w.plan, w.k, "fahrweg", STICH).ok).toBe(true);
    expect(kaufePlan(w.plan, reich(), w.busse, w.k).ok).toBe(true);
    expect(w.busse.map((b) => b.platz.id)).toEqual([A, B, B]);
  });

  it("verliert auch nur ein Bus oder eine Ladestation den Platz, bleibt es bei der Sperre, niemand rückt", () => {
    // Die Reihe bei y 40,5 gibt es einzeln nicht, dort ist auch der Platz nicht erreichbar
    const y3 = 40.5;
    const ohneBus = welt(TEILE, [auf(A, 12, 27)], [{ x: X2, y: y3 }]), vorher = structuredClone(ohneBus.plan);
    expect(planBaue(ohneBus.plan, ohneBus.k, "fahrweg", STICH)).toEqual({ ok: false, fehler: "ladestation" });
    expect(ohneBus.plan).toEqual(vorher);
    // Verbund mit Gasse bei y 54: Der dritte Stichweg wird abgerissen, die Busse der Reihe bei 40,5 verlören ihren Platz
    const drei: [BauteilTyp, Rechteck][] = [...TEILE.slice(0, 3), ["fahrweg", STICH], ["fahrweg", r(8, 53, 4, 5)], ["stellflaeche", r(12, 10, 100, 17)], ["stellflaeche", r(12, 27, 100, 31)]];
    const w = welt(drei, [auf(6, 12, 27), auf(6, X2, y3)]), stand = structuredClone(w.plan);
    expect(alleDa(w)).toBe(true);
    expect(planReisseAb(w.plan, w.k, 5)).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect(w.plan).toEqual(stand);
  });

  it("Abriss eines Fahrwegs: erlaubt, wenn jeder Bus stehen bleibt", () => {
    const drei: [BauteilTyp, Rechteck][] = [...TEILE.slice(0, 3), ["fahrweg", STICH], ["fahrweg", r(8, 53, 4, 5)], ["stellflaeche", r(12, 10, 100, 17)], ["stellflaeche", r(12, 27, 100, 31)]];
    const w = welt(drei, [auf(6, 12, 10), auf(6, X2, 27)]), vorher = stellen(w);
    expect(an(w.plan.hof).verbundVon.get(7)!.teile).toEqual([6, 7]);
    expect(planReisseAb(w.plan, w.k, 5)).toMatchObject({ ok: true, umgesetzt: 0, getrennt: [], zugeordnet: 1 });
    expect([stellen(w), alleDa(w), an(w.plan.hof).summe.flaechenplaetze]).toEqual([vorher, true, 84]);
  });

  it("der bisherige Schutz geht vor, wenn er mindestens so viele Plätze erhält", () => {
    // L-Form: Eigenständig bleibt das neue Teil, der Verbund behält 34 Plätze; zerfallen wären es 0
    const w = welt([["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 4, 67)], ["stellflaeche", r(8, 0, 30, 40)], ["stellflaeche", r(38, 0, 30, 40)]], [auf(3, 8, 0)]);
    const e = planBaue(w.plan, w.k, "stellflaeche", r(68, 0, 30, 20), PLATZ);
    expect(e).toMatchObject({ ok: true, getrennt: [5] });
    expect(e).not.toHaveProperty("zugeordnet");
    expect(an(w.plan.hof).summe.flaechenplaetze).toBe(34);
  });

  it("Zufallsprobe: Kein Bus und keine Station verliert Stelle oder Zufahrt, auch wenn Flächen zerfallen", () => {
    let s = 29;
    const z = (n: number) => ((s = (s * 48271) % 2147483647), s % n);
    /** Busse und Stationen im Plan mit Lage, Größe und Zufahrt ihrer Plätze. */
    const bild = (w: Welt) => {
      const h = w.plan.hof, a = an(h), belegt = geplanteBelegung(w.plan, w.k);
      const platz = (p: PlatzRef) => {
        const pl = platzVon(a, p) as FlaechenPlatz | undefined;
        return pl ? { lage: [pl.x, pl.y, pl.b, pl.t], da: a.flaechen.get(a.verbundVon.get(p.id)!.id)!.angeschlossen[pl.gasse] } : null;
      };
      return { busse: belegt.map((b) => platz(b.platz)), stationen: h.bauteile.flatMap((x) => (x.stationen ?? []).map((st) => platz(auf(x.id, st.x, st.y)))), gueltig: alleBusseHabenPlatz(h, a, belegt, cfg) };
    };
    const zahl = { zerfallen: 0, erlaubt: 0, gesperrt: 0 };
    for (let i = 0; i < 120; i++) {
      // Stichwege enden an Gassen, die es einzeln oder verschmolzen gibt, sonst zerfiele kaum eine Fläche
      const b = 32 + z(8), hoehen = [[17, 31], [31, 17], [17, 31, 17]][z(3)], teile: [BauteilTyp, Rechteck][] = [["tor", r(0, 100, 4, 7)], ["fahrweg", r(4, 0, 4, 107)]];
      const flaechen = hoehen.map((t, j) => r(12, 10 + hoehen.slice(0, j).reduce((p, q) => p + q, 0), b, t));
      const gassen = [r(12, 10, b, hoehen.reduce((p, q) => p + q, 0)), ...flaechen].flatMap((x) => stellflaechenMuster(x, 3.45, 13.5, "senkrecht", cfg.stellflaeche.gassenbreiteM).gassen);
      const stich = () => r(8, Math.floor(gassen[z(gassen.length)].y), 4, 5);
      teile.push(["fahrweg", stich()], ...flaechen.map((x): [BauteilTyp, Rechteck] => ["stellflaeche", x]));
      const leer = welt(teile, []).gebaut, frei = freiePlaetze(leer, an(leer), [], SOLO, cfg).map((x) => x.platz as PlatzRef & { art: "flaeche" });
      const waehle = (n: number) => (frei.length ? [...new Set(Array.from({ length: n }, () => z(frei.length)))].map((j) => frei[j]) : []);
      const w = welt(teile, waehle(1 + z(3)), z(3) ? [] : waehle(1).map(({ x, y }) => ({ x, y })));
      let vorher = bild(w);
      for (let n = 0; n < 4; n++) {
        const plan = structuredClone(w.plan), wege = plan.hof.bauteile.filter((x) => x.typ === "fahrweg" && x.x === 8), neu = stich(), was = z(6);
        let e: { ok: boolean; zugeordnet?: number };
        if (was === 0 && wege.length > 1) e = planReisseAb(w.plan, w.k, wege[z(wege.length)].id);
        else if (was === 1) e = planKaufeZu(w.plan, w.k, (["n", "o", "s"] as Seite[])[z(3)], 5);
        else if (plan.hof.bauteile.some((x) => ueberlappt(x, neu))) continue;
        else e = planBaue(w.plan, w.k, "fahrweg", neu);
        if (!e.ok) {
          zahl.gesperrt++;
          expect(w.plan).toEqual(plan);
          continue;
        }
        const nachher = bild(w);
        expect(nachher.gueltig, `Fall ${i}`).toBe(true);
        zahl.erlaubt++;
        if (e.zugeordnet) {
          zahl.zerfallen++;
          expect(nachher.busse.map((x) => x!.lage), `Fall ${i}`).toEqual(vorher.busse.map((x) => x!.lage));
          expect(nachher.stationen.map((x) => x!.lage), `Fall ${i}`).toEqual(vorher.stationen.map((x) => x!.lage));
        }
        // Ohne Zerfall darf ein Abriss wie bisher einer Station die Zufahrt nehmen, ihren Platz nicht (A3d-25)
        vorher.stationen.forEach((x, j) => expect(nachher.stationen[j]?.da || !x!.da || (was === 0 && !e.zugeordnet), `Station in Fall ${i}`).toBe(true));
        vorher = nachher;
      }
    }
    expect([zahl.zerfallen > 5, zahl.erlaubt > 80, zahl.gesperrt > 5], JSON.stringify(zahl)).toEqual([true, true, true]);
  }, 60000);
});
