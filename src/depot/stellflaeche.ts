import type { Rechteck, Seite } from "./rechteck";

/** Aufstellung der Busse auf einer Stellplatzfläche, bezogen auf die lange Seite der Fläche (A3d-9). */
export type Aufstellung = "senkrecht" | "laengs";

/** Richtung, in der die Reihen und Fahrgassen laufen: "x" von West nach Ost, "y" von Nord nach Süd. */
export type Reihen = "x" | "y";

/** Richtung der Reihen nach der langen Seite des Rechtecks (A3d-9); bei Quadraten gilt die Seite in x-Richtung als lange Seite. */
export function reihenRichtung(r: { b: number; t: number }, aufstellung: Aufstellung): Reihen {
  const langInX = r.b >= r.t;
  return (aufstellung === "laengs") === langInX ? "y" : "x";
}

export interface FlaechenPlatz extends Rechteck {
  /** Anzeige: Reihe für Reihe ab Nordwest, ab 1 (A3d-11). */
  nr: number;
  /** Gasse, an der die Stirnseite des Platzes liegt (Index in `gassen`), und die Seite des Platzes zur Gasse. */
  gasse: number;
  stirn: Seite;
}

export interface FlaechenMuster {
  plaetze: FlaechenPlatz[];
  /** Fahrgassen, jeweils über die ganze Länge der Fläche (von Rand zu Rand). */
  gassen: Rechteck[];
  /** Flächen ohne Platz und ohne Gasse. */
  ungenutzt: Rechteck[];
}

const EPS = 1e-9;

/**
 * Muster einer Stellplatzfläche (A3d-9): Busse "senkrecht" oder "längs" zur langen Seite der Fläche, Gassen quer zu den
 * Bussen. Ab Nordwest Doppelreihen (Reihe, Gasse, Reihe), danach eine einzelne Reihe mit Gasse nur, wenn die Resttiefe
 * mindestens Platzlänge + Gasse ist. Plätze je Reihe = ⌊Gassenlänge / Platzbreite⌋. Deterministisch.
 * Die Reihen laufen nach der langen Seite des Rechtecks; ein Verbund kann mit `reihen` die andere Richtung haben (A3d-9a).
 */
export function stellflaechenMuster(
  r: Rechteck, platzKurzM: number, platzLangM: number, aufstellung: Aufstellung, gasseM: number, reihen: Reihen = reihenRichtung(r, aufstellung),
): FlaechenMuster {
  // Die Tiefe (Stapelrichtung, Busachse) liegt quer zu den Reihen
  const tiefeInX = reihen === "y";
  const D = tiefeInX ? r.b : r.t, V = tiefeInX ? r.t : r.b;
  const L = platzLangM, K = platzKurzM, G = gasseM;
  // Bänder entlang der Tiefe u: Reihe oder Gasse; Reihen merken sich die Lage ihrer Gasse (vor oder hinter ihnen)
  const baender: { art: "reihe" | "gasse"; u: number; tiefe: number; gasseNach?: "plus" | "minus"; gasse?: number }[] = [];
  let u = 0, gassen = 0;
  while (u + 2 * L + G <= D + EPS) {
    baender.push({ art: "reihe", u, tiefe: L, gasseNach: "plus", gasse: gassen });
    baender.push({ art: "gasse", u: u + L, tiefe: G, gasse: gassen });
    baender.push({ art: "reihe", u: u + L + G, tiefe: L, gasseNach: "minus", gasse: gassen });
    gassen++;
    u += 2 * L + G;
  }
  if (u + L + G <= D + EPS) {
    baender.push({ art: "reihe", u, tiefe: L, gasseNach: "plus", gasse: gassen });
    baender.push({ art: "gasse", u: u + L, tiefe: G, gasse: gassen });
    gassen++;
    u += L + G;
  }
  const n = Math.floor(V / K + EPS);
  const rechteck = (u0: number, tu: number, v0: number, tv: number): Rechteck =>
    tiefeInX ? { x: r.x + u0, y: r.y + v0, b: tu, t: tv } : { x: r.x + v0, y: r.y + u0, b: tv, t: tu };
  const gassenR: Rechteck[] = baender.filter((b) => b.art === "gasse").map((b) => rechteck(b.u, b.tiefe, 0, V));
  const plaetze: Omit<FlaechenPlatz, "nr">[] = [];
  const ungenutzt: Rechteck[] = [];
  for (const b of baender) {
    if (b.art !== "reihe") continue;
    const stirn: Seite = tiefeInX ? (b.gasseNach === "plus" ? "o" : "w") : b.gasseNach === "plus" ? "s" : "n";
    for (let j = 0; j < n; j++) plaetze.push({ ...rechteck(b.u, L, j * K, K), gasse: b.gasse!, stirn });
    if (V - n * K > EPS) ungenutzt.push(rechteck(b.u, L, n * K, V - n * K));
  }
  if (D - u > EPS) ungenutzt.push(rechteck(u, D - u, 0, V));
  // Die Plätze entstehen Reihe für Reihe ab Nordwest, in dieser Folge werden sie nummeriert (A3d-11)
  return { plaetze: plaetze.map((p, i) => ({ ...p, nr: i + 1 })), gassen: gassenR, ungenutzt };
}

const verzeichnis = new WeakMap<FlaechenMuster, Map<string, FlaechenPlatz>>();
const zehntelMm = (x: number, y: number) => `${Math.round(x * 1e4)}:${Math.round(y * 1e4)}`;

/** Platz des Musters mit dieser Nordwestecke, oder undefined. Mit Verzeichnis, weil große Höfe viele Plätze und Ladestationen haben. */
export function platzAn(m: FlaechenMuster, x: number, y: number): FlaechenPlatz | undefined {
  let v = verzeichnis.get(m);
  if (!v) verzeichnis.set(m, (v = new Map(m.plaetze.map((p) => [zehntelMm(p.x, p.y), p]))));
  return v.get(zehntelMm(x, y));
}

/** Ungenutzte Restfläche eines Musters in m², auf 1 m² gerundet (Hinweis im Editor, Vorbereitung 3d Punkt 11). */
export function ungenutztM2(rest: readonly { b: number; t: number }[]): number {
  return Math.round(rest.reduce((s, r) => s + r.b * r.t, 0));
}
