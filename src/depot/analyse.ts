import type { BetriebshofConfig } from "../config";
import {
  BEFAHRBAR, BUSANLAGE, BUSPLATZ, gasseVon, GEBAEUDE, groessterJeBauart, haeufigsteLeistung, kleinsterBus, mindestmass, passtBus, platzbedarf, RAUM,
  type Bauteil, type BauteilTyp, type Betriebshof, type BusMass, type HofKontext, type Ladestation,
} from "./hof";
import { kontakt, randSeite, SEITEN, seitenLaenge, seitenTiefe, vereinige, type Kontakt, type Rechteck, type Seite } from "./rechteck";
import { musterOhneWeg, platzAn, reihenRichtung, stellflaechenMuster, type Aufstellung, type FlaechenMuster, type FlaechenPlatz, type Reihen } from "./stellflaeche";
import { beruehrendePaare, beruehrenSich, bildeVerbuende, bildenRechteck, umriss, type Verbund } from "./verbund";

const EPS = 1e-9;

export type HofMeldungCode =
  | "keinTor" | "torNichtAmRand" | "nichtVerbunden" | "getrennteNetze" | "stellplatzNichtErreichbar" | "halleNichtErreichbar"
  | "sackgasse" | "keineWendemoeglichkeit" | "verbundZuKlein" | "flaecheNichtErreichbar" | "gasseOhneAnschluss" | "flaecheOhneZufahrt" | "plaetzeOhneZufahrt";

/** Stellplatzfläche nach der Analyse (A3d-9, A3d-10): Muster über das Rechteck des Verbunds, angeschlossene Gassen. */
export interface FlaechenInfo {
  /** Verbund-Id (kleinste Bauteil-Id). */
  id: number;
  rechteck: Rechteck;
  /** Richtung der Reihen, beim Verbund nach der Wahl aus A3d-9a. */
  reihen: Reihen;
  muster: FlaechenMuster;
  /** Fläche ohne Fahrgassen, jeder Platz liegt am Rand (A3d-28)? */
  ohneWeg: boolean;
  /** Je Gasse, ohne Weg je Platz (`FlaechenPlatz.gasse`): Ist sie an erreichbare Tore oder Fahrwege angeschlossen? Für einen Platz gilt `platzErreichbar`. */
  angeschlossen: boolean[];
  /** Fahrflächen (Tor oder Fahrweg) je Gasse oder Platz, an denen er hängt; mehrere, wenn er an einer Fuge endet; leer ohne Anschluss. */
  anschlussAn: number[][];
  /** Zahl der erreichbaren Plätze (`platzErreichbar`). */
  erreichbar: number;
  /** Ladestationen nach Platznummer, auch an nicht erreichbaren Plätzen (A3d-25). */
  stationen: ReadonlyMap<number, Ladestation>;
}

/** Stellplatzfläche ohne ihre Ladestationen: was für die Plätze der Busse zählt. */
export type FlaechenPlaetze = Omit<FlaechenInfo, "stationen">;

/** Erreicht ein Bus diesen Platz der Fläche, über eine angeschlossene Gasse oder ohne Weg über seine Stirnseite (A3d-10, A3d-28)? */
export const platzErreichbar = (fl: Pick<FlaechenPlaetze, "angeschlossen">, pl: FlaechenPlatz): boolean => fl.angeschlossen[pl.gasse];

export interface HofMeldung {
  code: HofMeldungCode;
  bauteil?: number;
}

export type Kapazitaet =
  | { art: "tor"; busseJeDurchfahrt: 1 }
  | { art: "fahrweg"; gegenverkehr: boolean }
  /** `ladeleistungKw` nur mit Ladestation (A3d-25). */
  | { art: "stellplatz"; busse: 1; maxLaengeM: number; maxBreiteM: number; ladeleistungKw?: number }
  | { art: "ladeplatz"; ladepunkte: 1; maxLaengeM: number; maxBreiteM: number; ladeleistungKw: number }
  | { art: "halle"; plaetze: number; jeBauart: Record<string, number> }
  | { art: "werkstatt"; arbeitsplaetze: number }
  | { art: "waschanlage"; busseJeStunde: number }
  | { art: "tankstelle"; zapfsaeulen: number }
  | { art: "lager"; lagereinheiten: number }
  | { art: "buero" }
  | { art: "toilette"; toiletten: number; beschaeftigte: number }
  | { art: "kueche"; plaetze: number }
  | { art: "pausenraum"; plaetze: number }
  | { art: "stellflaeche"; plaetze: number; platzKurzM: number; platzLangM: number; aufstellung: Aufstellung };

export interface HofSumme {
  stellplaetze: number;
  hallenplaetze: number;
  /** Plätze auf Stellplatzflächen (Etappe 3d). */
  flaechenplaetze: number;
  /** Stellplätze, Hallenplätze (für den kleinsten Bus) und Plätze auf Stellplatzflächen: begrenzt den Fuhrpark. */
  abstellplaetze: number;
  werkstattArbeitsplaetze: number;
  zapfsaeulen: number;
  ladepunkte: number;
  waschBusseJeStunde: number;
  lagereinheiten: number;
  toilettenBeschaeftigte: number;
  kuechenPlaetze: number;
  pausenPlaetze: number;
}

/** Eine Fahrfläche endet an der Fuge zweier aneinanderstoßender Fahrflächen (A2-35): verbunden mit `haupt`, `partner` ist die zweite. */
export interface Fuge {
  id: number;
  haupt: number;
  partner: number;
}

/** Warum ein Teil nicht mit dem gleichartigen Teil daneben verschmolzen ist; "gasse": nur die Fahrgassen sind verschieden breit (A3d-27). */
export type TrennGrund = "form" | "einstellungen" | "gasse" | "belegt";

export interface HofAnalyse {
  gueltig: boolean;
  betriebsbereit: boolean;
  fehler: HofMeldung[];
  warnungen: HofMeldung[];
  /** Für den Betrieb fehlende Bauteile (Tor, Stellplatz, Werkstatt, Büro). */
  fehltFuerBetrieb: BauteilTyp[];
  /** Bauteile, die mit dem Tor verbunden sind (bei Stell- und Ladeplätzen: von einer Stirnseite erreichbar). */
  verbunden: Set<number>;
  /** Zufahrten je Bauteil: Abschnitte der Seiten, an denen erreichbare Fahrflächen anliegen. */
  zugang: Map<number, Kontakt[]>;
  /** Tor-Seite am Grundstücksrand (Verbindung zur Straße). */
  torSeite: Map<number, Seite>;
  /** Fahrflächen, die breit genug miteinander verbunden sind (mindestens die kleinste Zufahrtsbreite). */
  fahrNachbarn: Map<number, number[]>;
  /** Fahrflächen, die an der Fuge zweier anderer enden (A2-35): Verbunden sind sie mit einer, die zweite steht hier. */
  fahrFugen: Fuge[];
  /** Kapazität je einzelnem Rechteck (wie vor dem Verbund). */
  kapazitaet: Map<number, Kapazitaet>;
  /** Bauteil-Verbünde (A3d-1); jedes Bauteil gehört zu genau einem, Einzelrechtecke zu einem Verbund aus einem Teil. */
  verbuende: Verbund[];
  verbundVon: Map<number, Verbund>;
  /** Stellplatzflächen, die sich berühren, aber nicht verschmolzen sind, weil sie kein Rechteck bilden oder weniger Plätze hätten (A3d-9a). */
  nichtVerschmolzen: number[];
  /** Grund je Teil, das ein gleichartiges Teil berührt, aber nicht verschmolzen ist (Hinweis im Editor). */
  nichtVerschmolzenGrund: Map<number, TrennGrund>;
  /** Stellplatzflächen je Verbund-Id (A3d-10). */
  flaechen: Map<number, FlaechenInfo>;
  /** Kapazität je Verbund (Schlüssel: Verbund-Id) nach der Grundregel A3d-3. */
  verbundKapazitaet: Map<number, Kapazitaet>;
  /** Ladestationen je Hallen-Verbund (Verbund-Id), auch ohne Zufahrt; fehlt ohne Station (A3d-25). */
  hallenStationen: Map<number, { anzahl: number; ladeleistungKw: number }>;
  summe: HofSumme;
}

/**
 * Der Teil der Analyse, nach dem ein Bus einen Platz hat: Zufahrten, Verbünde und Muster der Stellplatzflächen. In
 * `verbunden` stehen hier nur Fahrflächen, Stell- und Ladeplätze, Hallen und Stellplatzflächen.
 */
export interface PlatzAnalyse {
  verbunden: Set<number>;
  zugang: Map<number, Kontakt[]>;
  verbuende: Verbund[];
  verbundVon: Map<number, Verbund>;
  flaechen: Map<number, FlaechenPlaetze>;
}

/** Platz in einer Halle: Streifen (Busbreite + Seitenabstand) × (Buslänge + Rangierraum), Stirnseite an der Zufahrt. */
export interface HallenStreifen extends Rechteck {
  /** Seite, an der der Streifen an der Zufahrt liegt. */
  stirn: Seite;
}

/** Lage der Seite s von r (y bei n/s, x bei o/w). */
const seitenLage = (r: Rechteck, s: Seite): number => (s === "n" ? r.y : s === "s" ? r.y + r.t : s === "w" ? r.x : r.x + r.b);

/** Streifen ab a entlang der Seite s, von der Linie `lage` in die Halle hinein. */
function streifenAn(s: Seite, lage: number, a: number, p: { kurz: number; lang: number }): HallenStreifen {
  const quer = s === "n" || s === "w" ? lage : lage - p.lang;
  return s === "n" || s === "s" ? { x: a, y: quer, b: p.kurz, t: p.lang, stirn: s } : { x: quer, y: a, b: p.lang, t: p.kurz, stirn: s };
}

/** Streifen in einer Halle für einen Bus: nebeneinander, jeder von der Stirnseite erreichbar, keine Blockabstellung. */
function hallenStreifen(halle: Rechteck, zugang: Kontakt[], bus: BusMass, cfg: BetriebshofConfig): HallenStreifen[] {
  const p = platzbedarf(bus, cfg);
  let best: HallenStreifen[] = [];
  for (const s of SEITEN) {
    if (seitenTiefe(halle, s) < p.lang - EPS) continue;
    const gelegt: HallenStreifen[] = [];
    for (const [von, bis] of vereinige(zugang.filter((k) => k.seite === s).map((k) => [k.von, k.bis] as [number, number]))) {
      const n = Math.floor((bis - von) / p.kurz + EPS);
      for (let i = 0; i < n; i++) gelegt.push(streifenAn(s, seitenLage(halle, s), von + i * p.kurz, p));
    }
    if (gelegt.length > best.length) best = gelegt;
  }
  return best;
}

/** Plätze in einer Halle für einen Bus: Zahl der Streifen. */
export const hallenPlaetze = (halle: Rechteck, zugang: Kontakt[], bus: BusMass, cfg: BetriebshofConfig): number => hallenStreifen(halle, zugang, bus, cfg).length;

/** Fläche des Rechtecks r, die in den Teilen liegt (die Teile überlappen sich nicht). */
function flaecheIn(r: Rechteck, teile: Rechteck[]): number {
  let f = 0;
  for (const t of teile) f += Math.max(0, Math.min(r.x + r.b, t.x + t.b) - Math.max(r.x, t.x)) * Math.max(0, Math.min(r.y + r.t, t.y + t.t) - Math.max(r.y, t.y));
  return f;
}

/**
 * Streifen in einem Hallen-Verbund für einen Bus (A3d-5): Für jede Richtung alle Zufahrtskanten des Verbunds, die in diese
 * Richtung zeigen (je Linie zusammengefasst). Entlang jeder Kante von Nordwest Streifen (Busbreite + Seitenabstand) ×
 * (Buslänge + Rangierraum) senkrecht zur Kante; ein Streifen zählt, wenn er ganz im Verbund liegt und keinen anderen
 * überlappt. Es zählt die beste Richtung. Für ein Rechteck gleich `hallenStreifen`.
 */
function verbundStreifen(teile: Bauteil[], zugang: Map<number, Kontakt[]>, bus: BusMass, cfg: BetriebshofConfig): HallenStreifen[] {
  const p = platzbedarf(bus, cfg);
  let best: HallenStreifen[] = [];
  for (const s of SEITEN) {
    const linien = new Map<number, [number, number][]>();
    for (const b of teile)
      for (const k of zugang.get(b.id) ?? []) {
        if (k.seite !== s) continue;
        const lage = seitenLage(b, s);
        linien.set(lage, [...(linien.get(lage) ?? []), [k.von, k.bis]]);
      }
    const gelegt: HallenStreifen[] = [];
    for (const lage of [...linien.keys()].sort((a, b) => a - b))
      for (const [von, bis] of vereinige(linien.get(lage)!))
        for (let i = 0; von + (i + 1) * p.kurz <= bis + EPS; i++) {
          const r = streifenAn(s, lage, von + i * p.kurz, p);
          if (flaecheIn(r, teile) < r.b * r.t - 1e-6) continue;
          if (gelegt.some((g) => g.x < r.x + r.b - EPS && r.x < g.x + g.b - EPS && g.y < r.y + r.t - EPS && r.y < g.y + g.t - EPS)) continue;
          gelegt.push(r);
        }
    if (gelegt.length > best.length) best = gelegt;
  }
  return best;
}

/** Plätze in einem Hallen-Verbund für einen Bus nach der Verbundrechnung (A3d-5): Zahl der Streifen. */
export const verbundHallenPlaetze = (teile: Bauteil[], zugang: Map<number, Kontakt[]>, bus: BusMass, cfg: BetriebshofConfig): number => verbundStreifen(teile, zugang, bus, cfg).length;

/**
 * Streifen einer Halle als Teil eines Verbunds (A3d-3, A3d-18): die der Verbundrechnung oder die aller Teile für sich,
 * je nachdem, was mehr sind; bei Gleichstand die des Verbunds. Zahl und Zeichnung nehmen dieselben Streifen.
 */
export function hallenStreifenImVerbund(teile: Bauteil[], zugang: Map<number, Kontakt[]>, bus: BusMass, cfg: BetriebshofConfig): HallenStreifen[] {
  const einzeln = teile.flatMap((b) => hallenStreifen(b, zugang.get(b.id) ?? [], bus, cfg));
  if (teile.length < 2) return einzeln;
  const verbund = verbundStreifen(teile, zugang, bus, cfg);
  return verbund.length >= einzeln.length ? verbund : einzeln;
}

/** Plätze einer Halle als Teil eines Verbunds: Zahl der Streifen. */
export const hallenPlaetzeImVerbund = (teile: Bauteil[], zugang: Map<number, Kontakt[]>, bus: BusMass, cfg: BetriebshofConfig): number => hallenStreifenImVerbund(teile, zugang, bus, cfg).length;

const gleicheEinstellungen = (a: Bauteil, b: Bauteil) =>
  a.typ !== "stellflaeche" || (a.platzKurzM === b.platzKurzM && a.platzLangM === b.platzLangM && a.aufstellung === b.aufstellung);

/** Trennt zwei Stellplatzflächen mit gleicher Platzgröße und Aufstellung nur die Breite der Fahrgassen (A3d-27)? */
export const nurAndereGasse = (a: Bauteil, b: Bauteil, cfg: BetriebshofConfig): boolean =>
  a.typ === "stellflaeche" && b.typ === "stellflaeche" && gleicheEinstellungen(a, b) && gasseVon(a, cfg) !== gasseVon(b, cfg);

/** Stellplatzflächen verschmelzen nur bei gleicher Platzgröße, Aufstellung und Gassenbreite (A3d-9a, A3d-27); andere Typen immer. */
export const gleicheFlaeche = (cfg: BetriebshofConfig) => (a: Bauteil, b: Bauteil) =>
  !a.eigenstaendig && !b.eigenstaendig && gleicheEinstellungen(a, b) && !nurAndereGasse(a, b, cfg);

/**
 * Fahrflächen je Gasse, an denen die Gasse angeschlossen ist (A3d-10): an einem ihrer Enden auf mindestens der kleinsten
 * Zufahrtsbreite (3,5 m) ein erreichbares Tor oder ein Fahrweg, oder mehrere aneinanderstoßende zusammen. Die beiden Enden
 * zählen nie zusammen. Leere Liste: nicht angeschlossen.
 */
function gassenAnschluss(muster: FlaechenMuster, fahrErreichbar: readonly Bauteil[], cfg: BetriebshofConfig): number[][] {
  const breite = cfg.zufahrtMinM;
  return muster.gassen.map((g) => {
    const enden: Seite[] = g.b >= g.t ? ["w", "o"] : ["n", "s"];
    const d = fahrErreichbar.find((x) => {
      const k = kontakt(g, x);
      return !!k && enden.includes(k.seite) && k.bis - k.von >= breite - 1e-6;
    });
    if (d) return [d.id];
    for (const s of enden) {
      const am = fahrErreichbar.map((x) => ({ id: x.id, k: kontakt(g, x) })).filter((x) => x.k?.seite === s);
      if (vereinige(am.map((x) => [x.k!.von, x.k!.bis])).some(([von, bis]) => bis - von >= breite - 1e-6)) return am.map((x) => x.id);
    }
    return [];
  });
}

/** Muster einer Fläche über das Rechteck r mit den Einstellungen von e; `reihen` nur für einen Verbund (A3d-9a). */
const musterVon = (r: Rechteck, e: Bauteil, cfg: BetriebshofConfig, reihen?: Reihen): FlaechenMuster =>
  e.ohneWeg ? musterOhneWeg(r, e.platzKurzM!, e.platzLangM!, e.ohneWeg) : stellflaechenMuster(r, e.platzKurzM!, e.platzLangM!, e.aufstellung!, gasseVon(e, cfg), reihen);

/** Plätze im Muster und davon erreichbare Plätze (an einer angeschlossenen Gasse). Nur für Flächen mit Weg, die anderen verschmelzen nie. */
function flaechenPlaetze(r: Rechteck, e: Bauteil, fahrErreichbar: readonly Bauteil[], cfg: BetriebshofConfig, reihen?: Reihen): { alle: number; erreichbar: number } {
  const m = musterVon(r, e, cfg, reihen);
  const angeschlossen = gassenAnschluss(m, fahrErreichbar, cfg).map((x) => x.length > 0);
  return { alle: m.plaetze.length, erreichbar: m.plaetze.filter((pl) => platzErreichbar({ angeschlossen }, pl)).length };
}

/**
 * Richtung der Reihen, mit der Stellplatzflächen einen Verbund bilden, oder null, wenn sie keinen bilden (A3d-9a). Die
 * Teile müssen zusammen genau ein Rechteck sein. In Frage kommen die Richtung nach der langen Seite des Ganzen und die,
 * die alle Teile einzeln schon haben. Das Muster über das ganze Rechteck braucht mindestens so viele Plätze wie die Teile
 * einzeln, gezählt sowohl alle als auch die erreichbaren (A3d-3: die Kapazität sinkt nie; Regression Prüfung 3d, B1).
 * Erfüllen beide das, gewinnt die mit mehr erreichbaren Plätzen, bei Gleichstand die der langen Seite.
 * Festgehaltene Reihen (`reihenFest`, A3d-17) lassen nur ihre Richtung zu, auch für Teile ohne das Merkmal;
 * widersprechen sich die Merkmale der Teile, gelten sie nicht.
 */
function verbundReihen(g: Bauteil[], fahrErreichbar: readonly Bauteil[], cfg: BetriebshofConfig, jeTeil: (b: Bauteil) => { alle: number; erreichbar: number }): Reihen | null {
  if (!bildenRechteck(g)) return null;
  const ganz = umriss(g), e = g[0];
  const fest = new Set(g.flatMap((b) => b.reihenFest ?? []));
  const eigene = new Set(g.map((b) => reihenRichtung(b, b.aufstellung!)));
  const kandidaten = fest.size === 1 ? fest : new Set([reihenRichtung(ganz, e.aufstellung!), ...(eigene.size === 1 ? eigene : [])]);
  const einzeln = g.map(jeTeil);
  const alle = einzeln.reduce((n, x) => n + x.alle, 0), erreichbar = einzeln.reduce((n, x) => n + x.erreichbar, 0);
  let beste: { reihen: Reihen; erreichbar: number } | null = null;
  for (const reihen of kandidaten) {
    const p = flaechenPlaetze(ganz, e, fahrErreichbar, cfg, reihen);
    if (p.alle >= alle && p.erreichbar >= erreichbar && (!beste || p.erreichbar > beste.erreichbar)) beste = { reihen, erreichbar: p.erreichbar };
  }
  return beste && beste.reihen;
}

/** Wie viele volle Felder a × b passen in das Rechteck (beide Ausrichtungen geprüft)? */
export function felder(r: { b: number; t: number }, a: number, b: number): number {
  const f = (x: number, y: number) => Math.floor(x / a + EPS) * Math.floor(y / b + EPS);
  return Math.max(f(r.b, r.t), f(r.t, r.b));
}

/**
 * Volle Felder a × b im Verbund (A3d-4): Zellen des 1-m-Rasters zeilenweise ab Nordwest (kleinstes y, dann kleinstes x);
 * ein Feld wird gelegt, wenn alle seine Zellen im Verbund liegen und frei sind. Vier feste Durchläufe (nur quer, nur
 * längs, je Zelle erst quer dann längs, je Zelle erst längs dann quer), es zählt der größte. Quer: kurze Seite a in x.
 * Eine feste Näherung: exakt für Rechtecke, bei L- und T-Formen nicht immer optimal.
 */
export function felderImVerbund(teile: Rechteck[], a: number, b: number): number {
  if (!teile.length) return 0;
  const x0 = Math.min(...teile.map((r) => r.x)), y0 = Math.min(...teile.map((r) => r.y));
  const W = Math.round(Math.max(...teile.map((r) => r.x + r.b)) - x0), H = Math.round(Math.max(...teile.map((r) => r.y + r.t)) - y0);
  const fa = Math.ceil(a - EPS), fb = Math.ceil(b - EPS);
  const drin = new Uint8Array(W * H);
  for (const r of teile)
    for (let y = Math.round(r.y - y0); y < Math.round(r.y - y0 + r.t); y++) for (let x = Math.round(r.x - x0); x < Math.round(r.x - x0 + r.b); x++) drin[y * W + x] = 1;
  const quer: [number, number] = [fa, fb], laengs: [number, number] = [fb, fa];
  const durchlauf = (versuche: [number, number][]) => {
    const belegt = new Uint8Array(W * H);
    const passt = (x: number, y: number, w: number, h: number) => {
      if (x + w > W || y + h > H) return false;
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (!drin[j * W + i] || belegt[j * W + i]) return false;
      return true;
    };
    let n = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!drin[y * W + x] || belegt[y * W + x]) continue;
        for (const [w, h] of versuche) {
          if (!passt(x, y, w, h)) continue;
          for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) belegt[j * W + i] = 1;
          n++;
          break;
        }
      }
    return n;
  };
  return Math.max(durchlauf([quer]), durchlauf([laengs]), durchlauf([quer, laengs]), durchlauf([laengs, quer]));
}

/** Längste zusammenhängende Zufahrt eines Verbunds: Kanten der Teile auf derselben Linie (Seite und Lage) zusammengefasst. */
export function verbundZufahrt(teile: Bauteil[], zugang: Map<number, Kontakt[]>): number {
  const linien = new Map<string, [number, number][]>();
  for (const b of teile)
    for (const k of zugang.get(b.id) ?? []) {
      const lage = k.seite === "n" ? b.y : k.seite === "s" ? b.y + b.t : k.seite === "w" ? b.x : b.x + b.b;
      const key = `${k.seite}:${lage}`;
      linien.set(key, [...(linien.get(key) ?? []), [k.von, k.bis]]);
    }
  let best = 0;
  for (const iv of linien.values()) for (const [a, b] of vereinige(iv)) best = Math.max(best, b - a);
  return best;
}

/** Passt das Mindestmaß des Typs in den Verbund (A3d-19)? Einzelne Rechtecke wurden beim Bau schon geprüft. */
export function mindestmassImVerbund(typ: BauteilTyp, teile: Rechteck[], ctx: HofKontext): boolean {
  const m = mindestmass(typ, ctx);
  return felderImVerbund(teile, m.kurz, m.lang) >= 1;
}

/** Beschäftigte, für die eine Zahl von Toiletten nach ASR A4.1 (niedrige Gleichzeitigkeit) reicht. */
export function beschaeftigteFuerToiletten(toiletten: number, cfg: BetriebshofConfig): number {
  const tab = cfg.toilettenNachBeschaeftigten;
  let best = 0;
  for (const [bis, noetig] of tab) if (noetig <= toiletten) best = bis;
  const [letzteBis, letzteNoetig] = tab[tab.length - 1];
  if (toiletten > letzteNoetig) best = letzteBis + (toiletten - letzteNoetig) * cfg.toilettenBeschaeftigteJeWeitere;
  return best;
}

export function kapazitaetVon(b: Bauteil, zugang: Kontakt[], ctx: HofKontext): Kapazitaet {
  const cfg = ctx.cfg;
  const flaeche = b.b * b.t;
  const kurz = Math.min(b.b, b.t), lang = Math.max(b.b, b.t);
  switch (b.typ) {
    case "tor":
      return { art: "tor", busseJeDurchfahrt: 1 };
    case "fahrweg":
      return { art: "fahrweg", gegenverkehr: kurz >= cfg.gegenverkehrAbM - EPS };
    case "stellplatz":
      return { art: "stellplatz", busse: 1, maxLaengeM: lang - cfg.rangierraumM, maxBreiteM: kurz - cfg.seitenabstandM, ...(b.ladeleistungKw !== undefined ? { ladeleistungKw: b.ladeleistungKw } : {}) };
    case "ladeplatz":
      return { art: "ladeplatz", ladepunkte: 1, maxLaengeM: lang - cfg.rangierraumM, maxBreiteM: kurz - cfg.seitenabstandM, ladeleistungKw: b.ladeleistungKw ?? cfg.ladeleistungKw.standard };
    case "halle": {
      const jeBauart: Record<string, number> = {};
      for (const [k, m] of Object.entries(groessterJeBauart(ctx.busse))) jeBauart[k] = hallenPlaetze(b, zugang, m, cfg);
      return { art: "halle", plaetze: hallenPlaetze(b, zugang, kleinsterBus(ctx.busse), cfg), jeBauart };
    }
    case "werkstatt": {
      const bt = cfg.bauteile.werkstatt;
      return { art: "werkstatt", arbeitsplaetze: felder(b, bt.feldA!, bt.feldB!) };
    }
    case "waschanlage":
      return { art: "waschanlage", busseJeStunde: cfg.waschDurchsatzProStunde };
    case "tankstelle": {
      const bt = cfg.bauteile.tankstelle;
      return { art: "tankstelle", zapfsaeulen: felder(b, bt.feldA!, bt.feldB!) };
    }
    case "lager":
    case "buero":
    case "toilette":
    case "kueche":
    case "pausenraum":
      return raumKapazitaet(b.typ, flaeche, cfg);
    case "stellflaeche":
      return flaechenKapazitaet(b, b, cfg);
  }
}

/** Kapazität einer Stellplatzfläche: Plätze nach dem Muster (A3d-9) über das Rechteck r mit den Einstellungen von e; `reihen` für einen Verbund (A3d-9a). */
export function flaechenKapazitaet(r: Rechteck, e: Bauteil, cfg: BetriebshofConfig, reihen?: Reihen): Kapazitaet {
  const m = musterVon(r, e, cfg, reihen);
  return { art: "stellflaeche", plaetze: m.plaetze.length, platzKurzM: e.platzKurzM!, platzLangM: e.platzLangM!, aufstellung: e.aufstellung! };
}

/** Kapazität von Lager und Räumen nach der Fläche (A2-18, A2-19); für einen Verbund die Gesamtfläche (A3d-6). */
export function raumKapazitaet(typ: "lager" | "buero" | "toilette" | "kueche" | "pausenraum", flaeche: number, cfg: BetriebshofConfig): Kapazitaet {
  switch (typ) {
    case "lager":
      return { art: "lager", lagereinheiten: Math.floor(flaeche * cfg.lagereinheitenProM2 + EPS) };
    case "buero":
      return { art: "buero" };
    case "toilette": {
      const toiletten = Math.floor(flaeche / cfg.toiletteM2ProKabine + EPS);
      return { art: "toilette", toiletten, beschaeftigte: beschaeftigteFuerToiletten(toiletten, cfg) };
    }
    case "kueche":
      return { art: "kueche", plaetze: Math.floor(flaeche / cfg.kuecheM2ProPlatz + EPS) };
    case "pausenraum":
      return { art: "pausenraum", plaetze: Math.max(0, Math.floor((flaeche - cfg.pausenraumGrundM2) / cfg.pausenraumM2ProPerson + EPS)) };
  }
}

/** Summe der Kapazitäten der Teile eines Verbunds (gleicher Typ). */
export function summeDerTeile(kaps: Kapazitaet[]): Kapazitaet {
  const k0 = kaps[0];
  const sum = (feld: string) => kaps.reduce((s, k) => s + ((k as unknown as Record<string, number>)[feld] ?? 0), 0);
  switch (k0.art) {
    case "halle": {
      const jeBauart: Record<string, number> = {};
      for (const k of kaps) if (k.art === "halle") for (const [b, v] of Object.entries(k.jeBauart)) jeBauart[b] = (jeBauart[b] ?? 0) + v;
      return { art: "halle", plaetze: sum("plaetze"), jeBauart };
    }
    case "werkstatt":
      return { art: "werkstatt", arbeitsplaetze: sum("arbeitsplaetze") };
    case "waschanlage":
      return { art: "waschanlage", busseJeStunde: sum("busseJeStunde") };
    case "tankstelle":
      return { art: "tankstelle", zapfsaeulen: sum("zapfsaeulen") };
    case "lager":
      return { art: "lager", lagereinheiten: sum("lagereinheiten") };
    case "toilette":
      return { art: "toilette", toiletten: sum("toiletten"), beschaeftigte: sum("beschaeftigte") };
    case "kueche":
      return { art: "kueche", plaetze: sum("plaetze") };
    case "pausenraum":
      return { art: "pausenraum", plaetze: sum("plaetze") };
    case "stellflaeche":
      return { ...k0, plaetze: sum("plaetze") };
    default:
      return k0;
  }
}

/** Grundregel A3d-3: je Kennzahl der größere Wert aus Verbundrechnung und Summe der Teile. */
export function groessere(a: Kapazitaet, b: Kapazitaet): Kapazitaet {
  if (a.art !== b.art) return a;
  const out = { ...a } as unknown as Record<string, unknown>;
  const bb = b as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) {
    if (typeof v === "number" && typeof bb[k] === "number") out[k] = Math.max(v, bb[k] as number);
    else if (v && typeof v === "object" && bb[k] && typeof bb[k] === "object") {
      const m: Record<string, number> = { ...(v as Record<string, number>) };
      for (const [x, w] of Object.entries(bb[k] as Record<string, number>)) m[x] = Math.max(m[x] ?? 0, w);
      out[k] = m;
    }
  }
  return out as unknown as Kapazitaet;
}

/**
 * Rechnung über den ganzen Verbund (A3d-4 bis A3d-6), oder null, wenn der Typ (noch) keine eigene Verbundrechnung hat;
 * dann gilt die Summe der Teile. `reihen`: Richtung der Reihen einer Stellplatzfläche (A3d-9a).
 */
export function verbundRechnung(typ: BauteilTyp, teile: Bauteil[], ctx: HofKontext, zugang: Map<number, Kontakt[]> = new Map(), reihen?: Reihen): Kapazitaet | null {
  if (teile.length < 2) return null;
  const flaeche = teile.reduce((s, b) => s + b.b * b.t, 0);
  if (typ === "lager" || typ === "buero" || typ === "toilette" || typ === "kueche" || typ === "pausenraum") return raumKapazitaet(typ, flaeche, ctx.cfg);
  if (typ === "werkstatt" || typ === "tankstelle") {
    const bt = ctx.cfg.bauteile[typ];
    const n = felderImVerbund(teile, bt.feldA!, bt.feldB!);
    return typ === "werkstatt" ? { art: "werkstatt", arbeitsplaetze: n } : { art: "tankstelle", zapfsaeulen: n };
  }
  if (typ === "stellflaeche") return flaechenKapazitaet(umriss(teile), teile[0], ctx.cfg, reihen);
  if (typ === "halle") {
    const jeBauart: Record<string, number> = {};
    for (const [k, m] of Object.entries(groessterJeBauart(ctx.busse))) jeBauart[k] = verbundHallenPlaetze(teile, zugang, m, ctx.cfg);
    return { art: "halle", plaetze: verbundHallenPlaetze(teile, zugang, kleinsterBus(ctx.busse), ctx.cfg), jeBauart };
  }
  return null;
}

/** Stirnseiten (kurze Seiten) eines Rechtecks. */
const stirnseiten = (r: Rechteck): Seite[] => (r.b < r.t ? ["n", "s"] : r.b > r.t ? ["w", "o"] : [...SEITEN]);

/** Länge der längsten zusammenhängenden Zufahrt auf einer Seite. */
const laengsteZufahrt = (zug: Kontakt[], s?: Seite) =>
  Math.max(0, ...vereinige(zug.filter((k) => !s || k.seite === s).map((k) => [k.von, k.bis] as [number, number])).map(([a, b]) => b - a));

/** Liegt eine Stirnseite von r in ganzer Länge an den Zufahrten? Nur dann erreicht ein Bus den Stell- oder Ladeplatz. */
export const anStirnseite = (r: Rechteck, zug: Kontakt[]): boolean => stirnseitenAmWeg(r, zug, stirnseiten(r)).length > 0;

/** Die Seiten aus `seiten`, die in ganzer Länge an den Zufahrten liegen. */
const stirnseitenAmWeg = (r: Rechteck, zug: Kontakt[], seiten: readonly Seite[]): Seite[] => seiten.filter((s) => laengsteZufahrt(zug, s) >= seitenLaenge(r, s) - EPS);

/**
 * Zufahrt eines Platzes auf einer Fläche ohne Weg (A3d-28), nach derselben Regel wie beim einzelnen Stellplatz: die
 * Stirnseiten am Rand der Fläche, die ganz an Fahrflächen aus `fahr` liegen, und die Ids dieser Fahrflächen.
 */
export function zufahrtOhneWeg(pl: FlaechenPlatz, fahr: readonly Bauteil[]): { seiten: Seite[]; an: number[] } {
  const zug = fahr.map((d) => ({ id: d.id, k: kontakt(pl, d) })).filter((x): x is { id: number; k: Kontakt } => !!x.k);
  const seiten = stirnseitenAmWeg(pl, zug.map((x) => x.k), pl.gegenstirn ? [pl.stirn, pl.gegenstirn] : [pl.stirn]);
  return { seiten, an: zug.filter((x) => seiten.includes(x.k.seite)).map((x) => x.id) };
}

/** Ist die Fahrfläche groß genug, dass ein Bus darauf vorwärts wenden kann? */
export const istWendeflaeche = (r: Rechteck, cfg: BetriebshofConfig) => Math.min(r.b, r.t) >= cfg.wendeflaecheMinM - EPS;

/** Mitte der Torseite am Grundstücksrand (dort beginnt die Straße). */
export function torPunkt(t: Rechteck, s: Seite): [number, number] {
  return s === "n" ? [t.x + t.b / 2, t.y] : s === "s" ? [t.x + t.b / 2, t.y + t.t] : s === "w" ? [t.x, t.y + t.t / 2] : [t.x + t.b, t.y + t.t / 2];
}

/**
 * Fahrflächen, die eine Fläche umschließen (Rundweg, Koko 25.11.2026): Auf dem 1-m-Raster sind die Löcher der befahrbaren
 * Fläche die nicht befahrbaren Zellen, die nicht mit dem Bereich außerhalb verbunden sind. Ein Fahrweg liegt auf einem
 * Rundweg, wenn er an ein solches Loch grenzt. Drei Fahrwege, die sich an einer Einmündung nur gegenseitig berühren,
 * umschließen nichts und bilden keinen Rundweg.
 */
export function umschliessendeFahrflaechen(fahr: Bauteil[], flaeche: Rechteck): Set<number> {
  const x0 = Math.floor(flaeche.x) - 1, y0 = Math.floor(flaeche.y) - 1;
  const B = Math.ceil(flaeche.b) + 2, T = Math.ceil(flaeche.t) + 2;
  const eigner = new Int32Array(B * T).fill(-1);
  for (const d of fahr)
    for (let y = Math.max(0, Math.floor(d.y) - y0); y < Math.min(T, Math.ceil(d.y + d.t) - y0); y++)
      for (let x = Math.max(0, Math.floor(d.x) - x0); x < Math.min(B, Math.ceil(d.x + d.b) - x0); x++) eigner[y * B + x] = d.id;
  // Außenbereich: von der Randzeile aus alle nicht befahrbaren Zellen (4 Richtungen)
  const aussen = new Uint8Array(B * T);
  const q: number[] = [0];
  aussen[0] = 1;
  while (q.length) {
    const i = q.pop()!;
    const x = i % B, y = (i - x) / B;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= B || ny >= T) continue;
      const j = ny * B + nx;
      if (aussen[j] || eigner[j] >= 0) continue;
      aussen[j] = 1;
      q.push(j);
    }
  }
  const out = new Set<number>();
  for (let i = 0; i < B * T; i++) {
    if (eigner[i] >= 0 || aussen[i]) continue;
    // Lochzelle: angrenzende Fahrflächen (8 Richtungen) liegen auf dem Rundweg
    const x = i % B, y = (i - x) / B;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < B && ny < T && eigner[ny * B + nx] >= 0) out.add(eigner[ny * B + nx]);
      }
  }
  return out;
}

/**
 * Fahrwege ohne Wendemöglichkeit (Annahme A2-31, geschärft am 25.11.2026). Netz: Tore und Fahrwege, verbunden bei breitem
 * Kontakt. Ein Fahrweg hat eine Wendemöglichkeit, wenn er auf einem Rundweg liegt, der eine Fläche umschließt, oder auf
 * einer Durchfahrt zwischen zwei Toren, deren Torseiten mindestens wendeflaecheMinM auseinander liegen, oder wenn hinter
 * ihm, vom nächsten Tor aus gesehen, eine Wendefläche (beide Seiten mindestens wendeflaecheMinM), ein solcher Rundweg oder
 * eine solche Durchfahrt liegt. Er selbst zählt dabei mit. Endet eine Fahrfläche an einer Fuge (A2-35), liegt sie auch
 * hinter dem zweiten Partner, solange auf ihrer Seite kein Tor liegt: wie bei einem durchgehenden Fahrweg.
 */
export function ohneWendemoeglichkeit(
  fahr: Bauteil[], nachbarn: Map<number, number[]>, torSeite: Map<number, Seite>, flaeche: Rechteck, cfg: BetriebshofConfig,
  fugen: readonly Fuge[] = [],
): number[] {
  const ids = new Set(fahr.map((d) => d.id));
  const adj = new Map<number, number[]>();
  for (const d of fahr) adj.set(d.id, (nachbarn.get(d.id) ?? []).filter((n) => ids.has(n)));
  const bfs = (starts: number[], sperre?: number) => {
    const dist = new Map<number, number>(starts.map((s) => [s, 0]));
    const vorg = new Map<number, number>();
    const q = [...starts];
    while (q.length) {
      const x = q.shift()!;
      for (const y of adj.get(x) ?? []) {
        if (y === sperre || dist.has(y)) continue;
        dist.set(y, dist.get(x)! + 1);
        vorg.set(y, x);
        q.push(y);
      }
    }
    return { dist, vorg };
  };
  // Rundweg: grenzt an eine umschlossene Fläche UND liegt im Netz auf einem Kreis (breite Verbindungen, keine Ecken)
  const imKreis = new Set<number>();
  for (const [x, ys] of adj)
    for (const y of ys) {
      if (x >= y) continue;
      // Kante x-y liegt auf einem Kreis, wenn y ohne diese Kante von x aus erreichbar ist
      const ges = new Set([x]);
      const q = [x];
      while (q.length) {
        const u = q.shift()!;
        for (const v of adj.get(u) ?? []) if (!(u === x && v === y) && !ges.has(v)) (ges.add(v), q.push(v));
      }
      if (ges.has(y)) (imKreis.add(x), imKreis.add(y));
    }
  const rundweg = new Set([...umschliessendeFahrflaechen(fahr, flaeche)].filter((id) => imKreis.has(id)));
  // Durchfahrt: kürzester Weg zwischen zwei Toren, die weit genug auseinander liegen
  const tore = fahr.filter((d) => torSeite.has(d.id));
  for (let i = 0; i < tore.length; i++)
    for (let j = i + 1; j < tore.length; j++) {
      const [ax, ay] = torPunkt(tore[i], torSeite.get(tore[i].id)!), [bx, by] = torPunkt(tore[j], torSeite.get(tore[j].id)!);
      if (Math.hypot(ax - bx, ay - by) < cfg.wendeflaecheMinM - EPS) continue;
      const { dist, vorg } = bfs([tore[i].id]);
      if (!dist.has(tore[j].id)) continue;
      for (let x: number | undefined = tore[j].id; x !== undefined; x = vorg.get(x)) rundweg.add(x);
    }
  const { dist } = bfs(tore.map((t) => t.id));
  const wende = new Set(fahr.filter((d) => istWendeflaeche(d, cfg)).map((d) => d.id));
  const out: number[] = [];
  for (const d of fahr) {
    if (d.typ !== "fahrweg" || rundweg.has(d.id) || !dist.has(d.id)) continue;
    // Vorgänger in Richtung des nächsten Tors; dahinter liegt alles, was ohne ihn erreichbar ist
    const vor = adj.get(d.id)!.find((y) => dist.get(y) === dist.get(d.id)! - 1);
    const hinter = [...bfs([d.id], vor).dist.keys()];
    for (const x of fugen) {
      if (x.partner !== d.id) continue;
      const jenseits = [...bfs([x.id], x.haupt).dist.keys()];
      if (!jenseits.some((y) => torSeite.has(y))) hinter.push(...jenseits);
    }
    if (!hinter.some((x) => wende.has(x) || rundweg.has(x))) out.push(d.id);
  }
  return out;
}

/**
 * Fugen (A2-35): Reicht an einer Seite einer Fahrfläche kein einzelner Kontakt, decken dort aber zwei miteinander
 * verbundene, aneinanderstoßende Fahrflächen zusammen mindestens die kleinste Zufahrtsbreite, ist sie verbunden. In
 * `nachbarn` kommt nur die Verbindung mit dem größeren Kontakt (bei Gleichstand kleinere Id), sonst entstünde ein Kreis
 * aus drei Fahrflächen, und Sackgassen und Wendemöglichkeit würden falsch beurteilt. Die zweite steht im Ergebnis.
 */
function verbindeFugen(fahr: readonly Bauteil[], nachbarn: Map<number, number[]>, minM: number): Fuge[] {
  const reicht = (k: Kontakt | null) => !!k && k.bis - k.von >= minM - EPS;
  const fugen: Fuge[] = [];
  for (const d of fahr) {
    const an = fahr.filter((x) => x.id !== d.id).map((x) => ({ x, k: kontakt(d, x) })).filter((p): p is { x: Bauteil; k: Kontakt } => !!p.k);
    for (const s of SEITEN) {
      const seite = an.filter((p) => p.k.seite === s).sort((p, q) => p.k.von - q.k.von);
      if (seite.some((p) => reicht(p.k))) continue;
      for (let i = 0; i + 1 < seite.length; i++) {
        const p = seite[i], q = seite[i + 1];
        if (Math.abs(p.k.bis - q.k.von) > EPS || q.k.bis - p.k.von < minM - EPS || !reicht(kontakt(p.x, q.x))) continue;
        const lp = p.k.bis - p.k.von, lq = q.k.bis - q.k.von;
        const pZuerst = Math.abs(lp - lq) > EPS ? lp > lq : p.x.id < q.x.id;
        const [haupt, zweite] = pZuerst ? [p.x.id, q.x.id] : [q.x.id, p.x.id];
        if (!nachbarn.get(d.id)!.includes(haupt)) {
          nachbarn.get(d.id)!.push(haupt);
          nachbarn.get(haupt)!.push(d.id);
        }
        fugen.push({ id: d.id, haupt, partner: zweite });
      }
    }
  }
  return fugen;
}

/** Tore und Fahrwege eines Hofs mit ihren Verbindungen und Meldungen. */
interface Fahrnetz {
  fehler: HofMeldung[];
  torSeite: Map<number, Seite>;
  nachbarn: Map<number, number[]>;
  fahrFugen: Fuge[];
  erreichbar: Set<number>;
  fahrErreichbar: Bauteil[];
}

function fahrnetz(f: Rechteck, fahr: readonly Bauteil[], cfg: BetriebshofConfig): Fahrnetz {
  const fehler: HofMeldung[] = [];
  const tore = fahr.filter((b) => b.typ === "tor");
  const torSeite = new Map<number, Seite>();
  if (!tore.length) fehler.push({ code: "keinTor" });
  for (const t of tore) {
    const s = randSeite(f, t);
    if (s) torSeite.set(t.id, s);
    else fehler.push({ code: "torNichtAmRand", bauteil: t.id });
  }

  // Fahrflächen, die vom Tor aus erreichbar sind (Verbindung mindestens so breit wie die kleinste Zufahrt)
  const erreichbar = new Set<number>();
  const nachbarn = new Map<number, number[]>(fahr.map((d) => [d.id, []]));
  for (const a of fahr)
    for (const b of fahr) {
      const k = a.id < b.id ? kontakt(a, b) : null;
      if (k && k.bis - k.von >= cfg.zufahrtMinM - EPS) {
        nachbarn.get(a.id)!.push(b.id);
        nachbarn.get(b.id)!.push(a.id);
      }
    }
  const fahrFugen = verbindeFugen(fahr, nachbarn, cfg.zufahrtMinM);
  // Ein Layout ist ein zusammenhängendes Netz: mehrere Tore sind erlaubt, aber nur im selben Netz.
  // Gemeldet wird jedes Netz außer dem größten (meiste Fahrflächen), jeweils an seinem ersten Tor.
  const netze: { tor: number; groesse: number }[] = [];
  for (const t of torSeite.keys()) {
    if (erreichbar.has(t)) continue;
    erreichbar.add(t);
    let groesse = 1;
    const schlange = [t];
    while (schlange.length) {
      for (const n of nachbarn.get(schlange.shift()!)!) if (!erreichbar.has(n)) (erreichbar.add(n), schlange.push(n), groesse++);
    }
    netze.push({ tor: t, groesse });
  }
  if (netze.length > 1) {
    const haupt = netze.reduce((a, b) => (b.groesse > a.groesse ? b : a));
    for (const n of netze) if (n !== haupt) fehler.push({ code: "getrennteNetze", bauteil: n.tor });
  }
  return { fehler, torSeite, nachbarn, fahrFugen, erreichbar, fahrErreichbar: fahr.filter((d) => erreichbar.has(d.id)) };
}

/** Ergebnis von `rechnePlaetze`: dazu das Fahrnetz und die Flächen, die sich berühren und nicht verschmelzen. */
interface PlatzRechnung extends PlatzAnalyse {
  netz: Fahrnetz;
  nichtVerschmolzen: number[];
}

/**
 * Zwischenergebnisse für viele Proben desselben Hofs: Der Schutz belegter Plätze (A3d-17) versucht viele Trennungen, die
 * sich nur in den Merkmalen `eigenstaendig` und `reihenFest` unterscheiden. Ein Speicher gilt nur für Höfe, in denen
 * Teile mit derselben Id bis auf diese Merkmale, die Gassenbreite, das Feld `ohneWeg` und die Ladestationen gleich sind; Teile und Grundstück dürfen wechseln.
 */
export type AnalyseSpeicher = Map<string, NetzSpeicher>;

/** Alles, was bei gleichem Grundstück und gleichen Toren und Fahrwegen gilt. */
interface NetzSpeicher {
  netz: Fahrnetz;
  zugang: Map<number, Kontakt[]>;
  /** Teile, die sich berühren, nach allen Teilen (`kennung`). */
  paare: Map<string, [number, number][]>;
  /** Plätze einer Fläche für sich allein (`kennung`). */
  jeTeil: Map<string, { alle: number; erreichbar: number }>;
  /** Je Gruppe von Flächen (Ids, Gassenbreite und festgehaltene Reihen): Richtung der Reihen, oder null, wenn sie nicht verschmilzt. */
  reihen: Map<string, Reihen | null>;
  /** Je Flächen-Verbund (Ids, Gassenbreite und Richtung der Reihen). */
  flaechen: Map<string, FlaechenPlaetze>;
  /** Je Hallen-Verbund (Ids): Hat er mindestens einen Platz? */
  hallen: Map<string, boolean>;
  /** Fertige Rechnungen nach Teilen und Merkmalen. */
  fertig: Map<string, PlatzRechnung>;
}

/** Id eines Teils mit seiner Gassenbreite oder der Richtung ohne Weg als Schlüssel im Speicher. */
const kennung = (b: Bauteil): string => (b.ohneWeg ? `${b.id}w${b.ohneWeg}` : b.gasseM === undefined ? `${b.id}` : `${b.id}g${b.gasseM}`);

/** Wert aus dem Speicher, beim ersten Mal gerechnet. */
function merke<K, V>(m: Map<K, V>, k: K, rechne: () => V): V {
  let v = m.get(k);
  if (v === undefined) m.set(k, (v = rechne()));
  return v;
}

function rechnePlaetze(hof: Betriebshof, ctx: HofKontext, speicher: AnalyseSpeicher = new Map()): PlatzRechnung {
  const { cfg } = ctx, f = hof.grundstueck.flaeche, alle = hof.bauteile;
  const fahr = alle.filter((b) => BEFAHRBAR.includes(b.typ));
  const s = merke(speicher, [f.x, f.y, f.b, f.t, ...fahr.map((b) => b.id)].join(), (): NetzSpeicher => ({
    netz: fahrnetz(f, fahr, cfg), zugang: new Map(), paare: new Map(), jeTeil: new Map(), reihen: new Map(), flaechen: new Map(), hallen: new Map(), fertig: new Map(),
  }));
  return merke(s.fertig, alle.map((b) => `${kennung(b)}${b.eigenstaendig ? "e" : ""}${b.reihenFest ?? ""}`).join(), () => {
    const { erreichbar, fahrErreichbar } = s.netz;
    const zugang = new Map<number, Kontakt[]>();
    for (const b of alle) {
      if (BEFAHRBAR.includes(b.typ)) continue;
      zugang.set(b.id, merke(s.zugang, b.id, () => fahrErreichbar.map((d) => kontakt(b, d)).filter((k): k is Kontakt => !!k)));
    }
    // Gewählte Richtung der Reihen je Flächen-Verbund (Schlüssel: kleinste Id)
    const reihenVon = new Map<number, Reihen>();
    const jeTeil = (b: Bauteil) => merke(s.jeTeil, kennung(b), () => flaechenPlaetze(b, b, fahrErreichbar, cfg));
    const { verbuende, von: verbundVon, getrennt: nichtVerschmolzen } = bildeVerbuende(alle, cfg, gleicheFlaeche(cfg), (g) => {
      if (g[0].typ !== "stellflaeche") return true;
      const reihen = merke(s.reihen, g.map((b) => `${kennung(b)}${b.reihenFest ?? ""}`).join(), () => verbundReihen(g, fahrErreichbar, cfg, jeTeil));
      if (reihen) reihenVon.set(g[0].id, reihen);
      return reihen !== null;
    }, merke(s.paare, alle.map(kennung).join(), () => beruehrendePaare(alle, cfg)));
    const nachId = new Map(alle.map((b) => [b.id, b]));
    const verbunden = new Set<number>(erreichbar);
    // Ein Bus erreicht einen einzelnen Platz, wenn eine Stirnseite ganz an Fahrweg oder Tor grenzt
    for (const b of alle) if (BUSPLATZ.includes(b.typ) && anStirnseite(b, zugang.get(b.id) ?? [])) verbunden.add(b.id);
    const flaechen = new Map<number, FlaechenPlaetze>();
    for (const v of verbuende) {
      const teile = () => v.teile.map((id) => nachId.get(id)!);
      if (v.typ === "halle") {
        // Ein Hallen-Verbund ist erreichbar, wenn er mindestens einen Platz hat; dann alle seine Teile (A3d-5)
        if (merke(s.hallen, v.teile.join(), () => hallenPlaetzeImVerbund(teile(), zugang, kleinsterBus(ctx.busse), cfg) > 0)) for (const id of v.teile) verbunden.add(id);
      } else if (v.typ === "stellflaeche") {
        // Stellplatzflächen (A3d-10): Eine Gasse ist angeschlossen, wenn an einem ihrer Enden auf mindestens 3,5 m
        // erreichbare Tore oder Fahrwege liegen. Plätze an angeschlossenen Gassen sind erreichbar. Ohne Weg zählt jeder Platz für sich (A3d-28).
        const fl = merke(s.flaechen, `${teile().map(kennung).join()}${reihenVon.get(v.id) ?? ""}`, () => {
          const rechteck = umriss(teile()), e = nachId.get(v.id)!;
          const reihen = e.ohneWeg ?? reihenVon.get(v.id) ?? reihenRichtung(rechteck, e.aufstellung!);
          const muster = musterVon(rechteck, e, cfg, reihen), amRand = e.ohneWeg ? fahrErreichbar.filter((d) => kontakt(rechteck, d)) : [];
          const anschlussAn = e.ohneWeg ? muster.plaetze.map((pl) => zufahrtOhneWeg(pl, amRand).an) : gassenAnschluss(muster, fahrErreichbar, cfg);
          const angeschlossen = anschlussAn.map((x) => x.length > 0);
          return { id: v.id, rechteck, reihen, muster, ohneWeg: !!e.ohneWeg, angeschlossen, anschlussAn, erreichbar: muster.plaetze.filter((pl) => platzErreichbar({ angeschlossen }, pl)).length };
        });
        flaechen.set(v.id, fl);
        if (fl.erreichbar > 0) for (const id of v.teile) verbunden.add(id);
      }
    }
    return { verbunden, zugang, verbuende, verbundVon, flaechen, netz: s.netz, nichtVerschmolzen };
  });
}

/** Nur was für die Plätze der Busse zählt, mit denselben Ergebnissen wie `analysiereHof`. Das Ergebnis nicht ändern, es kann aus dem Speicher kommen. */
export const analysierePlaetze = (hof: Betriebshof, ctx: HofKontext, speicher?: AnalyseSpeicher): PlatzAnalyse => rechnePlaetze(hof, ctx, speicher);

/**
 * Prüft das Layout: Ein Layout ist nur gültig, wenn Tor, Fahrwege und alle Bauteile verbunden sind
 * und ein Bus jeden Stellplatz erreichen kann. Warnt bei Sackgassen. Rechnet die Kapazitäten.
 */
export function analysiereHof(hof: Betriebshof, ctx: HofKontext, speicher?: AnalyseSpeicher): HofAnalyse {
  const cfg = ctx.cfg;
  const f = hof.grundstueck.flaeche;
  const alle = hof.bauteile, nachId = new Map(alle.map((b) => [b.id, b]));
  const { netz, zugang, verbuende, verbundVon, nichtVerschmolzen, ...plaetze } = rechnePlaetze(hof, ctx, speicher);
  const { torSeite, nachbarn, fahrFugen, erreichbar, fahrErreichbar } = netz;
  const fehler: HofMeldung[] = [...netz.fehler];
  const warnungen: HofMeldung[] = [];
  const verbunden = new Set(plaetze.verbunden);
  for (const b of alle) {
    if (BUSPLATZ.includes(b.typ)) {
      if (!verbunden.has(b.id)) fehler.push({ code: "stellplatzNichtErreichbar", bauteil: b.id });
    } else if (b.typ === "halle") {
      if (!verbunden.has(b.id)) fehler.push({ code: "halleNichtErreichbar", bauteil: b.id });
    } else if (BUSANLAGE.includes(b.typ)) {
      if (laengsteZufahrt(zugang.get(b.id) ?? []) >= cfg.zufahrtMinM - EPS) verbunden.add(b.id);
    }
  }
  // Ein Verbund ist ein Bauteil: Werkstatt, Waschanlage und Tankstelle brauchen die Zufahrt am ganzen Verbund (Kanten
  // aller Teile auf derselben Linie zusammengefasst); dann sind alle Teile verbunden
  for (const v of verbuende) {
    if (!BUSANLAGE.includes(v.typ) || v.teile.length < 2) continue;
    if (verbundZufahrt(v.teile.map((id) => nachId.get(id)!), zugang) >= cfg.zufahrtMinM - EPS) for (const id of v.teile) verbunden.add(id);
  }
  // Gründe für "nicht verschmolzen" (Hinweis im Editor): eigenständig (A3d-17), andere Einstellungen oder Gassen (A3d-27), Form oder Plätze (A3d-9a)
  const nichtVerschmolzenGrund = new Map<number, TrennGrund>();
  for (const id of nichtVerschmolzen) nichtVerschmolzenGrund.set(id, "form");
  for (const a of alle)
    for (const b of alle) {
      if (a.id >= b.id || !beruehrenSich(a, b, cfg) || verbundVon.get(a.id) === verbundVon.get(b.id)) continue;
      const grund = a.eigenstaendig || b.eigenstaendig ? "belegt" : nurAndereGasse(a, b, cfg) ? "gasse" : "einstellungen";
      for (const x of [a, b]) if (!nichtVerschmolzenGrund.has(x.id) && (grund !== "belegt" || x.eigenstaendig)) nichtVerschmolzenGrund.set(x.id, grund);
    }
  const flaechen = new Map<number, FlaechenInfo>();
  for (const v of verbuende) {
    if (v.typ !== "stellflaeche") continue;
    const fl = plaetze.flaechen.get(v.id)!;
    const stationen = new Map<number, Ladestation>();
    for (const s of v.teile.flatMap((id) => nachId.get(id)!.stationen ?? [])) {
      const pl = platzAn(fl.muster, s.x, s.y);
      if (pl) stationen.set(pl.nr, s);
    }
    flaechen.set(v.id, { ...fl, stationen });
    if (fl.ohneWeg) {
      // Sie darf ohne Weg geplant und gekauft werden (A3d-28): Das macht den Hof nicht ungültig
      if (!fl.erreichbar || fl.erreichbar < fl.muster.plaetze.length) warnungen.push({ code: fl.erreichbar ? "plaetzeOhneZufahrt" : "flaecheOhneZufahrt", bauteil: v.id });
    } else if (fl.erreichbar > 0) {
      if (fl.angeschlossen.some((x) => !x)) warnungen.push({ code: "gasseOhneAnschluss", bauteil: v.id });
    } else fehler.push({ code: "flaecheNichtErreichbar", bauteil: v.id });
  }

  // Räume ohne Busverkehr: an Fahrfläche oder an einem verbundenen Gebäude
  let geaendert = true;
  while (geaendert) {
    geaendert = false;
    for (const r of alle) {
      if (!RAUM.includes(r.typ) || verbunden.has(r.id)) continue;
      const ok = alle.some((n) => {
        if (n.id === r.id || !verbunden.has(n.id) || !(BEFAHRBAR.includes(n.typ) || GEBAEUDE.includes(n.typ))) return false;
        const k = kontakt(r, n);
        return !!k && k.bis - k.von >= cfg.gebaeudeKontaktMinM - EPS;
      });
      if (ok) (verbunden.add(r.id), (geaendert = true));
    }
  }
  for (const b of alle) {
    // Stellplatzflächen prüfen ihre Anbindung selbst (A3d-10)
    if (verbunden.has(b.id) || BUSPLATZ.includes(b.typ) || b.typ === "halle" || b.typ === "stellflaeche" || (b.typ === "tor" && !torSeite.has(b.id))) continue;
    fehler.push({ code: "nichtVerbunden", bauteil: b.id });
  }

  // Sackgassen: Fahrweg mit höchstens einem Anschluss, an dem nichts liegt; auch eine Fahrfläche an der Fuge liegt an ihm (A2-35)
  for (const d of fahrErreichbar) {
    if (d.typ !== "fahrweg" || fahrFugen.some((x) => x.partner === d.id) || nachbarn.get(d.id)!.filter((n) => erreichbar.has(n)).length > 1) continue;
    const genutzt = alle.some((b) => !BEFAHRBAR.includes(b.typ) && kontakt(b, d));
    if (!genutzt) warnungen.push({ code: "sackgasse", bauteil: d.id });
  }
  for (const id of ohneWendemoeglichkeit(fahrErreichbar, nachbarn, torSeite, f, cfg, fahrFugen)) {
    const d = fahrErreichbar.find((x) => x.id === id)!;
    // Nur Fahrwege, an denen Bus-Plätze liegen (Stellplätze, Ladeplätze, Hallen mit Zufahrt über diesen Weg)
    const mitPlaetzen = [...flaechen.values()].some((fl) => fl.anschlussAn.some((an) => an.includes(id))) || alle.some((b) => {
      if (!(BUSPLATZ.includes(b.typ) || b.typ === "halle") || !verbunden.has(b.id)) return false;
      const k = kontakt(b, d);
      return !!k && k.bis - k.von >= Math.min(cfg.zufahrtMinM, kleinsterBus(ctx.busse).breiteM) - EPS;
    });
    if (mitPlaetzen) warnungen.push({ code: "keineWendemoeglichkeit", bauteil: id });
  }

  const kapazitaet = new Map<number, Kapazitaet>();
  for (const b of alle) kapazitaet.set(b.id, kapazitaetVon(b, zugang.get(b.id) ?? [], ctx));

  // Verbünde (A3d-1): Kapazität nach der Grundregel A3d-3. Die Summe der Teile zählt nur verbundene Teile (wie bisher);
  // die Rechnung über den ganzen Verbund nur, wenn alle Teile verbunden sind.
  const verbundKapazitaet = new Map<number, Kapazitaet>();
  for (const v of verbuende) {
    const teile = v.teile.map((id) => nachId.get(id)!);
    const mitVerbindung = teile.filter((b) => verbunden.has(b.id));
    const summeTeile = summeDerTeile((mitVerbindung.length ? mitVerbindung : teile).map((b) => kapazitaet.get(b.id)!));
    // Teilweise verbundene Verbünde zählen nur ihre verbundenen Teile; ganz verbundene oder ganz unverbundene rechnen über den Verbund
    const ganz = mitVerbindung.length === teile.length || mitVerbindung.length === 0 ? verbundRechnung(v.typ, teile, ctx, zugang, flaechen.get(v.id)?.reihen) : null;
    verbundKapazitaet.set(v.id, ganz ? groessere(ganz, summeTeile) : summeTeile);
  }

  const hallenStationen: HofAnalyse["hallenStationen"] = new Map();
  for (const v of verbuende) {
    if (v.typ !== "halle") continue;
    const mit = alle.filter((b) => b.hallenStationen?.length && v.teile.includes(b.id)).map((b) => ({ kw: b.ladeleistungKw!, teil: b.id, n: b.hallenStationen!.length }));
    if (mit.length) hallenStationen.set(v.id, { anzahl: mit.reduce((n, x) => n + x.n, 0), ladeleistungKw: haeufigsteLeistung(mit)! });
  }

  const summe: HofSumme = {
    stellplaetze: 0, hallenplaetze: 0, flaechenplaetze: 0, abstellplaetze: 0, werkstattArbeitsplaetze: 0, zapfsaeulen: 0, ladepunkte: 0,
    waschBusseJeStunde: 0, lagereinheiten: 0, toilettenBeschaeftigte: 0, kuechenPlaetze: 0, pausenPlaetze: 0,
  };
  for (const v of verbuende) {
    if (!v.teile.some((id) => verbunden.has(id))) continue;
    const k = verbundKapazitaet.get(v.id)!;
    if (k.art === "stellplatz") {
      summe.stellplaetze++;
      if (k.ladeleistungKw !== undefined) summe.ladepunkte++;
    } else if (k.art === "halle") {
      summe.hallenplaetze += k.plaetze;
      summe.ladepunkte += Math.min(k.plaetze, hallenStationen.get(v.id)?.anzahl ?? 0);
    }
    else if (k.art === "stellflaeche") {
      const fl = flaechen.get(v.id)!;
      summe.flaechenplaetze += fl.erreichbar;
      if (fl.stationen.size) summe.ladepunkte += fl.muster.plaetze.filter((pl) => fl.stationen.has(pl.nr) && platzErreichbar(fl, pl)).length;
    }
    else if (k.art === "werkstatt") summe.werkstattArbeitsplaetze += k.arbeitsplaetze;
    else if (k.art === "tankstelle") summe.zapfsaeulen += k.zapfsaeulen;
    else if (k.art === "ladeplatz") summe.ladepunkte++;
    else if (k.art === "waschanlage") summe.waschBusseJeStunde += k.busseJeStunde;
    else if (k.art === "lager") summe.lagereinheiten += k.lagereinheiten;
    else if (k.art === "toilette") summe.toilettenBeschaeftigte += k.beschaeftigte;
    else if (k.art === "kueche") summe.kuechenPlaetze += k.plaetze;
    else if (k.art === "pausenraum") summe.pausenPlaetze += k.plaetze;
  }
  summe.abstellplaetze = summe.stellplaetze + summe.hallenplaetze + summe.flaechenplaetze;

  // Ein Verbund, in den das Mindestmaß seines Typs nicht passt, macht das Layout ungültig (A3d-19)
  for (const v of verbuende) {
    if (v.teile.length < 2) continue;
    const teile = v.teile.map((id) => nachId.get(id)!);
    if (!mindestmassImVerbund(v.typ, teile, ctx)) fehler.push({ code: "verbundZuKlein", bauteil: v.id });
  }

  const fehltFuerBetrieb: BauteilTyp[] = [];
  if (!alle.some((b) => b.typ === "tor" && verbunden.has(b.id))) fehltFuerBetrieb.push("tor");
  if (summe.abstellplaetze === 0) fehltFuerBetrieb.push("stellplatz");
  if (!alle.some((b) => b.typ === "werkstatt" && verbunden.has(b.id))) fehltFuerBetrieb.push("werkstatt");
  if (!alle.some((b) => b.typ === "buero" && verbunden.has(b.id))) fehltFuerBetrieb.push("buero");
  const gueltig = fehler.length === 0;
  return { gueltig, betriebsbereit: gueltig && fehltFuerBetrieb.length === 0, fehler, warnungen, fehltFuerBetrieb, verbunden, zugang, torSeite, fahrNachbarn: nachbarn, fahrFugen, kapazitaet, verbuende, verbundVon, nichtVerschmolzen, nichtVerschmolzenGrund, flaechen, verbundKapazitaet, hallenStationen, summe };
}

/** Wie viele Busse dieser Größe kann der Hof abstellen? (Stellplätze, auf die er passt, plus Hallenplätze je Verbund.) */
export function fuhrparkGrenze(hof: Betriebshof, a: HofAnalyse, bus: BusMass, cfg: BetriebshofConfig): number {
  let n = 0;
  for (const b of hof.bauteile) {
    if (!a.verbunden.has(b.id)) continue;
    if (b.typ === "stellplatz" && passtBus(bus, b, cfg)) n++;
  }
  for (const v of a.verbuende) {
    if (v.typ !== "halle" || !v.teile.some((id) => a.verbunden.has(id))) continue;
    n += hallenPlaetzeImVerbund(v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!), a.zugang, bus, cfg);
  }
  // Plätze auf Stellplatzflächen zählen wie Stellplätze (Konzept), wenn der Bus auf das Platzmaß passt
  for (const fl of a.flaechen.values()) if (fl.muster.plaetze.length && passtBus(bus, fl.muster.plaetze[0], cfg)) n += fl.erreichbar;
  return n;
}

/**
 * Darf ein Teil abgerissen werden, ohne dass ein Verbund danach kleiner als das Mindestmaß seines Typs ist (A3d-19)?
 * Die Plätze der Busse prüft `abrissErlaubt` (A3-22, A3d-13).
 */
export function teilabrissLaesstMindestmass(hof: Betriebshof, bauteilId: number, ctx: HofKontext): boolean {
  // Dieselben Verbünde wie in der Analyse (mit den Bedingungen der Stellplatzfläche; Regression Prüfung 3d, V3)
  const vorher = analysiereHof(hof, ctx).verbundVon.get(bauteilId);
  if (!vorher || vorher.teile.length < 2) return true;
  const probe = hof.bauteile.filter((b) => b.id !== bauteilId);
  const nachher = analysiereHof({ ...hof, bauteile: probe }, ctx).verbundVon;
  // Jedes verbleibende Teil des bisherigen Verbunds liegt danach in einem Verbund, der das Mindestmaß enthält
  return vorher.teile
    .filter((id) => id !== bauteilId)
    .every((id) => mindestmassImVerbund(vorher.typ, nachher.get(id)!.teile.map((t) => probe.find((b) => b.id === t)!), ctx));
}
