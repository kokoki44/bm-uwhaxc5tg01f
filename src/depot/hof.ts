import type { Bus } from "../catalog/katalog";
import { config, type BetriebshofConfig, type GrundstueckConfig } from "../config";
import type { LonLat } from "../world/geo";
import { enthaelt, flaecheM2, kontakt, kurzLang, ueberlappt, type Rechteck, type Seite } from "./rechteck";
import { reihenOhneWeg, type Aufstellung, type Reihen } from "./stellflaeche";

/** Alle Bauteile, die ein Hof haben kann. */
export const BAUTEIL_TYPEN = [
  "tor", "fahrweg", "stellplatz", "stellflaeche", "halle", "werkstatt", "waschanlage", "lager",
  "buero", "tankstelle", "ladeplatz", "toilette", "kueche", "pausenraum",
] as const;
export type BauteilTyp = (typeof BAUTEIL_TYPEN)[number];
/**
 * Bauteile der Bauteiltabelle im Konzept, alle von Anfang an baubar: die Werkzeugliste des Editors. Der Ladeplatz fehlt,
 * seit Plätze Ladestationen haben; schon gebaute und geplante bleiben nutzbar (A3d-26).
 */
export const BAUBAR: readonly BauteilTyp[] = BAUTEIL_TYPEN.filter((typ) => typ !== "ladeplatz");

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

/** Ladestation an einem Platz einer Stellplatzfläche (A3d-25): Nordwestecke des Platzes in Hofmetern und Leistung. */
export interface Ladestation {
  /** Eigene, dauerhafte Id aus dem Zähler der Bauteile: Beim Nachrücken bleibt sie, ein neuer Einbau bekommt eine neue. */
  id: number;
  x: number;
  y: number;
  ladeleistungKw: number;
}

export interface Bauteil extends Rechteck {
  id: number;
  typ: BauteilTyp;
  /** Vom Spieler eingestellte Ladeleistung. Der Ladeplatz hat immer eine, Stellplatz und Halle nur mit Ladestation (A3d-25). */
  ladeleistungKw?: number;
  /** Nur bei der Stellplatzfläche (A3d-7, A3d-9): Platzmaß (Breite und Länge inklusive Seitenabstand und Rangierraum) und Aufstellung. */
  platzKurzM?: number;
  platzLangM?: number;
  aufstellung?: Aufstellung;
  /** Nur bei der Stellplatzfläche: Breite ihrer Fahrgassen (A3d-27). Fehlt bei Flächen aus älteren Spielständen, siehe `gasseVon`. */
  gasseM?: number;
  /**
   * Nur bei der Stellplatzfläche ohne Weg (A3d-28): Richtung ihrer Reihen, beim Bau festgelegt. Eine oder zwei Reihen ohne
   * Fahrgasse, nur in den Tiefen aus `tiefenOhneWeg`. Sie verschmilzt nie. Fehlt bei Flächen mit Weg.
   */
  ohneWeg?: Reihen;
  /** Nur bei der Stellplatzfläche: Ladestationen auf Plätzen, deren Nordwestecke in diesem Teil liegt, nach Id. Fehlt, wenn es keine gibt. */
  stationen?: Ladestation[];
  /** Nur bei der Halle: Ids ihrer Ladestationen, aufsteigend. Eingestellt wird nur die Anzahl je Verbund. Fehlt, wenn es keine gibt. */
  hallenStationen?: number[];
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
  /** Ohne Angabe gilt die Gassenbreite neuer Flächen, auch wenn eine alte Fläche geändert wird (A3d-27). */
  gasseM?: number;
  /** Fläche ohne Weg mit dieser Richtung der Reihen (A3d-28), meist `reihenRichtung` des gezogenen Rechtecks. Zählt nur beim Bau. */
  ohneWeg?: Reihen;
}

/** Hat die Fläche einen Weg, oder passt ihre Tiefe genau für eine oder zwei Reihen ohne Weg (A3d-28)? */
export const tiefePasst = (b: Pick<Bauteil, "b" | "t" | "platzLangM" | "ohneWeg">): boolean => !b.ohneWeg || reihenOhneWeg(b, b.platzLangM!, b.ohneWeg) !== null;

/** Breite der Fahrgassen einer gebauten Stellplatzfläche (A3d-27). */
export const gasseVon = (b: Bauteil, cfg: BetriebshofConfig): number => b.gasseM ?? cfg.stellflaeche.gassenbreiteAltM;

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

/** Hat der einzelne Stellplatz eine Ladestation? */
export const hatStation = (b: Bauteil): boolean => b.typ === "stellplatz" && b.ladeleistungKw !== undefined;

/**
 * Schlüssel der Ladestationen eines Teils, die zu seinem Preis je m² dazukommen (A3d-25). Beim Ladeplatz steckt sie schon
 * darin. Kosten, Erstattung und Plan rechnen nur damit: Derselbe Schlüssel vorher und nachher ist dieselbe Station, auch
 * wenn sie nachgerückt ist und jetzt an einem anderen Teil steht. Am Stellplatz ist es seine Id, auf der Fläche und in der
 * Halle ihre eigene.
 */
export const ladestationen = (b: Bauteil): string[] => (hatStation(b) ? [b.id] : [...(b.stationen ?? []).map((s) => s.id), ...(b.hallenStationen ?? [])]).map(String);

/** Leistung der meisten Stationen, bei Gleichstand die des älteren Teils; null ohne Station (Hallen-Verbund, A3d-25). */
export function haeufigsteLeistung(l: readonly { kw: number; teil: number; n: number }[]): number | null {
  const je = new Map<number, { n: number; teil: number }>();
  for (const { kw, teil, n } of l) je.set(kw, { n: (je.get(kw)?.n ?? 0) + n, teil: Math.min(je.get(kw)?.teil ?? Infinity, teil) });
  return [...je].sort(([, p], [, q]) => q.n - p.n || p.teil - q.teil)[0]?.[0] ?? null;
}

/**
 * Was es kostet und bringt, aus den Teilen `vorher` die Teile `nachher` zu machen; verglichen werden Teile nach Id und
 * Ladestationen nach Schlüssel. Die einzige Stelle für Baukosten und Erstattungen, für das direkte Bauen und den Plan.
 * Teil und Station werden einzeln auf den Cent gerundet, damit Ausbau und Abriss nacheinander dasselbe bringen wie der
 * Abriss allein.
 */
export function umbauEur(vorher: readonly Bauteil[], nachher: readonly Bauteil[], cfg: BetriebshofConfig): { neuEur: number; erstattungEur: number } {
  const eur = (teile: readonly Bauteil[], ohne: readonly Bauteil[], betrag: (voll: number) => number) => {
    const ids = new Set(ohne.map((b) => b.id)), stationen = new Set(ohne.flatMap(ladestationen));
    return cent(teile.reduce((s, b) => s + (ids.has(b.id) ? 0 : betrag(baukostenEur(b.typ, b, cfg))) + ladestationen(b).filter((x) => !stationen.has(x)).length * betrag(cfg.ladestationEur), 0));
  };
  return { neuEur: eur(nachher, vorher, cent), erstattungEur: eur(vorher, nachher, (voll) => cent(voll * cfg.abrissErstattung)) };
}

export function neuerHof(g: Grundstueck): Betriebshof {
  return { version: 2, grundstueck: g, bauteile: [], naechsteId: 1 };
}

/** "restZuKlein": ein bestehendes Teil unter dem Mindestmaß stünde danach allein (A3d-19). "zuKleinGasse": zu klein, und mit der Fläche daneben verschmilzt das Teil nur wegen verschieden breiter Fahrgassen nicht (A3d-27). "tiefe": keine der Tiefen für eine Fläche ohne Weg (`tiefenOhneWeg`, A3d-28). */
export type BauFehler = "ungueltigeMasse" | "zuKlein" | "zuKleinGasse" | "restZuKlein" | "tiefe" | "ausserhalb" | "ueberlappung" | "geldFehlt" | "belegterPlatz" | "ladestation";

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

/** Wie `pruefeLage`, dazu die Regeln einer Fläche ohne Weg (A3d-28): Sie verschmilzt nie und braucht eine passende Tiefe. */
export function pruefeBau(hof: Betriebshof, typ: BauteilTyp, r: Rechteck, ctx: HofKontext, flaeche?: FlaechenWahl): BauFehler | null {
  const f = pruefeLage(hof, typ, r, ctx), ohneWeg = typ === "stellflaeche" ? flaeche?.ohneWeg : undefined;
  if (f || !ohneWeg) return f;
  return unterMindestmass(typ, r, ctx) ? "zuKlein" : tiefePasst({ ...r, platzLangM: flaeche!.platzLangM, ohneWeg }) ? null : "tiefe";
}

/** Ist das Rechteck kleiner als das Mindestmaß seines Typs? */
export function unterMindestmass(typ: BauteilTyp, r: Rechteck, ctx: HofKontext): boolean {
  const min = mindestmass(typ, ctx);
  const [kurz, lang] = kurzLang(r);
  return kurz < min.kurz - 1e-9 || lang < min.lang - 1e-9;
}

/** Schließt das Rechteck mit mindestens `verbundKontaktMinM` Kante an ein bestehendes Teil gleichen Typs an, das verschmilzt? Flächen ohne Weg tun das nie (A3d-28). */
export function istAnbau(hof: Betriebshof, typ: BauteilTyp, r: Rechteck, ctx: HofKontext, ohneId?: number): boolean {
  if (!ctx.cfg.verbundTypen.includes(typ)) return false;
  return hof.bauteile.some((b) => {
    if (b.id === ohneId || b.typ !== typ || b.ohneWeg) return false;
    const k = kontakt(r, b);
    return !!k && k.bis - k.von >= ctx.cfg.verbundKontaktMinM - 1e-9;
  });
}

export type BauErgebnis = { ok: true; bauteil: Bauteil; kostenEur: number } | { ok: false; fehler: BauFehler };

/** Baut ein Bauteil sofort (keine Bauzeit) und bucht die Kosten ab. */
export function bauen(hof: Betriebshof, kasse: Kasse, typ: BauteilTyp, r: Rechteck, ctx: HofKontext, flaeche?: FlaechenWahl): BauErgebnis {
  const ohneWeg = typ === "stellflaeche" ? flaeche?.ohneWeg : undefined;
  const f = pruefeBau(hof, typ, r, ctx, flaeche);
  if (f) return { ok: false, fehler: f };
  const bauteil: Bauteil = { id: hof.naechsteId, typ, x: r.x, y: r.y, b: r.b, t: r.t };
  if (typ === "ladeplatz") bauteil.ladeleistungKw = ctx.cfg.ladeleistungKw.standard;
  if (typ === "stellflaeche") {
    Object.assign(bauteil, flaeche ?? standardFlaeche(ctx.cfg));
    if (ohneWeg) delete bauteil.gasseM;
    else bauteil.gasseM ??= ctx.cfg.stellflaeche.gassenbreiteM;
  }
  const kostenEur = umbauEur([], [bauteil], ctx.cfg).neuEur;
  if (kasse.kontostandEur < kostenEur) return { ok: false, fehler: "geldFehlt" };
  hof.naechsteId++;
  hof.bauteile.push(bauteil);
  kasse.kontostandEur = cent(kasse.kontostandEur - kostenEur);
  return { ok: true, bauteil, kostenEur };
}

/** Reißt ein Bauteil samt seinen Ladestationen ab und erstattet einen Teil der Baukosten. */
export function abreissen(hof: Betriebshof, kasse: Kasse, id: number, cfg: BetriebshofConfig): number | null {
  const i = hof.bauteile.findIndex((b) => b.id === id);
  if (i < 0) return null;
  const [b] = hof.bauteile.splice(i, 1);
  const erstattung = umbauEur([b], [], cfg).erstattungEur;
  kasse.kontostandEur = cent(kasse.kontostandEur + erstattung);
  return erstattung;
}

export const leistungOk = (kw: unknown, grenzen: { min: number; max: number }): kw is number => typeof kw === "number" && kw >= grenzen.min && kw <= grenzen.max;

/** Platz für eine Ladestation: ein einzelner Stellplatz (Bauteil-Id) oder ein Platz einer Stellplatzfläche (seine Nordwestecke). */
export type StationsOrt = number | { x: number; y: number };

/** Teil einer Stellplatzfläche, in dem die Nordwestecke eines Platzes liegt. */
export const flaechenTeilAn = (hof: Betriebshof, x: number, y: number): Bauteil | undefined =>
  hof.bauteile.find((b) => b.typ === "stellflaeche" && x > b.x - 1e-6 && x < b.x + b.b - 1e-6 && y > b.y - 1e-6 && y < b.y + b.t - 1e-6);

/** Bauteil am Ort und auf der Fläche die Station darauf. */
function stationsStelle(hof: Betriebshof, ort: StationsOrt): { teil?: Bauteil; station?: Ladestation } {
  if (typeof ort === "number") return { teil: hof.bauteile.find((b) => b.id === ort && b.typ !== "stellflaeche") };
  const teil = flaechenTeilAn(hof, ort.x, ort.y);
  return { teil, station: teil?.stationen?.find((s) => Math.abs(s.x - ort.x) < 1e-6 && Math.abs(s.y - ort.y) < 1e-6) };
}

/** Setzt die Liste eines Teils, nach Id geordnet; ohne Stationen fehlt das Feld. */
export function setzeStationen(b: Bauteil, stationen: readonly Ladestation[]): void {
  if (stationen.length) b.stationen = [...stationen].sort((p, q) => p.id - q.id);
  else delete b.stationen;
}

/**
 * Baut eine Ladestation ein und bucht sie ab. Der Bus darauf bleibt stehen. Dass es den Platz einer Fläche im Muster gibt,
 * prüft der Aufrufer (`planBaueLadestation`). `wie`: Leistung, und die Id, wenn eine gekaufte Station zurückkommt.
 */
export function baueLadestation(
  hof: Betriebshof, kasse: Kasse, ort: StationsOrt, cfg: BetriebshofConfig, wie: { kw?: number; id?: number } = {},
): { ok: true; kostenEur: number } | { ok: false; fehler: "unbekannt" | "vorhanden" | "geldFehlt" } {
  const { teil: b, station } = stationsStelle(hof, ort), kw = wie.kw ?? cfg.ladeleistungKw.standard;
  if (!b || !(b.typ === "stellplatz" || b.typ === "stellflaeche")) return { ok: false, fehler: "unbekannt" };
  if (station || hatStation(b)) return { ok: false, fehler: "vorhanden" };
  const danach: Bauteil = { ...b };
  if (typeof ort === "number") danach.ladeleistungKw = kw;
  else setzeStationen(danach, [...(b.stationen ?? []), { id: wie.id ?? hof.naechsteId, x: ort.x, y: ort.y, ladeleistungKw: kw }]);
  const kostenEur = umbauEur([b], [danach], cfg).neuEur;
  if (kasse.kontostandEur < kostenEur) return { ok: false, fehler: "geldFehlt" };
  if (typeof ort !== "number" && wie.id === undefined) hof.naechsteId++;
  Object.assign(b, danach);
  kasse.kontostandEur = cent(kasse.kontostandEur - kostenEur);
  return { ok: true, kostenEur };
}

/** Baut die Ladestation an diesem Platz aus und erstattet einen Teil ihrer Kosten; null, wenn er keine hat. */
export function baueLadestationAus(hof: Betriebshof, kasse: Kasse, ort: StationsOrt, cfg: BetriebshofConfig): number | null {
  const { teil: b, station } = stationsStelle(hof, ort);
  if (!b || !(station || hatStation(b))) return null;
  const vorher = { ...b };
  if (station) setzeStationen(b, b.stationen!.filter((s) => s !== station));
  else delete b.ladeleistungKw;
  const erstattung = umbauEur([vorher], [b], cfg).erstattungEur;
  kasse.kontostandEur = cent(kasse.kontostandEur + erstattung);
  return erstattung;
}

/** Leistung eines Ladeplatzes oder einer Ladestation einstellen, in der Halle für die Stationen dieses Teils. Wirkt nur auf die Ladedauer. */
export function setzeLadeleistung(hof: Betriebshof, ort: StationsOrt, kw: number, cfg: BetriebshofConfig): boolean {
  const { teil: b, station } = stationsStelle(hof, ort);
  if (!b || !(station || b.typ === "ladeplatz" || hatStation(b) || b.hallenStationen?.length) || !leistungOk(kw, cfg.ladeleistungKw)) return false;
  (station ?? b).ladeleistungKw = Math.round(kw);
  return true;
}

export type ZukaufFehler = "ungueltig" | "zuGross" | "seitenverhaeltnis" | "geldFehlt" | "ladestation";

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

/** Warum das Grundstück nicht von `alt` auf `neu` wachsen darf (Höchstfläche, Seitenverhältnis), oder null. */
export function pruefeWachstum(alt: Rechteck, neu: Rechteck, g: GrundstueckConfig): "zuGross" | "seitenverhaeltnis" | null {
  if (flaecheM2(neu) > g.hoechstflaecheM2) return "zuGross";
  // Abgelehnt wird nur, was die Grenze überschreitet; ein Zukauf, der ein zu schmales Grundstück verbessert, bleibt erlaubt.
  const verhaeltnis = (r: Rechteck) => Math.max(r.b, r.t) / Math.min(r.b, r.t);
  return !seitenverhaeltnisOk(neu, g.maxSeitenverhaeltnis) && verhaeltnis(neu) >= verhaeltnis(alt) - 1e-12 ? "seitenverhaeltnis" : null;
}

/** Kauft angrenzende Fläche zu: verlängert eine Seite, zum Preis der Lage, bis höchstens zur Höchstfläche (10 Hektar). */
export function zukaufen(hof: Betriebshof, kasse: Kasse, s: Seite, m: number, g: GrundstueckConfig): { ok: true; kostenEur: number } | { ok: false; fehler: ZukaufFehler } {
  if (!Number.isInteger(m) || m < 1) return { ok: false, fehler: "ungueltig" };
  const neu = erweitert(hof.grundstueck.flaeche, s, m);
  const fehler = pruefeWachstum(hof.grundstueck.flaeche, neu, g);
  if (fehler) return { ok: false, fehler };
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

/**
 * Teil ohne eine unbrauchbare Gassenbreite (A3d-27): Sie verhindert das Laden nicht, die Fläche gilt dann als alte. Schmaler
 * als die kleinste Zufahrt kann keine Gasse sein. Eine Fläche ohne Weg hat keine Gasse.
 */
export function ohneUngueltigeGasse(b: Bauteil): Bauteil {
  if (!("gasseM" in b) || (b.typ === "stellflaeche" && b.ohneWeg === undefined && Number.isFinite(b.gasseM) && b.gasseM! >= config.betriebshof.zufahrtMinM)) return b;
  const { gasseM: _, ...rest } = b;
  return rest;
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
    // Ohne das Feld oder mit einer anderen Tiefe lägen die Plätze woanders. Wie bei `reihenFest` wird das nicht still geändert
    if (b.typ === "stellflaeche" && b.ohneWeg !== undefined && !((b.ohneWeg === "x" || b.ohneWeg === "y") && tiefePasst(b))) throw new HofLadeFehler(`Stellplatzfläche ohne Weg ungültig: ${JSON.stringify(b)}`);
    if (BUSPLATZ.includes(b.typ) && b.ladeleistungKw !== undefined && !leistungOk(b.ladeleistungKw, config.betriebshof.ladeleistungKw)) throw new HofLadeFehler(`Ladeleistung ungültig: ${JSON.stringify(b)}`);
    ids.add(b.id);
  }
  // Ladestationen auf Flächen: eigene Id, Ecke im Teil, jede Lage nur einmal. Ob es den Platz im Muster gibt, hält der
  // Schutz nach dem Laden (`schuetzeNachLaden`), das Muster hängt vom ganzen Hof ab.
  for (const b of o.bauteile) {
    if (b.stationen === undefined) continue;
    const ok = Array.isArray(b.stationen) && b.typ === "stellflaeche" && b.stationen.every((s, i) =>
      Number.isInteger(s?.id) && !ids.has(s.id) && s.id > 0 && s.id < o.naechsteId && !!ids.add(s.id) && zahl(s.x) && zahl(s.y) && flaechenTeilAn({ ...o, bauteile: [b] }, s.x, s.y) === b &&
      !b.stationen!.slice(0, i).some((x) => Math.abs(x.x - s.x) < 1e-6 && Math.abs(x.y - s.y) < 1e-6) && leistungOk(s.ladeleistungKw, config.betriebshof.ladeleistungKw));
    if (!ok) throw new HofLadeFehler(`Ladestation ungültig: ${JSON.stringify(b)}`);
  }
  // Ladestationen in Hallen: eigene Ids und eine Leistung. Mehr als Plätze sind kein Fehler, die Plätze hängen vom ganzen Hof ab
  for (const b of o.bauteile) {
    if (b.hallenStationen === undefined) continue;
    const ok = Array.isArray(b.hallenStationen) && b.typ === "halle" && leistungOk(b.ladeleistungKw, config.betriebshof.ladeleistungKw) &&
      b.hallenStationen.every((id) => Number.isInteger(id) && !ids.has(id) && id > 0 && id < o.naechsteId && !!ids.add(id));
    if (!ok) throw new HofLadeFehler(`Ladestation ungültig: ${JSON.stringify(b)}`);
  }
  return {
    version: 2,
    grundstueck: { standortId: g.standortId, standortName: g.standortName, ursprung: [g.ursprung[0], g.ursprung[1]], flaeche: { ...g.flaeche }, preisEurM2: g.preisEurM2, kaufpreisEur: g.kaufpreisEur },
    bauteile: o.bauteile.map(ohneUngueltigeGasse).map((b) => ({
      id: b.id, typ: b.typ, x: b.x, y: b.y, b: b.b, t: b.t,
      ...(b.ladeleistungKw !== undefined && (b.typ !== "halle" || b.hallenStationen?.length) ? { ladeleistungKw: b.ladeleistungKw } : {}),
      ...(b.typ === "stellflaeche" ? { platzKurzM: b.platzKurzM, platzLangM: b.platzLangM, aufstellung: b.aufstellung } : {}),
      ...(b.gasseM !== undefined ? { gasseM: b.gasseM } : {}),
      ...(b.typ === "stellflaeche" && b.ohneWeg ? { ohneWeg: b.ohneWeg } : {}),
      ...(b.stationen?.length ? { stationen: b.stationen.map((s) => ({ id: s.id, x: s.x, y: s.y, ladeleistungKw: s.ladeleistungKw })) } : {}),
      ...(b.hallenStationen?.length ? { hallenStationen: [...b.hallenStationen].sort((p, q) => p - q) } : {}),
      ...(b.eigenstaendig ? { eigenstaendig: true } : {}),
      ...(b.typ === "stellflaeche" && b.reihenFest ? { reihenFest: b.reihenFest } : {}),
    })),
    naechsteId: o.naechsteId,
  };
}
