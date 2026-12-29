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
  /** Gasse, an der die Stirnseite des Platzes liegt (Index in `gassen`), und die Seite des Platzes zur Gasse. Ohne Weg hat jeder Platz seine eigene Zufahrt am Rand der Fläche, dann zählt der Index seines Platzes (A3d-28). */
  gasse: number;
  stirn: Seite;
  /** Nur bei einer einzelnen Reihe ohne Weg: Auch über diese Stirnseite kommt ein Bus hinein (A3d-28). */
  gegenstirn?: Seite;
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

/** Stelle, an der eine Gasse an Tor oder Fahrweg grenzen kann: diese Seite des Rechtecks. */
export interface Gassenrand {
  r: Rechteck;
  seite: Seite;
}

/**
 * Längsseite der letzten Gasse, wenn zwischen ihr und dem Rand der Fläche keine Reihe liegt (A3d-29), sonst null. Das
 * Rechteck ist die Gasse mit dem ungenutzten Streifen daneben (`streifen`, auch 0 m breit), die Seite liegt am Rand. Muster
 * und ungenutzte Fläche ändern sich dadurch nicht.
 */
export function offeneLaengsseite(r: Rechteck, m: FlaechenMuster, platzLangM: number, reihen: Reihen): (Gassenrand & { gasse: number; streifen: Rechteck }) | null {
  const gasse = m.gassen.length - 1, g = m.gassen[gasse];
  if (!g) return null;
  const inX = reihen === "y", rest = inX ? r.x + r.b - g.x - g.b : r.y + r.t - g.y - g.t;
  // Hinter der Gasse einer Doppelreihe ist immer Platz für eine Reihe, hinter der einer einzelnen Reihe nie
  if (rest >= platzLangM - 1e-6) return null;
  return inX
    ? { gasse, seite: "o", r: { ...g, b: g.b + rest }, streifen: { ...g, x: g.x + g.b, b: rest } }
    : { gasse, seite: "s", r: { ...g, t: g.t + rest }, streifen: { ...g, y: g.y + g.t, t: rest } };
}

/**
 * Tiefen, die eine Fläche ohne Weg haben darf (A3d-28): eine Platzlänge für eine Reihe, zwei für zwei Reihen Rücken an
 * Rücken, jeweils auf ganze Meter aufgerundet. Die Tiefe liegt quer zu den Reihen (`reihenTiefe`).
 */
export const tiefenOhneWeg = (platzLangM: number): [einReihig: number, zweiReihig: number] => [Math.ceil(platzLangM - EPS), Math.ceil(2 * platzLangM - EPS)];

/** Ausdehnung quer zu den Reihen. */
export const reihenTiefe = (r: { b: number; t: number }, reihen: Reihen): number => (reihen === "y" ? r.b : r.t);

/** Zahl der Reihen ohne Weg, die genau in die Tiefe des Rechtecks passen, oder null, wenn die Tiefe nicht passt. */
export function reihenOhneWeg(r: { b: number; t: number }, platzLangM: number, reihen: Reihen): 1 | 2 | null {
  const i = tiefenOhneWeg(platzLangM).findIndex((t) => Math.abs(t - reihenTiefe(r, reihen)) < 1e-6);
  return i < 0 ? null : i === 0 ? 1 : 2;
}

/**
 * Muster einer Fläche ohne Weg (A3d-28): eine Reihe über die ganze Tiefe oder zwei Rücken an Rücken. Jeder Platz reicht mit
 * seiner Stirnseite bis an den Rand, er wird dafür nur um die Rundung der Tiefe länger. Passt die Tiefe nicht, gibt es
 * keinen Platz.
 */
export function musterOhneWeg(r: Rechteck, platzKurzM: number, platzLangM: number, reihen: Reihen): FlaechenMuster {
  const anzahl = reihenOhneWeg(r, platzLangM, reihen);
  if (!anzahl) return { plaetze: [], gassen: [], ungenutzt: [{ x: r.x, y: r.y, b: r.b, t: r.t }] };
  const tiefeInX = reihen === "y", D = reihenTiefe(r, reihen), L = D / anzahl, V = tiefeInX ? r.t : r.b, K = platzKurzM;
  const n = Math.floor(V / K + EPS), [vorn, hinten]: [Seite, Seite] = tiefeInX ? ["w", "o"] : ["n", "s"];
  const rechteck = (u: number, tu: number, v: number, tv: number): Rechteck =>
    tiefeInX ? { x: r.x + u, y: r.y + v, b: tu, t: tv } : { x: r.x + v, y: r.y + u, b: tv, t: tu };
  const plaetze = Array.from({ length: anzahl * n }, (_, i): FlaechenPlatz => {
    const reihe = Math.floor(i / n);
    return { ...rechteck(reihe * L, L, (i % n) * K, K), gasse: i, stirn: reihe ? hinten : vorn, ...(anzahl === 1 ? { gegenstirn: hinten } : {}), nr: i + 1 };
  });
  return { plaetze, gassen: [], ungenutzt: V - n * K > EPS ? [rechteck(0, D, n * K, V - n * K)] : [] };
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
