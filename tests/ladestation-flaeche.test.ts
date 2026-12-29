import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import {
  abreissen, bauen, baueLadestation, baueLadestationAus, ladeHof, neuerHof, serialisiereHof, setzeLadeleistung,
  type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse,
} from "../src/depot/hof";
import { ueberlappt, type Rechteck, type Seite } from "../src/depot/rechteck";
import { berechneWege } from "../src/depot/wege";
import { freiePlaetze, platzFrei, schuetzeNachLaden, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import {
  geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planAendereFlaeche, planBaue, planBaueLadestation, planBaueLadestationAus, planKaufeZu, planKosten, planLeer,
  planReisseAb, planSetzeLadeleistung, planUnterschied, planZurueck, serialisierePlan, type PlanKontext,
} from "../src/fleet/plan";

// Nachbesserung des Editors, Schritt 7: Ladestation an jedem Platz einer Stellplatzfläche einzeln (A3d-25).
const cfg = config.betriebshof;
const STATION = cfg.ladestationEur, { min, max, standard } = cfg.ladeleistungKw;
const M2 = cfg.bauteile.stellflaeche.kostenEurM2;
const SOLO: BusMass = { laengeM: 12.0, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const cent = (x: number) => Math.round(x * 100) / 100;
type Punkt = { x: number; y: number };

function welt(teile: [BauteilTyp, Rechteck][], b = 200, t = 120) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, b, t), preisEurM2: 200, kaufpreisEur: 1000 });
  const ids = teile.map(([typ, x]) => {
    const e = bauen(gebaut, { kontostandEur: 1e9 }, typ, x, ctx, typ === "stellflaeche" ? PLATZ : undefined);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(x)}: ${e.fehler}`);
    return e.bauteil.id;
  });
  const busse: { id: number; platz: PlatzRef }[] = [], kasse: Kasse = { kontostandEur: 1e8 };
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, ids, f: ids.filter((_, i) => teile[i][0] === "stellflaeche"), busse, kasse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
/** Flächen 30 × 40 nebeneinander ab x 20, Fahrweg im Westen und Süden: verschmolzen Plätze alle 3,45 m bei y 0 und 17. */
const reihe = (anzahl = 2) => welt([
  ["tor", r(0, 40, 4, 7)], ["fahrweg", r(4, 40, 196, 7)], ["fahrweg", r(16, 0, 4, 40)],
  ...Array.from({ length: anzahl }, (_, i): [BauteilTyp, Rechteck] => ["stellflaeche", r(20 + 30 * i, 0, 30, 40)]),
]);
const sp = (spalte: number, y = 0): Punkt => ({ x: 20 + 3.45 * spalte, y });
const PREIS = 30 * 40 * M2;

const stationen = (h: Betriebshof) => h.bauteile.flatMap((b) => (b.stationen ?? []).map((s) => ({ ...s, teil: b.id })));
const lagen = (h: Betriebshof) => stationen(h).map(({ x, y }) => [cent(x), cent(y)]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
const plaetze = (h: Betriebshof) => { const a = analysiereHof(h, ctx); return [...a.flaechen.values()].flatMap((fl) => fl.muster.plaetze.map((pl) => ({ ...pl, erreichbar: fl.angeschlossen[pl.gasse] }))); };
const nah = (a: Punkt, b: Punkt) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
/** Jede Station steht auf einem Platz des Musters, im Teil mit der Ecke des Platzes, und keine zwei auf demselben. */
function pruefe(h: Betriebshof) {
  const alle = plaetze(h), st = stationen(h);
  // Ein einziges expect für alle Stationen: Bei Hunderten je Schritt kostet sonst vor allem das Prüfen Zeit
  const falsch = st.filter((s) => {
    const b = h.bauteile.find((x) => x.id === s.teil)!;
    const imTeil = s.x > b.x - 1e-6 && s.x < b.x + b.b && s.y > b.y - 1e-6 && s.y < b.y + b.t;
    return !alle.some((p) => nah(p, s)) || !imTeil || st.filter((x) => nah(x, s)).length !== 1;
  });
  expect(falsch, "ohne Platz, im falschen Teil oder doppelt").toEqual([]);
  expect(new Set([...st.map((s) => s.id), ...h.bauteile.map((b) => b.id)]).size).toBe(st.length + h.bauteile.length);
}
const kosten = (w: Welt) => planKosten(w.plan, w.gebaut, cfg);
const soll = (neuEur: number, erstattungEur: number) => ({ neuEur, zukaufEur: 0, erstattungEur, summeEur: cent(neuEur - erstattungEur) });
const ein = (w: Welt, p: Punkt) => planBaueLadestation(w.plan, w.k, p);
const aus = (w: Welt, p: Punkt) => planBaueLadestationAus(w.plan, w.k, p);
const kaufe = (w: Welt) => expect(kaufePlan(w.plan, w.kasse, w.busse, w.k).ok).toBe(true);
function mitGekauften(w: Welt, ...p: Punkt[]) {
  for (const x of p) expect(ein(w, x).ok, JSON.stringify(x)).toBe(true);
  kaufe(w);
  return w;
}
const stelle = (w: Welt, id: number, p: Punkt) => (w.busse.push({ id, platz: { art: "flaeche", id: w.f[0], ...p } }), w);
const busPlatz = (w: Welt, id: number) => geplanteBelegung(w.plan, w.k).find((b) => b.busId === id)!.platz as { x: number; y: number };

describe("Ladestation auf der Fläche: Kosten", () => {
  it("Einbau an Platz 5: 75.000 €, ein Ladepunkt, gebucht beim Kauf; Lage und Leistung stehen am Teil", () => {
    const w = reihe();
    expect(ein(w, sp(4))).toEqual({ ok: true, kostenEur: STATION });
    expect(kosten(w)).toEqual(soll(STATION, 0));
    expect(planUnterschied(w.plan, w.gebaut)).toEqual({ neu: [], entfernt: [], geaendert: [w.f[0]] });
    expect([stationen(w.gebaut), analysiereHof(w.gebaut, ctx).summe.ladepunkte, analysiereHof(w.plan.hof, ctx).summe.ladepunkte]).toEqual([[], 0, 1]);
    expect([...analysiereHof(w.plan.hof, ctx).flaechen.get(w.f[0])!.stationen.keys()]).toEqual([5]);
    kaufe(w);
    expect(w.kasse.kontostandEur).toBe(1e8 - STATION);
    expect(stationen(w.gebaut)).toEqual([{ id: expect.any(Number), x: 33.8, y: 0, ladeleistungKw: standard, teil: w.f[0] }]);
  });

  it("jeder Platz einzeln: Einbau, Ausbau, Leistung treffen nur ihn; ein Ausbau gekaufter bringt die Hälfte, geplanter nichts", () => {
    const w = mitGekauften(reihe(), sp(1), sp(2));
    expect(ein(w, sp(3))).toEqual({ ok: true, kostenEur: STATION });
    expect(planSetzeLadeleistung(w.plan, w.k, sp(2), 300)).toBe(true);
    expect(aus(w, sp(1))).toEqual({ ok: true, geplant: false, erstattungEur: STATION / 2 });
    expect(kosten(w)).toEqual(soll(STATION, STATION / 2));
    expect(stationen(w.plan.hof).map((s) => [cent(s.x), s.ladeleistungKw])).toEqual([[26.9, 300], [30.35, standard]]);
    expect(aus(w, sp(3))).toEqual({ ok: true, geplant: true, erstattungEur: 0 });
    expect(kosten(w)).toEqual(soll(0, STATION / 2));
  });

  it("geplanter Ausbau einer gekauften, am selben Platz zurückgenommen: kostenlos, mit ihrer Leistung, der Plan ist leer", () => {
    const w = mitGekauften(reihe(), sp(1), sp(2), sp(3));
    setzeLadeleistung(w.gebaut, sp(1), 300, cfg);
    w.plan = neuerPlan(w.gebaut);
    aus(w, sp(1)), aus(w, sp(3)), aus(w, sp(2));
    for (const s of [1, 2, 3]) expect(ein(w, sp(s))).toEqual({ ok: true, kostenEur: 0 });
    expect([kosten(w), planLeer(w.plan, w.gebaut)]).toEqual([soll(0, 0), true]);
    expect(stationen(w.plan.hof)[0].ladeleistungKw).toBe(300);
    // Eine nur geplante gibt es danach nicht mehr: Ein neuer Einbau kostet wieder
    ein(w, sp(5)), aus(w, sp(5));
    expect(ein(w, sp(5))).toEqual({ ok: true, kostenEur: STATION });
  });

  it("Verlegen von Hand kostet Ausbau plus Einbau, auf derselben Fläche wie auf eine andere", () => {
    for (const ziel of [sp(6), sp(12, 17)]) {
      const w = mitGekauften(reihe(), sp(1));
      aus(w, sp(1));
      expect(ein(w, ziel)).toEqual({ ok: true, kostenEur: STATION });
      expect(kosten(w)).toEqual(soll(STATION, STATION / 2));
      // Die alte doch behalten: Dann ist nur noch die neue zu bezahlen
      ein(w, sp(1));
      expect(kosten(w)).toEqual(soll(STATION, 0));
    }
  });

  it("nicht möglich: neben dem Muster, doppelt, auf anderen Teilen, mit zu wenig Geld, Ausbau ohne Station", () => {
    const w = mitGekauften(reihe(), sp(1)), vorher = structuredClone(w.plan);
    expect(ein(w, sp(1))).toEqual({ ok: false, fehler: "vorhanden" });
    for (const p of [{ x: 21, y: 0 }, sp(1, 5), { x: 5, y: 41 }, { x: 500, y: 0 }]) expect([ein(w, p), aus(w, p)]).toEqual([{ ok: false, fehler: "unbekannt" }, { ok: false, fehler: "unbekannt" }]);
    expect(ein(w, w.f[0] as unknown as Punkt)).toEqual({ ok: false, fehler: "unbekannt" });
    expect(aus(w, sp(2))).toEqual({ ok: false, fehler: "unbekannt" });
    for (const kw of [min - 1, max + 1, NaN]) expect(planSetzeLadeleistung(w.plan, w.k, sp(1), kw)).toBe(false);
    expect(planSetzeLadeleistung(w.plan, w.k, sp(2), standard)).toBe(false);
    expect(w.plan).toEqual(vorher);
    expect(baueLadestation(w.gebaut, { kontostandEur: STATION - 0.01 }, sp(2), cfg)).toEqual({ ok: false, fehler: "geldFehlt" });
  });

  it("direkt gebucht kostet jeder Schritt dasselbe wie im Plan; Abriss der ganzen Fläche bringt die Hälfte von Fläche und gekauften Stationen", () => {
    // Eine Fläche 30 × 40 allein hat ihre Plätze alle 3,45 m entlang der Westseite
    const w = reihe(1), k: Kasse = { kontostandEur: 1e6 }, id = w.f[0], p = (i: number): Punkt => ({ x: 20, y: 3.45 * i });
    expect(baueLadestation(w.gebaut, k, p(0), cfg)).toEqual({ ok: true, kostenEur: STATION });
    baueLadestation(w.gebaut, k, p(1), cfg), baueLadestation(w.gebaut, k, p(2), cfg);
    expect(baueLadestationAus(w.gebaut, k, p(1), cfg)).toBe(STATION / 2);
    expect(k.kontostandEur).toBe(1e6 - 2.5 * STATION);
    w.plan = neuerPlan(w.gebaut);
    ein(w, p(4));
    expect(planReisseAb(w.plan, w.k, id)).toMatchObject({ ok: true, geplant: false, erstattungEur: PREIS / 2 + STATION, stationenEntfernt: 3 });
    expect(kosten(w)).toEqual(soll(0, PREIS / 2 + STATION));
    expect(abreissen(w.gebaut, k, id, cfg)).toBe(PREIS / 2 + STATION);
  });

  it("geplante Fläche mit Station: Kosten für beide, Entfernen ist kostenlos", () => {
    const w = reihe(1), e = planBaue(w.plan, w.k, "stellflaeche", r(80, 0, 30, 40), PLATZ);
    if (!e.ok) throw new Error();
    ein(w, { x: 80, y: 0 });
    expect(kosten(w)).toEqual(soll(PREIS + STATION, 0));
    expect(planReisseAb(w.plan, w.k, e.bauteil.id)).toMatchObject({ geplant: true, erstattungEur: 0 });
    expect(planLeer(w.plan, w.gebaut)).toBe(true);
  });
});

describe("Ladestation auf der Fläche: geschützt wie ein belegter Platz", () => {
  it("Anbau an jeder Seite: Jede Station bleibt an ihrer Stelle und erreichbar", () => {
    const seiten: Record<Seite, Rechteck> = { n: r(80, 23, 40, 17), s: r(80, 71, 40, 17), w: r(50, 40, 30, 31), o: r(120, 40, 30, 31) };
    let haetteVerschoben = 0;
    for (const s of ["n", "o", "s", "w"] as Seite[]) {
      // Der Fahrweg liegt im Westen der Fläche; wird dort angebaut, im Osten
      const wege: Rechteck[] = s === "w" ? [r(4, 0, 4, 106), r(4, 106, 120, 4), r(120, 16, 4, 90)] : [r(4, 0, 4, 100), r(8, 16, 68, 4), r(76, 16, 4, 80)];
      const w = welt([["tor", r(0, 0, 4, 4)], ...wege.map((x): [BauteilTyp, Rechteck] => ["fahrweg", x]), ["stellflaeche", r(80, 40, 40, 31)]]);
      const alle = plaetze(w.gebaut).filter((p) => p.erreichbar);
      expect(alle.length, s).toBeGreaterThan(10);
      mitGekauften(w, alle[1], alle[4], alle.at(-1)!);
      const vorher = lagen(w.gebaut);
      const ohne = structuredClone(w.gebaut);
      expect(bauen(ohne, { kontostandEur: 1e9 }, "stellflaeche", seiten[s], ctx, PLATZ).ok).toBe(true);
      if (!stationen(ohne).every((x) => plaetze(ohne).some((p) => nah(p, x)))) haetteVerschoben++;
      const e = planBaue(w.plan, w.k, "stellflaeche", seiten[s], PLATZ);
      expect(e.ok, s).toBe(true);
      pruefe(w.plan.hof);
      expect([lagen(w.plan.hof), analysiereHof(w.plan.hof, ctx).summe.ladepunkte]).toEqual([vorher, 3]);
      expect(kosten(w)).toEqual(soll(seiten[s].b * seiten[s].t * M2, 0));
    }
    expect(haetteVerschoben).toBeGreaterThanOrEqual(2);
  });

  it("ohne Station verschmelzen die Flächen, mit Station bleibt der Anbau eigenständig; nach dem Ausbau verschmilzt er beim nächsten Schritt", () => {
    const w = welt([["tor", r(0, 20, 4, 4)], ["fahrweg", r(4, 0, 4, 54)], ["stellflaeche", r(8, 25, 40, 25)]], 60, 54);
    mitGekauften(w, { x: 8, y: 25 });
    expect(planBaue(w.plan, w.k, "stellflaeche", r(8, 0, 40, 25), PLATZ)).toMatchObject({ ok: true, getrennt: [expect.any(Number)] });
    expect(lagen(w.plan.hof)).toEqual([[8, 25]]);
    aus(w, { x: 8, y: 25 });
    expect(planBaue(w.plan, w.k, "lager", r(50, 0, 5, 8))).toMatchObject({ ok: true, geloest: { verschmolzen: [expect.any(Number)] } });
  });

  it("L-Form: Abriss des dritten Teils lässt zwei Flächen verschmelzen, die Stationen stehen danach an derselben Stelle", () => {
    const w = welt([["tor", r(0, 40, 4, 7)], ["fahrweg", r(4, 40, 196, 7)], ["fahrweg", r(16, 0, 4, 40)],
      ["stellflaeche", r(20, 0, 30, 40)], ["stellflaeche", r(50, 0, 30, 40)], ["stellflaeche", r(80, 0, 30, 20)]]);
    mitGekauften(w, { x: 20, y: 3.45 }, { x: 50, y: 6.9 });
    const e = planReisseAb(w.plan, w.k, w.f[2]);
    expect(e).toMatchObject({ ok: true, stationenVerlegt: 0, stationenEntfernt: 0 });
    expect(lagen(w.plan.hof)).toEqual([[20, 3.45], [50, 6.9]]);
    pruefe(w.plan.hof);
    expect(kosten(w)).toEqual(soll(0, 30 * 20 * M2 / 2));
  });

  it("Verbund aus drei Teilen, Stationen in jedem: Jede gehört dem Teil mit der Ecke ihres Platzes, ein Fahrwegbau dreht nichts", () => {
    const w = reihe(3), an = analysiereHof(w.gebaut, ctx);
    expect(an.flaechen.size).toBe(1);
    const alle = plaetze(w.gebaut), je = w.f.map((id) => { const b = w.gebaut.bauteile.find((x) => x.id === id)!; return alle.find((p) => p.x > b.x - 1e-6 && p.x < b.x + b.b)!; });
    mitGekauften(w, ...je);
    expect(stationen(w.gebaut).map((s) => s.teil)).toEqual(w.f);
    const vorher = lagen(w.gebaut);
    expect(planBaue(w.plan, w.k, "fahrweg", r(110, 0, 4, 40)).ok).toBe(true);
    pruefe(w.plan.hof);
    expect([lagen(w.plan.hof), analysiereHof(w.plan.hof, ctx).summe.ladepunkte]).toEqual([vorher, 3]);
  });

  /** Aufbau aus F1: Ohne Anschluss würden A und B verschmelzen. */
  const stapel = (stiche: number[]) => welt([["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 4, 67)], ...stiche.map((y): [BauteilTyp, Rechteck] => ["fahrweg", r(8, y, 4, 5)]),
    ["stellflaeche", r(12, 10, 100, 17)], ["stellflaeche", r(12, 27, 100, 31)]]);

  it("Zukauf an der Torseite: Die Station bleibt stehen, zählt ohne Anschluss nicht und nach dem neuen Tor wieder", () => {
    const w = mitGekauften(stapel([23, 40]), { x: 12, y: 44 });
    const punkte = () => analysiereHof(w.plan.hof, ctx).summe.ladepunkte;
    expect(punkte()).toBe(1);
    expect(planKaufeZu(w.plan, w.k, "w", 10)).toMatchObject({ ok: true, getrennt: [w.f[1]] });
    pruefe(w.plan.hof);
    expect(punkte()).toBe(0);
    const geladen = ladePlan(serialisierePlan(w.plan), w.gebaut);
    expect(schuetzeNachLaden(geladen.hof, [], ctx)).toEqual([]);
    expect(geladen).toEqual(w.plan);
    expect(planBaue(w.plan, w.k, "tor", r(-10, 60, 10, 7)).ok).toBe(true);
    pruefe(w.plan.hof);
    expect([punkte(), lagen(w.plan.hof), kosten(w).erstattungEur]).toEqual([1, [[12, 44]], 0]);
    for (const s of ["n", "o", "s"] as Seite[]) expect(planKaufeZu(w.plan, w.k, s, 5).ok).toBe(true);
    pruefe(w.plan.hof);
  });

  it("Ein Stand ohne diesen Schutz bekommt ihn beim Laden", () => {
    const w = mitGekauften(stapel([23, 40]), { x: 12, y: 44 }), h = ladeHof(serialisiereHof(w.gebaut));
    h.grundstueck.flaeche = r(-10, 0, 210, 120);
    expect(plaetze(h).some((p) => nah(p, { x: 12, y: 44 }))).toBe(false);
    expect(schuetzeNachLaden(h, [], ctx)).toHaveLength(1);
    pruefe(h);
  });

  it("Zielkonflikt aus F1: Lässt sich der Platz der Station nicht halten, wird das Tor abgelehnt und nichts geändert; nach dem Ausbau geht es", () => {
    const w = mitGekauften(stapel([23]), { x: 12, y: 40.5 });
    // Mit dem Stichweg bei y 40 zerfiele der Verbund, B allein hat bei (12, 40,5) keinen Platz
    expect(planBaue(w.plan, w.k, "fahrweg", r(8, 40, 4, 5))).toEqual({ ok: false, fehler: "ladestation" });
    expect(planKaufeZu(w.plan, w.k, "w", 10).ok).toBe(true);
    expect(planBaue(w.plan, w.k, "fahrweg", r(8, 40, 4, 5)).ok).toBe(true);
    const vorher = structuredClone(w.plan);
    expect(planBaue(w.plan, w.k, "tor", r(-10, 60, 10, 7))).toEqual({ ok: false, fehler: "ladestation" });
    expect(w.plan).toEqual(vorher);
    aus(w, { x: 12, y: 40.5 });
    expect(planBaue(w.plan, w.k, "tor", r(-10, 60, 10, 7)).ok).toBe(true);
  });

  it("Platzgröße und Aufstellung: gleiche Regel wie bei belegten Plätzen, mit eigenem Grund", () => {
    const breit: FlaechenWahl = { ...PLATZ, platzKurzM: 3.75 };
    const w = mitGekauften(reihe(), sp(1));
    expect(planAendereFlaeche(w.plan, w.k, w.f[0], breit)).toEqual({ ok: false, fehler: "ladestation" });
    expect(planAendereFlaeche(w.plan, w.k, w.f[0], PLATZ).ok).toBe(true);
    stelle(w, 1, sp(3));
    expect(planAendereFlaeche(w.plan, w.k, w.f[0], breit)).toEqual({ ok: false, fehler: "belegterPlatz" });
    // Platz 1 hat bei jeder Breite dieselbe Ecke
    const v = mitGekauften(reihe(), sp(0));
    expect(planAendereFlaeche(v.plan, v.k, v.f[1], breit).ok).toBe(true);
    pruefe(v.plan.hof);
    expect(kosten(v)).toEqual(soll(0, 0));
  });

  it("ein Fahrweg, an dem nur eine Station ohne Bus hängt, darf weg: Sie bleibt stehen und zählt nicht mehr", () => {
    const w = welt([["tor", r(0, 0, 4, 7)], ["fahrweg", r(4, 0, 4, 60)], ["stellflaeche", r(8, 20, 40, 31)]]);
    mitGekauften(w, { x: 11.45, y: 20 });
    expect(planReisseAb(w.plan, w.k, w.ids[1])).toMatchObject({ ok: true, stationenVerlegt: 0, stationenEntfernt: 0 });
    pruefe(w.plan.hof);
    expect(analysiereHof(w.plan.hof, ctx).summe.ladepunkte).toBe(0);
  });
});

describe("Ladestation auf der Fläche: Teilabriss", () => {
  const nurFlaeche = soll(0, PREIS / 2);

  it("Bus und Station am selben Platz rücken gemeinsam auf den nächsten freien Platz, ohne Kosten", () => {
    const w = stelle(mitGekauften(reihe(), sp(9)), 1, sp(9)), [vorher] = stationen(w.gebaut);
    expect(planReisseAb(w.plan, w.k, w.f[0])).toMatchObject({ ok: true, erstattungEur: PREIS / 2, umgesetzt: 1, stationenVerlegt: 1, stationenEntfernt: 0 });
    expect(stationen(w.plan.hof)).toEqual([{ ...vorher, x: 50, y: 0, teil: w.f[1] }]);
    expect(busPlatz(w, 1)).toMatchObject({ x: 50, y: 0 });
    expect(kosten(w)).toEqual(nurFlaeche);
    pruefe(w.plan.hof);
    kaufe(w);
    expect([w.busse[0].platz, lagen(w.gebaut)]).toEqual([{ art: "flaeche", id: w.f[1], x: 50, y: 0 }, [[50, 0]]]);
  });

  it("nach dem Nachrücken ausgebaut und dort wieder eingebaut: kostenlos; am alten Platz gibt es ihn nicht mehr", () => {
    const w = mitGekauften(reihe(), sp(9));
    planReisseAb(w.plan, w.k, w.f[0]);
    aus(w, { x: 50, y: 0 });
    expect(kosten(w)).toEqual(soll(0, PREIS / 2 + STATION / 2));
    expect(ein(w, sp(9))).toEqual({ ok: false, fehler: "unbekannt" });
    expect(ein(w, { x: 50, y: 0 })).toEqual({ ok: true, kostenEur: 0 });
    expect(kosten(w)).toEqual(nurFlaeche);
  });

  it("Station ohne Bus und Bus ohne Station rücken jeder für sich; ein Paar bekommt einen Platz, der für beide frei ist", () => {
    const w = stelle(stelle(mitGekauften(reihe(), sp(9), sp(10)), 1, sp(10)), 2, sp(11));
    expect(planReisseAb(w.plan, w.k, w.f[0])).toMatchObject({ ok: true, umgesetzt: 2, stationenVerlegt: 2 });
    pruefe(w.plan.hof);
    const paar = busPlatz(w, 1), allein = busPlatz(w, 2), st = stationen(w.plan.hof);
    expect(st.find((s) => nah(s, paar))!.id).toBe(stationen(w.gebaut).find((s) => nah(s, sp(10)))!.id);
    expect(nah(paar, allein)).toBe(false);
    expect(kosten(w)).toEqual(nurFlaeche);
  });

  it("Stationen auf dem abgerissenen Teil und über der Fuge: Hälfte für gekaufte, nichts für geplante, die anderen rücken nach", () => {
    // Spalte 8 liegt über der Fuge (x 47,6 bis 51,05)
    const w = mitGekauften(reihe(), sp(2), sp(8), sp(10));
    ein(w, sp(3));
    expect(planReisseAb(w.plan, w.k, w.f[0])).toMatchObject({ ok: true, erstattungEur: PREIS / 2 + STATION, stationenVerlegt: 1, stationenEntfernt: 3 });
    expect(kosten(w)).toEqual(soll(0, PREIS / 2 + STATION));
    pruefe(w.plan.hof);
    // Die Fuge gehört zu beiden Teilen: Auch der Abriss von B nimmt die Station darüber mit, sie steht in der Liste von A
    const v = mitGekauften(reihe(), sp(8));
    expect(stationen(v.gebaut)[0].teil).toBe(v.f[0]);
    expect(planReisseAb(v.plan, v.k, v.f[1])).toMatchObject({ ok: true, erstattungEur: PREIS / 2 + STATION / 2, stationenEntfernt: 1 });
    expect(kosten(v)).toEqual(soll(0, PREIS / 2 + STATION / 2));
    // Neu gebaut ist es ein neues Teil, die Station darauf kostet wieder
    planBaue(v.plan, v.k, "stellflaeche", r(50, 0, 30, 40), PLATZ);
    expect(ein(v, sp(8))).toEqual({ ok: true, kostenEur: STATION });
  });

  const aufRest = (n: number) => [0, 17].flatMap((y) => [9, 10, 11, 12, 13, 14, 15, 16].map((s) => sp(s, y))).slice(0, n);

  it("11 Stationen finden auf dem Rest Platz, 12 nicht: gesperrt mit eigenem Grund, nichts geht verloren", () => {
    const w = mitGekauften(reihe(), ...aufRest(11));
    expect(planReisseAb(w.plan, w.k, w.f[0])).toMatchObject({ ok: true, stationenVerlegt: 11 });
    pruefe(w.plan.hof);
    planZurueck(w.plan);
    ein(w, aufRest(12)[11]);
    const vorher = structuredClone(w.plan);
    expect(planReisseAb(w.plan, w.k, w.f[0])).toEqual({ ok: false, fehler: "ladestation" });
    expect(w.plan).toEqual(vorher);
    // Eine ausgebaut, dann geht es wieder
    aus(w, aufRest(12)[11]);
    expect(planReisseAb(w.plan, w.k, w.f[0]).ok).toBe(true);
  });

  it("5 Paare, 6 Busse und 5 Stationen einzeln: 11 Plätze reichen; ein Paar mehr nicht", () => {
    const p = aufRest(16), w = mitGekauften(reihe(), ...p.slice(0, 10));
    p.slice(0, 5).forEach((x, i) => stelle(w, i + 1, x));
    p.slice(10, 16).forEach((x, i) => stelle(w, i + 6, x));
    expect(planReisseAb(w.plan, w.k, w.f[0])).toMatchObject({ ok: true, umgesetzt: 11, stationenVerlegt: 10 });
    pruefe(w.plan.hof);
    for (const id of [1, 2, 3, 4, 5]) expect(stationen(w.plan.hof).some((s) => nah(s, busPlatz(w, id)))).toBe(true);
    planZurueck(w.plan);
    stelle(w, 12, p[5]);
    expect(planReisseAb(w.plan, w.k, w.f[0])).toEqual({ ok: false, fehler: "belegterPlatz" });
    w.busse.splice(5, 1);
    expect(planReisseAb(w.plan, w.k, w.f[0]).ok).toBe(true);
  });

  it("ein Platz an derselben Stelle: Station und Bus bleiben stehen und werden nicht verdrängt", () => {
    const w = stelle(mitGekauften(reihe(), sp(0), sp(1)), 1, sp(0));
    expect(planReisseAb(w.plan, w.k, w.f[1])).toMatchObject({ ok: true, umgesetzt: 0, stationenVerlegt: 1 });
    expect(lagen(w.plan.hof)).toEqual([[20, 0], [20, 3.45]]);
  });
});

describe("Ladestation auf der Fläche: Rückgängig, Speichern, Übersicht", () => {
  it("jeder Schritt einzeln zurück, auch nach Speichern und Laden", () => {
    const w = stelle(mitGekauften(reihe(), sp(9), sp(2)), 1, sp(9)), staende = [structuredClone(w.plan.hof)];
    for (const f of [() => ein(w, sp(4)), () => planSetzeLadeleistung(w.plan, w.k, sp(9), 99), () => aus(w, sp(2)), () => planReisseAb(w.plan, w.k, w.f[0]), () => ein(w, { x: 50, y: 3.45 })]) {
      f();
      staende.push(structuredClone(w.plan.hof));
    }
    expect(w.plan.schritte).toHaveLength(5);
    w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
    for (const h of staende.slice(0, -1).reverse()) {
      expect(planZurueck(w.plan)).toBe(true);
      expect(w.plan.hof.bauteile).toEqual(h.bauteile);
    }
    expect([planLeer(w.plan, w.gebaut), w.plan.umzuege]).toEqual([true, []]);
  });

  it("Speichern: gleicher Hof danach; ein alter Stand ohne Liste hat keine Stationen", () => {
    const w = mitGekauften(reihe(), sp(1), sp(12, 17));
    expect(ladeHof(serialisiereHof(w.gebaut))).toEqual(w.gebaut);
    const alt = ladeHof(serialisiereHof(reihe().gebaut));
    expect(alt.bauteile.some((b) => "stationen" in b)).toBe(false);
  });

  it("ungültige Einträge werden beim Laden abgelehnt", () => {
    const w = mitGekauften(reihe(), sp(1), sp(2)), gut = serialisiereHof(w.gebaut), [s, z] = stationen(w.gebaut);
    const mit = (f: (o: Betriebshof) => void) => { const o = JSON.parse(gut) as Betriebshof; f(o); return () => ladeHof(o); };
    const teil = (o: Betriebshof, i = 0) => o.bauteile.find((b) => b.id === w.f[i])!;
    const faelle: [string, (o: Betriebshof) => void][] = [
      ["gleiche Lage", (o) => Object.assign(teil(o).stationen![1], { x: s.x, y: s.y })],
      ["gleiche Id", (o) => (teil(o).stationen![1].id = s.id)],
      ["Id eines Teils", (o) => (teil(o).stationen![1].id = w.f[1])],
      ["Id noch nicht vergeben", (o) => (teil(o).stationen![1].id = o.naechsteId)],
      ["außerhalb des Teils", (o) => (teil(o).stationen![1].x = 55)],
      ["Leistung", (o) => (teil(o).stationen![1].ladeleistungKw = max + 1)],
      ["Lage fehlt", (o) => delete (teil(o).stationen![1] as Partial<Punkt>).x],
      ["keine Liste", (o) => Object.assign(teil(o), { stationen: "x" })],
      ["anderes Bauteil", (o) => (o.bauteile[1].stationen = [{ id: z.id, x: 5, y: 41, ladeleistungKw: 150 }])],
    ];
    for (const [name, f] of faelle) expect(mit(f), name).toThrow(/Ladestation ungültig/);
    // Im Plan darf keine gekaufte Station vorkommen, die es im gebauten Hof nicht gibt
    ein(w, sp(5));
    const p = JSON.parse(serialisierePlan(w.plan));
    p.hof.bauteile.find((b: { id: number }) => b.id === w.f[0]).stationen[2].id = w.ids[0] + 0.5;
    expect(() => ladePlan(JSON.stringify(p), w.gebaut)).toThrow();
    const q = JSON.parse(serialisierePlan(w.plan)), g = structuredClone(w.gebaut);
    g.bauteile.find((b) => b.id === w.f[0])!.stationen!.pop();
    expect(() => ladePlan(JSON.stringify(q), g)).toThrow(/passt nicht/);
  });

  it("Ladepunkte nur an erreichbaren Plätzen; der mittlere Weg zählt sie mit Ladeplätzen zusammen, jeden Platz einmal", () => {
    // Zwei Gassen (Mitte y 15 und 45,5), der Fahrweg reicht nur an die nördliche
    const w = welt([["tor", r(0, 0, 4, 7)], ["fahrweg", r(4, 0, 4, 30)], ["stellflaeche", r(8, 0, 80, 61)], ["ladeplatz", r(4, 30, 4, 15)]]);
    const alle = plaetze(w.gebaut), nah1 = alle.find((p) => p.erreichbar)!, zu = alle.find((p) => !p.erreichbar)!;
    mitGekauften(w, nah1, zu);
    const a = analysiereHof(w.gebaut, ctx), wege = berechneWege(w.gebaut, a, cfg);
    expect(a.summe.ladepunkte).toBe(2);
    expect(wege.pauschal.zumLadeplatzS).toBeCloseTo((wege.je.get(w.ids[3])!.fahrzeitS + wege.flaechenPlaetze.get(`${w.f[0]}:${nah1.nr}`)!.fahrzeitS) / 2, 9);
  });

  it("Busse: freie Plätze und Abstellplätze ändern sich nicht, ein Bus darf auf einen Platz mit Station und bleibt beim Ausbau stehen", () => {
    const w = reihe(), frei = (h: Betriebshof) => freiePlaetze(h, analysiereHof(h, ctx), w.k.belegung, SOLO, cfg), vorher = frei(w.gebaut);
    ein(w, sp(1));
    expect(frei(w.plan.hof)).toEqual(vorher);
    kaufe(w);
    stelle(w, 1, sp(1));
    aus(w, sp(1));
    expect([w.plan.umzuege, busPlatz(w, 1)]).toEqual([[], w.busse[0].platz]);
    expect(planReisseAb(w.plan, w.k, w.f[0])).toEqual({ ok: false, fehler: "belegterPlatz" });
  });
});

describe("Ladestation auf der Fläche: Bus und Station brauchen denselben Platz", () => {
  it("auf dem Rest ist nur noch ein Platz ohne Station und ein anderer ohne Bus frei: Das Paar wird nicht getrennt, der Abriss ist gesperrt", () => {
    // Zwei Flächen 44 × 44 m untereinander; ohne die südliche bleiben 24 Plätze, die es alle vorher schon gab, (10, 44,5) aber nicht
    const w = welt([["tor", r(0, 14, 6, 4)], ["fahrweg", r(6, 10, 4, 92)], ["stellflaeche", r(10, 14, 44, 44)], ["stellflaeche", r(10, 58, 44, 44)]], 60, 110);
    const oben = structuredClone(w.gebaut);
    oben.bauteile = oben.bauteile.filter((b) => b.id !== w.f[1]);
    const rest = plaetze(oben), paar = { x: 10, y: 44.5 };
    expect([rest.length, rest.every((p) => plaetze(w.gebaut).some((x) => nah(x, p))), rest.some((p) => nah(p, paar))]).toEqual([24, true, false]);
    // Platz 1 hat nur eine Station, Platz 2 nur einen Bus, alle anderen beides
    for (const p of [...rest.filter((_, i) => i !== 1), paar]) baueLadestation(w.gebaut, { kontostandEur: 1e9 }, p, cfg);
    [...rest.slice(1), paar].forEach((p, i) => stelle(w, i + 1, { x: p.x, y: p.y }));
    w.plan = neuerPlan(w.gebaut);
    expect(planReisseAb(w.plan, w.k, w.f[1])).toEqual({ ok: false, fehler: "ladestation" });
    expect(w.plan.hof.bauteile).toEqual(w.gebaut.bauteile);
    // Ist ein Platz für beide frei, rücken sie gemeinsam dorthin
    aus(w, rest[0]);
    expect(planReisseAb(w.plan, w.k, w.f[1])).toMatchObject({ ok: true, umgesetzt: 1, stationenVerlegt: 1, stationenEntfernt: 0 });
    expect(busPlatz(w, 24)).toMatchObject({ x: rest[0].x, y: rest[0].y });
    expect(stationen(w.plan.hof).some((x) => nah(x, rest[0]))).toBe(true);
  });
});

describe("Ladestation auf der Fläche: Zufallsprobe", () => {
  it("keine Station geht verloren oder verdoppelt sich, Paare bleiben zusammen, die Summe stimmt auf den Cent", () => {
    let s = 2026;
    const z = (n: number) => {
      s = (s + 0x6d2b79f5) | 0;
      let x = Math.imul(s ^ (s >>> 15), 1 | s);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % n;
    };
    const zahl = { ein: 0, aus: 0, frei: 0, verlegt: 0, paare: 0, entfernt: 0, gesperrt: 0, abriss: 0, kauf: 0, tor: 0 };
    for (let lauf = 0; lauf < 48; lauf++) {
      const B = 20 + z(16), T = 18 + z(22);
      const teil = (j: number) => r(10 + B * (j % 3), 14 + T * Math.floor(j / 3), B, T);
      const w = welt([["tor", r(0, 14, 6, 4)], ["fahrweg", r(6, 10, 4, 4 + 2 * T)], ...[[0, 1], [0, 3], [0, 1, 2], [0, 1, 3, 4]][z(4)].map((j): [BauteilTyp, Rechteck] => ["stellflaeche", teil(j)])], 24 + 3 * B, 24 + 2 * T);
      const krumm = { ...ctx, cfg: { ...cfg, ladestationEur: 74_999.99 } };
      w.k.ctx = krumm;
      w.kasse.kontostandEur = 1e9;
      let west = 0, bus = 1;
      // Vorher schon einige gekaufte Stationen, manchmal sehr viele, und Busse darauf und daneben
      for (const p of plaetze(w.gebaut)) if (z(10) < 1 + 4 * (lauf % 3)) baueLadestation(w.gebaut, { kontostandEur: 1e9 }, p, cfg);
      for (let j = 0; j < 1 + (lauf % 3); j++) {
        const f = freiePlaetze(w.gebaut, analysiereHof(w.gebaut, krumm), w.k.belegung, SOLO, cfg), mit = f.filter((x) => stationen(w.gebaut).some((y) => x.platz.art === "flaeche" && nah(x.platz, y)));
        const wahl = mit.length && z(4) ? mit : f;
        if (wahl.length) w.busse.push({ id: bus++, platz: wahl[z(wahl.length)].platz });
      }
      w.plan = neuerPlan(w.gebaut);
      /** Lagen, an denen schon ausgebaut wurde. */
      const frueher: Punkt[] = [];
      for (let i = 0; i < 22; i++) {
        const vorher = structuredClone(w.plan.hof), stVorher = stationen(vorher), plVorher = plaetze(vorher), belegtVorher = geplanteBelegung(w.plan, w.k);
        const n = w.plan.schritte.length, summeVorher = planKosten(w.plan, w.gebaut, krumm.cfg).summeEur;
        const ids = new Set(stVorher.map((x) => x.id));
        let neu = 0, weg: number | null = null, abriss: Rechteck | null = null, darfFehlen = false;
        const was = z(20);
        const alt = frueher.length && z(3) === 0 ? frueher[z(frueher.length)] : null;
        const p = alt ? plVorher.find((x) => nah(x, alt)) : plVorher[z(plVorher.length || 1)], eine = stVorher[z(stVorher.length || 1)];
        if (was < 6 && p) {
          const e = planBaueLadestation(w.plan, w.k, p);
          expect(e.ok).toBe(!stVorher.some((x) => nah(x, p)));
          if (e.ok) {
            zahl.ein++, neu++;
            // Kostet nichts genau dann, wenn dort eine gekaufte zurückkommt
            const id = stationen(w.plan.hof).find((x) => nah(x, p))!.id, gekauft = stationen(w.gebaut).some((x) => x.id === id);
            expect(e.kostenEur).toBe(gekauft ? 0 : krumm.cfg.ladestationEur);
            if (gekauft) zahl.frei++;
          }
        } else if (was < 8 && eine) {
          expect(planBaueLadestationAus(w.plan, w.k, eine).ok).toBe(true);
          weg = eine.id, zahl.aus++, frueher.push(eine);
          if (z(3) === 0) {
            // Gleich zurück: derselbe Stand, dieselbe Summe
            const gekauft = stationen(w.gebaut).some((x) => x.id === eine.id);
            expect(planBaueLadestation(w.plan, w.k, eine)).toEqual({ ok: true, kostenEur: gekauft ? 0 : krumm.cfg.ladestationEur });
            expect(planKosten(w.plan, w.gebaut, krumm.cfg).summeEur).toBe(summeVorher);
            if (gekauft) weg = null, zahl.frei++;
            else neu++;
          }
        } else if (was < 9 && eine) planSetzeLadeleistung(w.plan, w.k, eine, min + z(max - min));
        else if (was < 11) planBaue(w.plan, w.k, "stellflaeche", teil(z(6)), PLATZ);
        else if (was < 12) planBaue(w.plan, w.k, "fahrweg", z(2) ? r(10, 10, 3 * B, 4) : r(10 + 3 * B, 10, 4, 4 + 2 * T));
        else if (was < 14) {
          // Meist ein Teil ohne Bus, sonst wäre fast jeder Abriss gesperrt
          const busDrauf = (x: Rechteck) => belegtVorher.some(({ platz: q }) => q.art === "flaeche" && q.x >= x.x - 1e-6 && q.x < x.x + x.b && q.y >= x.y - 1e-6 && q.y < x.y + x.t);
          const teile = vorher.bauteile.filter((x) => x.typ === "stellflaeche"), leer = teile.filter((x) => !busDrauf(x)), f = leer.length && z(4) ? leer : teile, b = f.length && z(5) ? f[z(f.length)] : vorher.bauteile[z(vorher.bauteile.length)];
          const e = planReisseAb(w.plan, w.k, b.id);
          if (e.ok) abriss = b, zahl.abriss++;
          else if (e.fehler === "ladestation") zahl.gesperrt++;
        } else if (was < 15) {
          const e = planKaufeZu(w.plan, w.k, (["n", "o", "s", "w"] as Seite[])[z(4)], 5);
          if (e.ok && w.plan.hof.grundstueck.flaeche.x < vorher.grundstueck.flaeche.x) west += 5;
        } else if (was < 16) {
          const f = w.plan.hof.bauteile.filter((b) => b.typ === "stellflaeche");
          if (f.length) planAendereFlaeche(w.plan, w.k, f[z(f.length)].id, z(2) ? PLATZ : { ...PLATZ, platzKurzM: 3.75 });
        } else if (was < 17) {
          const f = freiePlaetze(w.gebaut, analysiereHof(w.gebaut, krumm), w.k.belegung, SOLO, cfg);
          // Gern auf einen Platz mit Station, damit es Paare gibt
          const mitStation = f.filter((x) => stationen(w.gebaut).some((y) => x.platz.art === "flaeche" && nah(x.platz, y)));
          const wahl = mitStation.length && z(3) ? mitStation : f;
          if (wahl.length && w.busse.length < 6 && z(3)) w.busse.push({ id: bus++, platz: wahl[z(wahl.length)].platz });
          else if (wahl.length && w.busse.length) w.busse[z(w.busse.length)].platz = wahl[z(wahl.length)].platz;
        } else if (was < 18) {
          if (west && planBaue(w.plan, w.k, "tor", r(-west, 14, west, 4)).ok) (west = 0), zahl.tor++;
        } else if (was < 19) {
          w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
          schuetzeNachLaden(w.plan.hof, geplanteBelegung(w.plan, w.k), krumm);
          expect(stationen(w.plan.hof)).toEqual(stVorher);
        } else if (z(2)) (darfFehlen = true), planZurueck(w.plan);
        else {
          const summe = planKosten(w.plan, w.gebaut, krumm.cfg).summeEur, konto = w.kasse.kontostandEur;
          if (kaufePlan(w.plan, w.kasse, w.busse, w.k).ok) zahl.kauf++, expect([w.gebaut.bauteile, w.kasse.kontostandEur]).toEqual([vorher.bauteile, cent(konto - summe)]);
        }
        const h = w.plan.hof, st = stationen(h);
        pruefe(h);
        if (!darfFehlen) {
          // Verschwunden ist nur die ausgebaute und was auf dem abgerissenen Teil stand; gerückt wird nur beim Abriss
          for (const x of stVorher) {
            const jetzt = st.find((y) => y.id === x.id), rechteck = plVorher.find((q) => nah(q, x))!;
            if (!jetzt) {
              expect(x.id === weg || (abriss !== null && ueberlappt(rechteck, abriss)), `Station ${x.id} fehlt nach Schritt ${n}`).toBe(true);
              if (abriss) zahl.entfernt++;
            } else if (!nah(jetzt, x)) {
              expect(abriss !== null && !ueberlappt(rechteck, abriss)).toBe(true);
              zahl.verlegt++;
            }
          }
          expect(st.filter((x) => !ids.has(x.id))).toHaveLength(neu);
          if (abriss)
            for (const b of belegtVorher) {
              const x = b.platz.art === "flaeche" && stVorher.find((y) => nah(y, b.platz as Punkt));
              const jetzt = x && st.find((y) => y.id === x.id), dort = geplanteBelegung(w.plan, w.k).find((y) => y.busId === b.busId)!.platz as Punkt;
              if (!x || !platzFrei(vorher, analysiereHof(vorher, krumm), belegtVorher, SOLO, b.platz, cfg, b.busId)) continue;
              expect(jetzt && nah(jetzt, dort)).toBe(true);
              if (!nah(x, dort)) zahl.paare++;
            }
        }
        // Summe unabhängig: je Id, was vor und nach dem Kauf da ist
        const g = new Map(stationen(w.gebaut).map((x) => [x.id, x])), jetzt = new Map(st.map((x) => [x.id, x]));
        let soll = h.grundstueck.kaufpreisEur - w.gebaut.grundstueck.kaufpreisEur;
        for (const b of h.bauteile) if (!w.gebaut.bauteile.some((x) => x.id === b.id)) soll += cent(b.b * b.t * cfg.bauteile[b.typ].kostenEurM2);
        for (const b of w.gebaut.bauteile) if (!h.bauteile.some((x) => x.id === b.id)) soll -= cent(b.b * b.t * cfg.bauteile[b.typ].kostenEurM2 / 2);
        for (const id of jetzt.keys()) if (!g.has(id)) soll += 74_999.99;
        for (const id of g.keys()) if (!jetzt.has(id)) soll -= 37_500;
        expect(planKosten(w.plan, w.gebaut, krumm.cfg).summeEur).toBe(cent(soll));
      }
    }
    // Gemeinsames Nachrücken kommt in so langen Folgen selten vor, das prüft die nächste Probe
    expect(Object.entries(zahl).filter(([k, v]) => v < (k === "paare" ? 1 : 3)), JSON.stringify(zahl)).toEqual([]);
  }, 120_000);

  it("Teilabriss mit vielen Bussen und Stationen: Paare rücken gemeinsam, niemand verliert den Platz, gesperrt nur mit Grund", () => {
    let s = 4711;
    const z = (n: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), (s >>> 8) % n);
    const zahl = { paare: 0, busAllein: 0, stationAllein: 0, bleibt: 0, belegterPlatz: 0, ladestation: 0 };
    for (let lauf = 0; lauf < 250; lauf++) {
      const B = 20 + z(16), T = 18 + z(22);
      const w = welt([["tor", r(0, 14, 6, 4)], ["fahrweg", r(6, 10, 4, 4 + 2 * T)], ...[[0, 1], [0, 2], [0, 1, 2, 3]][z(3)].map((j): [BauteilTyp, Rechteck] => ["stellflaeche", r(10 + B * (j % 2), 14 + T * Math.floor(j / 2), B, T)])], 24 + 2 * B, 24 + 2 * T);
      const weg = w.f[z(w.f.length)], teil = w.gebaut.bauteile.find((b) => b.id === weg)!, alle = plaetze(w.gebaut), dichte = 1 + z(9);
      for (const p of alle) if (z(10) < dichte) baueLadestation(w.gebaut, { kontostandEur: 1e9 }, p, cfg);
      for (const f of freiePlaetze(w.gebaut, analysiereHof(w.gebaut, ctx), [], SOLO, cfg))
        if (f.platz.art === "flaeche" && !ueberlappt(alle.find((p) => nah(p, f.platz as Punkt))!, teil) && z(10) < 1 + (lauf % 8)) w.busse.push({ id: w.busse.length + 1, platz: f.platz });
      w.plan = neuerPlan(w.gebaut);
      const st = stationen(w.gebaut), vorher = geplanteBelegung(w.plan, w.k), e = planReisseAb(w.plan, w.k, weg);
      if (!e.ok) {
        // Gesperrt heißt: nichts geändert; an den Stationen lag es nur, wenn es ohne sie ginge
        expect(w.plan.hof.bauteile).toEqual(w.gebaut.bauteile);
        for (const b of w.gebaut.bauteile) delete b.stationen;
        expect(planReisseAb(neuerPlan(w.gebaut), w.k, weg).ok).toBe(e.fehler === "ladestation");
        zahl[e.fehler as "ladestation"]++;
        continue;
      }
      pruefe(w.plan.hof);
      const jetzt = stationen(w.plan.hof), nachher = geplanteBelegung(w.plan, w.k), a = analysiereHof(w.plan.hof, ctx);
      expect(nachher.filter((b) => !platzFrei(w.plan.hof, a, nachher, SOLO, b.platz, cfg, b.busId))).toEqual([]);
      for (const x of st) {
        const y = jetzt.find((q) => q.id === x.id), bus = vorher.find((b) => nah(b.platz as Punkt, x));
        expect(!y).toBe(ueberlappt(alle.find((p) => nah(p, x))!, teil));
        if (y && bus) expect(nah(y, nachher.find((b) => b.busId === bus.busId)!.platz as Punkt)).toBe(true);
        if (y) zahl[nah(x, y) ? "bleibt" : bus ? "paare" : "stationAllein"]++;
      }
      for (const b of vorher) if (!st.some((x) => nah(x, b.platz as Punkt)) && !nah(b.platz as Punkt, nachher.find((n) => n.busId === b.busId)!.platz as Punkt)) zahl.busAllein++;
    }
    expect(Object.entries(zahl).filter(([, v]) => v < 10), JSON.stringify(zahl)).toEqual([]);
  }, 60_000);
});
