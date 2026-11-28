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

/** Dürfen zwei Rechtecke verschmelzen? Gleicher Typ, Typ verschmilzt, gemeinsame Kante mindestens `verbundKontaktMinM`. */
export function beruehrenSich(a: Bauteil, b: Bauteil, cfg: BetriebshofConfig): boolean {
  if (a.typ !== b.typ || !cfg.verbundTypen.includes(a.typ)) return false;
  const k = kontakt(a, b);
  return !!k && k.bis - k.von >= cfg.verbundKontaktMinM - 1e-9;
}

/**
 * Bildet die Verbünde (Vereinigung über `beruehrenSich`). `darf` kann einzelne Paare ausschließen (Stellplatzflächen,
 * A3d-9a und A3d-17). Ergebnis nach kleinster Id sortiert, deterministisch.
 */
export function bildeVerbuende(bauteile: readonly Bauteil[], cfg: BetriebshofConfig, darf: (a: Bauteil, b: Bauteil) => boolean = () => true): { verbuende: Verbund[]; von: Map<number, Verbund> } {
  const sortiert = [...bauteile].sort((p, q) => p.id - q.id);
  const eltern = new Map(sortiert.map((b) => [b.id, b.id]));
  const wurzel = (x: number): number => (eltern.get(x) === x ? x : wurzel(eltern.get(x)!));
  for (let i = 0; i < sortiert.length; i++)
    for (let j = i + 1; j < sortiert.length; j++) {
      const a = sortiert[i], b = sortiert[j];
      if (!beruehrenSich(a, b, cfg) || !darf(a, b)) continue;
      const ra = wurzel(a.id), rb = wurzel(b.id);
      if (ra !== rb) eltern.set(Math.max(ra, rb), Math.min(ra, rb));
    }
  const gruppen = new Map<number, Bauteil[]>();
  for (const b of sortiert) {
    const r = wurzel(b.id);
    gruppen.set(r, [...(gruppen.get(r) ?? []), b]);
  }
  const verbuende = [...gruppen.values()].map((g) => ({ id: g[0].id, typ: g[0].typ, teile: g.map((b) => b.id) }));
  const von = new Map<number, Verbund>();
  for (const v of verbuende) for (const id of v.teile) von.set(id, v);
  return { verbuende, von };
}
