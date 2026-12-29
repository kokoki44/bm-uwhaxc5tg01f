import type { BetriebshofConfig } from "../config";
import type { Rechteck } from "../depot/rechteck";

/** Ausschnitt der Draufsicht in Hofmetern (viewBox). Er hat immer das Seitenverhältnis der Zeichenfläche (A3d-22). */
export interface Grenzen {
  /** Grundstück; die Mitte des Ausschnitts bleibt darin. */
  hof: Rechteck;
  /** Ganzer Hof mit Rand, der größte Ausschnitt. Jeder andere liegt darin. */
  ganz: Rechteck;
  /** Kleinste Höhe des Ausschnitts. */
  minT: number;
}

type Zeichnung = BetriebshofConfig["zeichnung"];
const klemme = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** Grenzen für ein Grundstück und das Seitenverhältnis (Breite durch Höhe) der Zeichenfläche. */
export function grenzen(hof: Rechteck, seitenverhaeltnis: number, z: Pick<Zeichnung, "randMinM" | "randAnteil" | "zoom">): Grenzen {
  const rand = Math.max(z.randMinM, Math.max(hof.b, hof.t) * z.randAnteil);
  const t = Math.max(hof.t + 2 * rand, (hof.b + 2 * rand) / seitenverhaeltnis), b = t * seitenverhaeltnis;
  const ganz = { x: hof.x + (hof.b - b) / 2, y: hof.y + (hof.t - t) / 2, b, t };
  return { hof, ganz, minT: Math.min(t, z.zoom.minAusschnittM * Math.max(1, 1 / seitenverhaeltnis)) };
}

/**
 * Nordwestecke der Zelle, in der ein Punkt steht: abgerundet auf Vielfache des Rasters wie die Linien und das Ziehen, am
 * Rand auf das Grundstück gekürzt (A3d-23). Außerhalb des Grundstücks null.
 */
export function zelleAn([x, y]: readonly [number, number], raster: number, f: Rechteck): [number, number] | null {
  if (x < f.x || y < f.y || x >= f.x + f.b || y >= f.y + f.t) return null;
  return [Math.max(f.x, Math.floor(x / raster) * raster), Math.max(f.y, Math.floor(y / raster) * raster)];
}

/** Holt einen Ausschnitt in die Grenzen: Höhe begrenzt, Breite nach dem Seitenverhältnis, die Mitte bleibt, soweit möglich. */
export function begrenze(a: Rechteck, g: Grenzen): Rechteck {
  // Ganz herausgezoomt: genau der ganze Hof, sonst bliebe je nach Fenstergröße ein Rundungsrest
  if (a.t >= g.ganz.t - 1e-9) return { ...g.ganz };
  const t = klemme(a.t, g.minT, g.ganz.t), b = (t * g.ganz.b) / g.ganz.t;
  const x = klemme(a.x + a.b / 2, g.hof.x, g.hof.x + g.hof.b) - b / 2, y = klemme(a.y + a.t / 2, g.hof.y, g.hof.y + g.hof.t) - t / 2;
  return { x: klemme(x, g.ganz.x, g.ganz.x + g.ganz.b - b), y: klemme(y, g.ganz.y, g.ganz.y + g.ganz.t - t), b, t };
}

/** Vergrößert (Faktor über 1) oder verkleinert um einen Hofpunkt, der dabei an seiner Stelle bleibt. */
export function zoome(a: Rechteck, [px, py]: readonly [number, number], faktor: number, g: Grenzen): Rechteck {
  const f = klemme(a.t / faktor, g.minT, g.ganz.t) / a.t;
  return begrenze({ x: px - (px - a.x) * f, y: py - (py - a.y) * f, b: a.b * f, t: a.t * f }, g);
}

export const verschiebe = (a: Rechteck, dx: number, dy: number, g: Grenzen): Rechteck => begrenze({ ...a, x: a.x + dx, y: a.y + dy }, g);

/**
 * Zoomfaktor eines Radereignisses. Mausrad und Wischen auf dem Trackpad unterscheiden sich nur in der Schrittweite,
 * deshalb zählt die Strecke. Aufziehen mit zwei Fingern melden die Browser als Rad mit Strg-Taste und kleinen Werten.
 */
export function radFaktor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }, z: Zeichnung["zoom"]): number {
  // deltaMode: 0 Bildpunkte, 1 Zeilen, 2 Seiten
  const px = e.deltaY * (e.deltaMode === 0 ? 1 : e.deltaMode === 1 ? z.radZeilePx : z.radHoechstPx) * (e.ctrlKey ? z.aufziehenFaktor : 1);
  return z.radStufe ** (-klemme(px, -z.radHoechstPx, z.radHoechstPx) / 100);
}
