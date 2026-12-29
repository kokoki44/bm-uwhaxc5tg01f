import type { BetriebshofConfig } from "../config";
import type { Bauteil, BauteilTyp } from "./hof";
import { kontakt } from "./rechteck";

/**
 * Bauteil-Verbund (Konzept, A3d-1, A3d-2): Rechtecke gleichen Typs, die sich auf mindestens `verbundKontaktMinM` Kante
 * berühren, sind ein Bauteil, auch in L- oder T-Form. Eine Ecke reicht nicht. Der Verbund wird bei der Analyse ermittelt,
 * nicht gespeichert. Typen außerhalb von `verbundTypen` (Stellplatz, Ladeplatz, Tor, Fahrweg) bilden je Rechteck einen
 * eigenen Verbund aus einem Teil.
 */
export interface Verbund {
  /** Kleinste Bauteil-Id des Verbunds. */
  id: number;
  typ: BauteilTyp;
  /** Bauteil-Ids der Teile, aufsteigend. */
  teile: number[];
}

/** Dürfen zwei Rechtecke verschmelzen? Gleicher Typ, Typ verschmilzt, gemeinsame Kante mindestens `verbundKontaktMinM`. Flächen ohne Weg verschmelzen nie (A3d-28). */
export function beruehrenSich(a: Bauteil, b: Bauteil, cfg: BetriebshofConfig): boolean {
  if (a.typ !== b.typ || !cfg.verbundTypen.includes(a.typ) || a.ohneWeg || b.ohneWeg) return false;
  const k = kontakt(a, b);
  return !!k && k.bis - k.von >= cfg.verbundKontaktMinM - 1e-9;
}

/** Alle Paare von Teilen, die sich berühren (`beruehrenSich`), als Ids. */
export function beruehrendePaare(bauteile: readonly Bauteil[], cfg: BetriebshofConfig): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < bauteile.length; i++)
    for (let j = i + 1; j < bauteile.length; j++) if (beruehrenSich(bauteile[i], bauteile[j], cfg)) out.push([bauteile[i].id, bauteile[j].id]);
  return out;
}

/**
 * Bildet die Verbünde (Vereinigung über `beruehrenSich`). `darf` kann einzelne Paare ausschließen (Stellplatzflächen,
 * A3d-9a und A3d-17). Ergebnis nach kleinster Id sortiert, deterministisch. `paare`: schon bekannte Berührungen.
 */
export function bildeVerbuende(
  bauteile: readonly Bauteil[],
  cfg: BetriebshofConfig,
  darf: (a: Bauteil, b: Bauteil) => boolean = () => true,
  gruppeOk: (teile: Bauteil[]) => boolean = () => true,
  paare: readonly [number, number][] = beruehrendePaare(bauteile, cfg),
): { verbuende: Verbund[]; von: Map<number, Verbund>; getrennt: number[] } {
  const sortiert = [...bauteile].sort((p, q) => p.id - q.id), nachId = new Map(sortiert.map((b) => [b.id, b]));
  const eltern = new Map(sortiert.map((b) => [b.id, b.id]));
  const wurzel = (x: number): number => (eltern.get(x) === x ? x : wurzel(eltern.get(x)!));
  for (const [p, q] of paare) {
    if (!darf(nachId.get(p)!, nachId.get(q)!)) continue;
    const ra = wurzel(p), rb = wurzel(q);
    if (ra !== rb) eltern.set(Math.max(ra, rb), Math.min(ra, rb));
  }
  const gruppen = new Map<number, Bauteil[]>();
  for (const b of sortiert) {
    const r = wurzel(b.id), g = gruppen.get(r);
    if (g) g.push(b);
    else gruppen.set(r, [b]);
  }
  // Gruppen, die eine Bedingung des Typs nicht erfüllen (Stellplatzfläche, A3d-9a), bleiben getrennte Teile
  const getrennt: number[] = [];
  const verbuende: Verbund[] = [];
  for (const g of gruppen.values()) {
    if (g.length > 1 && !gruppeOk(g)) {
      getrennt.push(...g.map((b) => b.id));
      for (const b of g) verbuende.push({ id: b.id, typ: b.typ, teile: [b.id] });
    } else verbuende.push({ id: g[0].id, typ: g[0].typ, teile: g.map((b) => b.id) });
  }
  verbuende.sort((p, q) => p.id - q.id);
  const von = new Map<number, Verbund>();
  for (const v of verbuende) for (const id of v.teile) von.set(id, v);
  return { verbuende, von, getrennt };
}

/** Begrenzendes Rechteck mehrerer Rechtecke. */
export function umriss(teile: readonly { x: number; y: number; b: number; t: number }[]): { x: number; y: number; b: number; t: number } {
  const x = Math.min(...teile.map((r) => r.x)), y = Math.min(...teile.map((r) => r.y));
  return { x, y, b: Math.max(...teile.map((r) => r.x + r.b)) - x, t: Math.max(...teile.map((r) => r.y + r.t)) - y };
}

/** Bilden die Teile zusammen genau ein Rechteck? (Sie überlappen sich nicht: Fläche gleich der Fläche des Umrisses.) */
export function bildenRechteck(teile: readonly { x: number; y: number; b: number; t: number }[]): boolean {
  const u = umriss(teile);
  return Math.abs(teile.reduce((s, r) => s + r.b * r.t, 0) - u.b * u.t) < 1e-6;
}
