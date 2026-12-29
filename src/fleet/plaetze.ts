import type { BetriebshofConfig } from "../config";
import {
  analysiereHof, analysierePlaetze, hallenPlaetzeImVerbund, hallenStreifenImVerbund, mindestmassImVerbund, nurAndereGasse, platzErreichbar, type AnalyseSpeicher, type HallenStreifen, type HofAnalyse, type HofSumme, type PlatzAnalyse,
} from "../depot/analyse";
import {
  bauen, flaechenTeilAn, passtBus, platzbedarf, setzeStationen, tiefePasst, unterMindestmass, zukaufen, type Bauteil, type BauErgebnis, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl,
  type HofKontext, type Kasse, type Ladestation,
} from "../depot/hof";
import type { GrundstueckConfig } from "../config";
import type { Rechteck, Seite } from "../depot/rechteck";
import { platzAn, tiefenOhneWeg, type FlaechenPlatz, type Reihen } from "../depot/stellflaeche";
import { zufahrtRundum } from "../depot/hallenstationen";
import { SEITEN, seitenTiefe, ueberlappt } from "../depot/rechteck";
import { beruehrenSich, bildeVerbuende, type Verbund } from "../depot/verbund";

/**
 * Platz eines Busses im Betriebshof: ein Stellplatz (ein Bus) oder ein Platz in einer Halle. In der Halle ist `id` ein
 * Teil des Hallen-Verbunds; die Plätze zählen über den ganzen Verbund (A3d-18).
 */
export type PlatzRef =
  | {
      art: "stellplatz" | "halle";
      /** Id des Bauteils. */
      id: number;
    }
  | {
      /** Platz auf einer Stellplatzfläche (A3d-11): Teil der Fläche und Nordwestecke des Platzes in Hofmetern. */
      art: "flaeche";
      id: number;
      x: number;
      y: number;
    };

export interface Belegung {
  busId: number;
  platz: PlatzRef;
  mass: BusMass;
}

/**
 * Ladestationen auf Stellplatzflächen sind geschützt wie Busse (A3d-25) und laufen deshalb durch dieselben Funktionen: als
 * Belegung mit negativer Nummer (die Id der Station) und ohne Maße. Bus und Station nehmen einander keinen Platz weg.
 * Sie stehen im Hof; die Funktionen, die ihn ändern, ergänzen sie mit `mitStationen` selbst.
 */
const istStation = (busId: number | undefined): boolean => busId !== undefined && busId < 0;
const stationsBelegung = (hof: Betriebshof): Belegung[] =>
  hof.bauteile.flatMap((b) => (b.stationen ?? []).map((s): Belegung => ({ busId: -s.id, platz: { art: "flaeche", id: b.id, x: s.x, y: s.y }, mass: { laengeM: 0, breiteM: 0 } })));
const mitStationen = (hof: Betriebshof, busse: Belegung[]): Belegung[] => {
  const stationen = stationsBelegung(hof);
  return stationen.length ? [...busse, ...stationen] : busse;
};

/** Kopie des Hofs ohne die Ladestationen auf Flächen: Ginge es damit, lag es an ihnen (Grund "ladestation" statt "belegterPlatz"). */
export function ohneStationen(hof: Betriebshof): Betriebshof {
  return { ...hof, bauteile: hof.bauteile.map((b) => { const neu = { ...b }; delete neu.stationen; return neu; }) };
}

/** Hat jede Station, deren Platz es vorher im Muster gab, ihn danach noch? Erreichbar sein muss er nicht. */
const stationenBleiben = (vorher: PlatzAnalyse, nachher: PlatzAnalyse, belegung: readonly Belegung[]): boolean =>
  belegung.every((b) => !istStation(b.busId) || !platzImMuster(vorher, b.platz) || !!platzImMuster(nachher, b.platz));

export interface FreierPlatz {
  platz: PlatzRef;
  /** Nummer des Platzes auf einer Stellplatzfläche (nur Anzeige, A3d-11). */
  nr?: number;
  /** Fläche des Platzes in m² (Hallenplatz: Platzbreite des Busses mal Hallentiefe). Bestimmt "kleinster passender Platz". */
  flaecheM2: number;
}

const gleich = (a: PlatzRef, b: PlatzRef) => a.art === b.art && a.id === b.id;
/** Gleicher Platz; in der Halle zählt der Verbund (A3d-18), auf der Fläche Verbund und Lage (A3d-11). */
export function gleicherPlatz(a: PlatzRef, b: PlatzRef, an: PlatzAnalyse): boolean {
  if (a.art !== b.art) return false;
  if (a.art === "stellplatz") return a.id === b.id;
  const va = an.verbundVon.get(a.id), vb = an.verbundVon.get(b.id);
  if (!va || va !== vb) return false;
  if (a.art === "flaeche" && b.art === "flaeche") return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
  return true;
}

/** Größte Maße einer Gruppe von Bussen (für die Halle: alle Plätze nebeneinander in der Breite des größten). */
function groesste(busse: BusMass[]): BusMass {
  return { laengeM: Math.max(...busse.map((b) => b.laengeM)), breiteM: Math.max(...busse.map((b) => b.breiteM)) };
}

/** Tiefe der Halle auf der Seite mit Zufahrt, die für diesen Bus reicht (kleinste solche Tiefe). */
function hallenTiefe(halle: { x: number; y: number; b: number; t: number }, a: PlatzAnalyse, id: number, bus: BusMass, cfg: BetriebshofConfig): number {
  const p = platzbedarf(bus, cfg);
  const zug = a.zugang.get(id) ?? [];
  const tiefen = SEITEN.filter((s) => zug.some((k) => k.seite === s) && seitenTiefe(halle, s) >= p.lang - 1e-9).map((s) => seitenTiefe(halle, s));
  return tiefen.length ? Math.min(...tiefen) : Math.max(halle.b, halle.t);
}

/**
 * Freie Plätze, auf die der Bus passt, kleinster zuerst (Annahme A3-20).
 * Stellplatz: erreichbar, frei, Bus passt (passtBus). Halle: erreichbar und nach dem Einstellen reichen die Plätze
 * für alle Busse darin, gerechnet mit den größten Maßen der Busse in der Halle (Annahme A3-21).
 */
export function freiePlaetze(hof: Betriebshof, a: PlatzAnalyse, belegung: Belegung[], bus: BusMass, cfg: BetriebshofConfig, ohneBusId?: number): FreierPlatz[] {
  const andere = belegung.filter((b) => b.busId !== ohneBusId && !istStation(b.busId));
  const out: FreierPlatz[] = [];
  for (const b of hof.bauteile) {
    if (!a.verbunden.has(b.id)) continue;
    if (b.typ === "stellplatz") {
      if (andere.some((x) => gleich(x.platz, { art: "stellplatz", id: b.id }))) continue;
      if (passtBus(bus, b, cfg)) out.push({ platz: { art: "stellplatz", id: b.id }, flaecheM2: b.b * b.t });
    }
  }
  // Hallen je Verbund: alle Busse, deren Teil zum Verbund gehört, teilen sich dessen Plätze (A3-21, A3d-18)
  for (const v of a.verbuende) {
    if (v.typ !== "halle" || !v.teile.some((id) => a.verbunden.has(id))) continue;
    const teile = v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!);
    const drin = andere.filter((x) => x.platz.art === "halle" && v.teile.includes(x.platz.id)).map((x) => x.mass);
    const alle = [...drin, bus];
    if (hallenPlaetzeImVerbund(teile, a.zugang, groesste(alle), cfg) >= alle.length) {
      const tiefe = Math.min(...teile.map((t) => hallenTiefe(t, a, t.id, bus, cfg)));
      out.push({ platz: { art: "halle", id: v.id }, flaecheM2: platzbedarf(bus, cfg).kurz * tiefe });
    }
  }
  // Plätze auf Stellplatzflächen: erreichbar, frei, Bus passt auf das Platzmaß (A3d-11)
  for (const fl of a.flaechen.values()) {
    if (!fl.erreichbar) continue;
    for (const pl of fl.muster.plaetze) {
      if (!platzErreichbar(fl, pl) || !passtBus(bus, pl, cfg)) continue;
      const ref: PlatzRef = { art: "flaeche", id: fl.id, x: pl.x, y: pl.y };
      if (andere.some((x) => gleicherPlatz(x.platz, ref, a))) continue;
      out.push({ platz: ref, flaecheM2: pl.b * pl.t, nr: pl.nr });
    }
  }
  // Kleinster passender Platz nach Fläche, dann Bauteil-Id, dann Nummer (A3-20, A3d-12)
  return out.sort((p, q) => p.flaecheM2 - q.flaecheM2 || p.platz.id - q.platz.id || (p.nr ?? 0) - (q.nr ?? 0));
}

/**
 * Streifen je Bus in den Hallen, für die Zeichnung (A3d-18): je Verbund nach Bus-Id, gerechnet wie die Platzzahl mit den
 * größten Maßen der Busse darin (A3-21). Ein Bus ohne Streifen fehlt; das gibt es nur, wenn die Plätze nicht reichen.
 */
export function hallenplatzJeBus(hof: Betriebshof, a: PlatzAnalyse, belegung: Belegung[], cfg: BetriebshofConfig): Map<number, HallenStreifen> {
  const out = new Map<number, HallenStreifen>();
  for (const v of a.verbuende) {
    if (v.typ !== "halle") continue;
    const drin = belegung.filter((x) => x.platz.art === "halle" && v.teile.includes(x.platz.id)).sort((p, q) => p.busId - q.busId);
    if (!drin.length) continue;
    const teile = v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!);
    const streifen = hallenStreifenImVerbund(teile, a.zugang, groesste(drin.map((x) => x.mass)), cfg);
    drin.slice(0, streifen.length).forEach((x, i) => out.set(x.busId, streifen[i]));
  }
  return out;
}

/** Platz im aktuellen Muster einer Stellplatzfläche, ob erreichbar oder nicht. */
function platzImMuster(a: PlatzAnalyse, p: PlatzRef): FlaechenPlatz | undefined {
  if (p.art !== "flaeche") return undefined;
  const v = a.verbundVon.get(p.id);
  const fl = v ? a.flaechen.get(v.id) : undefined;
  return fl && platzAn(fl.muster, p.x, p.y);
}

/**
 * Zerfallene Fläche (A3d-17): Gibt es den Platz eines Busses auf seiner Fläche nicht mehr, wohl aber an derselben Stelle auf
 * einem anderen Teil, gehört der Bus zu diesem Teil. Er zieht nicht um. Verlangt sind dieselbe Nordwestecke, Größe und
 * Ausrichtung; `vorher` nennt den bisherigen Platz. Ist er nicht mehr bekannt (alter Stand, schon zerfallen), genügt die
 * gleiche Platzgröße beider Teile; `teile` enthält das bisherige, auch wenn der Plan es abreißt. Erreichbar sein muss der Platz nicht, ein belegter wird nicht noch einmal vergeben.
 * Ladestationen brauchen das nicht: Sie stehen immer in dem Teil, in dem ihre Ecke liegt. Liefert die neuen Bezüge je Bus.
 */
export function ordneZu(
  hof: Betriebshof, a: PlatzAnalyse, belegung: readonly Belegung[], cfg: BetriebshofConfig, vorher: (b: Belegung) => Rechteck | undefined = () => undefined,
  teile: readonly Bauteil[] = hof.bauteile,
): Map<number, PlatzRef> {
  const neu = new Map<number, PlatzRef>();
  for (const b of [...belegung].sort((p, q) => p.busId - q.busId)) {
    if (b.platz.art !== "flaeche" || istStation(b.busId) || platzImMuster(a, b.platz)) continue;
    const { x, y, id } = b.platz, teil = flaechenTeilAn(hof, x, y);
    if (!teil) continue;
    const ref: PlatzRef = { art: "flaeche", id: teil.id, x, y }, pl = platzImMuster(a, ref), alt = vorher(b), bisher = teile.find((t) => t.id === id);
    const gleichGross = alt && pl ? Math.abs(alt.b - pl.b) < 1e-6 && Math.abs(alt.t - pl.t) < 1e-6 : bisher?.platzKurzM === teil.platzKurzM && bisher?.platzLangM === teil.platzLangM;
    if (!pl || !gleichGross || !passtBus(b.mass, pl, cfg)) continue;
    if (!belegung.some((o) => o.busId !== b.busId && !istStation(o.busId) && gleicherPlatz(neu.get(o.busId) ?? o.platz, ref, a))) neu.set(b.busId, ref);
  }
  return neu;
}

/** Platz im Muster, auf dem der Bus steht (für `ordneZu`). */
export const platzVon = (a: PlatzAnalyse, p: PlatzRef): Rechteck | undefined => platzImMuster(a, p);

/** Nummer eines Flächenplatzes (Anzeige), oder null, wenn es ihn im aktuellen Muster nicht gibt. */
export const platzNummer = (a: PlatzAnalyse, p: PlatzRef): number | null => platzImMuster(a, p)?.nr ?? null;

/** Leistung der Ladestation an diesem Platz (Anzeige), oder null, wenn er keine hat (A3d-25). */
export function stationAn(a: HofAnalyse, p: PlatzRef): number | null {
  if (p.art === "flaeche") return a.flaechen.get(a.verbundVon.get(p.id)?.id ?? -1)?.stationen.get(platzNummer(a, p) ?? -1)?.ladeleistungKw ?? null;
  const k = p.art === "stellplatz" ? a.kapazitaet.get(p.id) : undefined;
  return k?.art === "stellplatz" ? k.ladeleistungKw ?? null : null;
}

/**
 * Ein Bus, der gerade keinen gültigen Platz hat, ihn aber nach einem Umbau wieder haben kann (A3d-17), zum Beispiel
 * solange nach einem Zukauf kein Tor am Rand liegt. Auf einer Stellplatzfläche gibt es seinen Platz im Muster noch. In der
 * Halle hat er keinen festen Platz, dort zählt, mit welchen Bussen er sie teilt.
 */
interface Wartend extends Belegung {
  /** Busse im selben Hallen-Verbund, ihn eingeschlossen. */
  mit: ReadonlySet<number>;
}

const inHalle = (a: PlatzAnalyse, belegung: readonly Belegung[], p: PlatzRef): number[] =>
  p.art === "halle" ? belegung.filter((x) => gleicherPlatz(x.platz, p, a)).map((x) => x.busId) : [];

/** Teilt die Busse: mit gültigem Platz, wartend, verloren (weder noch, sie schützen nichts). Einzelne Stellplätze ändern sich nie. */
function teileBusse(hof: Betriebshof, a: PlatzAnalyse, belegung: Belegung[], cfg: BetriebshofConfig): { gueltige: Belegung[]; wartende: Wartend[]; verlorene: Belegung[] } {
  const gueltige: Belegung[] = [], wartende: Wartend[] = [], verlorene: Belegung[] = [];
  for (const b of belegung) {
    if (platzFrei(hof, a, belegung, b.mass, b.platz, cfg, b.busId)) gueltige.push(b);
    else if (nochDa(a, b, cfg) || (b.platz.art === "halle" && a.verbundVon.get(b.platz.id)?.typ === "halle")) wartende.push({ ...b, mit: new Set(inHalle(a, belegung, b.platz)) });
    else verlorene.push(b);
  }
  return { gueltige, wartende, verlorene };
}

/** Gibt es den Platz des Busses im Muster, und passt er darauf? */
function nochDa(a: PlatzAnalyse, b: Belegung, cfg: BetriebshofConfig): boolean {
  const pl = platzImMuster(a, b.platz);
  return !!pl && passtBus(b.mass, pl, cfg);
}

/** Kann der wartende Bus seinen Platz behalten? In der Halle darf kein weiterer Bus dazukommen, außer es reicht für alle. */
function wartetWeiter(hof: Betriebshof, a: PlatzAnalyse, b: Wartend, alle: Belegung[], cfg: BetriebshofConfig): boolean {
  if (b.platz.art === "flaeche") return nochDa(a, b, cfg);
  return inHalle(a, alle, b.platz).every((id) => b.mit.has(id)) || platzFrei(hof, a, alle, b.mass, b.platz, cfg, b.busId);
}

/**
 * Würde ein angebautes Teil belegte Plätze verschieben (A3d-17)? Dann bleibt es eigenständig. Prüft mit dem Hof samt
 * neuem Teil, ob jeder Bus seinen Platz behält. Das gilt für jede Änderung der Verbünde, auch wenn das neue Teil eine
 * verschmolzene Fläche zerlegt (Regression Prüfung 3d, B2).
 */
export function anbauVerschiebtBelegte(hof: Betriebshof, neuId: number, busse: Belegung[], ctx: HofKontext): boolean {
  const belegung = mitStationen(hof, busse);
  if (!belegung.length) return false;
  const neu = hof.bauteile.find((b) => b.id === neuId);
  if (!neu || !ctx.cfg.verbundTypen.includes(neu.typ)) return false;
  return !alleBusseHabenPlatz(hof, analysierePlaetze(hof, ctx), belegung, ctx.cfg);
}

/** Markiert Teile als eigenständig: Sie verschmelzen nicht mehr mit ihren Nachbarn (A3d-17). */
export function trenneTeile(hof: Betriebshof, ids: readonly number[]): void {
  for (const b of hof.bauteile) if (ids.includes(b.id)) b.eigenstaendig = true;
}

/** Merkmale, die belegte Plätze an ihrer Stelle halten (A3d-17). Bau, Abriss und Laden wenden sie mit `wendeSchutzAn` an. */
export interface Schutz {
  /** Teile, die eigenständig werden. */
  getrennt: number[];
  /** Teile, deren Verbund die Richtung seiner Reihen behält; fehlt, wenn es keine gibt. */
  fest?: Map<number, Reihen>;
}

/** Schutz, bei dem eine Fläche zerfallen darf: `zugeordnet` nennt je Bus den neuen Bezug auf seinen unveränderten Platz (A3d-17). */
export interface SchutzMitZerfall extends Schutz {
  zugeordnet?: ReadonlyMap<number, PlatzRef>;
}

export function wendeSchutzAn(hof: Betriebshof, schutz: Schutz): void {
  trenneTeile(hof, schutz.getrennt);
  for (const b of hof.bauteile) if (schutz.fest?.has(b.id)) b.reihenFest = schutz.fest.get(b.id);
}

/** Kopie des Hofs mit den Merkmalen. */
function mitSchutz(hof: Betriebshof, schutz: Schutz): Betriebshof {
  const probe = { ...hof, bauteile: hof.bauteile.map((b) => ({ ...b })) };
  wendeSchutzAn(probe, schutz);
  return probe;
}

/** Merkmale mehrerer Verbünde zusammen. */
function vereint(teile: readonly Schutz[]): Schutz {
  const fest = new Map(teile.flatMap((s) => [...(s.fest ?? [])]));
  return { getrennt: teile.flatMap((s) => s.getrennt), ...(fest.size ? { fest } : {}) };
}

/** Ein Merkmal, das für sich gelöst werden kann (`loeseMerkmale`). */
interface Merkmal {
  feld: "eigenstaendig" | "reihenFest";
  ids: readonly number[];
}

/** Das Teil ohne das Merkmal; Teile, die es nicht betrifft, bleiben dasselbe Objekt. */
function ohneMerkmal(b: Bauteil, m: Merkmal): Bauteil {
  if (!m.ids.includes(b.id) || !(m.feld in b)) return b;
  const neu = { ...b };
  delete neu[m.feld];
  return neu;
}

/** Auswahlen aus den Kandidaten, die wenigsten zuerst: eins, zwei, alle bis auf eins, alle. */
function* auswahlen<T>(ids: readonly T[]): Generator<T[]> {
  const n = ids.length;
  for (const a of ids) yield [a];
  if (n > 2) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) yield [ids[i], ids[j]];
  if (n > 3) for (let i = n - 1; i >= 0; i--) yield ids.filter((_, j) => j !== i);
  if (n > 1) yield [...ids];
}

/** Erreichbare Plätze auf allen Stellplatzflächen, wenn die Merkmale gelten. */
const erreichbarMit = (hof: Betriebshof, s: Schutz, ctx: HofKontext, speicher?: AnalyseSpeicher): number =>
  [...analysierePlaetze(mitSchutz(hof, s), ctx, speicher).flaechen.values()].reduce((n, fl) => n + fl.erreichbar, 0);

/**
 * Merkmale, mit denen alle Busse ihren Platz behalten (A3d-17). `hof` ist der Hof nach der Änderung, er wird nicht
 * verändert. Leere Liste ohne `fest`: kein Schutz nötig; null: nichts hilft.
 * Je Verbund, auf dem ein Bus seinen Platz verlöre, gibt es zwei Wege: Die Reihen einer Stellplatzfläche bleiben in der
 * anderen Richtung (sie bleibt verschmolzen), oder Teile werden eigenständig, so wenige wie möglich. Es gilt der Weg mit
 * mehr erreichbaren Flächenplätzen, bei Gleichstand bleibt die Fläche verschmolzen. Hilft das nicht allen, werden Teile
 * über alle diese Verbünde hinweg getrennt. Eigenständig wird zuerst ein neues Teil (`neuId`), danach die jüngsten.
 * Bestehende Teile dürfen dadurch nicht einzeln unter dem Mindestmaß stehen (A3d-19).
 * Für die Busse aus `wartende` muss es den Platz danach nur noch geben, erreichbar sein muss er nicht. Große Höfe haben
 * sehr viele Proben; `speicher` behält ihre Zwischenergebnisse, auch über mehrere Aufrufe für denselben Hof.
 */
export function schuetzeBelegte(
  hof: Betriebshof, belegung: Belegung[], ctx: HofKontext, neuId?: number, ok?: (probe: Betriebshof) => boolean, wartende: readonly Wartend[] = [], speicher: AnalyseSpeicher = new Map(),
): Schutz | null {
  const alle = [...belegung, ...wartende];
  const bleiben = (probe: Betriebshof, gueltige: Belegung[], warten: readonly Wartend[]): boolean => {
    const n = analysierePlaetze(probe, ctx, speicher);
    return alleBusseHabenPlatz(probe, n, gueltige, ctx.cfg) && warten.every((b) => wartetWeiter(probe, n, b, alle, ctx.cfg));
  };
  ok ??= (probe) => bleiben(probe, belegung, wartende);
  if (!alle.length || ok(hof)) return { getrennt: [] };
  const gesamt = ok;
  const a = analysierePlaetze(hof, ctx, speicher);
  const betroffen = new Set<Verbund>();
  for (const b of belegung) {
    const v = a.verbundVon.get(b.platz.id);
    if (v && v.teile.length > 1 && !platzFrei(hof, a, belegung, b.mass, b.platz, ctx.cfg, b.busId)) betroffen.add(v);
  }
  for (const b of wartende) {
    const v = a.verbundVon.get(b.platz.id);
    if (v && v.teile.length > 1 && !wartetWeiter(hof, a, b, alle, ctx.cfg)) betroffen.add(v);
  }
  const neu = hof.bauteile.find((b) => b.id === neuId);
  // Bestehende Teile unter dem Mindestmaß müssen verschmolzen bleiben; das neue Teil prüft `baueMitBelegung` selbst
  const klein = hof.bauteile.filter((b) => b.id !== neuId && (a.verbundVon.get(b.id)?.teile.length ?? 0) > 1 && unterMindestmass(b.typ, b, ctx));
  const trennung = (teile: readonly number[], hilft: (probe: Betriebshof) => boolean): Schutz | null => {
    const kandidaten = teile.filter((id) => id !== neuId).sort((p, q) => q - p);
    if (neu && ctx.cfg.verbundTypen.includes(neu.typ)) kandidaten.unshift(neu.id);
    for (const getrennt of auswahlen(kandidaten)) {
      const probe = mitSchutz(hof, { getrennt });
      if (klein.length) {
        const nachher = analysierePlaetze(probe, ctx, speicher).verbundVon;
        if (klein.some((b) => nachher.get(b.id)!.teile.length < 2)) continue;
      }
      if (hilft(probe)) return { getrennt };
    }
    return null;
  };
  const erreichbar = (s: Schutz) => erreichbarMit(hof, s, ctx, speicher);
  const jeVerbund = [...betroffen].map((v): Schutz | null => {
    // Bei mehreren Verbünden zählen hier nur die Busse auf diesem, alle zusammen prüft `ok` am Ende
    const drauf = belegung.filter((b) => v.teile.includes(b.platz.id)), wartendDrauf = wartende.filter((b) => v.teile.includes(b.platz.id));
    const hilft = betroffen.size === 1 ? gesamt : (probe: Betriebshof) => bleiben(probe, drauf, wartendDrauf);
    const reihen = a.flaechen.get(v.id)?.reihen;
    const halten: Schutz | null = reihen ? { getrennt: [], fest: new Map(v.teile.map((id) => [id, reihen === "x" ? "y" : "x"])) } : null;
    const trennen = trennung(v.teile, hilft);
    // Festhalten zählt nur, wenn die Fläche dabei verschmolzen bleibt; sonst zerfiele sie, ohne dass ein Teil es sagt
    const probe = halten && mitSchutz(hof, halten);
    if (!probe || analysierePlaetze(probe, ctx, speicher).verbundVon.get(v.id)!.teile.length < v.teile.length || !hilft(probe)) return trennen;
    return trennen && erreichbar(trennen) > erreichbar(halten) ? trennen : halten;
  });
  if (betroffen.size === 1) return jeVerbund[0];
  if (jeVerbund.length && jeVerbund.every((s) => s !== null)) {
    const zusammen = vereint(jeVerbund);
    if (gesamt(mitSchutz(hof, zusammen))) return zusammen;
  }
  return trennung([...betroffen].flatMap((v) => v.teile), gesamt);
}

/**
 * Schutz für alle Busse mit gültigem Platz und für so viele wartende wie möglich (A3d-17). Ein wartender Bus, dem kein
 * Merkmal hilft, sperrt nichts: Sonst ließe sich nach einem Zukauf womöglich kein neues Tor bauen. null: Ein Bus mit
 * gültigem Platz verlöre ihn.
 */
function schuetzeMoeglichst(hof: Betriebshof, gueltige: Belegung[], wartende: readonly Wartend[], ctx: HofKontext, neuId?: number): Schutz | null {
  const speicher: AnalyseSpeicher = new Map();
  const alle = schuetzeBelegte(hof, gueltige, ctx, neuId, undefined, wartende, speicher);
  if (alle || !wartende.length) return alle;
  let schutz = schuetzeBelegte(hof, gueltige, ctx, neuId, undefined, [], speicher);
  const dabei: Wartend[] = [];
  // Ladestationen zuletzt und zusammen: Geht auch nur eine nicht, lehnt der Aufrufer die Änderung ab (A3d-25)
  const stationen = wartende.filter((b) => istStation(b.busId));
  for (const dazu of schutz ? [...wartende.filter((b) => !istStation(b.busId)).map((b) => [b]), ...(stationen.length ? [stationen] : [])] : []) {
    const s = schuetzeBelegte(hof, gueltige, ctx, neuId, undefined, [...dabei, ...dazu], speicher);
    if (s) (dabei.push(...dazu), (schutz = s));
  }
  return schutz;
}

/**
 * Wählt zwischen dem Schutz, bei dem jeder Bus zu seiner Fläche gehört, und dem Zerfall (A3d-17, Kokos Beschluss vom
 * 29.12.2026): Die Fläche darf in Teile zerfallen, wenn jeder Bus und jede Ladestation danach an derselben Stelle einen
 * Platz gleicher Größe und Ausrichtung hat, mit Zufahrt, wenn er vorher eine hatte. Der Bezug eines Busses wechselt dann auf das Teil unter seinem Platz.
 * `plane` rechnet den Schutz für die genannten Bezüge. Der Zerfall gilt nur, wenn es
 * sonst keinen Schutz gibt oder er mehr erreichbare Plätze ergibt. `hof` ist der Hof nach der Änderung, ohne Merkmale.
 */
function mitZerfall<T extends Schutz>(
  hof: Betriebshof, vorher: PlatzAnalyse, belegung: readonly (Belegung | Wartend)[], ctx: HofKontext, plane: (neu: <B extends Belegung>(b: B) => B) => T | null,
): (T & SchutzMitZerfall) | null {
  const schutz = plane((b) => b);
  if (schutz && !schutz.getrennt.length && !schutz.fest) return schutz;
  const zugeordnet = ordneZu(hof, analysierePlaetze(hof, ctx), belegung, ctx.cfg, (b) => platzImMuster(vorher, b.platz));
  if (!zugeordnet.size) return schutz;
  const neu = <B extends Belegung>(b: B): B => (zugeordnet.has(b.busId) ? { ...b, platz: zugeordnet.get(b.busId)! } : b);
  const zerfall = plane(neu);
  if (!zerfall || (schutz && erreichbarMit(hof, zerfall, ctx) <= erreichbarMit(hof, schutz, ctx))) return schutz;
  const probe = mitSchutz(hof, zerfall), danach = analysierePlaetze(probe, ctx), alle = belegung.map(neu);
  const bleibt = (b: Belegung | Wartend) => {
    if ("mit" in b && b.platz.art === "halle") return wartetWeiter(probe, danach, b, alle, ctx.cfg);
    const { platz } = neu(b), alt = platzImMuster(vorher, b.platz), pl = platzImMuster(danach, platz);
    const da = (a: PlatzAnalyse, p: PlatzRef, x: FlaechenPlatz) => platzErreichbar(a.flaechen.get(a.verbundVon.get(p.id)!.id)!, x);
    return !alt || (!!pl && Math.abs(alt.b - pl.b) < 1e-6 && Math.abs(alt.t - pl.t) < 1e-6 && (da(danach, platz, pl) || !da(vorher, b.platz, alt)));
  };
  return belegung.every(bleibt) ? { ...zerfall, zugeordnet } : schutz;
}

/**
 * Schutz nach dem Laden eines Spielstands (A3d-17): Rechnet das Spiel Anschluss oder Verschmelzen heute anders als beim
 * Speichern, behalten die Busse ihren Platz, indem Reihen festgehalten oder Teile eigenständig werden. Wird ein Platz so
 * nicht erreichbar, soll es ihn wenigstens noch geben (gespeichert nach einem Zukauf, vor dem neuen Tor). Busse, denen
 * nichts hilft, bleiben außer Betracht und verhindern den Schutz der übrigen nicht. Liefert die neu getrennten Teile.
 * Für eine Ladestation genügt es, dass es ihren Platz noch gibt (A3d-25). Lässt sich keiner halten, bleibt sie gespeichert,
 * zählt aber nicht.
 * Zuerst wechseln Busse, deren Fläche schon zerfallen war, zu dem Teil unter ihrem Platz (`ordneZu`). Das ändert `platz` der
 * Belegung an Ort und Stelle, im gebauten Hof ist es der Platz des Busses selbst.
 */
export function schuetzeNachLaden(hof: Betriebshof, belegung: Belegung[], ctx: HofKontext): number[] {
  const stationen = stationsBelegung(hof).map((b): Wartend => ({ ...b, mit: new Set() }));
  if (!belegung.length && !stationen.length) return [];
  const speicher: AnalyseSpeicher = new Map();
  const zuordnung = ordneZu(hof, analysierePlaetze(hof, ctx, speicher), belegung, ctx.cfg);
  for (const b of belegung) Object.assign(b.platz, zuordnung.get(b.busId));
  let schutz = schuetzeBelegte(hof, belegung, ctx, undefined, undefined, stationen, speicher);
  if (!schutz) {
    // Nicht alle sind zu schützen: Busse mit gültigem Platz zuerst, dann jeden weiteren, der sich dazu schützen lässt
    const a = analysierePlaetze(hof, ctx, speicher);
    const { gueltige, wartende, verlorene } = teileBusse(hof, a, belegung, ctx.cfg);
    // Merkmale trennen Verbünde nur: Berührt kein erreichbarer Fahrweg einen Teil, macht keins den Platz erreichbar
    const ohneZufahrt = (b: Belegung) => a.verbundVon.get(b.platz.id)?.teile.every((id) => !a.zugang.get(id)?.length) ?? true;
    const ohnePlatz = stationen.filter((b) => !platzImMuster(a, b.platz));
    let warten = [...wartende, ...stationen.filter((b) => !ohnePlatz.includes(b))];
    schutz = { getrennt: [] };
    for (const b of [...wartende, ...verlorene]) {
      const uebrige = warten.filter((x) => x.busId !== b.busId);
      const s = ohneZufahrt(b) ? null : schuetzeBelegte(hof, [...gueltige, b], ctx, undefined, undefined, uebrige, speicher);
      if (s) (gueltige.push(b), (warten = uebrige), (schutz = s));
      else if (uebrige.length === warten.length && b.platz.art === "flaeche") {
        const neu = [...warten, { ...b, mit: new Set<number>() }];
        const da = schuetzeBelegte(hof, gueltige, ctx, undefined, undefined, neu, speicher);
        if (da) (warten = neu), (schutz = da);
      }
    }
    // Stationen, die ihren Platz erst durch den Schutz wiederbekommen: am besten alle, sonst jede, die sich halten lässt
    const versuche = (dazu: Wartend[]) => {
      const s = schuetzeBelegte(hof, gueltige, ctx, undefined, undefined, [...warten, ...dazu], speicher);
      if (s) (warten = [...warten, ...dazu]), (schutz = s);
      return !!s;
    };
    if (ohnePlatz.length && !versuche(ohnePlatz) && ohnePlatz.length > 1) for (const b of ohnePlatz) versuche([b]);
  }
  wendeSchutzAn(hof, schutz);
  return schutz.getrennt;
}

/** Sichtbare Folgen gelöster Merkmale, als Bauteil-Ids für die Meldung im Editor. */
export interface Geloest {
  /** Je neu verschmolzenem Verbund ein Teil, möglichst eins, das vorher eigenständig war. */
  verschmolzen: number[];
  /** Verbünde, deren Reihen jetzt in der anderen Richtung laufen. */
  gedreht: number[];
}

/**
 * Löst Merkmale (`eigenstaendig`, `reihenFest`), sobald ohne sie kein belegter Platz mehr verschoben würde (A3d-17). Der
 * Editor ruft das beim Öffnen und nach jeder Änderung auf. Alle Busse, die jetzt einen gültigen Platz haben, behalten ihn.
 * Wartet auf den Teilen einer Gruppe ein Bus darauf, dass sein Platz wieder erreichbar wird, bleiben ihre Merkmale, bis es
 * so weit ist oder das Lösen selbst dazu führt: Vorher ist offen, wie die Flächen mit dem neuen Anschluss verschmelzen.
 * Kein bestehender Verbund zerfällt (damit bleibt auch das Mindestmaß A3d-19 gewahrt), keine Kapazität sinkt, und es
 * kommt kein Fehler hinzu; sonst bleibt das Merkmal.
 * Feste Reihenfolge: je Gruppe sich berührender Teile erst einzelne Merkmale, das jüngste Teil zuerst, dann Paare, dann
 * alle zusammen, weil manche nur gemeinsam wegfallen können (vier Flächen im Quadrat). Festgehaltene Reihen eines
 * Verbunds zählen als ein Merkmal. Merkmale an Teilen aus `behalten` (im selben Schritt gesetzt) bleiben.
 */
export function loeseMerkmale(hof: Betriebshof, busse: Belegung[], ctx: HofKontext, behalten: ReadonlySet<number> = new Set()): Geloest {
  const traegt = (b: Bauteil) => b.eigenstaendig || b.reihenFest;
  if (!hof.bauteile.some(traegt)) return { verschmolzen: [], gedreht: [] };
  const belegung = mitStationen(hof, busse), speicher: AnalyseSpeicher = new Map();
  const vorher = analysiereHof(hof, ctx, speicher);
  const { gueltige, wartende } = teileBusse(hof, vorher, belegung, ctx.cfg);
  let stand = hof, a = vorher;
  const versuche = (ohne: Merkmal[], sollen: Belegung[]): boolean => {
    const probe = { ...stand, bauteile: stand.bauteile.map((b) => ohne.reduce(ohneMerkmal, b)) };
    // Die ganze Analyse nur, wenn Verbünde und Busse schon stimmen
    const p = analysierePlaetze(probe, ctx, speicher);
    if (!a.verbuende.every((v) => v.teile.every((id) => p.verbundVon.get(id) === p.verbundVon.get(v.id))) || !sollen.every((b) => platzFrei(probe, p, belegung, b.mass, b.platz, ctx.cfg, b.busId))) return false;
    const n = analysiereHof(probe, ctx, speicher);
    const ok =
      (Object.keys(a.summe) as (keyof HofSumme)[]).every((k) => n.summe[k] >= a.summe[k] - 1e-9) &&
      n.fehler.length <= a.fehler.length;
    if (ok) (stand = probe), (a = n);
    return ok;
  };
  // Gruppen nur nach Berührung, ohne Rücksicht auf Merkmale und Einstellungen: Nur darin beeinflussen sie sich
  for (const { teile } of bildeVerbuende(hof.bauteile, ctx.cfg).verbuende) {
    const merkmale = (): Merkmal[] => {
      const traeger = stand.bauteile.filter((b) => teile.includes(b.id) && traegt(b)).sort((p, q) => q.id - p.id);
      const verbuende = [...new Set(traeger.filter((b) => b.reihenFest).map((b) => a.verbundVon.get(b.id)!))];
      return [
        ...traeger.filter((b) => b.eigenstaendig).map((b): Merkmal => ({ feld: "eigenstaendig", ids: [b.id] })),
        ...verbuende.map((v): Merkmal => ({ feld: "reihenFest", ids: v.teile })),
      ].filter((m) => !m.ids.some((id) => behalten.has(id)));
    };
    const sollen = [...gueltige, ...wartende.filter((b) => teile.includes(b.platz.id))];
    // Nach jedem Erfolg von vorn: Ein gelöstes Merkmal kann das nächste möglich machen
    for (let weiter = true; weiter; ) {
      weiter = false;
      for (const ohne of auswahlen(merkmale())) if ((weiter = versuche(ohne, sollen))) break;
    }
  }
  const warEigenstaendig = new Set(hof.bauteile.filter((b) => b.eigenstaendig).map((b) => b.id));
  hof.bauteile = stand.bauteile;
  const gleicheTeile = (v: Verbund) => vorher.verbundVon.get(v.id)!.teile.join() === v.teile.join();
  return {
    verschmolzen: a.verbuende.filter((v) => !gleicheTeile(v)).map((v) => v.teile.filter((id) => warEigenstaendig.has(id)).pop() ?? v.teile[v.teile.length - 1]),
    gedreht: a.verbuende.filter((v) => gleicheTeile(v) && vorher.flaechen.get(v.id)?.reihen !== a.flaechen.get(v.id)?.reihen).map((v) => v.id),
  };
}

/**
 * Steht nach einem Bau ein Teil unter dem Mindestmaß allein (oder ein zu kleiner Rest), das vorher in einem ausreichend
 * großen Verbund war (A3d-19)? Stand es schon vorher zu klein allein, zählt es nicht.
 */
function lasstZuKleinesTeil(vorher: Betriebshof, nachher: Betriebshof, ctx: HofKontext): boolean {
  if (!vorher.bauteile.some((b) => unterMindestmass(b.typ, b, ctx))) return false;
  const a = analysierePlaetze(vorher, ctx), n = analysierePlaetze(nachher, ctx);
  const passt = (h: Betriebshof, v: Verbund) => mindestmassImVerbund(v.typ, v.teile.map((id) => h.bauteile.find((b) => b.id === id)!), ctx);
  return vorher.bauteile.some((b) => {
    const alt = a.verbundVon.get(b.id), neu = n.verbundVon.get(b.id);
    return !!alt && !!neu && alt.teile.length > 1 && !passt(nachher, neu) && passt(vorher, alt);
  });
}

/**
 * Bauen im Editor mit Schutz der belegten Plätze (A3d-17), für jeden Bauteiltyp: Auch ein Fahrweg kann Flächen
 * verschmelzen lassen oder ihre Reihen drehen. Verlöre ein Bus seinen Platz, schützt `schuetzeBelegte`; hilft das nicht,
 * wird nicht gebaut. Ist ein Platz schon vorher nicht erreichbar (nach einem Zukauf, vor dem neuen Tor), soll es ihn danach
 * noch geben, das sperrt den Bau aber nicht. Busse ohne Platz im Muster zählen nicht. Ein Teil unter dem Mindestmaß
 * wird nur gebaut, wenn es tatsächlich mit einem Nachbarn verschmilzt (A3d-19; Regression Prüfung 3d, B4); hindert es nur
 * die Gassenbreite des Nachbarn, ist das der Grund (A3d-27). Auch ein bestehendes Teil darf durch den Bau nicht zu klein
 * allein übrig bleiben ("restZuKlein"). Geprüft wird an einer Kopie des Hofs; erst dann wird gebaut und abgebucht. `getrennt` und `fest` nennen die neuen Merkmale.
 * Verlöre eine Ladestation ihren Platz, wird nicht gebaut, auch wenn er schon vorher nicht erreichbar war (A3d-25).
 * Darf eine Fläche dabei zerfallen (`mitZerfall`), nennt `zugeordnet` die neuen Bezüge der Busse; der Aufrufer setzt sie.
 */
export function baueMitBelegung(
  hof: Betriebshof, kasse: Kasse, typ: BauteilTyp, r: Rechteck, busse: Belegung[], ctx: HofKontext, flaeche?: FlaechenWahl,
): BauErgebnis & { eigenstaendig?: boolean } & Partial<SchutzMitZerfall> {
  const belegung = mitStationen(hof, busse), stationen = belegung.length > busse.length;
  const probe = structuredClone(hof);
  const p = bauen(probe, { kontostandEur: kasse.kontostandEur }, typ, r, ctx, flaeche);
  if (!p.ok) return p;
  const vorher = belegung.length ? analysierePlaetze(hof, ctx) : null;
  const { gueltige, wartende } = vorher ? teileBusse(hof, vorher, belegung, ctx.cfg) : { gueltige: [], wartende: [] };
  const plane = (neu: <B extends Belegung>(b: B) => B) => schuetzeMoeglichst(probe, gueltige.map((b) => neu(b)), wartende.map((b) => neu(b)), ctx, p.bauteil.id);
  const schutz = vorher ? mitZerfall(probe, vorher, [...gueltige, ...wartende], ctx, plane) : { getrennt: [] };
  if (schutz) wendeSchutzAn(probe, schutz);
  if (!schutz || (stationen && !stationenBleiben(vorher!, analysierePlaetze(probe, ctx), belegung))) {
    const ohne = stationen ? baueMitBelegung(ohneStationen(hof), { ...kasse }, typ, r, busse, ctx, flaeche) : null;
    return { ok: false, fehler: ohne?.ok ? "ladestation" : ohne?.fehler ?? "belegterPlatz" };
  }
  if (unterMindestmass(typ, r, ctx) && (analysierePlaetze(probe, ctx).verbundVon.get(p.bauteil.id)?.teile.length ?? 0) < 2) {
    const amNachbarn = hof.bauteile.some((b) => beruehrenSich(b, p.bauteil, ctx.cfg) && nurAndereGasse(b, p.bauteil, ctx.cfg));
    return { ok: false, fehler: amNachbarn ? "zuKleinGasse" : "zuKlein" };
  }
  if (lasstZuKleinesTeil(hof, probe, ctx)) return { ok: false, fehler: "restZuKlein" };
  const e = bauen(hof, kasse, typ, r, ctx, flaeche);
  if (!e.ok) return e;
  wendeSchutzAn(hof, schutz);
  return { ...e, eigenstaendig: schutz.getrennt.includes(e.bauteil.id), ...schutz };
}

/**
 * Erreichbare Abstellplätze vor einem Schritt, und wie viele davon danach noch erreichbar sind (A3d-17); null, wenn keiner
 * verloren geht. Gezählt wird der ganze Hof, auch was hinter einer Fläche liegt (A3d-29). Neue Plätze zählen nicht mit,
 * sonst verdeckten sie einen Verlust an anderer Stelle: Jeder Verbund zählt höchstens so viel wie seine Teile vorher.
 * Verbünde mit einem Teil aus `ohne` bleiben außer Betracht.
 */
export function platzVerlust(hof: Betriebshof, a: HofAnalyse, n: HofAnalyse, ohne: readonly number[] = []): { vorher: number; nachher: number } | null {
  const plaetze = (an: HofAnalyse, v: Verbund): number => {
    const k = an.verbundKapazitaet.get(v.id)!;
    if (!v.teile.some((id) => an.verbunden.has(id))) return 0;
    return k.art === "stellflaeche" ? an.flaechen.get(v.id)!.erreichbar : k.art === "halle" ? k.plaetze : k.art === "stellplatz" ? 1 : 0;
  };
  /** Was diese Teile vorher hatten. Von einer zerfallenen Fläche zählen die Plätze mit der Mitte auf einem der Teile. */
  const hatten = (teile: ReadonlySet<number>): number => {
    let summe = 0;
    for (const v of a.verbuende) {
      const drin = v.teile.filter((id) => teile.has(id));
      if (!drin.length) continue;
      const fl = a.flaechen.get(v.id);
      if (drin.length === v.teile.length) summe += plaetze(a, v);
      else if (fl) summe += fl.muster.plaetze.filter((pl) => platzErreichbar(fl, pl) && teile.has(flaechenTeilAn(hof, pl.x + pl.b / 2, pl.y + pl.t / 2)?.id ?? -1)).length;
      else
        for (const id of drin) {
          const k = a.kapazitaet.get(id)!;
          if (k.art === "halle" && a.verbunden.has(id)) summe += k.plaetze;
        }
    }
    return summe;
  };
  const vorher = a.summe.abstellplaetze, verloren = n.verbuende.reduce((summe, v) => summe + (v.teile.some((id) => ohne.includes(id)) ? 0 : Math.max(0, hatten(new Set(v.teile)) - plaetze(n, v))), 0), nachher = vorher - verloren;
  return nachher < vorher ? { vorher, nachher } : null;
}

/**
 * Zukauf mit Schutz der belegten Plätze (A3d-17). Liegt danach ein Tor nicht mehr am Rand, ist kein Platz erreichbar, und
 * Flächen könnten allein dadurch anders verschmelzen oder ihre Reihen drehen. Wegen eines Busses wird der Zukauf nie
 * gesperrt; verlöre eine Ladestation ihren Platz, findet er nicht statt (A3d-25).
 */
export function zukaufenMitBelegung(
  hof: Betriebshof, kasse: Kasse, s: Seite, m: number, g: GrundstueckConfig, busse: Belegung[], ctx: HofKontext,
): ReturnType<typeof zukaufen> & Partial<SchutzMitZerfall> {
  const belegung = mitStationen(hof, busse), { flaeche, kaufpreisEur } = hof.grundstueck, konto = kasse.kontostandEur;
  const vorher = belegung.length ? analysierePlaetze(hof, ctx) : null;
  const e = zukaufen(hof, kasse, s, m, g);
  if (!e.ok || !vorher) return e;
  const { gueltige, wartende } = teileBusse(hof, vorher, belegung, ctx.cfg);
  // Was jetzt noch gültig ist, bleibt gültig; wer seinen Anschluss verliert, wartet
  const nachher = analysierePlaetze(hof, ctx);
  const bleibt = (b: Belegung) => platzFrei(hof, nachher, belegung, b.mass, b.platz, ctx.cfg, b.busId);
  const warten = gueltige.filter((b) => !bleibt(b)).map((b): Wartend => ({ ...b, mit: new Set(inHalle(vorher, belegung, b.platz)) }));
  const bleibende = gueltige.filter(bleibt), wartet = [...wartende, ...warten];
  const plane = (neu: <B extends Belegung>(b: B) => B) => schuetzeMoeglichst(hof, bleibende.map((b) => neu(b)), wartet.map((b) => neu(b)), ctx);
  const schutz = mitZerfall(hof, vorher, [...bleibende, ...wartet], ctx, plane) ?? { getrennt: [] };
  if (belegung.length > busse.length && !stationenBleiben(vorher, analysierePlaetze(mitSchutz(hof, schutz), ctx), belegung)) {
    Object.assign(hof.grundstueck, { flaeche, kaufpreisEur });
    kasse.kontostandEur = konto;
    return { ok: false, fehler: "ladestation" };
  }
  wendeSchutzAn(hof, schutz);
  return { ...e, ...schutz };
}

/**
 * Teil einer Stellplatzfläche mit neuen Einstellungen. Festgehaltene Reihen gelten nur für die bisherigen, sonst bliebe
 * eine andere Aufstellung ohne Wirkung; dieselbe Wahl ändert nichts. Die Gasse bekommt die Breite neuer Flächen, wenn die Wahl
 * keine nennt (A3d-27); ändert sich nur sie, bleiben festgehaltene Reihen, sonst verlören Busse ohne Not ihren Platz.
 * Eine Fläche ohne Weg bleibt ohne Weg und eine mit Weg mit; eine andere Aufstellung dreht die Reihen ohne Weg (A3d-28).
 */
function mitWahl(b: Bauteil, wahl: FlaechenWahl, cfg: BetriebshofConfig): Bauteil {
  const { reihenFest, ...rest } = b, { gasseM = cfg.stellflaeche.gassenbreiteM, ohneWeg: _, ...neu } = wahl;
  if (b.ohneWeg) return { ...rest, ...neu, ohneWeg: b.aufstellung === neu.aufstellung ? b.ohneWeg : b.ohneWeg === "x" ? "y" : "x" };
  const gleicheWahl = b.platzKurzM === wahl.platzKurzM && b.platzLangM === wahl.platzLangM && b.aufstellung === wahl.aufstellung;
  return { ...rest, ...neu, gasseM, ...(gleicheWahl && reihenFest ? { reihenFest } : {}) };
}

/**
 * Platzgröße oder Aufstellung einer Stellplatzfläche ändern (für alle Teile ihres Verbunds). Gesperrt, wenn danach ein
 * Bus keinen gültigen Platz hätte (A3d-13). Eine Ladestation muss ihren Platz behalten, und zwar erreichbar, wenn er es
 * vorher war (A3d-25). Eine Fläche ohne Weg muss auch danach eine passende Tiefe haben (A3d-28). Liefert true, wenn geändert.
 */
export function aendereFlaeche(hof: Betriebshof, bauteilId: number, wahl: FlaechenWahl, belegung: Belegung[], ctx: HofKontext): boolean {
  const a = analysierePlaetze(hof, ctx);
  const v = a.verbundVon.get(bauteilId);
  if (!v || v.typ !== "stellflaeche") return false;
  const probe: Betriebshof = { ...hof, bauteile: hof.bauteile.map((b) => (v.teile.includes(b.id) ? mitWahl(b, wahl, ctx.cfg) : b)) };
  if (!probe.bauteile.every((b) => !v.teile.includes(b.id) || tiefePasst(b))) return false;
  const stationen = stationsBelegung(hof);
  if (belegung.length || stationen.length) {
    const n = analysierePlaetze(probe, ctx), erreichbare = stationen.filter((b) => platzFrei(hof, a, [], b.mass, b.platz, ctx.cfg, b.busId));
    if (!alleBusseHabenPlatz(probe, n, [...belegung, ...erreichbare], ctx.cfg) || !stationenBleiben(a, n, stationen)) return false;
  }
  for (const b of hof.bauteile) {
    if (!v.teile.includes(b.id)) continue;
    const neu = mitWahl(b, wahl, ctx.cfg);
    if (!neu.reihenFest) delete b.reihenFest;
    Object.assign(b, neu);
  }
  return true;
}

/** Plätze auf Stellplatzflächen: alle im Muster und davon die erreichbaren. */
export interface PlatzZahl {
  alle: number;
  erreichbar: number;
}

/**
 * Folgen einer Änderung von Platzgröße oder Aufstellung für die Zahl der Plätze (A3d-13), gerechnet an einer Kopie; null,
 * wenn das Bauteil keine Stellplatzfläche ist. Gezählt werden vorher und nachher dieselben Teile: der bisherige Verbund
 * und dazu jede Fläche, deren Verbund sich durch die Änderung anders zusammensetzt. Ein Nachbar, mit dem die Fläche
 * verschmilzt oder der zerfällt, steht so auf beiden Seiten.
 * `gesperrt`: Auf den Flächen, zu denen die geänderten Teile danach gehören, passt kein Platz mehr hinein, oder es ist
 * keiner mehr erreichbar, obwohl es vorher welche gab. Mit `zuKlein` ist der Grund ein anderer: Ein Teil unter dem
 * Mindestmaß stünde danach allein (A3d-19), auch eines aus dem Verbund eines Nachbarn; stand es schon vorher allein, sperrt
 * es nicht. Mit `tiefen` passt die Tiefe einer Fläche ohne Weg nicht mehr, genannt sind die für die neue Wahl passenden
 * (A3d-28). `dahinter`: So viele Abstellplätze außerhalb der betroffenen Flächen gehen verloren, weil ihre Zufahrt über
 * eine Gasse führt (A3d-29). `warnen`: Eine der Zahlen sinkt oder dahinter geht etwas verloren. Busse prüft `aendereFlaeche`.
 */
export function planeFlaechenAenderung(
  hof: Betriebshof, bauteilId: number, wahl: FlaechenWahl, ctx: HofKontext,
): { vorher: PlatzZahl; nachher: PlatzZahl; gesperrt: boolean; zuKlein?: true; tiefen?: [number, number]; dahinter?: number; warnen: boolean } | null {
  const a = analysiereHof(hof, ctx);
  const v = a.verbundVon.get(bauteilId);
  if (!v || v.typ !== "stellflaeche") return null;
  const probe = { ...hof, bauteile: hof.bauteile.map((b) => (v.teile.includes(b.id) ? mitWahl(b, wahl, ctx.cfg) : b)) }, n = analysiereHof(probe, ctx);
  const tiefeFalsch = probe.bauteile.some((b) => v.teile.includes(b.id) && !tiefePasst(b));
  const zaehle = (an: PlatzAnalyse, ids: number[]): PlatzZahl => {
    const flaechen = [...new Set(ids.map((id) => an.verbundVon.get(id)!.id))].map((id) => an.flaechen.get(id)!);
    return { alle: flaechen.reduce((s, f) => s + f.muster.plaetze.length, 0), erreichbar: flaechen.reduce((s, f) => s + f.erreichbar, 0) };
  };
  const teile = (an: PlatzAnalyse, id: number) => an.verbundVon.get(id)!.teile.join();
  const betroffen = hof.bauteile.filter((b) => b.typ === "stellflaeche" && (v.teile.includes(b.id) || teile(a, b.id) !== teile(n, b.id))).map((b) => b.id);
  const vorher = zaehle(a, betroffen), nachher = zaehle(n, betroffen);
  const eigenVorher = zaehle(a, v.teile), eigenNachher = zaehle(n, v.teile);
  const keinPlatz = eigenNachher.alle === 0 || (eigenVorher.erreichbar > 0 && eigenNachher.erreichbar === 0);
  const passt = (an: PlatzAnalyse, id: number) => mindestmassImVerbund("stellflaeche", an.verbundVon.get(id)!.teile.map((x) => hof.bauteile.find((b) => b.id === x)!), ctx);
  const zuKlein = !keinPlatz && betroffen.some((id) => !passt(n, id) && passt(a, id)), gesperrt = keinPlatz || zuKlein;
  const verlust = platzVerlust(hof, a, n, betroffen), dahinter = verlust ? verlust.vorher - verlust.nachher : 0;
  return { vorher, nachher, gesperrt, ...(zuKlein ? { zuKlein } : {}), ...(tiefeFalsch ? { tiefen: tiefenOhneWeg(wahl.platzLangM) } : {}), ...(dahinter ? { dahinter } : {}), warnen: !gesperrt && (dahinter > 0 || nachher.alle < vorher.alle || nachher.erreichbar < vorher.erreichbar) };
}

/** Ist der Platz für diesen Bus frei und passend? */
export function platzFrei(hof: Betriebshof, a: PlatzAnalyse, belegung: Belegung[], bus: BusMass, platz: PlatzRef, cfg: BetriebshofConfig, ohneBusId?: number): boolean {
  // Dasselbe wie in `freiePlaetze`, aber ohne die Liste aller Plätze: Beim Schutz belegter Plätze wird sehr oft gefragt
  if (platz.art === "stellplatz") {
    const b = a.verbunden.has(platz.id) ? hof.bauteile.find((x) => x.id === platz.id) : undefined;
    return b?.typ === "stellplatz" && passtBus(bus, b, cfg) && !belegung.some((x) => x.busId !== ohneBusId && !istStation(x.busId) && gleich(x.platz, platz));
  }
  if (platz.art === "halle") {
    const v = a.verbundVon.get(platz.id);
    if (v?.typ !== "halle" || !v.teile.some((id) => a.verbunden.has(id))) return false;
    const drin = belegung.filter((x) => x.busId !== ohneBusId && !istStation(x.busId) && x.platz.art === "halle" && v.teile.includes(x.platz.id)).map((x) => x.mass);
    return hallenPlaetzeImVerbund(v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!), a.zugang, groesste([...drin, bus]), cfg) > drin.length;
  }
  const pl = platzImMuster(a, platz);
  if (!pl || !platzErreichbar(a.flaechen.get(a.verbundVon.get(platz.id)!.id)!, pl)) return false;
  if (istStation(ohneBusId)) return true;
  return passtBus(bus, pl, cfg) && !belegung.some((x) => x.busId !== ohneBusId && !istStation(x.busId) && gleicherPlatz(x.platz, platz, a));
}

/**
 * Haben nach einer Änderung des Hofs noch alle Busse einen gültigen Platz? Prüft jeden Bus gegen den Hof ohne ihn
 * selbst. Wird vor dem Abriss verwendet: Ein Bauteil, ohne das ein Bus keinen gültigen Platz mehr hätte, bleibt stehen.
 */
export function alleBusseHabenPlatz(hof: Betriebshof, a: PlatzAnalyse, belegung: Belegung[], cfg: BetriebshofConfig): boolean {
  return belegung.every((b) => platzFrei(hof, a, belegung, b.mass, b.platz, cfg, b.busId));
}

/** Dieselbe Analyse, als wäre jedes Teil und jeder Platz erreichbar: Damit fragt `platzFrei` nur, ob es den Platz gibt. */
const alsErreichbar = (hof: Betriebshof, a: PlatzAnalyse): PlatzAnalyse => ({
  ...a,
  verbunden: new Set(hof.bauteile.map((b) => b.id)),
  zugang: new Map(hof.bauteile.map((b) => [b.id, zufahrtRundum(b)])),
  flaechen: new Map([...a.flaechen].map(([id, fl]) => [id, { ...fl, angeschlossen: fl.angeschlossen.map(() => true) }])),
});

/**
 * `platzFrei` für einen Hof. Für die Busse aus `wartende` genügt es, dass es ihren Platz gibt und er für sie reicht: Sie
 * haben gerade keine Zufahrt, zum Beispiel nach einem Zukauf an der Torseite (A3d-13).
 */
function platzPruefer(hof: Betriebshof, a: PlatzAnalyse, wartende: ReadonlySet<number>, cfg: BetriebshofConfig): (belegung: Belegung[], b: Belegung, platz?: PlatzRef) => boolean {
  let da: PlatzAnalyse | null = null;
  return (belegung, b, platz = b.platz) => platzFrei(hof, wartende.has(b.busId) ? (da ??= alsErreichbar(hof, a)) : a, belegung, b.mass, platz, cfg, b.busId);
}

/**
 * Umzüge beim Abriss eines Teils.
 * Halle (A3d-18): Ein Bus, dessen Teil abgerissen wird, wechselt in das verbleibende Teil desselben bisherigen Verbunds
 * mit der kleinsten Bauteil-Id, dessen Verbund nach dem Abriss für alle seine Busse einschließlich dieses Busses reicht.
 * Stellplatzfläche (A3d-11, A3d-13): Ein Bus auf dem bisherigen Verbund behält seine Lage; sein Bezug wechselt, wenn
 * nötig, auf das verbleibende Teil mit der kleinsten Id, auf dessen Verbund es den Platz an derselben Stelle gibt
 * (Regression Prüfung 3d, B3). Danach rücken die übrigen Busse, deren Platz das abgerissene Teil nicht überlappt, auf
 * den nächsten freien Platz der verbleibenden Teile (Abstand der Nordwestecken, dann kleinere Fläche und Nummer). Alle
 * Plätze des bisherigen Verbunds sind gleich groß, deshalb reicht es, die Busse der Reihe nach zu verteilen: Es bleibt
 * nur dann einer übrig, wenn es zu wenige Plätze gibt. Ein Bus auf dem abgerissenen Teil sperrt den Abriss, ebenso ein
 * wartender, dessen Platz es danach nicht mehr gibt: Er rückt nicht. Liefert die neuen Plätze je Bus, oder null, wenn ein
 * Bus keinen Platz fände.
 */
export function umzuegeBeimAbriss(hof: Betriebshof, bauteilId: number, belegung: Belegung[], ctx: HofKontext): Map<number, PlatzRef> | null {
  return umzuegeMitStationen(hof, bauteilId, belegung, ctx)?.umzug ?? null;
}

/** Was der Abriss mit den Ladestationen macht, nach Id: neue Lage, oder null, wenn sie mit abgerissen und erstattet wird. Fehlt: Sie bleibt. */
export type StationsUmzug = Map<number, { x: number; y: number } | null>;

/**
 * Umzüge der Busse und der Ladestationen auf dem Verbund des abgerissenen Teils (A3d-25). Eine Station, deren Platz das
 * Teil überlappt, wird mit abgerissen. Sonst bleibt sie, wenn es ihren Platz noch gibt, oder rückt wie ein Bus nach. Bus und
 * Station am selben Platz rücken gemeinsam, zuerst und auf einen Platz, der für beide frei ist; danach die übrigen Busse,
 * dann die übrigen Stationen. Beide füllen verschiedene Listen, deshalb bleibt nur einer übrig, wenn es zu wenige Plätze gibt.
 */
function umzuegeMitStationen(hof: Betriebshof, bauteilId: number, belegung: Belegung[], ctx: HofKontext, speicher?: AnalyseSpeicher, wartende: ReadonlySet<number> = new Set()): { umzug: Map<number, PlatzRef>; stationen: StationsUmzug } | null {
  const umzug = new Map<number, PlatzRef>(), stationen: StationsUmzug = new Map();
  const vor = analysierePlaetze(hof, ctx, speicher);
  const vorher = vor.verbundVon.get(bauteilId);
  const betroffen = belegung
    .filter((b) => (b.platz.art === "halle" && b.platz.id === bauteilId) || (b.platz.art === "flaeche" && !!vorher && vor.verbundVon.get(b.platz.id) === vorher))
    .sort((p, q) => p.busId - q.busId);
  const stationenDrauf = hof.bauteile.filter((b) => b.stationen && vor.verbundVon.get(b.id) === vorher).flatMap((b) => b.stationen!).sort((p, q) => p.id - q.id);
  if (!betroffen.length && !stationenDrauf.length) return { umzug, stationen };
  const probe: Betriebshof = { ...hof, bauteile: hof.bauteile.filter((x) => x.id !== bauteilId) };
  const a = analysierePlaetze(probe, ctx, speicher);
  const rest = (vorher?.teile ?? []).filter((id) => id !== bauteilId);
  const aktuell = belegung.map((b) => ({ ...b })), hatPlatz = platzPruefer(probe, a, wartende, ctx.cfg);
  const rueckt: { busId: number; mass: BusMass; x: number; y: number }[] = [];
  for (const b of betroffen) {
    const alt = b.platz;
    const ref = (id: number): PlatzRef => (alt.art === "flaeche" ? { art: "flaeche", id, x: alt.x, y: alt.y } : { art: "halle", id });
    // Auf der Fläche bleibt ein gültiger Bezug, wie er ist
    const kandidaten = alt.art === "flaeche" && alt.id !== bauteilId ? [alt.id, ...rest.filter((id) => id !== alt.id)] : rest;
    const ziel = kandidaten.find((id) => {
      const versuch = aktuell.map((x) => (x.busId === b.busId ? { ...x, platz: ref(id) } : x));
      return hatPlatz(versuch, b, ref(id));
    });
    if (ziel === undefined) {
      if (alt.art !== "flaeche" || wartende.has(b.busId)) return null;
      rueckt.push({ busId: b.busId, mass: b.mass, x: alt.x, y: alt.y });
      continue;
    }
    aktuell.find((x) => x.busId === b.busId)!.platz = ref(ziel);
    if (ziel !== alt.id) umzug.set(b.busId, ref(ziel));
  }
  if (!rueckt.length && !stationenDrauf.length) return { umzug, stationen };
  // Erst jetzt, damit kein Bus mit deckungsgleichem Platz verdrängt wird
  const abriss = hof.bauteile.find((x) => x.id === bauteilId)!;
  const musterVorher = vor.flaechen.get(vorher!.id)!.muster;
  const flaechen = new Set(rest.map((id) => a.verbundVon.get(id)!.id));
  const hierStation = (x: number, y: number) => [...flaechen].some((id) => platzAn(a.flaechen.get(id)!.muster, x, y));
  // Stationen: mit abgerissen, bleibt, rückt mit ihrem Bus oder allein
  const amBus = new Map<number, Ladestation>(), allein: Ladestation[] = [];
  /** Plätze, auf denen schon eine Station bleibt oder hinrückt, auch aus anderen Flächen, die der Abriss mit dem Rest verschmilzt. */
  const besetzt = probe.bauteile.flatMap((b) => (b.stationen && vor.verbundVon.get(b.id) !== vorher ? b.stationen.map(({ x, y }) => ({ x, y })) : []));
  for (const s of stationenDrauf) {
    const bus = rueckt.find((b) => Math.abs(b.x - s.x) < 1e-6 && Math.abs(b.y - s.y) < 1e-6), alt = platzAn(musterVorher, s.x, s.y);
    if (hierStation(s.x, s.y) && !bus) besetzt.push(s);
    else if (alt ? ueberlappt(alt, abriss) : flaechenTeilAn(hof, s.x, s.y) === abriss) stationen.set(s.id, null);
    else if (bus) amBus.set(bus.busId, s);
    else if (alt) allein.push(s);
  }
  const frei = (p: { x: number; y: number }) => !besetzt.some((x) => Math.abs(x.x - p.x) < 1e-6 && Math.abs(x.y - p.y) < 1e-6);
  /** Nächster Platz auf dem Rest. freiePlaetze ist nach Fläche und Nummer geordnet, der erste nächste Platz gewinnt. */
  const naechster = (von: { x: number; y: number }, plaetze: readonly PlatzRef[]): (PlatzRef & { art: "flaeche" }) | null => {
    let ziel: (PlatzRef & { art: "flaeche" }) | null = null, abstand = Infinity;
    for (const platz of plaetze) {
      if (platz.art !== "flaeche" || !flaechen.has(platz.id)) continue;
      const d = Math.hypot(platz.x - von.x, platz.y - von.y);
      if (d < abstand - 1e-6) (ziel = platz), (abstand = d);
    }
    return ziel;
  };
  for (const b of [...rueckt.filter((x) => amBus.has(x.busId)), ...rueckt.filter((x) => !amBus.has(x.busId))]) {
    const alt = platzAn(musterVorher, b.x, b.y), station = amBus.get(b.busId);
    if (!alt || ueberlappt(alt, abriss)) return null;
    const plaetze = freiePlaetze(probe, a, aktuell, b.mass, ctx.cfg, b.busId).map((f) => f.platz);
    const ziel = naechster(b, station ? plaetze.filter((p) => p.art === "flaeche" && frei(p)) : plaetze);
    if (!ziel) return null;
    aktuell.find((x) => x.busId === b.busId)!.platz = ziel;
    umzug.set(b.busId, ziel);
    if (!station) continue;
    besetzt.push(ziel);
    stationen.set(station.id, { x: ziel.x, y: ziel.y });
  }
  if (allein.length) {
    // Wie Busse auf erreichbare Plätze; war der alte Platz schon nicht erreichbar, genügt irgendeiner
    const alle = [...flaechen].flatMap((id) => a.flaechen.get(id)!.muster.plaetze.map((pl) => ({ ref: { art: "flaeche", id, x: pl.x, y: pl.y } as PlatzRef & { art: "flaeche" }, da: platzErreichbar(a.flaechen.get(id)!, pl) })));
    const flaecheVorher = vor.flaechen.get(vorher!.id)!;
    for (const s of allein) {
      const muss = platzErreichbar(flaecheVorher, platzAn(musterVorher, s.x, s.y)!);
      const ziel = naechster(s, alle.filter((p) => (p.da || !muss) && frei(p.ref)).map((p) => p.ref));
      if (!ziel) return null;
      besetzt.push(ziel);
      stationen.set(s.id, { x: ziel.x, y: ziel.y });
    }
  }
  return { umzug, stationen };
}

/**
 * Wie viele Busse stehen nach den Umzügen woanders (Meldung im Editor)? Es zählt eine neue Lage auf einer
 * Stellplatzfläche. In der Halle hat ein Bus keinen festen Platz, dort wechselt nur der Bezug auf ein Teil (A3d-18).
 */
export function anzahlUmgesetzt(umzug: Map<number, PlatzRef>, belegung: Belegung[]): number {
  return belegung.filter(({ busId, platz: alt }) => {
    const neu = umzug.get(busId);
    return neu?.art === "flaeche" && alt.art === "flaeche" && (Math.abs(neu.x - alt.x) > 1e-6 || Math.abs(neu.y - alt.y) > 1e-6);
  }).length;
}

/** Abriss mit allen Folgen für die Busse: neue Plätze je Bus (A3d-18, A3d-11) und Merkmale zum Schutz der übrigen (A3d-17). */
export interface AbrissPlan extends SchutzMitZerfall {
  umzug: Map<number, PlatzRef>;
  /** Folgen für Ladestationen auf dem Verbund (A3d-25); fehlt, wenn sich keine ändert. */
  stationen?: StationsUmzug;
}

/**
 * Setzt Merkmale und Ladestationen für den geplanten Abriss, das Teil selbst entfernt danach `abreissen`. Was mit ihm
 * abgerissen wird, kommt dafür in seine Liste, auch wenn es über der Fuge in der des Nachbarn stand.
 */
export function wendeAbrissAn(hof: Betriebshof, bauteilId: number, abriss: AbrissPlan): void {
  wendeSchutzAn(hof, abriss);
  const { stationen } = abriss;
  if (!stationen) return;
  const bewegt = hof.bauteile.flatMap((b) => b.stationen ?? []).filter((s) => stationen.has(s.id));
  for (const b of hof.bauteile) if (b.stationen) setzeStationen(b, b.stationen.filter((s) => !stationen.has(s.id)));
  for (const s of bewegt) {
    const lage = stationen.get(s.id);
    const teil = lage ? flaechenTeilAn({ ...hof, bauteile: hof.bauteile.filter((b) => b.id !== bauteilId) }, lage.x, lage.y)! : hof.bauteile.find((b) => b.id === bauteilId)!;
    setzeStationen(teil, [...(teil.stationen ?? []), { ...s, ...lage }]);
  }
}

/**
 * Plant den Abriss eines Bauteils, ohne den Hof zu ändern; null, wenn danach ein Bus keinen gültigen Platz mehr hätte
 * (A3-22, A3d-13, A3d-18). Hat ein Bus schon vorher keine Zufahrt, muss es seinen Platz danach nur noch geben: So lässt
 * sich nach einem Zukauf ein Tor abreißen, das nicht mehr am Rand liegt. Verschmelzen durch den Abriss andere Flächen (zum Beispiel, wenn eine L-Form zum Rechteck
 * wird) oder drehen sich ihre Reihen, bleiben sie, wie sie sind, soweit belegte Plätze das brauchen (A3d-17).
 * Eine Ladestation muss danach einen Platz im Muster haben, erreichbar muss er nicht sein (A3d-25). Eine unbeteiligte
 * Fläche darf zerfallen, wenn dort jeder Bus und jede Station stehen bleibt (`mitZerfall`).
 */
export function planeAbriss(hof: Betriebshof, bauteilId: number, belegung: Belegung[], ctx: HofKontext): AbrissPlan | null {
  const stationen = stationsBelegung(hof);
  if (!belegung.length && !stationen.length) return { umzug: new Map(), getrennt: [] };
  const speicher: AnalyseSpeicher = new Map();
  const vorher = analysierePlaetze(hof, ctx, speicher), { verbundVon } = vorher, verbund = verbundVon.get(bauteilId);
  const andereStationen = stationen.filter((b) => verbundVon.get(b.platz.id) !== verbund && platzImMuster(vorher, b.platz)).map((b): Wartend => ({ ...b, mit: new Set() }));
  const ohneZufahrt = belegung.filter((b) => !platzFrei(hof, vorher, belegung, b.mass, b.platz, ctx.cfg, b.busId));
  const wartende = new Set(ohneZufahrt.map((b) => b.busId)), nochDaVorher = platzPruefer(hof, vorher, wartende, ctx.cfg);
  // Wer auch mit Zufahrt keinen gültigen Platz hätte, wartet nicht und sperrt wie bisher
  for (const b of ohneZufahrt) if (!nochDaVorher(belegung, b)) wartende.delete(b.busId);
  // Umzüge nach dem Abriss; dieselben Merkmale gelten für den Hof davor, damit die Umzüge mit ihnen rechnen
  const umzuege = (probe: Betriebshof, busse: Belegung[]): Pick<AbrissPlan, "umzug" | "stationen"> | null => {
    const inProbe = new Map(probe.bauteile.map((b) => [b.id, b]));
    const vor: Betriebshof = { ...hof, bauteile: hof.bauteile.map((b) => inProbe.get(b.id) ?? b) };
    const n = analysierePlaetze(probe, ctx, speicher);
    if (andereStationen.some((b) => !platzImMuster(n, b.platz))) return null;
    const u = umzuegeMitStationen(vor, bauteilId, busse, ctx, speicher, wartende);
    if (!u) return null;
    const { umzug } = u;
    const neu = busse.map((b) => (umzug.has(b.busId) ? { ...b, platz: umzug.get(b.busId)! } : b));
    const hatPlatz = platzPruefer(probe, n, wartende, ctx.cfg);
    return neu.every((b) => hatPlatz(neu, b)) ? { umzug, ...(u.stationen.size ? { stationen: u.stationen } : {}) } : null;
  };
  const rest: Betriebshof = { ...hof, bauteile: hof.bauteile.filter((x) => x.id !== bauteilId) };
  // Schutz nur für Busse auf unbeteiligten Teilen; auf dem Verbund des abgerissenen Teils entscheiden die Umzüge
  const unbeteiligt = belegung.filter((b) => verbundVon.get(b.platz.id) !== verbund);
  return mitZerfall(rest, vorher, [...unbeteiligt, ...andereStationen], ctx, (neu): AbrissPlan | null => {
    const busse = belegung.map((b) => (unbeteiligt.includes(b) ? neu(b) : b));
    const ohneSchutz = umzuege(rest, busse);
    if (ohneSchutz) return { ...ohneSchutz, getrennt: [] };
    if (!unbeteiligt.length && !andereStationen.length) return null;
    const warten = unbeteiligt.filter((b) => wartende.has(b.busId)).map((b): Wartend => ({ ...neu(b), mit: new Set(inHalle(vorher, belegung, b.platz)) }));
    const schutz = schuetzeBelegte(rest, unbeteiligt.filter((b) => !wartende.has(b.busId)).map((b) => neu(b)), ctx, undefined, (probe) => umzuege(probe, busse) !== null, [...warten, ...andereStationen], speicher);
    return schutz && { ...umzuege(mitSchutz(rest, schutz), busse)!, ...schutz };
  });
}

/** Darf das Bauteil abgerissen werden (A3-22, A3d-13, A3d-18)? Bedingungen wie bei `planeAbriss`. */
export function abrissErlaubt(hof: Betriebshof, bauteilId: number, belegung: Belegung[], ctx: HofKontext): boolean {
  return planeAbriss(hof, bauteilId, belegung, ctx) !== null;
}
