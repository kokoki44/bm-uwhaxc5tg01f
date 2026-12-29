import type { BetriebshofConfig, GrundstueckConfig } from "../config";
import {
  aendereFlaeche, anzahlUmgesetzt, baueMitBelegung, loeseMerkmale, planeAbriss, planeFlaechenAenderung, platzFrei, wendeSchutzAn, zukaufenMitBelegung,
  type Belegung, type Geloest, type PlatzRef, type Schutz,
} from "./plaetze";
import { analysiereHof, teilabrissLaesstMindestmass } from "../depot/analyse";
import {
  abreissen, baueLadestation, baueLadestationAus, ladeHof, ladestationen, setzeLadeleistung, umbauEur, type BauFehler, type Bauteil, type BauteilTyp, type Betriebshof, type FlaechenWahl, type HofKontext, type Kasse, type ZukaufFehler,
} from "../depot/hof";
import { enthaelt, flaecheM2, type Rechteck, type Seite } from "../depot/rechteck";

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
  // Auch an einem Teil, das bleibt, kann etwas zu bezahlen sein: ein- oder ausgebaute Ladestationen
  const vorher = new Map(gebaut.bauteile.map((b) => [b.id, b])), nachher = new Map(plan.hof.bauteile.map((b) => [b.id, b]));
  const posten = [...new Set([...vorher.keys(), ...nachher.keys()])].map((id) => umbauEur(vorher.get(id) ?? null, nachher.get(id) ?? null, cfg));
  const neuEur = cent(posten.reduce((s, x) => s + x.neuEur, 0));
  // Der Kaufpreis des Grundstücks enthält jeden Zukauf schon auf den Cent gerundet
  const zukaufEur = cent(plan.hof.grundstueck.kaufpreisEur - gebaut.grundstueck.kaufpreisEur);
  const erstattungEur = cent(posten.reduce((s, x) => s + x.erstattungEur, 0));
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
 * könnte dieselbe Id zwei verschiedene Teile meinen, und die Kosten wären falsch. Auch der Preis des Zukaufs muss stimmen.
 */
export function passtZumHof(plan: HofPlan, gebaut: Betriebshof): boolean {
  const { basis, hof } = plan, g = hof.grundstueck, alt = gebaut.grundstueck;
  if (gebaut.naechsteId !== basis.naechsteId || alt.kaufpreisEur !== basis.kaufpreisEur || hof.naechsteId < basis.naechsteId) return false;
  if (g.standortId !== alt.standortId || g.preisEurM2 !== alt.preisEurM2 || !enthaelt(g.flaeche, alt.flaeche)) return false;
  // Jeder Zukauf geht über ganze Meter und ist auf den Cent gerundet
  const meter = g.flaeche.b - alt.flaeche.b + g.flaeche.t - alt.flaeche.t;
  const soll = (flaecheM2(g.flaeche) - flaecheM2(alt.flaeche)) * alt.preisEurM2;
  if (Math.abs(g.kaufpreisEur - alt.kaufpreisEur - soll) > 0.005 * meter + 1e-4) return false;
  const vorher = new Map(gebaut.bauteile.map((b) => [b.id, b]));
  return hof.bauteile.every((b) => {
    const v = vorher.get(b.id);
    return b.id < basis.naechsteId ? !!v && gleicheLage(b, v) : [b.x, b.y, b.b, b.t].every(Number.isInteger);
  });
}

const gleicherOrt = (a: PlatzRef, b: PlatzRef) =>
  a.art === b.art && a.id === b.id && (a.art !== "flaeche" || b.art !== "flaeche" || (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6));

/**
 * Die Busse, wie sie nach dem Kauf stünden: auf ihrem jetzigen Platz oder dort, wohin der Plan sie versetzt. Reißt der Plan
 * das Teil ab, auf das sich ein Platz bezieht, zählt derselbe Platz auf einem verbleibenden Teil des bisherigen Verbunds
 * (Halle: dieselbe Halle, A3d-18; Stellplatzfläche: dieselbe Lage, A3d-11). Das trifft Busse, die erst nach dem Schritt kamen.
 */
export function geplanteBelegung(plan: HofPlan, k: Pick<PlanKontext, "gebaut" | "belegung" | "ctx">): Belegung[] {
  const { hof } = plan, cfg = k.ctx.cfg;
  const out = k.belegung.map((b): Belegung => {
    const u = plan.umzuege.find((x) => x.busId === b.busId && gleicherOrt(x.von, b.platz));
    return { ...b, platz: { ...(u?.nach ?? b.platz) } };
  });
  if (!out.length) return out;
  const nachher = analysiereHof(hof, k.ctx);
  let vorher: ReturnType<typeof analysiereHof> | null = null;
  for (const b of out) {
    const { platz } = b;
    if (platz.art === "stellplatz" || platzFrei(hof, nachher, out, b.mass, platz, cfg, b.busId)) continue;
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
function schritt<T>(plan: HofPlan, cfg: BetriebshofConfig, tun: () => T): T {
  const vorher = structuredClone(plan.hof), umzuege = structuredClone(plan.umzuege);
  const ergebnis = tun();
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

/** Folgen eines Schritts für die Meldung im Editor: neue Schutzmerkmale und gelöste (A3d-17). */
export type SchrittFolgen = Partial<Schutz> & { geloest: Geloest };

/** Nach jedem Schritt wie bisher im Editor: Merkmale lösen, die keinen Platz mehr schützen, außer den eben gesetzten. */
function loese(plan: HofPlan, k: PlanKontext, schutz: Partial<Schutz> = {}): SchrittFolgen {
  const geloest = loeseMerkmale(plan.hof, geplanteBelegung(plan, k), k.ctx, new Set([...(schutz.getrennt ?? []), ...(schutz.fest?.keys() ?? [])]));
  return { ...(schutz.getrennt ? { getrennt: schutz.getrennt } : {}), ...(schutz.fest ? { fest: schutz.fest } : {}), geloest };
}

export function planBaue(
  plan: HofPlan, k: PlanKontext, typ: BauteilTyp, r: Rechteck, flaeche?: FlaechenWahl,
): ({ ok: true; bauteil: Bauteil; kostenEur: number } & SchrittFolgen) | { ok: false; fehler: BauFehler } {
  return schritt(plan, k.ctx.cfg, () => {
    const e = baueMitBelegung(plan.hof, ohneGrenze(), typ, r, geplanteBelegung(plan, k), k.ctx, flaeche);
    if (!e.ok) return { ok: false, fehler: e.fehler };
    const folgen = loese(plan, k, e);
    return { ok: true, bauteil: plan.hof.bauteile.find((b) => b.id === e.bauteil.id)!, kostenEur: e.kostenEur, ...folgen };
  });
}

/**
 * Entfernt ein Teil aus dem Plan. `geplant`: Es war noch nicht gekauft und kostet nichts; sonst nennt `erstattungEur`, was
 * der Abriss beim Kauf bringt. Bedingungen wie beim Abriss bisher (A3-22, A3d-13, A3d-19).
 */
export function planReisseAb(
  plan: HofPlan, k: PlanKontext, id: number,
): ({ ok: true; geplant: boolean; erstattungEur: number; umgesetzt: number } & SchrittFolgen) | { ok: false; fehler: "unbekannt" | "belegterPlatz" | "zuKlein" } {
  const { hof } = plan;
  if (!hof.bauteile.some((b) => b.id === id)) return { ok: false, fehler: "unbekannt" };
  const belegt = geplanteBelegung(plan, k);
  const abriss = planeAbriss(hof, id, belegt, k.ctx);
  if (!abriss) return { ok: false, fehler: "belegterPlatz" };
  if (!teilabrissLaesstMindestmass(hof, id, k.ctx)) return { ok: false, fehler: "zuKlein" };
  return schritt(plan, k.ctx.cfg, () => {
    for (const [busId, nach] of abriss.umzug) {
      const von = k.belegung.find((b) => b.busId === busId)!.platz;
      plan.umzuege = [...plan.umzuege.filter((u) => u.busId !== busId), { busId, von: { ...von }, nach: { ...nach } }];
    }
    wendeSchutzAn(hof, abriss);
    abreissen(hof, ohneGrenze(), id, k.ctx.cfg);
    const gebaut = k.gebaut.bauteile.find((b) => b.id === id);
    return { ok: true, geplant: !gebaut, erstattungEur: gebaut ? umbauEur(gebaut, null, k.ctx.cfg).erstattungEur : 0, umgesetzt: anzahlUmgesetzt(abriss.umzug, belegt), ...loese(plan, k, abriss) };
  });
}

export function planKaufeZu(plan: HofPlan, k: PlanKontext, s: Seite, m: number): ({ ok: true; kostenEur: number } & SchrittFolgen) | { ok: false; fehler: ZukaufFehler } {
  return schritt(plan, k.ctx.cfg, () => {
    const e = zukaufenMitBelegung(plan.hof, ohneGrenze(), s, m, k.grundstueck, geplanteBelegung(plan, k), k.ctx);
    return e.ok ? { ok: true, kostenEur: e.kostenEur, ...loese(plan, k, e) } : { ok: false, fehler: e.fehler };
  });
}

/** Platzgröße oder Aufstellung ändern, kostenlos. Vor weniger Plätzen warnt der Editor mit `planeFlaechenAenderung(plan.hof, …)`. */
export function planAendereFlaeche(
  plan: HofPlan, k: PlanKontext, id: number, wahl: FlaechenWahl,
): ({ ok: true } & SchrittFolgen) | { ok: false; fehler: "unbekannt" | "belegterPlatz" | "keinPlatz" } {
  const folge = planeFlaechenAenderung(plan.hof, id, wahl, k.ctx);
  if (!folge) return { ok: false, fehler: "unbekannt" };
  return schritt(plan, k.ctx.cfg, () => {
    const belegt = geplanteBelegung(plan, k);
    // Wie im Editor: Der Grund "Bus verlöre seinen Platz" geht vor
    if (folge.gesperrt) return { ok: false, fehler: aendereFlaeche(structuredClone(plan.hof), id, wahl, belegt, k.ctx) ? "keinPlatz" : "belegterPlatz" };
    return aendereFlaeche(plan.hof, id, wahl, belegt, k.ctx) ? { ok: true, ...loese(plan, k) } : { ok: false, fehler: "belegterPlatz" };
  });
}

export function planSetzeLadeleistung(plan: HofPlan, k: PlanKontext, id: number, kw: number): boolean {
  return schritt(plan, k.ctx.cfg, () => setzeLadeleistung(plan.hof, id, kw, k.ctx.cfg));
}

/** Der Stellplatz im gebauten Hof, wenn er dort schon eine gekaufte Ladestation hat. */
const mitGekaufter = (k: PlanKontext, id: number) => k.gebaut.bauteile.find((b) => b.id === id && ladestationen(b) > 0);

/**
 * Plant eine Ladestation am Stellplatz (A3d-25). War der Ausbau einer gekauften geplant, bleibt sie mit ihrer Leistung
 * einfach drin, das kostet nichts.
 */
export function planBaueLadestation(plan: HofPlan, k: PlanKontext, id: number): { ok: true; kostenEur: number } | { ok: false; fehler: "unbekannt" | "vorhanden" } {
  return schritt(plan, k.ctx.cfg, () => {
    const alt = mitGekaufter(k, id), e = baueLadestation(plan.hof, ohneGrenze(), id, k.ctx.cfg, alt?.ladeleistungKw);
    if (e.ok) return { ok: true, kostenEur: alt ? 0 : e.kostenEur };
    return { ok: false, fehler: e.fehler === "vorhanden" ? "vorhanden" : "unbekannt" };
  });
}

/** Plant den Ausbau. `geplant`: Die Station war noch nicht gekauft und kostet nichts, sonst nennt `erstattungEur`, was der Ausbau beim Kauf bringt. */
export function planBaueLadestationAus(plan: HofPlan, k: PlanKontext, id: number): { ok: true; geplant: boolean; erstattungEur: number } | { ok: false; fehler: "unbekannt" } {
  return schritt(plan, k.ctx.cfg, () => {
    const eur = baueLadestationAus(plan.hof, ohneGrenze(), id, k.ctx.cfg), gekauft = !!mitGekaufter(k, id);
    return eur === null ? { ok: false, fehler: "unbekannt" } : { ok: true, geplant: !gekauft, erstattungEur: gekauft ? eur : 0 };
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
      alt: s.alt.map(([i, b]): [number, Bauteil] => [i, b]),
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
