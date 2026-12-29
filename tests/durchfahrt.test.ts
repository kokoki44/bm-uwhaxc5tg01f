import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof, analysierePlaetze, platzErreichbar, type AnalyseSpeicher, type HofAnalyse } from "../src/depot/analyse";
import { bauen, BEFAHRBAR, BUSANLAGE, BUSPLATZ, ladeHof, neuerHof, type Bauteil, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext } from "../src/depot/hof";
import { kontakt, type Rechteck } from "../src/depot/rechteck";
import { berechneWege, type Weg } from "../src/depot/wege";
import { freiePlaetze, planeFlaechenAenderung, platzFrei, platzVon, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import { geplanteBelegung, kaufePlan, neuerPlan, planAendereFlaeche, planBaue, planReisseAb, type PlanKontext } from "../src/fleet/plan";

// A3d-29: Eine Fahrgasse verbindet Fahrwege miteinander, an beiden Enden und an ihrer Längsseite am Rand der Fläche.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const W: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 15, aufstellung: "senkrecht" };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const reich = () => ({ kontostandEur: 1e9 });
const an = (h: Betriebshof) => analysiereHof(h, ctx);
type Teil = [BauteilTyp, Rechteck, FlaechenWahl?];
const neu = () => neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
function hof(teile: Teil[]): Betriebshof {
  const h = neu();
  for (const [typ, x, wahl] of teile) {
    const e = bauen(h, reich(), typ, x, ctx, wahl ?? W);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
  }
  return h;
}
function welt(teile: Teil[], plaetze: PlatzRef[] = []) {
  const gebaut = hof(teile), busse = plaetze.map((platz, i) => ({ id: i + 1, platz }));
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, busse, k, plan: neuerPlan(gebaut) };
}
/** Tor im Westen und Fahrweg bis x 12 (Ids 1 und 2), die nächsten Teile beginnen bei Id 3. */
const WEG: Teil[] = [["tor", r(0, 30, 4, 7)], ["fahrweg", r(4, 0, 8, 80)]];
const nurFehler = (h: Betriebshof) => an(h).fehler.map((f) => `${f.code} ${f.bauteil}`);

/** Punkte eines Wegs in kurzen Schritten, ohne das letzte Stück in das Ziel hinein. */
function* unterwegs(w: Weg) {
  for (let i = 0; i + 2 < w.punkte.length; i++) {
    const [[ax, ay], [bx, by]] = [w.punkte[i], w.punkte[i + 1]], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.25);
    for (let j = 0; j <= n; j++) yield [ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n] as const;
  }
}
const drin = (x: Rechteck, [px, py]: readonly [number, number], rand = 0.05) => px > x.x + rand && px < x.x + x.b - rand && py > x.y + rand && py < x.y + x.t - rand;
/**
 * Unabhängig von der Analyse: Hat jeder gezählte Platz und jedes verbundene Bauteil für Busse einen Weg vom Tor, und
 * führt er nur über Tore, Fahrwege, Fahrgassen und die Streifen daneben, nie durch Plätze oder andere Bauteile?
 */
function pruefeWege(h: Betriebshof, a: HofAnalyse, was = "") {
  const w = berechneWege(h, a, cfg);
  for (const fl of a.flaechen.values()) for (const pl of fl.muster.plaetze) expect(w.flaechenPlaetze.has(`${fl.id}:${pl.nr}`), `${was} Platz ${fl.id}:${pl.nr}`).toBe(platzErreichbar(fl, pl));
  for (const b of h.bauteile) if (BUSPLATZ.includes(b.typ) || BUSANLAGE.includes(b.typ) || b.typ === "halle") if (a.verbundVon.get(b.id)!.teile.length === 1) expect(w.je.has(b.id), `${was} ${b.typ} ${b.id}`).toBe(a.verbunden.has(b.id));
  const plaetze = [...a.flaechen.values()].flatMap((f) => f.muster.plaetze), andere = h.bauteile.filter((b) => !BEFAHRBAR.includes(b.typ) && b.typ !== "stellflaeche");
  // Gassen liegen nicht immer auf ganzen Metern: Bis zu einer halben Rasterzelle darf die Linie neben ihr liegen
  for (const weg of [...w.je.values(), ...w.flaechenPlaetze.values()]) for (const p of unterwegs(weg)) if (plaetze.some((x) => drin(x, p, 0.51)) || andere.some((x) => drin(x, p))) throw new Error(`${was} Weg durch ein Bauteil bei ${p}`);
  return w;
}

describe("Durchfahrt über die Fahrgasse einer Stellplatzfläche", () => {
  /** Fläche 40 × 34 mit Gasse von y 15 bis 19, dahinter ein Fahrweg mit Halle (6) und Stellplatz (5). */
  const HINTEN: Teil[] = [...WEG, ["stellflaeche", r(12, 0, 40, 34)], ["fahrweg", r(52, 0, 6, 60)], ["stellplatz", r(58, 0, 15, 4)], ["halle", r(58, 10, 20, 30)]];

  it("Fahrweg am anderen Ende der Gasse: Er, die Halle und der Stellplatz daran sind verbunden, mit Weg vom Tor", () => {
    const h = hof(HINTEN), a = an(h);
    expect(a.fehler).toEqual([]);
    for (const b of h.bauteile) expect(a.verbunden.has(b.id), `${b.typ} ${b.id}`).toBe(true);
    expect(a.flaechen.get(3)!.anschlussAn).toEqual([[2, 4]]);
    expect(a.summe).toMatchObject({ flaechenplaetze: 22, stellplaetze: 1 });
    expect(a.summe.hallenplaetze).toBeGreaterThan(0);
    const w = pruefeWege(h, a), y = w.je.get(5)!.punkte.filter(([x]) => x > 12 && x < 52).map((p) => p[1]);
    expect(y.length).toBeGreaterThan(30);
    expect(y.every((v) => v > 15 && v < 19)).toBe(true);
    expect(freiePlaetze(h, a, [], SOLO, cfg).some((p) => p.platz.art === "halle")).toBe(true);
  });

  it("zwei Flächen hintereinander, jede mit einem Fahrweg dahinter; von Nord nach Süd ebenso", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 30, 19)], ["fahrweg", r(42, 0, 4, 40)], ["stellflaeche", r(46, 0, 30, 19)], ["fahrweg", r(76, 0, 4, 40)], ["werkstatt", r(80, 0, 15, 5)]]);
    expect([nurFehler(h), an(h).summe.flaechenplaetze, an(h).summe.werkstattArbeitsplaetze]).toEqual([[], 16, 1]);
    pruefeWege(h, an(h));
    const ns = hof([["tor", r(0, 0, 4, 7)], ["fahrweg", r(4, 0, 60, 7)], ["stellflaeche", r(10, 7, 19, 30)], ["fahrweg", r(10, 37, 40, 4)], ["stellflaeche", r(20, 41, 19, 30)], ["fahrweg", r(10, 71, 40, 4)], ["halle", r(10, 75, 40, 20)]]);
    expect([nurFehler(ns), an(ns).summe.flaechenplaetze]).toEqual([[], 16]);
    pruefeWege(ns, an(ns));
  });

  it("ohne die Fläche oder mit zu schmalem Kontakt ist dahinter nichts verbunden", () => {
    expect(nurFehler(hof([...WEG, ["fahrweg", r(52, 0, 6, 60)], ["stellplatz", r(58, 0, 15, 4)]]))).toEqual(["stellplatzNichtErreichbar 4", "nichtVerbunden 3"]);
    // Nur 3 m der Gasse (y 15 bis 19) liegen am zweiten Fahrweg
    const schmal = hof([...WEG, ["stellflaeche", r(12, 0, 40, 34)], ["fahrweg", r(52, 0, 6, 18)]]);
    expect(nurFehler(schmal)).toEqual(["nichtVerbunden 4"]);
    expect(an(schmal).nurAnPlaetzen.size).toBe(0);
    // Zwei verbundene Fahrwege mit einer Fuge vor der Gasse zählen zusammen, wie beim Fahrweg (A2-35)
    const fuge = hof([...WEG, ["stellflaeche", r(12, 0, 40, 34)], ["fahrweg", r(52, 0, 6, 17)], ["fahrweg", r(52, 17, 6, 20)], ["stellplatz", r(58, 0, 15, 4)]]);
    expect(nurFehler(fuge)).toEqual([]);
    pruefeWege(fuge, an(fuge));
  });

  it("zwei Tore, die nur über eine Gasse verbunden sind, gehören zu einem Netz", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 180, 34)], ["fahrweg", r(192, 0, 4, 40)], ["tor", r(196, 0, 4, 7)]]);
    expect(nurFehler(h)).toEqual([]);
    expect(nurFehler(hof([...WEG, ["fahrweg", r(192, 0, 4, 40)], ["tor", r(196, 0, 4, 7)]]))).toEqual(["getrennteNetze 4"]);
    pruefeWege(h, an(h));
  });

  it("die Gasse ist keine Wendefläche, eine Wendefläche dahinter hilft aber", () => {
    const wende = (h: Betriebshof) => an(h).warnungen.filter((w) => w.code === "keineWendemoeglichkeit").map((w) => w.bauteil);
    const nur = hof([["tor", r(0, 15, 4, 4)], ["fahrweg", r(4, 0, 8, 34)], ["stellflaeche", r(12, 0, 40, 34)]]);
    expect(wende(nur)).toEqual([2]);
    const m = cfg.wendeflaecheMinM;
    expect(wende(hof([["tor", r(0, 15, 4, 4)], ["fahrweg", r(4, 0, 8, 34)], ["stellflaeche", r(12, 0, 40, 34)], ["fahrweg", r(52, 0, m, m)]]))).toEqual([]);
    // Mit 25 m langen Plätzen ist die Gasse samt Streifen 28 m breit und bleibt trotzdem keine
    const breit: FlaechenWahl = { ...W, platzLangM: 25 }, h = hof([["tor", r(0, 25, 4, 4)], ["fahrweg", r(4, 0, 8, 53)], ["stellflaeche", r(12, 0, 60, 53), breit], ["fahrweg", r(72, 0, 6, 53)]]);
    expect(an(h).flaechen.get(3)!.laengsseite!.r.t).toBeGreaterThanOrEqual(m);
    expect(wende(h)).toEqual([2, 4]);
  });

  it("Flächen ohne Weg leiten nichts weiter", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 15, 40), { ...W, ohneWeg: "y" }], ["fahrweg", r(27, 0, 4, 40)]]);
    expect(nurFehler(h)).toEqual(["nichtVerbunden 4"]);
    expect([...an(h).nurAnPlaetzen]).toEqual([[4, 3]]);
  });
});

describe("Längsseite der Gasse und Reststreifen", () => {
  /** Fläche 40 × t bei (20, 40), eine Reihe im Norden, darunter die Gasse. Der Weg vom Tor führt an den genannten Rand. */
  const mit = (t: number, rand: "s" | "n", wahl = W): Teil[] => [["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 8, 70)], ["stellflaeche", r(20, 40, 40, t), wahl], ["fahrweg", rand === "s" ? r(12, 40 + t, 48, 6) : r(12, 34, 48, 6)]];

  it("40 × 20 mit 1 m Rest: Der Fahrweg am Rand mit dem Rest ist angeschlossen, Muster und ungenutzte Fläche bleiben", () => {
    const h = hof(mit(20, "s")), a = an(h), fl = a.flaechen.get(3)!, allein = an(hof([["stellflaeche", r(20, 40, 40, 20)]])).flaechen.get(1)!;
    expect([a.fehler, fl.erreichbar, fl.anschlussAn]).toEqual([[], 11, [[4]]]);
    expect(fl.muster).toEqual(allein.muster);
    expect(fl.muster.ungenutzt).toContainEqual(r(20, 59, 40, 1));
    // Der Weg kommt von Süden über den Streifen
    const w = pruefeWege(h, a).flaechenPlaetze.get("3:6")!;
    expect(w.punkte.some(([, y]) => y === 59.5)).toBe(true);
  });

  it("Rest 0, 1 und 14 m und alte Flächen mit 3,5 m Gasse: angeschlossen, auch auf krummen Maßen", () => {
    for (const [t, wahl] of [[19, W], [20, W], [33, W], [19, { ...W, gasseM: 3.5 }], [18, { ...W, platzLangM: 13.7 }], [20, { ...W, platzLangM: 13.7, gasseM: 3.5 }], [22, { ...W, platzLangM: 13.7 }]] as const) {
      const h = hof(mit(t, "s", wahl));
      expect([nurFehler(h), an(h).flaechen.get(3)!.erreichbar], JSON.stringify([t, wahl])).toEqual([[], 11]);
      pruefeWege(h, an(h), `${t}`);
    }
  });

  it("Fahrweg am Rand mit den Plätzen: nicht angeschlossen, mit eigenem Grund; ebenso der Rest hinter einer Reihe", () => {
    const h = hof(mit(20, "n"));
    expect(nurFehler(h)).toEqual(["flaecheNichtErreichbar 3"]);
    expect([...an(h).nurAnPlaetzen]).toEqual([[3, 4]]);
    // 40 × 36: Doppelreihe (34 m), 2 m Rest hinter der zweiten Reihe
    const reihe = hof(mit(36, "s"));
    expect(an(reihe).flaechen.get(3)!.muster.ungenutzt).toContainEqual(r(20, 74, 40, 2));
    expect(nurFehler(reihe)).toEqual(["flaecheNichtErreichbar 3"]);
    expect([...an(reihe).nurAnPlaetzen]).toEqual([[3, 4]]);
  });

  it("an der Längsseite zählen wie am Ende mindestens 3,5 m; am Ende des Streifens allein nicht", () => {
    const kontaktB = (b: number) => hof([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 8, 70)], ["stellflaeche", r(20, 40, 40, 20)], ["fahrweg", r(12, 60, 8 + b, 6)]]);
    expect([nurFehler(kontaktB(4)), nurFehler(kontaktB(3))]).toEqual([[], ["flaecheNichtErreichbar 3"]]);
    pruefeWege(kontaktB(4), an(kontaktB(4)));
    // 33 m tief: Streifen von y 59 bis 73, der Fahrweg im Westen liegt nur an ihm
    const ende = hof([["tor", r(0, 20, 4, 7)], ["fahrweg", r(4, 20, 8, 70)], ["stellflaeche", r(20, 40, 40, 33)], ["fahrweg", r(12, 62, 8, 6)]]);
    expect(nurFehler(ende)).toEqual(["flaecheNichtErreichbar 3"]);
  });

  it("in beiden Richtungen: vom Ende der Gasse zu einem Fahrweg an der Längsseite", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 40, 20)], ["fahrweg", r(30, 20, 5, 30)], ["stellplatz", r(35, 40, 15, 4)]]), a = an(h);
    expect([a.fehler, a.flaechen.get(3)!.anschlussAn]).toEqual([[], [[2, 4]]]);
    pruefeWege(h, a);
  });

  it("Grund für einen Fahrweg, der nur an Plätze grenzt", () => {
    const h = hof([...WEG, ["stellflaeche", r(12, 0, 40, 34)], ["fahrweg", r(20, 34, 20, 4)]]);
    expect(nurFehler(h)).toEqual(["nichtVerbunden 4"]);
    expect([...an(h).nurAnPlaetzen]).toEqual([[4, 3]]);
  });
});

describe("Schutz hinter der Fläche", () => {
  const HOF: Teil[] = [...WEG, ["stellflaeche", r(12, 0, 40, 34)], ["fahrweg", r(52, 0, 6, 60)], ["stellplatz", r(58, 0, 15, 4)], ["stellflaeche", r(58, 10, 40, 34)]];

  it("Abriss und neue Platzgröße oder Aufstellung sind gesperrt, solange dahinter ein Bus steht", () => {
    for (const platz of [{ art: "stellplatz", id: 5 }, { art: "flaeche", id: 6, x: 58, y: 10 }] as PlatzRef[]) {
      const w = welt(HOF, [platz]);
      expect(platzFrei(w.gebaut, an(w.gebaut), [], SOLO, platz, cfg)).toBe(true);
      expect(planReisseAb(w.plan, w.k, 3)).toEqual({ ok: false, fehler: "belegterPlatz" });
      expect(planReisseAb(w.plan, w.k, 4)).toEqual({ ok: false, fehler: "belegterPlatz" });
      expect(planAendereFlaeche(w.plan, w.k, 3, { ...W, aufstellung: "laengs" })).toEqual({ ok: false, fehler: "belegterPlatz" });
      // 20 m lange Plätze: Die Gasse liegt dann von y 20 bis 24, immer noch am Fahrweg dahinter
      expect(planAendereFlaeche(w.plan, w.k, 3, { ...W, platzLangM: 20 }).ok).toBe(true);
      expect(kaufePlan(w.plan, reich(), w.busse, w.k).ok).toBe(true);
    }
    const leer = welt(HOF);
    expect(planReisseAb(leer.plan, leer.k, 3).ok).toBe(true);
    expect(an(leer.plan.hof).summe.abstellplaetze).toBe(0);
  });

  it("die Änderung warnt auch, wenn nur dahinter Plätze verloren gehen", () => {
    // Quer gedreht liegen die Gassen von Nord nach Süd, der Fahrweg im Süden hält die Fläche erreichbar
    const teile: Teil[] = [...HOF, ["fahrweg", r(12, 34, 36, 4)]], w = welt(teile), vorher = an(w.gebaut).summe.abstellplaetze;
    const folge = planeFlaechenAenderung(w.gebaut, 3, { ...W, aufstellung: "laengs" }, ctx)!;
    expect(planAendereFlaeche(w.plan, w.k, 3, { ...W, aufstellung: "laengs" }).ok).toBe(true);
    const nachher = an(w.plan.hof).summe.abstellplaetze;
    expect(folge).toMatchObject({ gesperrt: false, warnen: true, dahinter: 23 });
    expect(vorher - nachher).toBeGreaterThanOrEqual(23);
    // Bleibt die Gasse am Fahrweg dahinter, geht dort nichts verloren
    expect(planeFlaechenAenderung(w.gebaut, 3, { ...W, platzLangM: 20 }, ctx)!.dahinter).toBeUndefined();
  });

  it("die Rückfrage beim Bau zählt, was hinter der Fläche verloren geht, auch wenn der Bau anderswo Plätze anschließt", () => {
    // Zwei Teile, im Westen am Tor und im Osten am Weg zur Halle. Ein Teil im Süden macht daraus ein L ohne gemeinsame Gasse
    const teile: Teil[] = [["tor", r(0, 0, 4, 7)], ["fahrweg", r(4, 0, 8, 80)], ["stellflaeche", r(12, 0, 20, 20)], ["stellflaeche", r(32, 0, 20, 20)], ["fahrweg", r(52, 0, 6, 60)], ["stellplatz", r(58, 0, 15, 4)], ["stellplatz", r(58, 4, 15, 4)]];
    const w = welt(teile), a = an(w.gebaut);
    expect([a.fehler, a.summe.abstellplaetze]).toEqual([[], 13]);
    const e = planBaue(w.plan, w.k, "stellflaeche", r(12, 20, 20, 20), W, a);
    expect(e).toMatchObject({ ok: false, fehler: "platzverlust", vorher: 13, nachher: 5 });
    expect(w.plan.schritte).toEqual([]);
    // Der Fahrweg östlich des neuen Teils ist vorher nicht verbunden. Seine zehn Stellplätze kommen hinzu, ersetzen aber keinen verlorenen
    const mehr = welt([...teile, ["fahrweg", r(32, 24, 6, 50)], ...Array.from({ length: 10 }, (_, i): Teil => ["stellplatz", r(17, 40 + 4 * i, 15, 4)])]), b = an(mehr.gebaut);
    expect(b.summe.abstellplaetze).toBe(13);
    expect(planBaue(mehr.plan, mehr.k, "stellflaeche", r(12, 20, 20, 20), W, b)).toMatchObject({ ok: false, fehler: "platzverlust", vorher: 13, nachher: 5 });
    expect(planBaue(mehr.plan, mehr.k, "stellflaeche", r(12, 20, 20, 20), W).ok).toBe(true);
    expect(an(mehr.plan.hof).summe.stellplaetze).toBeGreaterThanOrEqual(7);
  });
});

describe("Bestehende Höfe und Zufallsproben", () => {
  let s = 1;
  const z = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), (s >>> 8) % n);
  /**
   * Zufälliger Hof, der von Fahrweg zu Fläche zu Fahrweg wächst: Eine Fläche liegt mit einem Gassenende oder einer Seite an
   * einem Fahrweg, oft folgt am anderen Ende oder an der Längsseite der nächste. Dazu beliebige Teile irgendwo daneben.
   */
  function zufallshof(saat: number): Betriebshof {
    s = saat;
    const h = hof([["tor", r(0, 30, 4, 7)], ["fahrweg", r(4, 5 + z(20), 4 + z(5), 45)]]);
    const baue = (typ: BauteilTyp, x: Rechteck) => {
      const w = { ...W, platzLangM: [15, 13.7, 13.5][z(3)], aufstellung: (z(5) ? "senkrecht" : "laengs") as "senkrecht" | "laengs", ...(z(4) ? {} : { gasseM: 3.5 }) };
      return bauen(h, reich(), typ, x, ctx, z(9) ? w : { ...w, ohneWeg: x.b >= x.t ? "x" : "y" }).ok;
    };
    const letzte = <T>(l: T[], n: number) => l[l.length - 1 - z(Math.min(n, l.length))];
    for (let i = 0; i < 14; i++) {
      const d = letzte(h.bauteile.filter((b) => b.typ === "fahrweg"), 3), lang = 18 + z(28), tief = 17 + z(21), v = z(4) ? 0 : z(9), hoch = d.t >= d.b;
      const f = hoch ? r(z(5) ? d.x + d.b : d.x - lang, d.y + v, lang, tief) : r(d.x + v, z(5) ? d.y + d.t : d.y - lang, tief, lang);
      if (baue("stellflaeche", f) && z(5)) {
        const ende = z(3) > 0, breit = 4 + z(3), mehr = z(3) * 6, kurz = z(4) ? 0 : z(14);
        baue("fahrweg", hoch === ende ? r(f.x + f.b, f.y + kurz, breit, f.t - kurz + mehr) : r(f.x + kurz, f.y + f.t, f.b - kurz + mehr, breit));
      }
      const n = letzte(h.bauteile, 6), typ = (["stellplatz", "stellplatz", "halle", "werkstatt", "fahrweg", "stellflaeche", "tor"] as const)[z(7)], quer = z(2) === 1;
      const [b, t] = typ === "stellplatz" ? (quer ? [15, 4] : [4, 15]) : typ === "werkstatt" ? [15, 5] : typ === "tor" ? [4, 7] : typ === "fahrweg" ? (quer ? [10 + z(30), 4 + z(4)] : [4 + z(4), 10 + z(30)]) : [15 + z(25), 15 + z(25)];
      baue(typ, r(typ === "tor" ? 196 : [n.x + n.b, n.x - b, n.x + z(6)][z(3)], [n.y + n.t, n.y - t, n.y + z(6)][z(3)], b, t));
    }
    return h;
  }
  /** Fahrflächen, die vom Tor allein über Fahrwege zu erreichen sind: die bisherige Regel, hier noch einmal für sich. */
  function ueberFahrwege(h: Betriebshof): Set<number> {
    const fahr = h.bauteile.filter((b) => BEFAHRBAR.includes(b.typ)), nachbarn = analysiereHof({ ...h, bauteile: fahr }, ctx);
    return new Set(fahr.filter((b) => nachbarn.verbunden.has(b.id)).map((b) => b.id));
  }

  it("jeder gezählte Platz und jedes verbundene Bauteil hat einen Weg, keiner führt durch Plätze", () => {
    let durch = 0, laengs = 0;
    for (let i = 0; i < 250; i++) {
      const h = zufallshof(1000 + i), a = an(h), alt = ueberFahrwege(h);
      pruefeWege(h, a, `Hof ${i}`);
      if (h.bauteile.some((b) => b.typ === "fahrweg" && a.verbunden.has(b.id) && !alt.has(b.id))) durch++;
      for (const fl of a.flaechen.values()) if (!fl.ohneWeg) for (const id of fl.anschlussAn[fl.laengsseite?.gasse ?? -1] ?? []) if (kontakt(fl.rechteck, h.bauteile.find((b) => b.id === id)!)?.seite === fl.laengsseite!.seite) laengs++;
    }
    expect([durch > 25, laengs > 25], `${durch} ${laengs}`).toEqual([true, true]);
  }, 120_000);

  it("wo vorher ohne Durchfahrt ein Platz erreichbar war, ist er es weiter an derselben Stelle", () => {
    for (let i = 0; i < 250; i++) {
      const h = zufallshof(5000 + i), alt = ueberFahrwege(h), a = an(h);
      const ohne = an({ ...h, bauteile: h.bauteile.filter((b) => !BEFAHRBAR.includes(b.typ) || alt.has(b.id)) });
      for (const fl of ohne.flaechen.values())
        for (const pl of fl.muster.plaetze) if (platzErreichbar(fl, pl)) {
          const ref: PlatzRef = { art: "flaeche", id: h.bauteile.find((b) => b.typ === "stellflaeche" && drin(b, [pl.x + 0.1, pl.y + 0.1], 0))!.id, x: pl.x, y: pl.y };
          expect(platzVon(a, ref), `Hof ${i} Platz ${fl.id}:${pl.nr}`).toMatchObject({ x: pl.x, y: pl.y, b: pl.b, t: pl.t });
          expect(platzFrei(h, a, [], { laengeM: 5, breiteM: 2, bauart: "Mini" }, ref, cfg)).toBe(true);
        }
      for (const id of ohne.verbunden) expect(a.verbunden.has(id), `Hof ${i} Teil ${id}`).toBe(true);
    }
  }, 120_000);

  it("eine über das Gassenende erreichbare Fläche behält ihre Reihen, auch wenn gedrehte über die Längsseite mehr Plätze hätten", () => {
    // Zwei Teile 14 × 17 am Fahrweg im Süden: Bisher Reihen von Nord nach Süd mit 4 erreichbaren Plätzen, quer dazu wären es 8
    const alt = { ...W, platzLangM: 13.5, gasseM: 3.5 }, teile: Teil[] = [["tor", r(196, 17, 4, 7)], ["fahrweg", r(12, 17, 184, 7)], ["stellflaeche", r(10, 0, 14, 17), alt], ["stellflaeche", r(24, 0, 14, 17), alt]];
    const fl = (h: Betriebshof) => { const [f, ...mehr] = an(h).flaechen.values(); return [f.reihen, f.erreichbar, mehr.length]; };
    const h = hof(teile);
    expect(fl(h)).toEqual(["y", 4, 0]);
    expect(fl({ ...h, bauteile: h.bauteile.map((b): Bauteil => (b.typ === "stellflaeche" ? { ...b, reihenFest: "x" } : b)) })).toEqual(["x", 8, 0]);
  });

  it("mit gemeinsamem Speicher rechnet die Analyse genau dasselbe wie ohne", () => {
    let anders = 0;
    for (let i = 0; i < 120; i++) {
      const h = zufallshof(9000 + i), speicher: AnalyseSpeicher = new Map(), flaechen = h.bauteile.filter((b) => b.typ === "stellflaeche" && !b.ohneWeg);
      const bilder = new Set<string>();
      for (let j = 0; j < 14; j++) {
        const merkmal = new Map(flaechen.map((b) => [b.id, z(3) ? {} : [{ eigenstaendig: true as const }, { reihenFest: "x" as const }, { reihenFest: "y" as const }, { gasseM: 3.5 }][z(4)]]));
        const fehlt = z(3) ? -1 : (flaechen[z(flaechen.length || 1)]?.id ?? -1);
        const probe: Betriebshof = { ...h, bauteile: h.bauteile.filter((b) => b.id !== fehlt).map((b): Bauteil => ({ ...b, ...merkmal.get(b.id) })) };
        const mitSpeicher = analysierePlaetze(probe, ctx, speicher);
        expect(mitSpeicher, `Hof ${i}, Probe ${j}`).toEqual(analysierePlaetze(probe, ctx));
        bilder.add([...mitSpeicher.verbunden].sort((p, q) => p - q).join());
      }
      if (bilder.size > 2) anders++;
    }
    // Die Merkmale der Flächen ändern wirklich, welche Fahrwege und Bauteile erreichbar sind
    expect(anders).toBeGreaterThan(10);
  }, 120_000);

  it("Zufallsprobe mit Bussen: Kein Abriss, Bau oder Ändern nimmt einem Bus Platz oder Zufahrt", () => {
    let gesperrt = 0, getan = 0;
    for (let i = 0; i < 40; i++) {
      const gebaut = zufallshof(20_000 + i), frei = freiePlaetze(gebaut, an(gebaut), [], SOLO, cfg);
      const busse: { id: number; platz: PlatzRef }[] = [];
      const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
      for (let j = 0; j < 4 && frei.length; j++) {
        const p = frei[z(frei.length)].platz;
        if (platzFrei(gebaut, an(gebaut), k.belegung, SOLO, p, cfg)) busse.push({ id: j + 1, platz: p });
      }
      const plan = neuerPlan(gebaut);
      for (let j = 0; j < 12; j++) {
        const h = plan.hof, b = h.bauteile[z(h.bauteile.length || 1)];
        if (!b) break;
        const e = z(3) ? planReisseAb(plan, k, b.id) : b.typ === "stellflaeche" ? planAendereFlaeche(plan, k, b.id, { ...W, platzLangM: [15, 13.7][z(2)], aufstellung: (["senkrecht", "laengs"] as const)[z(2)] }) : planBaue(plan, k, z(2) ? "stellflaeche" : "fahrweg", r(b.x + b.b, b.y, 10 + z(20), z(2) ? b.t : 5 + z(20)), W);
        if (e.ok) getan++;
        else if (e.fehler === "belegterPlatz") gesperrt++;
        const belegt = geplanteBelegung(plan, k), a = an(plan.hof);
        for (const x of belegt) expect(platzFrei(plan.hof, a, belegt, SOLO, x.platz, cfg, x.busId), `Hof ${i}, Schritt ${j}, Bus ${x.busId}`).toBe(true);
      }
    }
    expect([gesperrt > 20, getan > 100], `${gesperrt} ${getan}`).toEqual([true, true]);
  }, 120_000);

  it("alter Spielstand aus e319a64: alle erreichbaren Plätze und Busse bleiben, wo sie sind", () => {
    const p = JSON.parse(readFileSync("tests/helpers/spielstand-e319a64.json", "utf8")).payload, h = ladeHof(p.betriebshof), a = an(h);
    const ohne = an({ ...h, bauteile: h.bauteile.filter((b) => !BEFAHRBAR.includes(b.typ) || ueberFahrwege(h).has(b.id)) });
    expect([...a.flaechen.values()].map((f) => [f.id, f.muster])).toEqual([...ohne.flaechen.values()].map((f) => [f.id, f.muster]));
    for (const bus of JSON.parse(p.fuhrpark).busse) expect(platzFrei(h, a, [], SOLO, bus.platz, cfg) || bus.platz.art !== "flaeche").toBe(true);
    pruefeWege(h, a);
  });
});
