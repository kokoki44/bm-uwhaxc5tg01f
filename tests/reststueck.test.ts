import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, neuerHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { aendereFlaeche, planeFlaechenAenderung, type Belegung } from "../src/fleet/plaetze";
import { neuerPlan, planAendereFlaeche, planBaue, planReisseAb, type PlanKontext } from "../src/fleet/plan";

// Koko, Frage 6 nach 3d (A3d-13, A3d-19): Eine neue Platzgröße oder Aufstellung darf kein Teil unter dem Mindestmaß allein übrig lassen.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const GROSS: FlaechenWahl = { ...PLATZ, platzLangM: 16.5 }, MITTEL: FlaechenWahl = { ...PLATZ, platzLangM: 15 };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });

function anlage(teile: [BauteilTyp, Rechteck, FlaechenWahl?][]) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
  const ids = [["tor", r(0, 60, 4, 7)] as const, ["fahrweg", r(4, 0, 4, 67)] as const, ...teile].map(([typ, x, wahl]) => {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, wahl);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
    return e.bauteil.id;
  }).slice(2);
  const k = { gebaut, belegung: [] as Belegung[], ctx, grundstueck: config.grundstueck } satisfies PlanKontext;
  return { plan: neuerPlan(gebaut), k, ids };
}
const teile = (h: Betriebshof, id: number) => analysiereHof(h, ctx).verbundVon.get(id)!.teile;

/** Fläche 66 × 25 mit einem Streifen 66 × 2 darüber. Mit Plätzen für 12 m erreicht die Fläche allein so viele Plätze wie der Verbund: Er zerfällt. */
function mitStreifen() {
  const w = anlage([["fahrweg", r(8, 24, 4, 4)], ["fahrweg", r(8, 28, 4, 4)], ["stellflaeche", r(12, 12, 66, 25), GROSS], ["stellflaeche", r(12, 10, 66, 2), GROSS]]);
  const [flaeche, streifen] = w.ids.slice(2);
  expect(teile(w.plan.hof, flaeche)).toEqual([flaeche, streifen]);
  return { ...w, flaeche, streifen };
}

describe("Zu kleines Reststück nach neuer Platzgröße oder Aufstellung", () => {
  it("Verbund mit schmalem Streifen: gesperrt mit eigenem Grund, egal welches Teil gewählt ist, der Hof bleibt unverändert", () => {
    const w = mitStreifen(), vorher = structuredClone(w.plan);
    for (const id of [w.flaeche, w.streifen]) {
      expect(planeFlaechenAenderung(w.plan.hof, id, PLATZ, ctx)).toMatchObject({ gesperrt: true, zuKlein: true, warnen: false });
      expect(planAendereFlaeche(w.plan, w.k, id, PLATZ)).toEqual({ ok: false, fehler: "zuKlein" });
    }
    expect(w.plan).toEqual(vorher);
    // Ohne den Streifen geht dieselbe Änderung
    expect(planReisseAb(w.plan, w.k, w.streifen).ok).toBe(true);
    expect(planAendereFlaeche(w.plan, w.k, w.flaeche, PLATZ).ok).toBe(true);
  });

  it("bleibt der Streifen verschmolzen, ist die Änderung erlaubt", () => {
    const w = mitStreifen();
    expect(planeFlaechenAenderung(w.plan.hof, w.flaeche, MITTEL, ctx)!.zuKlein).toBeUndefined();
    expect(planAendereFlaeche(w.plan, w.k, w.flaeche, MITTEL).ok).toBe(true);
    expect(teile(w.plan.hof, w.flaeche)).toEqual([w.flaeche, w.streifen]);
  });

  it("auch der Streifen am Nachbarn zählt: Die geänderte Fläche macht aus dessen Verbund ein L", () => {
    const w = anlage([["fahrweg", r(8, 40, 100, 4)], ["stellflaeche", r(8, 0, 30, 40), PLATZ], ["stellflaeche", r(38, 0, 2, 40), PLATZ], ["stellflaeche", r(40, 0, 30, 20), GROSS]]);
    const [, a, streifen, d] = w.ids, vorher = structuredClone(w.plan);
    expect(teile(w.plan.hof, streifen)).toEqual([a, streifen]);
    expect(planAendereFlaeche(w.plan, w.k, d, PLATZ)).toEqual({ ok: false, fehler: "zuKlein" });
    expect(w.plan).toEqual(vorher);
  });

  it("ein Streifen, der schon vorher allein stand, sperrt keine weitere Änderung", () => {
    // So kann ein Spielstand aus der Zeit vor der Sperre aussehen
    const w = mitStreifen();
    expect(aendereFlaeche(w.plan.hof, w.flaeche, PLATZ, [], ctx)).toBe(true);
    expect(teile(w.plan.hof, w.streifen)).toEqual([w.streifen]);
    expect(planeFlaechenAenderung(w.plan.hof, w.flaeche, { ...PLATZ, platzLangM: 13.7 }, ctx)!.zuKlein).toBeUndefined();
    expect(planAendereFlaeche(w.plan, w.k, w.flaeche, { ...PLATZ, platzLangM: 13.7 }).ok).toBe(true);
    expect(teile(w.plan.hof, w.streifen)).toEqual([w.streifen]);
  });

  it("ein Bus ohne Platz danach geht als Grund vor", () => {
    const w = mitStreifen(), pl = analysiereHof(w.k.gebaut, ctx).flaechen.get(w.flaeche)!.muster.plaetze[1];
    w.k.belegung.push({ busId: 1, platz: { art: "flaeche", id: w.flaeche, x: pl.x, y: pl.y }, mass: SOLO });
    expect(planAendereFlaeche(w.plan, w.k, w.flaeche, PLATZ)).toEqual({ ok: false, fehler: "belegterPlatz" });
  });
});

// Koko, 29.12.2026: Auch ein Bau darf kein Teil unter dem Mindestmaß allein übrig lassen, das vorher zu einem Verbund gehörte.
describe("Zu kleines Reststück nach einem Bau", () => {
  const STANDARD: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" };
  /** Fläche 30 × 40 mit Streifen 2 × 40; der Anbau 30 × 20 darunter ergäbe mit der Fläche ein Rechteck, ohne den Streifen. */
  const hof = () => {
    const w = anlage([["stellflaeche", r(8, 0, 30, 40), STANDARD], ["stellflaeche", r(38, 0, 2, 40), STANDARD]]);
    expect(teile(w.plan.hof, w.ids[0])).toEqual(w.ids);
    return w;
  };
  const ANBAU = r(8, 40, 30, 20);

  it("Fläche 30 × 40 mit Streifen 2 × 40 und Anbau 30 × 20: gesperrt mit eigenem Grund, auch vor der Rückfrage, der Plan bleibt unverändert", () => {
    const w = hof(), vorher = structuredClone(w.plan);
    expect(planBaue(w.plan, w.k, "stellflaeche", ANBAU, STANDARD)).toEqual({ ok: false, fehler: "restZuKlein" });
    expect(planBaue(w.plan, w.k, "stellflaeche", ANBAU, STANDARD, analysiereHof(w.plan.hof, ctx))).toEqual({ ok: false, fehler: "restZuKlein" });
    expect(w.plan).toEqual(vorher);
    // Verschmilzt der Anbau mit beiden, oder ist der Streifen weg, geht es
    expect(planBaue(w.plan, w.k, "stellflaeche", r(8, 40, 32, 40), STANDARD).ok).toBe(true);
    const ohne = hof();
    expect(planReisseAb(ohne.plan, ohne.k, ohne.ids[1]).ok).toBe(true);
    expect(planBaue(ohne.plan, ohne.k, "stellflaeche", ANBAU, STANDARD).ok).toBe(true);
  });

  it("ein Teil, das schon vorher zu klein allein stand, sperrt keinen Bau", () => {
    const w = hof();
    // Vorgegebener Stand: Der Streifen ist eigenständig
    for (const h of [w.plan.hof, w.k.gebaut]) h.bauteile.find((b) => b.id === w.ids[1])!.eigenstaendig = true;
    expect(teile(w.plan.hof, w.ids[1])).toEqual([w.ids[1]]);
    expect(planBaue(w.plan, w.k, "stellflaeche", ANBAU, STANDARD).ok).toBe(true);
  });

  it("Zufallsprobe: Kein Bau lässt ein Teil unter dem Mindestmaß allein, das vorher in einem Verbund war", () => {
    let s = 77, gesperrt = 0, gebaut = 0;
    const z = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), (s >>> 8) % n);
    for (let lauf = 0; lauf < 60; lauf++) {
      const w = anlage([]);
      for (let i = 0; i < 14; i++) {
        const davor = structuredClone(w.plan.hof), n = davor.bauteile.filter((b) => b.typ === "stellflaeche"), a = n[z(n.length || 1)];
        const typ: BauteilTyp = z(6) ? "stellflaeche" : "fahrweg", b = typ === "fahrweg" ? 4 + z(4) : z(3) ? 20 + 10 * z(2) : 2, t = z(3) ? 20 + 20 * z(2) : typ === "fahrweg" ? 10 : 2 + 18 * z(2);
        const x = !a ? r(8, 0, 30, 40) : z(2) ? r(a.x + a.b, a.y, b, z(3) ? a.t : t) : r(a.x, a.y + a.t, z(3) ? a.b : b, t);
        const e = planBaue(w.plan, w.k, typ, x, STANDARD), h = w.plan.hof;
        if (!e.ok) {
          if (e.fehler === "restZuKlein") gesperrt++;
          expect(h).toEqual(davor);
          continue;
        }
        gebaut++;
        for (const alt of davor.bauteile) if (Math.min(alt.b, alt.t) < 4 && teile(davor, alt.id).length > 1) expect(teile(h, alt.id).length, `Lauf ${lauf}, Schritt ${i}, Teil ${alt.id}`).toBeGreaterThan(1);
      }
    }
    expect([gesperrt > 5, gebaut > 200], `${gesperrt} ${gebaut}`).toEqual([true, true]);
  });
});
