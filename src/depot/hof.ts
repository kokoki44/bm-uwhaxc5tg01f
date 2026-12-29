import type { Bus } from "../catalog/katalog";
import { config, type BetriebshofConfig, type GrundstueckConfig } from "../config";
import type { LonLat } from "../world/geo";
import { enthaelt, flaecheM2, kontakt, kurzLang, ueberlappt, type Rechteck, type Seite } from "./rechteck";
import type { Aufstellung, Reihen } from "./stellflaeche";

/** Alle Bauteile der Bauteiltabelle im Konzept. Alle sind von Anfang an baubar. */
export const BAUTEIL_TYPEN = [
  "tor", "fahrweg", "stellplatz", "stellflaeche", "halle", "werkstatt", "waschanlage", "lager",
  "buero", "tankstelle", "ladeplatz", "toilette", "kueche", "pausenraum",
] as const;
export type BauteilTyp = (typeof BAUTEIL_TYPEN)[number];

/** Flächen, auf denen Busse fahren. */
export const BEFAHRBAR: readonly BauteilTyp[] = ["tor", "fahrweg"];
/** Ein Bus pro Platz, Zufahrt über eine Stirnseite (kurze Seite). */
export const BUSPLATZ: readonly BauteilTyp[] = ["stellplatz", "ladeplatz"];
/** Gebäude und Anlagen, in die ein Bus hineinfährt. */
export const BUSANLAGE: readonly BauteilTyp[] = ["werkstatt", "waschanlage", "tankstelle"];
/** Räume ohne Busverkehr; sie hängen an Fahrweg, Tor oder an einem verbundenen Gebäude. */
export const RAUM: readonly BauteilTyp[] = ["buero", "lager", "toilette", "kueche", "pausenraum"];
/** Gebäude, an die Räume anschließen dürfen. */
export const GEBAEUDE: readonly BauteilTyp[] = ["halle", "werkstatt", "waschanlage", ...RAUM];

export interface Bauteil extends Rechteck {
  id: number;
  typ: BauteilTyp;
  /** Vom Spieler eingestellte Ladeleistung. Der Ladeplatz hat immer eine, der Stellplatz nur mit Ladestation (A3d-25). */
  ladeleistungKw?: number;
  /** Nur bei der Stellplatzfläche (A3d-7, A3d-9): Platzmaß (Breite und Länge inklusive Seitenabstand und Rangierraum) und Aufstellung. */
  platzKurzM?: number;
  platzLangM?: number;
  aufstellung?: Aufstellung;
  /** Angebautes Teil, das nicht verschmilzt, weil sich sonst belegte Plätze verschieben würden (A3d-17). */
  eigenstaendig?: boolean;
  /**
   * Nur bei der Stellplatzfläche: Richtung der Reihen ihres Verbunds, festgehalten, weil sich sonst belegte Plätze
   * verschieben würden (A3d-17). Ein Teil allein folgt immer seiner eigenen langen Seite.
   */
  reihenFest?: Reihen;
}

/** Einstellungen einer Stellplatzfläche beim Bau. */
export interface FlaechenWahl {
  platzKurzM: number;
  platzLangM: number;
  aufstellung: Aufstellung;
}

/** Standard bei leerem Fuhrpark (A3d-7): Platzmaß des Standardbusses aus der Konfiguration, Aufstellung senkrecht. */
export function standardFlaeche(cfg: BetriebshofConfig): FlaechenWahl {
  const p = platzbedarf(cfg.stellflaeche.standardBus, cfg);
  return { platzKurzM: p.kurz, platzLangM: p.lang, aufstellung: "senkrecht" };
}

export interface Grundstueck {
  /** OSM-ID der Gewerbe- oder Industriefläche, auf der das Startgrundstück liegt. */
  standortId: number;
  standortName: string;
  /** Geografische Lage des Hofpunkts (0, 0). Das Grundstück ist nach Norden ausgerichtet. */
  ursprung: LonLat;
  flaeche: Rechteck;
  preisEurM2: number;
  /** Summe aller Grundstückskäufe. */
  kaufpreisEur: number;
}

/** Version 2 (Etappe 3d): Stellplatzfläche mit Platzmaß und Aufstellung. Version 1 lädt unverändert. */
export interface Betriebshof {
  version: 1 | 2;
  grundstueck: Grundstueck;
  bauteile: Bauteil[];
  naechsteId: number;
}

/** Maße eines Busses aus dem Katalog, in Metern. */
export interface BusMass {
  laengeM: number;
  breiteM: number;
  bauart?: string;
}

export interface HofKontext {
  cfg: BetriebshofConfig;
  /** Nutzbare Busse aus dem Katalog (nur Maße). Bestimmen die Mindestmaße von Stell- und Ladeplätzen. */
  busse: BusMass[];
}

/** Konto des Spielers. Käufe sind nur mit ausreichendem Kontostand möglich (Konto darf durch Käufe nicht ins Minus). */
export interface Kasse {
  kontostandEur: number;
}

const cent = (x: number) => Math.round(x * 100) / 100;

/** Maße der nutzbaren Katalogmodelle in Metern (Straßenbahnen ausgenommen, sie stehen nicht im Betriebshof). */
export function busMasseAusKatalog(modelle: Pick<Bus, "laenge_mm" | "breite_mm" | "bauart" | "fahrzeugart">[]): BusMass[] {
  return modelle
    .filter((m) => m.fahrzeugart !== "Tram" && m.laenge_mm && m.breite_mm)
    .map((m) => ({ laengeM: m.laenge_mm! / 1000, breiteM: m.breite_mm! / 1000, bauart: m.bauart ?? "" }));
}

/** Kleinster Bus: kürzeste Länge und schmalste Breite im Katalog. */
export function kleinsterBus(busse: BusMass[]): BusMass {
  if (!busse.length) throw new Error("Keine Busse im Katalog");
  return { laengeM: Math.min(...busse.map((b) => b.laengeM)), breiteM: Math.min(...busse.map((b) => b.breiteM)) };
}

/** Größte Maße je Bauart (für die Anzeige der Hallenplätze). */
export function groessterJeBauart(busse: BusMass[]): Record<string, BusMass> {
  const out: Record<string, BusMass> = {};
  for (const b of busse) {
    const k = b.bauart ?? "";
    const o = out[k];
    out[k] = { bauart: k, laengeM: Math.max(o?.laengeM ?? 0, b.laengeM), breiteM: Math.max(o?.breiteM ?? 0, b.breiteM) };
  }
  return out;
}

/**
 * Längster Bus des Fuhrparks, bei gleicher Länge der breiteste (Platzgröße "längster Bus im Fuhrpark", A3d-7). Die
 * Platzgröße folgt den Maßen dieses einen Busses (Regression Prüfung 3d, B7).
 */
export function laengsterBus<T extends { laengeM: number; breiteM: number }>(busse: readonly T[]): T | null {
  if (!busse.length) return null;
  return busse.reduce((a, b) => (b.laengeM > a.laengeM || (b.laengeM === a.laengeM && b.breiteM > a.breiteM) ? b : a));
}

/** Platzbedarf eines Busses auf einem Stell- oder Ladeplatz: Länge plus Rangierraum, Breite plus Seitenabstand. */
export const platzbedarf = (bus: BusMass, cfg: BetriebshofConfig): { kurz: number; lang: number } => ({
  kurz: bus.breiteM + cfg.seitenabstandM,
  lang: bus.laengeM + cfg.rangierraumM,
});

/** Mindestmaß (kurze, lange Seite) eines Bauteils. */
export function mindestmass(typ: BauteilTyp, ctx: HofKontext): { kurz: number; lang: number } {
  const bt = ctx.cfg.bauteile[typ];
  if (bt.nachBus) return platzbedarf(kleinsterBus(ctx.busse), ctx.cfg);
  return { kurz: bt.minA, lang: bt.minB };
}

/** Passt Bus X auf Stell- oder Ladeplatz Y? Nur die Maße; ob der Platz frei und erreichbar ist, prüft der Aufrufer. */
export function passtBus(bus: BusMass, platz: { b: number; t: number }, cfg: BetriebshofConfig): boolean {
  const [kurz, lang] = kurzLang(platz);
  const p = platzbedarf(bus, cfg);
  return p.kurz <= kurz + 1e-9 && p.lang <= lang + 1e-9;
}

export function baukostenEur(typ: BauteilTyp, r: { b: number; t: number }, cfg: BetriebshofConfig): number {
  return cent(r.b * r.t * cfg.bauteile[typ].kostenEurM2);
}

/**
 * Ladestationen eines Teils, die zu seinem Preis je m² dazukommen (A3d-25). Beim Ladeplatz steckt sie schon darin. Kosten,
 * Erstattung und Plan rechnen nur mit dieser Zahl, nicht damit, wie das Teil seine Stationen speichert.
 */
export const ladestationen = (b: Bauteil): number => (b.typ === "stellplatz" && b.ladeleistungKw !== undefined ? 1 : 0);

/**
 * Was es kostet und bringt, aus dem Teil `vorher` das Teil `nachher` zu machen (gleiche Id; null: gab oder gibt es nicht).
 * Die einzige Stelle für Baukosten und Erstattungen, für das direkte Bauen und den Plan. Platz und Station werden einzeln
 * auf den Cent gerundet, damit Ausbau und Abriss nacheinander dasselbe bringen wie der Abriss allein.
 */
export function umbauEur(vorher: Bauteil | null, nachher: Bauteil | null, cfg: BetriebshofConfig): { neuEur: number; erstattungEur: number } {
  const teil = (b: Bauteil) => baukostenEur(b.typ, b, cfg), zurueck = (eur: number) => cent(eur * cfg.abrissErstattung);
  const mehr = (nachher ? ladestationen(nachher) : 0) - (vorher ? ladestationen(vorher) : 0);
  return {
    neuEur: cent((nachher && !vorher ? teil(nachher) : 0) + Math.max(0, mehr) * cfg.ladestationEur),
    erstattungEur: cent((vorher && !nachher ? zurueck(teil(vorher)) : 0) + Math.max(0, -mehr) * zurueck(cfg.ladestationEur)),
  };
}

export function neuerHof(g: Grundstueck): Betriebshof {
  return { version: 2, grundstueck: g, bauteile: [], naechsteId: 1 };
}

export type BauFehler = "ungueltigeMasse" | "zuKlein" | "ausserhalb" | "ueberlappung" | "geldFehlt" | "belegterPlatz";

/** Prüft, ob ein Bauteil an dieser Stelle gebaut werden darf (ohne Geld). */
export function pruefeLage(hof: Betriebshof, typ: BauteilTyp, r: Rechteck, ctx: HofKontext, ohneId?: number): BauFehler | null {
  // Ganze Meter: die kleinste Rastergröße ist 1 m
  if (![r.x, r.y, r.b, r.t].every(Number.isInteger) || r.b <= 0 || r.t <= 0) return "ungueltigeMasse";
  // Ein Anbau an ein Teil gleichen Typs darf kleiner als das Mindestmaß sein (A3d-19); der Verbund prüft das Mindestmaß
  if (unterMindestmass(typ, r, ctx) && !istAnbau(hof, typ, r, ctx, ohneId)) return "zuKlein";
  if (!enthaelt(hof.grundstueck.flaeche, r)) return "ausserhalb";
  if (hof.bauteile.some((b) => b.id !== ohneId && ueberlappt(b, r))) return "ueberlappung";
  return null;
}

/** Ist das Rechteck kleiner als das Mindestmaß seines Typs? */
export function unterMindestmass(typ: BauteilTyp, r: Rechteck, ctx: HofKontext): boolean {
  const min = mindestmass(typ, ctx);
  const [kurz, lang] = kurzLang(r);
  return kurz < min.kurz - 1e-9 || lang < min.lang - 1e-9;
}

/** Schließt das Rechteck mit mindestens `verbundKontaktMinM` Kante an ein bestehendes Teil gleichen Typs an, das verschmilzt? */
export function istAnbau(hof: Betriebshof, typ: BauteilTyp, r: Rechteck, ctx: HofKontext, ohneId?: number): boolean {
  if (!ctx.cfg.verbundTypen.includes(typ)) return false;
  return hof.bauteile.some((b) => {
    if (b.id === ohneId || b.typ !== typ) return false;
    const k = kontakt(r, b);
    return !!k && k.bis - k.von >= ctx.cfg.verbundKontaktMinM - 1e-9;
  });
}

export type BauErgebnis = { ok: true; bauteil: Bauteil; kostenEur: number } | { ok: false; fehler: BauFehler };

/** Baut ein Bauteil sofort (keine Bauzeit) und bucht die Kosten ab. */
export function bauen(hof: Betriebshof, kasse: Kasse, typ: BauteilTyp, r: Rechteck, ctx: HofKontext, flaeche?: FlaechenWahl): BauErgebnis {
  const f = pruefeLage(hof, typ, r, ctx);
  if (f) return { ok: false, fehler: f };
  const bauteil: Bauteil = { id: hof.naechsteId, typ, x: r.x, y: r.y, b: r.b, t: r.t };
  if (typ === "ladeplatz") bauteil.ladeleistungKw = ctx.cfg.ladeleistungKw.standard;
  if (typ === "stellflaeche") Object.assign(bauteil, flaeche ?? standardFlaeche(ctx.cfg));
  const kostenEur = umbauEur(null, bauteil, ctx.cfg).neuEur;
  if (kasse.kontostandEur < kostenEur) return { ok: false, fehler: "geldFehlt" };
  hof.naechsteId++;
  hof.bauteile.push(bauteil);
  kasse.kontostandEur = cent(kasse.kontostandEur - kostenEur);
  return { ok: true, bauteil, kostenEur };
}

/** Reißt ein Bauteil samt Ladestation ab und erstattet einen Teil der Baukosten. */
export function abreissen(hof: Betriebshof, kasse: Kasse, id: number, cfg: BetriebshofConfig): number | null {
  const i = hof.bauteile.findIndex((b) => b.id === id);
  if (i < 0) return null;
  const [b] = hof.bauteile.splice(i, 1);
  const erstattung = umbauEur(b, null, cfg).erstattungEur;
  kasse.kontostandEur = cent(kasse.kontostandEur + erstattung);
  return erstattung;
}

const leistungOk = (kw: unknown, grenzen: { min: number; max: number }): kw is number => typeof kw === "number" && kw >= grenzen.min && kw <= grenzen.max;

/** Baut eine Ladestation in einen Stellplatz ein und bucht sie ab. Der Bus darauf bleibt stehen. */
export function baueLadestation(
  hof: Betriebshof, kasse: Kasse, id: number, cfg: BetriebshofConfig, kw = cfg.ladeleistungKw.standard,
): { ok: true; kostenEur: number } | { ok: false; fehler: "unbekannt" | "vorhanden" | "geldFehlt" } {
  const b = hof.bauteile.find((x) => x.id === id);
  if (!b || b.typ !== "stellplatz") return { ok: false, fehler: "unbekannt" };
  if (ladestationen(b)) return { ok: false, fehler: "vorhanden" };
  const kostenEur = umbauEur(b, { ...b, ladeleistungKw: kw }, cfg).neuEur;
  if (kasse.kontostandEur < kostenEur) return { ok: false, fehler: "geldFehlt" };
  b.ladeleistungKw = kw;
  kasse.kontostandEur = cent(kasse.kontostandEur - kostenEur);
  return { ok: true, kostenEur };
}

/** Baut die Ladestation eines Stellplatzes aus und erstattet einen Teil ihrer Kosten; null, wenn er keine hat. */
export function baueLadestationAus(hof: Betriebshof, kasse: Kasse, id: number, cfg: BetriebshofConfig): number | null {
  const b = hof.bauteile.find((x) => x.id === id);
  if (!b || !ladestationen(b)) return null;
  const vorher = { ...b };
  delete b.ladeleistungKw;
  const erstattung = umbauEur(vorher, b, cfg).erstattungEur;
  kasse.kontostandEur = cent(kasse.kontostandEur + erstattung);
  return erstattung;
}

/** Leistung eines Ladeplatzes oder einer Ladestation einstellen. Wirkt nur auf die Ladedauer. */
export function setzeLadeleistung(hof: Betriebshof, id: number, kw: number, cfg: BetriebshofConfig): boolean {
  const b = hof.bauteile.find((x) => x.id === id);
  if (!b || !(b.typ === "ladeplatz" || ladestationen(b)) || !leistungOk(kw, cfg.ladeleistungKw)) return false;
  b.ladeleistungKw = Math.round(kw);
  return true;
}

export type ZukaufFehler = "ungueltig" | "zuGross" | "seitenverhaeltnis" | "geldFehlt";

/** Hält das Rechteck das höchste Seitenverhältnis ein (lange Seite höchstens max mal die kurze)? */
export function seitenverhaeltnisOk(r: { b: number; t: number }, max: number): boolean {
  return Math.max(r.b, r.t) <= max * Math.min(r.b, r.t) + 1e-9;
}

/** Neue Grundstücksfläche, wenn Seite s um m Meter verlängert wird. */
export function erweitert(f: Rechteck, s: Seite, m: number): Rechteck {
  if (s === "n") return { x: f.x, y: f.y - m, b: f.b, t: f.t + m };
  if (s === "s") return { x: f.x, y: f.y, b: f.b, t: f.t + m };
  if (s === "w") return { x: f.x - m, y: f.y, b: f.b + m, t: f.t };
  return { x: f.x, y: f.y, b: f.b + m, t: f.t };
}

export function zukaufKostenEur(hof: Betriebshof, s: Seite, m: number): number {
  const f = hof.grundstueck.flaeche;
  return cent((flaecheM2(erweitert(f, s, m)) - flaecheM2(f)) * hof.grundstueck.preisEurM2);
}

/** Kauft angrenzende Fläche zu: verlängert eine Seite, zum Preis der Lage, bis höchstens zur Höchstfläche (10 Hektar). */
export function zukaufen(hof: Betriebshof, kasse: Kasse, s: Seite, m: number, g: GrundstueckConfig): { ok: true; kostenEur: number } | { ok: false; fehler: ZukaufFehler } {
  if (!Number.isInteger(m) || m < 1) return { ok: false, fehler: "ungueltig" };
  const neu = erweitert(hof.grundstueck.flaeche, s, m);
  if (flaecheM2(neu) > g.hoechstflaecheM2) return { ok: false, fehler: "zuGross" };
  // Abgelehnt wird nur, was die Grenze überschreitet; ein Zukauf, der ein zu schmales Grundstück verbessert, bleibt erlaubt.
  const verhaeltnis = (r: Rechteck) => Math.max(r.b, r.t) / Math.min(r.b, r.t);
  if (!seitenverhaeltnisOk(neu, g.maxSeitenverhaeltnis) && verhaeltnis(neu) >= verhaeltnis(hof.grundstueck.flaeche) - 1e-12)
    return { ok: false, fehler: "seitenverhaeltnis" };
  const kostenEur = zukaufKostenEur(hof, s, m);
  if (kasse.kontostandEur < kostenEur) return { ok: false, fehler: "geldFehlt" };
  hof.grundstueck.flaeche = neu;
  hof.grundstueck.kaufpreisEur = cent(hof.grundstueck.kaufpreisEur + kostenEur);
  kasse.kontostandEur = cent(kasse.kontostandEur - kostenEur);
  return { ok: true, kostenEur };
}

/** Größte Strecke, um die Seite s noch verlängert werden darf, ohne Höchstfläche oder Seitenverhältnis zu überschreiten. */
export function zukaufHoechstM(hof: Betriebshof, s: Seite, g: GrundstueckConfig): number {
  const f = hof.grundstueck.flaeche;
  // Verlängert wird die Ausdehnung senkrecht zur gewählten Seite; die Seite selbst ("quer") bleibt gleich lang.
  const [quer, laenge] = s === "n" || s === "s" ? [f.b, f.t] : [f.t, f.b];
  const nachFlaeche = Math.floor((g.hoechstflaecheM2 - flaecheM2(f)) / quer);
  const nachVerhaeltnis = Math.floor(g.maxSeitenverhaeltnis * quer + 1e-9) - laenge;
  return Math.max(0, Math.min(nachFlaeche, nachVerhaeltnis));
}

// Speichern und Laden (Kriterium 13). Das Format trägt eine Version, damit alte Stände ladbar bleiben.

export class HofLadeFehler extends Error {}

export function serialisiereHof(h: Betriebshof): string {
  return JSON.stringify(h);
}

export function ladeHof(json: string | unknown): Betriebshof {
  const o = (typeof json === "string" ? JSON.parse(json) : json) as Betriebshof;
  const zahl = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const rechteck = (r: Rechteck | undefined) => !!r && zahl(r.x) && zahl(r.y) && zahl(r.b) && zahl(r.t);
  // Version 1 (bis Etappe 3c-1) hat keine Stellplatzflächen und lädt unverändert (A3d-14)
  if (o?.version !== 1 && o?.version !== 2) throw new HofLadeFehler(`Unbekannte Version des Betriebshofs: ${String(o?.version)}`);
  const g = o.grundstueck;
  if (!g || !rechteck(g.flaeche) || !zahl(g.preisEurM2) || !zahl(g.kaufpreisEur) || !Array.isArray(g.ursprung)) throw new HofLadeFehler("Grundstück fehlt oder ist unvollständig");
  if (!Array.isArray(o.bauteile) || !zahl(o.naechsteId)) throw new HofLadeFehler("Bauteile fehlen");
  const ids = new Set<number>();
  for (const b of o.bauteile) {
    if (!rechteck(b) || !BAUTEIL_TYPEN.includes(b.typ) || !zahl(b.id) || ids.has(b.id) || b.id >= o.naechsteId) throw new HofLadeFehler(`Bauteil ungültig: ${JSON.stringify(b)}`);
    if (b.typ === "stellflaeche" && (!(zahl(b.platzKurzM) && b.platzKurzM! > 0) || !(zahl(b.platzLangM) && b.platzLangM! > 0) || !(b.aufstellung === "senkrecht" || b.aufstellung === "laengs") || !(b.reihenFest === undefined || b.reihenFest === "x" || b.reihenFest === "y")))
      throw new HofLadeFehler(`Stellplatzfläche ungültig: ${JSON.stringify(b)}`);
    if (BUSPLATZ.includes(b.typ) && b.ladeleistungKw !== undefined && !leistungOk(b.ladeleistungKw, config.betriebshof.ladeleistungKw)) throw new HofLadeFehler(`Ladeleistung ungültig: ${JSON.stringify(b)}`);
    ids.add(b.id);
  }
  return {
    version: 2,
    grundstueck: { standortId: g.standortId, standortName: g.standortName, ursprung: [g.ursprung[0], g.ursprung[1]], flaeche: { ...g.flaeche }, preisEurM2: g.preisEurM2, kaufpreisEur: g.kaufpreisEur },
    bauteile: o.bauteile.map((b) => ({
      id: b.id, typ: b.typ, x: b.x, y: b.y, b: b.b, t: b.t,
      ...(b.ladeleistungKw !== undefined ? { ladeleistungKw: b.ladeleistungKw } : {}),
      ...(b.typ === "stellflaeche" ? { platzKurzM: b.platzKurzM, platzLangM: b.platzLangM, aufstellung: b.aufstellung } : {}),
      ...(b.eigenstaendig ? { eigenstaendig: true } : {}),
      ...(b.typ === "stellflaeche" && b.reihenFest ? { reihenFest: b.reihenFest } : {}),
    })),
    naechsteId: o.naechsteId,
  };
}
