import { describe, expect, it, vi } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, neuerHof, unterMindestmass, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import type { Rechteck, Seite } from "../src/depot/rechteck";
import * as stellflaeche from "../src/depot/stellflaeche";
import { freiePlaetze, zukaufenMitBelegung, type Belegung } from "../src/fleet/plaetze";
import {
  kaufePlan, ladePlan, neuerPlan, planBaue, planBaueLadestation, planKaufeZu, planReisseAb, planSetzeHallenStationen, planSetzeLadeleistung, planZurueck, pruefePlanKauf, serialisierePlan, type HofPlan, type PlanKontext,
} from "../src/fleet/plan";

// Nachbesserung des Editors, Schritt 10: Befunde der unabhängigen Prüfung.
vi.mock("../src/depot/stellflaeche", async (original) => {
  const echt = await original<typeof stellflaeche>();
  return { ...echt, stellflaechenMuster: vi.fn(echt.stellflaechenMuster) };
});

const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const SOLO_PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });

/** Gebauter Hof mit Tor im Westen und den genannten Teilen; die Ids zählen ab 1 in dieser Reihenfolge. */
function welt(b: number, t: number, teile: [BauteilTyp, Rechteck, FlaechenWahl?][]) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, b, t), preisEurM2: 200, kaufpreisEur: 1000 });
  for (const [typ, x, f] of teile) {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, f);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
  }
  const k: PlanKontext & { belegung: Belegung[] } = { gebaut, belegung: [], ctx, grundstueck: config.grundstueck };
  return { gebaut, k, plan: neuerPlan(gebaut) };
}
function stelleAuf(k: PlanKontext & { belegung: Belegung[] }, hof: Betriebshof, n: number) {
  for (const { platz } of freiePlaetze(hof, analysiereHof(hof, ctx), [], SOLO, cfg).slice(0, n)) k.belegung.push({ busId: k.belegung.length + 1, platz, mass: SOLO });
}
function zufall(s: number) {
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
}

describe("Aufwand auf Höfen mit vielen verschmolzenen Flächen (B1)", () => {
  /** 24 Flächen 30 × 20 m neben einem Fahrweg im Westen, wie im Bericht der Prüfung. */
  function grosserHof() {
    const teile: [BauteilTyp, Rechteck, FlaechenWahl?][] = [["tor", r(0, 65, 5, 7)], ["fahrweg", r(5, 0, 5, 140)]];
    for (let i = 0; i < 24; i++) teile.push(["stellflaeche", r(10 + 30 * (i % 4), 20 * Math.floor(i / 4), 30, 20), SOLO_PLATZ]);
    return welt(140, 140, teile);
  }
  // Gezählt wird, wie oft ein Muster entsteht: Vorher rechnete jede Probe jede Fläche neu. Zeiten hängen vom Rechner ab
  const muster = (tun: () => void) => {
    const zaehler = vi.mocked(stellflaeche.stellflaechenMuster);
    zaehler.mockClear();
    tun();
    return zaehler.mock.calls.length;
  };

  it("ein abgelehnter Abriss und ein Zukauf an der Torseite rechnen dieselbe Fläche nicht in jeder Probe neu", () => {
    const w = grosserHof();
    stelleAuf(w.k, w.gebaut, 30);
    expect(muster(() => expect(planReisseAb(w.plan, w.k, 2)).toEqual({ ok: false, fehler: "belegterPlatz" }))).toBeLessThan(5000);
    expect(muster(() => expect(planKaufeZu(w.plan, w.k, "w", 5).ok).toBe(true))).toBeLessThan(5000);
  });
});

describe("Fehler, die bisher kein Test fand (K3)", () => {
  it("ein wegen einer Ladestation abgelehnter Zukauf ändert nichts, weder am Grundstück noch am Konto noch am Plan (U05)", () => {
    // Zwei getrennte Wegenetze: Die Gasse des Verbunds hängt am Westtor, die der Teile allein auch am Osttor. Dessen Fahrweg
    // liegt im Norden an den Plätzen des Verbunds, nicht an der Längsseite seiner Gasse im Süden (A3d-29). Rückt das
    // Grundstück nach Westen, zerfällt der Verbund, sein Muster und damit die Plätze der Stationen gäbe es nicht mehr
    const w = welt(120, 120, [
      ["tor", r(0, 10, 5, 5)], ["fahrweg", r(5, 5, 5, 17)], ["fahrweg", r(12, 0, 103, 5)], ["tor", r(115, 0, 5, 5)],
      ["stellflaeche", r(10, 5, 14, 17), SOLO_PLATZ], ["stellflaeche", r(24, 5, 14, 17), SOLO_PLATZ],
    ]);
    const fl = [...analysiereHof(w.gebaut, ctx).flaechen.values()];
    expect(fl).toHaveLength(1);
    for (const p of fl[0].muster.plaetze) expect(planBaueLadestation(w.plan, w.k, p).ok).toBe(true);
    const plan = structuredClone(w.plan), hof = structuredClone(w.plan.hof), kasse = { kontostandEur: 1e9 };
    expect(planKaufeZu(w.plan, w.k, "w", 5)).toEqual({ ok: false, fehler: "ladestation" });
    expect(w.plan).toEqual(plan);
    expect(zukaufenMitBelegung(hof, kasse, "w", 5, config.grundstueck, [], ctx)).toEqual({ ok: false, fehler: "ladestation" });
    expect(hof).toEqual(plan.hof);
    expect(kasse).toEqual({ kontostandEur: 1e9 });
    // Nach Süden geht es
    expect(planKaufeZu(w.plan, w.k, "s", 5).ok).toBe(true);
  });

  it("verschmelzen Hallen erst beim Lösen eines Merkmals, gilt danach eine Leistung für alle Stationen (U21)", () => {
    const w = welt(80, 60, [["tor", r(0, 25, 5, 7)], ["fahrweg", r(5, 25, 75, 7)], ["halle", r(10, 32, 36, 16)], ["halle", r(50, 32, 4, 16)]]);
    // Links Kleinbusse, rechts ein Solobus: In einer gemeinsamen Halle zählte für alle der breitere Platz, dafür reicht sie nicht
    for (const [id, mass] of [[3, ctx.busse[0]], [4, SOLO]] as const)
      for (;;) {
        const frei = freiePlaetze(w.gebaut, analysiereHof(w.gebaut, ctx), w.k.belegung, mass, cfg).find((f) => f.platz.id === id);
        if (!frei) break;
        w.k.belegung.push({ busId: w.k.belegung.length + 1, platz: frei.platz, mass });
      }
    const luecke = planBaue(w.plan, w.k, "halle", r(46, 32, 4, 16));
    expect(luecke).toMatchObject({ ok: true, getrennt: [5] });
    for (const [id, kw] of [[3, 50], [4, 300]]) {
      expect(planSetzeHallenStationen(w.plan, w.k, id, 1).ok).toBe(true);
      expect(planSetzeLadeleistung(w.plan, w.k, id, kw)).toBe(true);
    }
    // Die Busse sind verkauft: Der nächste Schritt löst das Merkmal
    w.k.belegung = [];
    expect(planBaue(w.plan, w.k, "lager", r(70, 5, 4, 4))).toMatchObject({ ok: true, geloest: { verschmolzen: [5] } });
    const mitStation = w.plan.hof.bauteile.filter((b) => b.hallenStationen?.length);
    expect(mitStation.map((b) => [b.id, b.ladeleistungKw])).toEqual([[3, 50], [4, 50]]);
    expect(analysiereHof(w.plan.hof, ctx).hallenStationen.get(3)).toMatchObject({ anzahl: 2, ladeleistungKw: 50 });
  });
});

describe("Pläne mit unmöglicher Lage (K2)", () => {
  const HOF: [BauteilTyp, Rechteck, FlaechenWahl?][] = [["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 96, 7)], ["stellplatz", r(4, 5, 4, 15)]];
  function mitHalle() {
    const w = welt(100, 60, HOF);
    expect(planBaue(w.plan, w.k, "halle", r(20, 27, 10, 16)).ok).toBe(true);
    return w;
  }
  const verworfen = (aendere: (p: HofPlan) => void) => {
    const w = mitHalle(), p = JSON.parse(serialisierePlan(w.plan)) as HofPlan;
    aendere(p);
    expect(() => ladePlan(JSON.stringify(p), w.gebaut)).toThrow();
    // Auch wenn er schon im Spiel ist, lässt er sich nicht kaufen
    expect(pruefePlanKauf(p, { kontostandEur: 1e12 }, w.k).fehler).toBe("hofGeaendert");
  };
  const halle = (p: HofPlan) => p.hof.bauteile.find((b) => b.typ === "halle")!;

  it("der unveränderte Plan lädt", () => {
    const w = mitHalle();
    expect(ladePlan(serialisierePlan(w.plan), w.gebaut)).toEqual(w.plan);
  });
  it("Halle mit Breite minus 10 oder 0", () => {
    verworfen((p) => (halle(p).b = -10));
    verworfen((p) => (halle(p).t = 0));
  });
  it("Teil außerhalb des Grundstücks", () => verworfen((p) => (halle(p).x = 95)));
  it("Teil über einem gebauten oder einem anderen neuen Teil", () => {
    verworfen((p) => (halle(p).y = 22));
    verworfen((p) => (p.hof.bauteile.push({ ...halle(p), id: p.hof.naechsteId++, x: 25 })));
  });
  it("Grundstück über 10 Hektar oder zu schmal, auch mit richtigem Preis", () => {
    const vergroessere = (b: number, t: number) => (p: HofPlan) => {
      p.hof.grundstueck.flaeche = r(0, 0, b, t);
      p.hof.grundstueck.kaufpreisEur = 1000 + (b * t - 6000) * 200;
    };
    verworfen(vergroessere(400, 300));
    verworfen(vergroessere(100, 1000 + 1));
    const w = mitHalle();
    vergroessere(100, 1000)(w.plan);
    expect(pruefePlanKauf(w.plan, { kontostandEur: 1e12 }, w.k).fehler).toBeNull();
  });
  it("ein unmöglicher Stand im Verlauf, zu dem Rückgängig führen würde", () => {
    const w = mitHalle();
    expect(planReisseAb(w.plan, w.k, w.plan.hof.bauteile.at(-1)!.id).ok).toBe(true);
    const p = JSON.parse(serialisierePlan(w.plan)) as HofPlan;
    p.schritte.at(-1)!.alt[0][1].b = -10;
    expect(() => ladePlan(JSON.stringify(p), w.gebaut)).toThrow();
  });

  it("kein echter Plan fällt weg: Zufallspläne laden nach jedem Schritt mit ihrem ganzen Verlauf", () => {
    const typen: BauteilTyp[] = ["stellflaeche", "stellflaeche", "halle", "halle", "stellplatz", "fahrweg", "lager", "tor"];
    const masse: Partial<Record<BauteilTyp, [number, number][]>> = { stellflaeche: [[20, 20], [30, 17], [5, 20], [3, 17]], halle: [[10, 16], [3, 16], [10, 4]], stellplatz: [[4, 15]], fahrweg: [[5, 20], [20, 5]], lager: [[4, 4]], tor: [[4, 7]] };
    let klein = 0, geladen = 0;
    for (let n = 0; n < 60; n++) {
      const z = zufall(n + 1), w = mitHalle();
      if (n % 2) planBaue(w.plan, w.k, "halle", r(30, 27, 3, 16));
      for (let i = 0; i < 14; i++) {
        const teile = w.plan.hof.bauteile, q = z(20);
        if (q < 11 && teile.length) {
          const typ = typen[z(typen.length)], l = masse[typ]!, [b, t] = l[z(l.length)], gleiche = teile.filter((x) => x.typ === typ), ziele = gleiche.length && z(3) ? gleiche : teile, an = ziele[z(ziele.length)], s = z(4), f = w.plan.hof.grundstueck.flaeche;
          planBaue(w.plan, w.k, typ, typ === "tor" ? r(f.x, an.y, b, t) : r(s === 0 ? an.x + an.b : s === 1 ? an.x - b : an.x, s === 2 ? an.y + an.t : s === 3 ? an.y - t : an.y, b, t), typ === "stellflaeche" ? SOLO_PLATZ : undefined);
        } else if (q < 15 && teile.length) planReisseAb(w.plan, w.k, teile[z(teile.length)].id);
        else if (q < 17) planKaufeZu(w.plan, w.k, (["n", "o", "s", "w"] as Seite[])[z(4)], 1 + z(30));
        else if (q < 18) planZurueck(w.plan);
        else if (q < 19) {
          const pl = [...analysiereHof(w.plan.hof, ctx).flaechen.values()].flatMap((x) => x.muster.plaetze);
          if (pl.length) planBaueLadestation(w.plan, w.k, pl[z(pl.length)]);
        } else if (kaufePlan(w.plan, { kontostandEur: 1e12 }, [], w.k).ok) expect(w.plan.schritte).toEqual([]);
        expect(ladePlan(serialisierePlan(w.plan), w.gebaut)).toEqual(w.plan);
        geladen++;
        if (w.plan.hof.bauteile.some((b) => unterMindestmass(b.typ, b, ctx))) klein++;
      }
    }
    expect(geladen).toBe(840);
    // Teile unter dem Mindestmaß eines Neubaus kommen dabei oft vor
    expect(klein).toBeGreaterThan(50);
  });
});
