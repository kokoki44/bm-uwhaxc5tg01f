import { config, type BetriebshofConfig, type GrundstueckConfig } from "../config";
import {
  aendereFlaeche, anzahlUmgesetzt, baueMitBelegung, loeseMerkmale, ohneStationen, ordneZu, planeAbriss, planeFlaechenAenderung, platzFrei, platzVerlust, platzVon, wendeAbrissAn, zukaufenMitBelegung,
  type Belegung, type Geloest, type PlatzRef, type Schutz, type SchutzMitZerfall,
} from "./plaetze";
import { analysiereHof, platzErreichbar, teilabrissLaesstMindestmass, type HofAnalyse } from "../depot/analyse";
import {
  abreissen, baueLadestation, baueLadestationAus, flaechenTeilAn, hatStation, ladeHof, leistungOk, ohneUngueltigeGasse, pruefeWachstum, setzeLadeleistung, umbauEur, type BauFehler, type Bauteil, type BauteilTyp, type Betriebshof, type FlaechenWahl, type HofKontext, type Kasse, type Ladestation, type StationsOrt, type ZukaufFehler,
} from "../depot/hof";
import { enthaelt, flaecheM2, ueberlappt, type Rechteck, type Seite } from "../depot/rechteck";
import { hallenVerbuende, hoechstensStationen, ordneHallenStationen, setzeHallenStationen } from "../depot/hallenstationen";
import { platzAn, type FlaechenPlatz } from "../depot/stellflaeche";

/**
 * Planen im Betriebshof-Editor (A3d-24): Gearbeitet wird an einer Kopie des Hofs, bezahlt einmal beim Kauf. Kosten
 * entstehen nur aus dem Vergleich des geplanten mit dem gebauten Hof nach Bauteil-Id. Bis zum Kauf bleiben der gebaute
 * Hof, die Plätze der Busse und das Konto unverändert.
 */
export interface HofPlan {
  hof: Betriebshof;
  umzuege: Umzug[];
  /** Verlauf zum Zurücknehmen, der jüngste Schritt zuletzt, höchstens `planSchritteMax`. */
  schritte: PlanSchritt[];
  /** Stand des gebauten Hofs beim Beginn. Weicht er ab, passt der Plan nicht mehr (`passtZumHof`). */
  basis: { naechsteId: number; kaufpreisEur: number };
}

/** Neuer Platz eines Busses durch den Plan. Er gilt nur, solange der Bus im gebauten Hof noch auf `von` steht. */
export interface Umzug {
  busId: number;
  von: PlatzRef;
  nach: PlatzRef;
}

/** Was ein Schritt geändert hat, nur so viel, wie das Zurücknehmen braucht. */
export interface PlanSchritt {
  /** Ids der Teile, die der Schritt neu gebracht hat. */
  neu: number[];
  /** Abgerissene und geänderte Teile, wie sie vorher waren, mit ihrer Stelle in der Liste. */
  alt: [number, Bauteil][];
  grundstueck?: { flaeche: Rechteck; kaufpreisEur: number };
  umzuege?: Umzug[];
}

/** Was der Plan vom Spiel braucht: der gebaute Hof und die Busse, wie sie jetzt darauf stehen. */
export interface PlanKontext {
  readonly gebaut: Betriebshof;
  readonly belegung: Belegung[];
  ctx: HofKontext;
  grundstueck: GrundstueckConfig;
}

const cent = (x: number) => Math.round(x * 100) / 100;
/** Geplant werden darf über den Kontostand hinaus. */
const ohneGrenze = (): Kasse => ({ kontostandEur: Infinity });
/** Gleicher Inhalt, auch in Listen und Objekten darin; ein fehlendes Feld gilt wie `undefined`. */
const gleich = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const p = a as Record<string, unknown>, q = b as Record<string, unknown>;
  return [...new Set([...Object.keys(p), ...Object.keys(q)])].every((k) => gleich(p[k], q[k]));
};
const gekaufteStationen = (gebaut: Betriebshof) => new Map(gebaut.bauteile.flatMap((b) => b.stationen ?? []).map((s) => [s.id, s]));
const gekaufteInHallen = (gebaut: Betriebshof) => new Set(gebaut.bauteile.flatMap((b) => b.hallenStationen ?? []));
const gleicheLage = (a: Bauteil, b: Bauteil) => a.typ === b.typ && a.x === b.x && a.y === b.y && a.b === b.b && a.t === b.t;

export function neuerPlan(gebaut: Betriebshof): HofPlan {
  return { hof: structuredClone(gebaut), umzuege: [], schritte: [], basis: { naechsteId: gebaut.naechsteId, kaufpreisEur: gebaut.grundstueck.kaufpreisEur } };
}

/** Setzt den Plan auf den gebauten Hof zurück, auch der Verlauf ist danach leer. */
export function verwerfePlan(plan: HofPlan, gebaut: Betriebshof): void {
  Object.assign(plan, neuerPlan(gebaut));
}

/** Unterschied zum gebauten Hof: neue Teile, abgerissene Teile und Ids gebauter Teile mit anderen Einstellungen oder Merkmalen. */
export function planUnterschied(plan: HofPlan, gebaut: Betriebshof): { neu: Bauteil[]; entfernt: Bauteil[]; geaendert: number[] } {
  const vorher = new Map(gebaut.bauteile.map((b) => [b.id, b])), nachher = new Set(plan.hof.bauteile.map((b) => b.id));
  return {
    neu: plan.hof.bauteile.filter((b) => !vorher.has(b.id)),
    entfernt: gebaut.bauteile.filter((b) => !nachher.has(b.id)),
    geaendert: plan.hof.bauteile.filter((b) => vorher.has(b.id) && !gleich(b, vorher.get(b.id)!)).map((b) => b.id),
  };
}

export interface PlanKosten {
  neuEur: number;
  zukaufEur: number;
  erstattungEur: number;
  /** Neue Teile + Zukauf − Erstattung; negativ, wenn der Kauf Geld bringt. */
  summeEur: number;
}

export function planKosten(plan: HofPlan, gebaut: Betriebshof, cfg: BetriebshofConfig): PlanKosten {
  const { neuEur, erstattungEur } = umbauEur(gebaut.bauteile, plan.hof.bauteile, cfg);
  // Der Kaufpreis des Grundstücks enthält jeden Zukauf schon auf den Cent gerundet
  const zukaufEur = cent(plan.hof.grundstueck.kaufpreisEur - gebaut.grundstueck.kaufpreisEur);
  return { neuEur, zukaufEur, erstattungEur, summeEur: cent(neuEur + zukaufEur - erstattungEur) };
}

/** Gibt es nichts zu kaufen? Der Id-Zähler zählt nicht, er läuft auch nach dem Zurücknehmen weiter. */
export function planLeer(plan: HofPlan, gebaut: Betriebshof): boolean {
  const { neu, entfernt, geaendert } = planUnterschied(plan, gebaut);
  return !neu.length && !entfernt.length && !geaendert.length && gleich(plan.hof.grundstueck.flaeche, gebaut.grundstueck.flaeche);
}

/** Ist etwas geplant oder lässt sich noch etwas zurücknehmen? Nur dann wird der Plan gespeichert und beim Öffnen des Editors fortgesetzt. */
export const planOffen = (plan: HofPlan, gebaut: Betriebshof): boolean => plan.schritte.length > 0 || !planLeer(plan, gebaut);

/**
 * Gehört der Plan zu diesem gebauten Hof? Nein, wenn der Hof am Plan vorbei bebaut, abgerissen oder erweitert wurde: Dann
 * könnte dieselbe Id zwei verschiedene Teile meinen, und die Kosten wären falsch. Auch der Preis des Zukaufs muss stimmen,
 * und Grundstück und neue Teile müssen so liegen, wie es Zukauf und Bau erlauben. Das Mindestmaß zählt dabei nicht: Nach
 * einem Abriss darf ein Anbau kleiner stehen, als er allein gebaut werden dürfte (A3d-19).
 */
export function passtZumHof(plan: HofPlan, gebaut: Betriebshof): boolean {
  const { basis, hof } = plan, g = hof.grundstueck, alt = gebaut.grundstueck;
  if (gebaut.naechsteId !== basis.naechsteId || alt.kaufpreisEur !== basis.kaufpreisEur || hof.naechsteId < basis.naechsteId) return false;
  if (g.standortId !== alt.standortId || g.preisEurM2 !== alt.preisEurM2 || !enthaelt(g.flaeche, alt.flaeche)) return false;
  // Jeder Zukauf geht über ganze Meter und ist auf den Cent gerundet
  const meter = g.flaeche.b - alt.flaeche.b + g.flaeche.t - alt.flaeche.t;
  const soll = (flaecheM2(g.flaeche) - flaecheM2(alt.flaeche)) * alt.preisEurM2;
  if (Math.abs(g.kaufpreisEur - alt.kaufpreisEur - soll) > 0.005 * meter + 1e-4) return false;
  if (!gleich(g.flaeche, alt.flaeche) && pruefeWachstum(alt.flaeche, g.flaeche, config.grundstueck)) return false;
  const vorher = new Map(gebaut.bauteile.map((b) => [b.id, b]));
  // Eine Ladestation mit einer Id von vor dem Plan muss gekauft sein, sonst wäre sie geschenkt
  const gekauft = gekaufteStationen(gebaut), inHallen = gekaufteInHallen(gebaut);
  if (hof.bauteile.some((b) => b.stationen?.some((s) => s.id < basis.naechsteId && !gekauft.has(s.id)) || b.hallenStationen?.some((id) => id < basis.naechsteId && !inHallen.has(id)))) return false;
  return hof.bauteile.every((b) => {
    const v = vorher.get(b.id);
    return b.id < basis.naechsteId ? !!v && gleicheLage(b, v) : [b.x, b.y, b.b, b.t].every(Number.isInteger) && b.b > 0 && b.t > 0 && enthaelt(g.flaeche, b) && !hof.bauteile.some((x) => x !== b && ueberlappt(x, b));
  });
}

const gleicherOrt = (a: PlatzRef, b: PlatzRef) =>
  a.art === b.art && a.id === b.id && (a.art !== "flaeche" || b.art !== "flaeche" || (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6));

/** Steht der Bus noch dort? Auf der Fläche zählt nur die Lage, sein Bezug kann beim Laden gewechselt haben (`ordneZu`). */
const stehtNoch = (a: PlatzRef, b: PlatzRef) => (a.art === "flaeche" && b.art === "flaeche" ? gleicherOrt({ ...a, id: b.id }, b) : gleicherOrt(a, b));

/**
 * Die Busse, wie sie nach dem Kauf stünden: auf ihrem jetzigen Platz oder dort, wohin der Plan sie versetzt. Reißt der Plan
 * das Teil ab, auf das sich ein Platz bezieht, oder zerfällt seine Fläche, zählt derselbe Platz auf einem verbleibenden Teil
 * (Halle: dieselbe Halle, A3d-18; Stellplatzfläche: dieselbe Lage, A3d-11, A3d-17). Die Schritte halten das als Umzug fest,
 * hier trifft es Busse, die erst danach kamen.
 */
export function geplanteBelegung(plan: HofPlan, k: Pick<PlanKontext, "gebaut" | "belegung" | "ctx">): Belegung[] {
  const { hof } = plan, cfg = k.ctx.cfg;
  const out = k.belegung.map((b): Belegung => {
    const u = plan.umzuege.find((x) => x.busId === b.busId && stehtNoch(x.von, b.platz));
    return { ...b, platz: { ...(u?.nach ?? b.platz) } };
  });
  if (!out.length) return out;
  const nachher = analysiereHof(hof, k.ctx);
  let vorher: ReturnType<typeof analysiereHof> | null = null;
  // Ein Bus ohne Umzug kann nur auf einem gebauten Teil stehen, nicht auf einem neuen an derselben Stelle
  const gebaute = new Set(k.gebaut.bauteile.map((b) => b.id)), umgezogen = (b: Belegung) => !gleicherOrt(b.platz, k.belegung.find((x) => x.busId === b.busId)!.platz);
  const zuordnung = ordneZu(hof, nachher, out, cfg, (b) => (umgezogen(b) ? undefined : platzVon((vorher ??= analysiereHof(k.gebaut, k.ctx)), b.platz)), [...hof.bauteile, ...k.gebaut.bauteile]);
  for (const b of out) {
    const neu = zuordnung.get(b.busId);
    if (neu && (umgezogen(b) || gebaute.has(neu.id))) b.platz = neu;
  }
  for (const b of out) {
    const { platz } = b;
    if (platz.art !== "halle" || platzFrei(hof, nachher, out, b.mass, platz, cfg, b.busId)) continue;
    vorher ??= analysiereHof(k.gebaut, k.ctx);
    for (const id of vorher.verbundVon.get(platz.id)?.teile ?? []) {
      const versuch: PlatzRef = { ...platz, id };
      if (id === platz.id || !nachher.verbundVon.has(id) || !platzFrei(hof, nachher, out, b.mass, versuch, cfg, b.busId)) continue;
      b.platz = versuch;
      break;
    }
  }
  return out;
}

/** Führt einen Schritt aus und merkt sich, was er geändert hat. Ein Schritt ohne Wirkung steht nicht im Verlauf. */
function schritt<T>(plan: HofPlan, cfg: BetriebshofConfig, tun: (vorher: Betriebshof) => T): T {
  const vorher = structuredClone(plan.hof), umzuege = structuredClone(plan.umzuege);
  const ergebnis = tun(vorher);
  const g = vorher.grundstueck, neu = plan.hof.grundstueck;
  const alteIds = new Set(vorher.bauteile.map((b) => b.id)), jetzt = new Map(plan.hof.bauteile.map((b) => [b.id, b]));
  const s: PlanSchritt = {
    neu: plan.hof.bauteile.filter((b) => !alteIds.has(b.id)).map((b) => b.id),
    alt: vorher.bauteile.flatMap((b, i): [number, Bauteil][] => (jetzt.has(b.id) && gleich(jetzt.get(b.id)!, b) ? [] : [[i, b]])),
    ...(gleich(g.flaeche, neu.flaeche) ? {} : { grundstueck: { flaeche: g.flaeche, kaufpreisEur: g.kaufpreisEur } }),
    ...(JSON.stringify(umzuege) === JSON.stringify(plan.umzuege) ? {} : { umzuege }),
  };
  if (s.neu.length || s.alt.length || s.grundstueck || s.umzuege) plan.schritte = [...plan.schritte, s].slice(-cfg.planSchritteMax);
  return ergebnis;
}

/** Nimmt den letzten Schritt zurück; false, wenn es keinen gibt. Der Id-Zähler bleibt, damit keine Id zweimal vergeben wird. */
export function planZurueck(plan: HofPlan): boolean {
  const s = plan.schritte.pop();
  if (!s) return false;
  const teile = plan.hof.bauteile.filter((b) => !s.neu.includes(b.id));
  for (const [stelle, b] of s.alt) {
    const i = teile.findIndex((x) => x.id === b.id);
    if (i >= 0) teile[i] = b;
    else teile.splice(stelle, 0, b);
  }
  plan.hof.bauteile = teile;
  if (s.grundstueck) Object.assign(plan.hof.grundstueck, s.grundstueck);
  if (s.umzuege) plan.umzuege = s.umzuege;
  return true;
}

/**
 * Folgen eines Schritts für die Meldung im Editor: neue Schutzmerkmale und gelöste (A3d-17), und Ladestationen in Hallen,
 * die keinen Platz mehr haben, mit der Erstattung für die gekauften (A3d-25); fehlt, wenn keine entfällt. `zugeordnet`: Zahl der
 * Busse, deren Fläche zerfallen ist und die jetzt zum Teil unter ihrem Platz gehören; fehlt, wenn es keine gibt.
 */
export type SchrittFolgen = Partial<Schutz> & { geloest: Geloest; zugeordnet?: number; hallenStationen?: { entfernt: number; erstattungEur: number } };

/** Plant den neuen Platz eines Busses, ein früherer Umzug gilt nicht mehr. */
function versetze(plan: HofPlan, k: PlanKontext, busId: number, nach: PlatzRef): void {
  const von = k.belegung.find((b) => b.busId === busId)!.platz;
  plan.umzuege = [...plan.umzuege.filter((u) => u.busId !== busId), { busId, von: { ...von }, nach: { ...nach } }];
}

/**
 * Nach jedem Schritt: Ladestationen in Hallen an die neuen Verbünde anpassen und Merkmale lösen, die keinen Platz mehr
 * schützen, außer den eben gesetzten. Jeder Schritt, der die Plätze einer Halle ändern kann, kommt hier vorbei. `vorher` ist
 * der Hof vor dem Schritt, `belegtVorher` die Busse darin. Zerfällt eine Fläche, wird der neue Bezug eines Busses zum geplanten Umzug.
 */
function loese(plan: HofPlan, k: PlanKontext, vorher: Betriebshof, belegtVorher: readonly Belegung[], schutz: Partial<SchutzMitZerfall> = {}): SchrittFolgen {
  for (const [busId, nach] of schutz.zugeordnet ?? []) versetze(plan, k, busId, nach);
  const { hof } = plan, entfallen = ordneHallenStationen(vorher, hof, k.ctx), belegt = geplanteBelegung(plan, k);
  let zugeordnet = 0;
  for (const b of belegt) {
    const alt = belegtVorher.find((x) => x.busId === b.busId)!.platz;
    if (b.platz.art !== "flaeche" || alt.id === b.platz.id || !stehtNoch(alt, b.platz)) continue;
    // Wurde sein Teil abgerissen, ist nichts zerfallen
    if (hof.bauteile.some((x) => x.id === alt.id)) zugeordnet++;
    versetze(plan, k, b.busId, b.platz);
  }
  const zwischen = structuredClone(hof);
  const geloest = loeseMerkmale(hof, belegt, k.ctx, new Set([...(schutz.getrennt ?? []), ...(schutz.fest?.keys() ?? [])]));
  // Hallen können dadurch wieder verschmelzen: Dann gilt eine Leistung für beide
  if (geloest.verschmolzen.length) entfallen.push(...ordneHallenStationen(zwischen, hof, k.ctx));
  const gekauft = gekaufteInHallen(k.gebaut), halle: Bauteil = { id: 0, typ: "halle", x: 0, y: 0, b: 0, t: 0 };
  const erstattungEur = umbauEur([{ ...halle, hallenStationen: entfallen.filter((id) => gekauft.has(id)) }], [halle], k.ctx.cfg).erstattungEur;
  return {
    ...(schutz.getrennt ? { getrennt: schutz.getrennt } : {}), ...(schutz.fest ? { fest: schutz.fest } : {}), geloest, ...(zugeordnet ? { zugeordnet } : {}),
    ...(entfallen.length ? { hallenStationen: { entfernt: entfallen.length, erstattungEur } } : {}),
  };
}

/**
 * Baut im Plan. Mit `vorher`, der Analyse des Hofs vor dem Bau, baut der Schritt nur, wenn dadurch kein erreichbarer
 * Abstellplatz verloren geht (A3d-17); sonst bleibt der Plan unverändert, und der Editor fragt mit beiden Zahlen nach.
 * Ohne `vorher` wird danach genau dasselbe gebaut. Alle Sperren gehen vor.
 */
export function planBaue(
  plan: HofPlan, k: PlanKontext, typ: BauteilTyp, r: Rechteck, flaeche?: FlaechenWahl, vorher?: HofAnalyse,
): ({ ok: true; bauteil: Bauteil; kostenEur: number } & SchrittFolgen) | { ok: false; fehler: BauFehler } | { ok: false; fehler: "platzverlust"; vorher: number; nachher: number } {
  return schritt(plan, k.ctx.cfg, (davor) => {
    const { umzuege } = plan;
    const belegt = geplanteBelegung(plan, k), e = baueMitBelegung(plan.hof, ohneGrenze(), typ, r, belegt, k.ctx, flaeche);
    if (!e.ok) return { ok: false, fehler: e.fehler };
    const folgen = loese(plan, k, davor, belegt, e);
    const verlust = vorher && platzVerlust(davor, vorher, analysiereHof(plan.hof, k.ctx));
    if (verlust) {
      Object.assign(plan.hof, { bauteile: davor.bauteile, naechsteId: davor.naechsteId });
      plan.umzuege = umzuege;
      return { ok: false, fehler: "platzverlust", ...verlust };
    }
    return { ok: true, bauteil: plan.hof.bauteile.find((b) => b.id === e.bauteil.id)!, kostenEur: e.kostenEur, ...folgen };
  });
}

/**
 * Entfernt ein Teil aus dem Plan. `geplant`: Es war noch nicht gekauft und kostet nichts; sonst nennt `erstattungEur`, was
 * der Abriss beim Kauf bringt, samt der gekauften Ladestationen, die mit abgerissen werden oder in der Halle keinen Platz mehr haben. Bedingungen wie beim Abriss
 * bisher (A3-22, A3d-13, A3d-19); "ladestation": Auf dem Rest fehlt ein Platz für eine Station (A3d-25).
 */
export function planReisseAb(
  plan: HofPlan, k: PlanKontext, id: number,
): ({ ok: true; geplant: boolean; erstattungEur: number; umgesetzt: number; stationenVerlegt: number; stationenEntfernt: number } & SchrittFolgen) | { ok: false; fehler: "unbekannt" | "belegterPlatz" | "ladestation" | "zuKlein" } {
  const { hof } = plan;
  if (!hof.bauteile.some((b) => b.id === id)) return { ok: false, fehler: "unbekannt" };
  const belegt = geplanteBelegung(plan, k);
  const abriss = planeAbriss(hof, id, belegt, k.ctx);
  // Ohne Station auf einer Fläche liegt es immer an einem Bus
  if (!abriss) return { ok: false, fehler: hof.bauteile.some((b) => b.stationen?.length) && planeAbriss(ohneStationen(hof), id, belegt, k.ctx) ? "ladestation" : "belegterPlatz" };
  if (!teilabrissLaesstMindestmass(hof, id, k.ctx)) return { ok: false, fehler: "zuKlein" };
  return schritt(plan, k.ctx.cfg, (davor) => {
    for (const [busId, nach] of abriss.umzug) versetze(plan, k, busId, nach);
    const vorher = planKosten(plan, k.gebaut, k.ctx.cfg).erstattungEur;
    wendeAbrissAn(hof, id, abriss);
    abreissen(hof, ohneGrenze(), id, k.ctx.cfg);
    const stationen = [...(abriss.stationen?.values() ?? [])], folgen = loese(plan, k, davor, belegt, abriss);
    return {
      ok: true, geplant: !k.gebaut.bauteile.some((b) => b.id === id), erstattungEur: cent(planKosten(plan, k.gebaut, k.ctx.cfg).erstattungEur - vorher), umgesetzt: anzahlUmgesetzt(abriss.umzug, belegt),
      stationenVerlegt: stationen.filter((x) => x).length, stationenEntfernt: stationen.filter((x) => !x).length, ...folgen,
    };
  });
}

/**
 * Was der Abriss eines Teils beim Kauf bringt, für den Knopf im Editor: die Hälfte des gebauten Teils und jeder gekauften
 * Ladestation, die jetzt noch auf ihm steht, auch über der Fuge zum Nachbarn. Bei der Halle, was ein Abriss an einer Kopie
 * ergibt: Welche Stationen danach noch Platz haben, hängt vom Rest ab.
 */
export function abrissErstattungEur(plan: HofPlan, k: PlanKontext, id: number, a: HofAnalyse): number {
  const b = plan.hof.bauteile.find((x) => x.id === id), v = a.verbundVon.get(id);
  if (!b || !v) return 0;
  if (a.hallenStationen.has(v.id)) {
    const e = planReisseAb({ ...plan, hof: structuredClone(plan.hof), umzuege: structuredClone(plan.umzuege), schritte: [] }, k, id);
    if (e.ok) return e.erstattungEur;
  }
  const gekauft = gekaufteStationen(k.gebaut), fl = a.flaechen.get(v.id);
  const drauf = !fl ? [] : [...fl.stationen].filter(([nr, s]) => gekauft.has(s.id) && ueberlappt(fl.muster.plaetze[nr - 1], b)).map(([, s]) => s);
  const teil = k.gebaut.bauteile.some((x) => x.id === id);
  const stand: Bauteil = { ...b, stationen: drauf, hallenStationen: [] };
  if (hatStation(b) && !mitGekaufter(k, id)) delete stand.ladeleistungKw;
  return umbauEur([stand], teil ? [] : [{ ...b, stationen: [], hallenStationen: [] }], k.ctx.cfg).erstattungEur;
}

export function planKaufeZu(plan: HofPlan, k: PlanKontext, s: Seite, m: number): ({ ok: true; kostenEur: number } & SchrittFolgen) | { ok: false; fehler: ZukaufFehler } {
  return schritt(plan, k.ctx.cfg, (davor) => {
    const belegt = geplanteBelegung(plan, k), e = zukaufenMitBelegung(plan.hof, ohneGrenze(), s, m, k.grundstueck, belegt, k.ctx);
    return e.ok ? { ok: true, kostenEur: e.kostenEur, ...loese(plan, k, davor, belegt, e) } : { ok: false, fehler: e.fehler };
  });
}

/** Platzgröße oder Aufstellung ändern, kostenlos. Vor weniger Plätzen warnt der Editor mit `planeFlaechenAenderung(plan.hof, …)`. */
export function planAendereFlaeche(
  plan: HofPlan, k: PlanKontext, id: number, wahl: FlaechenWahl,
): ({ ok: true } & SchrittFolgen) | { ok: false; fehler: "unbekannt" | "belegterPlatz" | "ladestation" | "keinPlatz" | "zuKlein" } | { ok: false; fehler: "tiefe"; tiefen: [number, number] } {
  const folge = planeFlaechenAenderung(plan.hof, id, wahl, k.ctx);
  if (!folge) return { ok: false, fehler: "unbekannt" };
  // Diese Größe passt hier nie, mit oder ohne Busse
  if (folge.tiefen) return { ok: false, fehler: "tiefe", tiefen: folge.tiefen };
  return schritt(plan, k.ctx.cfg, (davor) => {
    const belegt = geplanteBelegung(plan, k);
    // Der Grund "Bus oder Ladestation verlöre den Platz" geht vor
    if (!aendereFlaeche(structuredClone(plan.hof), id, wahl, belegt, k.ctx)) return { ok: false, fehler: aendereFlaeche(ohneStationen(plan.hof), id, wahl, belegt, k.ctx) ? "ladestation" : "belegterPlatz" };
    if (folge.gesperrt) return { ok: false, fehler: folge.zuKlein ? "zuKlein" : "keinPlatz" };
    aendereFlaeche(plan.hof, id, wahl, belegt, k.ctx);
    return { ok: true, ...loese(plan, k, davor, belegt) };
  });
}

export function planSetzeLadeleistung(plan: HofPlan, k: PlanKontext, ort: StationsOrt, kw: number): boolean {
  // In der Halle gilt eine Leistung für den ganzen Verbund
  const halle = typeof ort === "number" ? hallenVerbuende(plan.hof, k.ctx).find((v) => v.teile.includes(ort)) : undefined;
  return schritt(plan, k.ctx.cfg, () => (halle?.teile ?? [ort]).map((o) => setzeLadeleistung(plan.hof, o, kw, k.ctx.cfg)).some((ok) => ok));
}

/**
 * Gekaufte Stationen, die der Hallen-Verbund `teile` im Plan nicht mehr hat: Sie standen im gebauten Hof in derselben Halle.
 * Beim Erhöhen kommen sie zuerst und kostenlos zurück. `halle` sind die Teile ihrer gebauten Halle.
 */
export function ausgebautInHalle(plan: HofPlan, gebaut: Betriebshof, teile: readonly number[], ctx: HofKontext): { id: number; teil: number; kw: number; halle: number[] }[] {
  const da = gekaufteInHallen(plan.hof);
  return hallenVerbuende(gebaut, ctx)
    .filter((v) => v.teile.some((id) => teile.includes(id)))
    .flatMap((v) => gebaut.bauteile.filter((b) => v.teile.includes(b.id)).flatMap((b) => (b.hallenStationen ?? []).filter((id) => !da.has(id)).map((id) => ({ id, teil: b.id, kw: b.ladeleistungKw!, halle: v.teile }))))
    .sort((p, q) => p.id - q.id);
}

/**
 * Plant die Anzahl der Ladestationen im Hallen-Verbund des Teils `id` (A3d-25), höchstens so viele wie seine Plätze. Beide
 * Beträge sind die Änderung der Plansumme: `kostenEur` sinkt, wenn nur geplante wegfallen, `erstattungEur`, wenn gekaufte bleiben.
 */
export function planSetzeHallenStationen(
  plan: HofPlan, k: PlanKontext, id: number, anzahl: number,
): { ok: true; anzahl: number; kostenEur: number; erstattungEur: number } | { ok: false; fehler: "unbekannt" | "ungueltig" } | { ok: false; fehler: "zuViele"; hoechstens: number } {
  const { ctx, gebaut } = k, a = analysiereHof(plan.hof, ctx), v = a.verbundVon.get(id);
  if (v?.typ !== "halle") return { ok: false, fehler: "unbekannt" };
  if (!Number.isInteger(anzahl) || anzahl < 0) return { ok: false, fehler: "ungueltig" };
  const hoechstens = hoechstensStationen(a, v);
  if (anzahl > hoechstens) return { ok: false, fehler: "zuViele", hoechstens };
  return schritt(plan, ctx.cfg, () => {
    const vorher = planKosten(plan, gebaut, ctx.cfg);
    setzeHallenStationen(plan.hof, a, v, anzahl, ctx, ausgebautInHalle(plan, gebaut, v.teile, ctx));
    const nachher = planKosten(plan, gebaut, ctx.cfg);
    return { ok: true, anzahl, kostenEur: cent(nachher.neuEur - vorher.neuEur), erstattungEur: cent(nachher.erstattungEur - vorher.erstattungEur) };
  });
}

/** Der einzelne Stellplatz im gebauten Hof, wenn er dort schon eine gekaufte Ladestation hat. */
const mitGekaufter = (k: PlanKontext, ort: StationsOrt) => k.gebaut.bauteile.find((b) => b.id === ort && hatStation(b));

/**
 * Gekaufte Stationen, deren Ausbau auf einer Fläche geplant ist, mit dem Platz, an dem der Ausbau sich zurücknehmen lässt:
 * dort, wo sie zuletzt standen, auch wenn sie im Plan vorher nachgerückt waren. Den Platz nennt der Verlauf; reicht er nicht
 * so weit zurück, gilt der gebaute Hof. Ist ein Teil unter dem Platz seitdem neu, war es ein Abriss und kein Ausbau.
 */
export function ausgebauteStationen(plan: HofPlan, gebaut: Betriebshof, a: HofAnalyse): { station: Ladestation; platz: FlaechenPlatz }[] {
  const da = new Set(plan.hof.bauteile.flatMap((b) => b.stationen ?? []).map((s) => s.id));
  const fehlt = new Map([...gekaufteStationen(gebaut)].filter(([id]) => !da.has(id)));
  const out: { station: Ladestation; platz: FlaechenPlatz }[] = [], neuere = new Set<number>();
  const nimm = (id: number, { x, y }: { x: number; y: number }) => {
    const station = { ...fehlt.get(id)!, x, y }, teil = flaechenTeilAn(plan.hof, x, y);
    fehlt.delete(id);
    const platz = teil && platzAn(a.flaechen.get(a.verbundVon.get(teil.id)!.id)!.muster, x, y);
    if (!platz || plan.hof.bauteile.some((b) => neuere.has(b.id) && ueberlappt(b, platz)) || out.some((p) => p.platz === platz)) return;
    if (!teil.stationen?.some((s) => Math.abs(s.x - x) < 1e-6 && Math.abs(s.y - y) < 1e-6)) out.push({ station, platz });
  };
  for (const s of fehlt.size ? [...plan.schritte].reverse() : []) {
    for (const [, b] of s.alt) for (const x of b.stationen ?? []) if (fehlt.has(x.id)) nimm(x.id, x);
    for (const id of s.neu) neuere.add(id);
  }
  if (fehlt.size) for (const b of plan.hof.bauteile) if (!gebaut.bauteile.some((x) => x.id === b.id)) neuere.add(b.id);
  for (const [id, s] of [...fehlt]) nimm(id, s);
  return out;
}

/**
 * Plant eine Ladestation am Stellplatz oder an einem Platz einer Fläche (A3d-25). War dort der Ausbau einer gekauften
 * geplant, bleibt sie mit ihrer Leistung einfach drin, das kostet nichts. Auf einer Fläche ohne Weg bekommt ein nicht
 * erreichbarer Platz keine neue Station (A3d-28).
 */
export function planBaueLadestation(plan: HofPlan, k: PlanKontext, ort: StationsOrt): { ok: true; kostenEur: number } | { ok: false; fehler: "unbekannt" | "vorhanden" | "nichtErreichbar" } {
  return schritt(plan, k.ctx.cfg, () => {
    let alt: { kw?: number; id?: number } | null = null, ziel = ort;
    if (typeof ort === "number") {
      const b = mitGekaufter(k, ort);
      if (b) alt = { kw: b.ladeleistungKw };
    } else {
      const a = analysiereHof(plan.hof, k.ctx), teil = flaechenTeilAn(plan.hof, ort.x, ort.y);
      const fl = teil && a.flaechen.get(a.verbundVon.get(teil.id)!.id)!, platz = fl && platzAn(fl.muster, ort.x, ort.y);
      if (!platz) return { ok: false, fehler: "unbekannt" };
      const war = ausgebauteStationen(plan, k.gebaut, a).find((x) => x.platz === platz);
      if (!war && fl.ohneWeg && !platzErreichbar(fl, platz) && !fl.stationen.has(platz.nr)) return { ok: false, fehler: "nichtErreichbar" };
      if (war) alt = { kw: war.station.ladeleistungKw, id: war.station.id };
      ziel = war?.station ?? { x: platz.x, y: platz.y };
    }
    const e = baueLadestation(plan.hof, ohneGrenze(), ziel, k.ctx.cfg, alt ?? {});
    if (e.ok) return { ok: true, kostenEur: alt ? 0 : e.kostenEur };
    return { ok: false, fehler: e.fehler === "vorhanden" ? "vorhanden" : "unbekannt" };
  });
}

/**
 * Plant den Ausbau. `geplant`: Die Station war noch nicht gekauft und kostet nichts, sonst nennt `erstattungEur`, was der
 * Ausbau beim Kauf bringt. Schutzmerkmale, die nur sie brauchte, löst erst der nächste Schritt: Sonst gäbe es ihren Platz
 * womöglich gleich nicht mehr, und der Ausbau ließe sich dort nicht zurücknehmen.
 */
export function planBaueLadestationAus(plan: HofPlan, k: PlanKontext, ort: StationsOrt): { ok: true; geplant: boolean; erstattungEur: number } | { ok: false; fehler: "unbekannt" } {
  return schritt(plan, k.ctx.cfg, () => {
    const vorher = planKosten(plan, k.gebaut, k.ctx.cfg).erstattungEur;
    if (baueLadestationAus(plan.hof, ohneGrenze(), ort, k.ctx.cfg) === null) return { ok: false, fehler: "unbekannt" };
    const erstattungEur = cent(planKosten(plan, k.gebaut, k.ctx.cfg).erstattungEur - vorher);
    return { ok: true, geplant: erstattungEur === 0, erstattungEur };
  });
}

/** Platz, an dem eine Ladestation stehen kann (A3d-30): ein einzelner Stellplatz oder ein Platz einer Stellplatzfläche, mit und ohne Weg. */
export interface StationsPlatz {
  ort: StationsOrt;
  r: Rechteck;
  /** Id des Verbunds, zu dem er gehört. */
  verbund: number;
  erreichbar: boolean;
  ausgeruestet: boolean;
}

/** Alle Plätze für Ladestationen in der Reihenfolge der Verbünde und Nummern. In der Halle gilt eine Anzahl (A3d-25). */
export function stationsPlaetze(hof: Betriebshof, a: HofAnalyse): StationsPlatz[] {
  return a.verbuende.flatMap(({ id, typ }): StationsPlatz[] => {
    if (typ === "stellplatz") {
      const b = hof.bauteile.find((x) => x.id === id)!;
      return [{ ort: id, r: { x: b.x, y: b.y, b: b.b, t: b.t }, verbund: id, erreichbar: a.verbunden.has(id), ausgeruestet: hatStation(b) }];
    }
    const fl = a.flaechen.get(id);
    return !fl ? [] : fl.muster.plaetze.map((pl) => ({ ort: { x: pl.x, y: pl.y }, r: { x: pl.x, y: pl.y, b: pl.b, t: pl.t }, verbund: id, erreichbar: platzErreichbar(fl, pl), ausgeruestet: fl.stationen.has(pl.nr) }));
  });
}

/** Was eine Mehrfachauswahl ergäbe: neue Stationen, kostenlos zurückgenommene Ausbauten und übersprungene Plätze je Grund. */
export interface StationenFolge {
  neu: StationsOrt[];
  zurueck: StationsOrt[];
  vorhanden: number;
  nichtErreichbar: number;
  kostenEur: number;
}

/** Schlüssel eines Platzes: Id des Stellplatzes oder Lage auf der Fläche. */
const ortSchluessel = (o: StationsOrt): string => (typeof o === "number" ? String(o) : [o.x, o.y].map((v) => Math.round(v * 1e4)).join());

/**
 * Folgen des gemeinsamen Einbaus (A3d-30), null bei einem unbekannten Platz. Nicht erreichbare Plätze bekommen auf keiner
 * Flächenart eine neue Station. War dort der Ausbau einer gekauften geplant, bleibt sie wie beim einzelnen Einbau.
 */
export function pruefeLadestationen(plan: HofPlan, k: PlanKontext, orte: readonly StationsOrt[]): StationenFolge | null {
  return ermittleStationen(plan, k, orte)?.folge ?? null;
}
/** Dazu `alte`: Ort, Leistung und Id der gekauften Stationen, die zurückkommen. */
function ermittleStationen(plan: HofPlan, k: PlanKontext, orte: readonly StationsOrt[]): { folge: StationenFolge; alte: { ort: StationsOrt; kw?: number; id?: number }[] } | null {
  const a = analysiereHof(plan.hof, k.ctx), alte: { ort: StationsOrt; kw?: number; id?: number }[] = [];
  const plaetze = new Map(stationsPlaetze(plan.hof, a).map((p) => [ortSchluessel(p.ort), p]));
  const ausgebaut = new Map(ausgebauteStationen(plan, k.gebaut, a).map((x) => [ortSchluessel(x.platz), x.station]));
  const f: StationenFolge = { neu: [], zurueck: [], vorhanden: 0, nichtErreichbar: 0, kostenEur: 0 };
  for (const s of new Set(orte.map(ortSchluessel))) {
    const p = plaetze.get(s), station = ausgebaut.get(s), gekauft = p && mitGekaufter(k, p.ort);
    if (!p) return null;
    if (p.ausgeruestet) f.vorhanden++;
    else if (station || gekauft) {
      f.zurueck.push(p.ort);
      alte.push(station ? { ort: station, kw: station.ladeleistungKw, id: station.id } : { ort: p.ort, kw: gekauft!.ladeleistungKw });
    } else if (p.erreichbar) f.neu.push(p.ort);
    else f.nichtErreichbar++;
  }
  f.kostenEur = cent(f.neu.length * k.ctx.cfg.ladestationEur);
  return { folge: f, alte };
}

/** Plant Ladestationen an allen Plätzen in einem Schritt (A3d-30). `kw` gilt für die neuen, vorhandene und zurückgenommene behalten ihre Leistung. */
export function planBaueLadestationen(plan: HofPlan, k: PlanKontext, orte: readonly StationsOrt[], kw: number): ({ ok: true } & StationenFolge) | { ok: false; fehler: "unbekannt" | "leistung" | "nichts" } {
  const e = ermittleStationen(plan, k, orte), { cfg } = k.ctx;
  if (!e) return { ok: false, fehler: "unbekannt" };
  const { folge: f, alte } = e;
  if (!leistungOk(kw, cfg.ladeleistungKw)) return { ok: false, fehler: "leistung" };
  if (!f.neu.length && !f.zurueck.length) return { ok: false, fehler: "nichts" };
  return schritt(plan, cfg, () => {
    for (const { ort, ...wie } of alte) baueLadestation(plan.hof, ohneGrenze(), ort, cfg, wie);
    for (const o of f.neu) baueLadestation(plan.hof, ohneGrenze(), o, cfg, { kw });
    return { ok: true, ...f };
  });
}

export type KaufFehler = "leer" | "hofGeaendert" | "busPlatz" | "geldFehlt";

export interface KaufPruefung {
  kosten: PlanKosten;
  /** Fehlender Betrag; 0, wenn es reicht oder der Kauf nichts kostet, auch bei einem Konto im Minus. */
  fehltEur: number;
  /** Busse, die jetzt einen gültigen Platz haben und ihn durch den Kauf verlören. */
  busse: number[];
  /** Wichtigster Grund, der gegen den Kauf spricht, oder null. */
  fehler: KaufFehler | null;
}

/**
 * Lässt sich der Plan jetzt kaufen? Geprüft wird mit den Bussen, wie sie jetzt stehen: Zwischendurch können welche
 * gekauft, verkauft oder umgesetzt worden sein. Ein Bus, der schon im gebauten Hof keinen gültigen Platz hat (nach einem
 * Zukauf ohne neues Tor), sperrt nicht, sonst käme er nie wieder zu einem.
 */
export function pruefePlanKauf(plan: HofPlan, kasse: Kasse, k: PlanKontext): KaufPruefung {
  const { cfg } = k.ctx, belegt = k.belegung;
  const kosten = planKosten(plan, k.gebaut, cfg);
  const fehltEur = kosten.summeEur > 0 ? Math.max(0, cent(kosten.summeEur - kasse.kontostandEur)) : 0;
  let busse: number[] = [];
  if (belegt.length) {
    const nachher = geplanteBelegung(plan, k), an = analysiereHof(plan.hof, k.ctx);
    const ohne = nachher.filter((b) => !platzFrei(plan.hof, an, nachher, b.mass, b.platz, cfg, b.busId));
    if (ohne.length) {
      const jetzt = analysiereHof(k.gebaut, k.ctx);
      busse = ohne.map((b) => belegt.find((x) => x.busId === b.busId)!).filter((b) => platzFrei(k.gebaut, jetzt, belegt, b.mass, b.platz, cfg, b.busId)).map((b) => b.busId);
    }
  }
  const fehler = !passtZumHof(plan, k.gebaut) ? "hofGeaendert" : planLeer(plan, k.gebaut) ? "leer" : busse.length ? "busPlatz" : fehltEur > 0 ? "geldFehlt" : null;
  return { kosten, fehltEur, busse, fehler };
}

/**
 * Kauft den Plan: bucht die Summe einmal, macht den geplanten Hof zum gebauten (dasselbe Objekt), stellt die Busse auf
 * ihre neuen Plätze und leert den Plan samt Verlauf. Spricht etwas dagegen, ändert sich nichts. `busse` ist der Fuhrpark.
 */
export function kaufePlan(
  plan: HofPlan, kasse: Kasse, busse: readonly { id: number; platz: PlatzRef }[], k: PlanKontext,
): { ok: true; kosten: PlanKosten } | { ok: false; fehler: KaufFehler; pruefung: KaufPruefung } {
  const pruefung = pruefePlanKauf(plan, kasse, k);
  if (pruefung.fehler) return { ok: false, fehler: pruefung.fehler, pruefung };
  const plaetze = new Map(geplanteBelegung(plan, k).map((b) => [b.busId, b.platz]));
  for (const b of busse) {
    const neu = plaetze.get(b.id);
    if (neu && !gleicherOrt(neu, b.platz)) b.platz = neu;
  }
  Object.assign(k.gebaut, structuredClone(plan.hof));
  kasse.kontostandEur = cent(kasse.kontostandEur - pruefung.kosten.summeEur);
  verwerfePlan(plan, k.gebaut);
  return { ok: true, kosten: pruefung.kosten };
}

// Speichern und Laden: ein optionales Feld im Spielstand

export class PlanLadeFehler extends Error {}

export const serialisierePlan = (p: HofPlan): string => JSON.stringify(p);

const zahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function ladePlatz(p: PlatzRef | undefined): PlatzRef {
  if (p && zahl(p.id)) {
    if (p.art === "stellplatz" || p.art === "halle") return { art: p.art, id: p.id };
    if (p.art === "flaeche" && zahl(p.x) && zahl(p.y)) return { art: "flaeche", id: p.id, x: p.x, y: p.y };
  }
  throw new PlanLadeFehler(`Platz ungültig: ${JSON.stringify(p)}`);
}

function ladeUmzuege(l: Umzug[]): Umzug[] {
  return l.map((u) => {
    if (!zahl(u.busId)) throw new PlanLadeFehler("Umzug ohne Bus");
    return { busId: u.busId, von: ladePlatz(u.von), nach: ladePlatz(u.nach) };
  });
}

/**
 * Lädt einen Plan zum gebauten Hof. Wirft bei jedem Fehler. Der Verlauf wird einmal ganz zurückgenommen: Jeder Stand
 * darin muss ein gültiger Hof sein und zum gebauten passen, sonst könnte Rückgängig später den Plan zerstören.
 */
export function ladePlan(json: string, gebaut: Betriebshof): HofPlan {
  const o = JSON.parse(json) as HofPlan;
  const plan: HofPlan = {
    hof: ladeHof(o.hof),
    umzuege: ladeUmzuege(o.umzuege),
    schritte: o.schritte.map((s) => ({
      neu: s.neu.map(Number),
      alt: s.alt.map(([i, b]): [number, Bauteil] => [i, ohneUngueltigeGasse(b)]),
      ...(s.grundstueck ? { grundstueck: { flaeche: { ...s.grundstueck.flaeche }, kaufpreisEur: s.grundstueck.kaufpreisEur } } : {}),
      ...(s.umzuege ? { umzuege: ladeUmzuege(s.umzuege) } : {}),
    })),
    basis: { naechsteId: o.basis.naechsteId, kaufpreisEur: o.basis.kaufpreisEur },
  };
  const probe = structuredClone(plan);
  do {
    if (!passtZumHof({ ...probe, hof: ladeHof(probe.hof) }, gebaut)) throw new PlanLadeFehler("Der Plan passt nicht zum Betriebshof");
  } while (planZurueck(probe));
  return plan;
}
