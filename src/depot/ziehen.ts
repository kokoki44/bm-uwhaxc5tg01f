import { enthaelt, type Rechteck } from "./rechteck";
import { reihenRichtung, tiefenOhneWeg, type Aufstellung, type Reihen } from "./stellflaeche";

/** Fläche ohne Weg, wie sie beim Ziehen eingerastet ist (A3d-28). */
export interface GezogeneFlaeche {
  r: Rechteck;
  reihen: Reihen;
  /** Nur wenn nicht einmal eine Reihe aufs Grundstück passt: Meter von der Ecke, an der das Ziehen begann, bis zum Rand. */
  freiM?: number;
}

/**
 * Rechteck einer Fläche ohne Weg beim Ziehen (A3d-28). Die Tiefe rastet auf eine oder zwei Reihen ein, je nachdem, was
 * dem Zeiger näher liegt, und geht dabei dem Raster vor; die Länge der Reihen folgt dem Raster. Die Ecke `start`, an der
 * das Ziehen begann, bleibt stehen. Zwei Reihen gibt es nur, wenn sie aufs Grundstück passen.
 *
 * Die Richtung der Reihen folgt dem Weg des Zeigers, nie dem eingerasteten Rechteck, sonst könnte das Einrasten sie
 * drehen. `vorher` ist die Richtung bei der letzten Bewegung: Sie wechselt erst, wenn die andere Seite um mehr als eine
 * Rasterweite länger ist. So springt nahe der Diagonale nichts hin und her.
 */
export function zieheOhneWeg({ start, zeiger, raster, platzLangM, aufstellung, grund, vorher }: {
  start: readonly [number, number]; zeiger: readonly [number, number]; raster: number; platzLangM: number; aufstellung: Aufstellung; grund: Rechteck; vorher: Reihen | null;
}): GezogeneFlaeche {
  const weit = { b: Math.abs(zeiger[0] - start[0]), t: Math.abs(zeiger[1] - start[1]) };
  const reihen = vorher && Math.abs(weit.b - weit.t) <= raster ? vorher : reihenRichtung(weit, aufstellung);
  const [eine, zwei] = tiefenOhneWeg(platzLangM);
  // Achse der Tiefe: quer zu den Reihen
  const quer = reihen === "x" ? 1 : 0, laengs = 1 - quer, rueck = zeiger[quer] < start[quer];
  const anfang = quer ? grund.y : grund.x, ende = quer ? grund.y + grund.t : grund.x + grund.b;
  const frei = rueck ? start[quer] - anfang : ende - start[quer];
  const tiefe = Math.abs(zeiger[quer] - start[quer]) > (eine + zwei) / 2 && zwei <= frei ? zwei : eine;
  const bis = Math.round(zeiger[laengs] / raster) * raster;
  const u = Math.min(start[laengs], bis), laenge = Math.abs(bis - start[laengs]), v = rueck ? start[quer] - tiefe : start[quer];
  const r: Rechteck = quer ? { x: u, y: v, b: laenge, t: tiefe } : { x: v, y: u, b: tiefe, t: laenge };
  const begonnenAufGrund = enthaelt(grund, { x: start[0], y: start[1], b: 0, t: 0 });
  return { r, reihen, ...(eine > frei && begonnenAufGrund ? { freiM: frei } : {}) };
}
