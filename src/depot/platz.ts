import { anStirnseite } from "./analyse";
import { BEFAHRBAR, pruefeLage, type Betriebshof, type HofKontext } from "./hof";
import { kontakt, type Kontakt, type Rechteck } from "./rechteck";

/** Maße eines einzelnen Stellplatzes in ganzen Metern. */
export interface PlatzMass {
  kurz: number;
  lang: number;
}

/** Lage eines einzelnen Stellplatzes (A3d-21). */
export interface PlatzLage {
  platz: Rechteck;
  /** Liegt eine Stirnseite ganz an Fahrweg oder Tor? Sonst erreicht ihn kein Bus. */
  amFahrweg: boolean;
}

/** Feste Maße aus einer Platzgröße: auf ganze Meter aufgerundet, weil das Raster ganze Meter hat. */
export const platzMass = (p: PlatzMass): PlatzMass => ({ kurz: Math.ceil(p.kurz - 1e-6), lang: Math.ceil(p.lang - 1e-6) });

/** Liegt eine Stirnseite ganz an Fahrweg oder Tor (auch an mehreren aneinanderstoßenden)? */
function amFahrweg(hof: Betriebshof, r: Rechteck): boolean {
  const zugang = hof.bauteile.filter((b) => BEFAHRBAR.includes(b.typ)).map((b) => kontakt(r, b));
  return anStirnseite(r, zugang.filter((k): k is Kontakt => k !== null));
}

/** Liegt der Fahrweg oder das Tor, das dem Punkt am nächsten ist, eher westlich oder östlich davon? Bei Gleichstand nein. */
function naechsterSeitlich(hof: Betriebshof, [x, y]: readonly [number, number]): boolean {
  let nordSued = Infinity, westOst = Infinity;
  for (const b of hof.bauteile) {
    if (!BEFAHRBAR.includes(b.typ)) continue;
    const dx = Math.max(b.x - x, x - b.x - b.b, 0), dy = Math.max(b.y - y, y - b.y - b.t, 0), d = Math.hypot(dx, dy);
    if (dx > dy) westOst = Math.min(westOst, d);
    else nordSued = Math.min(nordSued, d);
  }
  return westOst < nordSued - 1e-9;
}

/**
 * Wählt die Ausrichtung (A3d-21): die einzige, bei der eine Stirnseite ganz an Fahrweg oder Tor liegt und der Platz
 * gebaut werden darf. Passen beide oder keine, zeigt der Platz zum nächsten Fahrweg, vom Punkt aus gerechnet. Bei
 * Gleichstand und ohne Fahrweg steht er Nord-Süd.
 */
function ausgerichtet(hof: Betriebshof, nordSued: Rechteck, westOst: Rechteck, punkt: readonly [number, number], ctx: HofKontext): PlatzLage {
  const passt = (r: Rechteck) => amFahrweg(hof, r) && pruefeLage(hof, "stellplatz", r, ctx) === null;
  const ns = passt(nordSued), wo = passt(westOst);
  const platz = (ns === wo ? naechsterSeitlich(hof, punkt) : wo) ? westOst : nordSued;
  return { platz, amFahrweg: amFahrweg(hof, platz) };
}

/**
 * Eingerastete Lage (A3d-21): mit der kurzen Seite bündig an der Kante von Fahrweg oder Tor, längs der Kante wie die
 * freie Lage auf dem Raster. Eine Kante zählt, wenn der Zeiger auf ihrer Außenseite steht und der Platz mittig unter
 * ihm höchstens die Schwelle entfernt wäre oder sie überlappt. Es gilt die Kante, die dem Zeiger am nächsten ist und an
 * der der Platz ganz anliegt und gebaut werden darf; bei Gleichstand Nord-Süd, dann die nördliche oder westliche.
 */
function eingerastet(hof: Betriebshof, nordSued: Rechteck, westOst: Rechteck, [px, py]: readonly [number, number], lang: number, ctx: HofKontext): Rechteck | null {
  const kanten: { abstand: number; rang: number; platz: Rechteck }[] = [];
  for (const b of hof.bauteile) {
    if (!BEFAHRBAR.includes(b.typ)) continue;
    kanten.push(
      { abstand: py - (b.y + b.t), rang: 0, platz: { ...nordSued, y: b.y + b.t } },
      { abstand: b.y - py, rang: 1, platz: { ...nordSued, y: b.y - lang } },
      { abstand: px - (b.x + b.b), rang: 2, platz: { ...westOst, x: b.x + b.b } },
      { abstand: b.x - px, rang: 3, platz: { ...westOst, x: b.x - lang } },
    );
  }
  const reichweite = lang / 2 + ctx.cfg.stellplatzEinrastenM + 1e-9;
  return (
    kanten
      .filter((k) => k.abstand >= 0 && k.abstand <= reichweite)
      .sort((a, b) => (Math.abs(a.abstand - b.abstand) > 1e-9 ? a.abstand - b.abstand : a.rang - b.rang))
      .find((k) => amFahrweg(hof, k.platz) && pruefeLage(hof, "stellplatz", k.platz, ctx) === null)?.platz ?? null
  );
}

/** Platz mittig unter dem Punkt (Mauszeiger): am Fahrweg eingerastet, sonst frei mit der Nordwestecke auf dem Raster. */
export function platzUmPunkt(hof: Betriebshof, punkt: readonly [number, number], m: PlatzMass, raster: number, ctx: HofKontext): PlatzLage {
  const um = (b: number, t: number): Rechteck => {
    const [x, y] = [punkt[0] - b / 2, punkt[1] - t / 2].map((v) => Math.round(v / raster) * raster);
    return { x, y, b, t };
  };
  const nordSued = um(m.kurz, m.lang), westOst = um(m.lang, m.kurz);
  const platz = eingerastet(hof, nordSued, westOst, punkt, m.lang, ctx);
  return platz ? { platz, amFahrweg: true } : ausgerichtet(hof, nordSued, westOst, punkt, ctx);
}

/** Platz mit genau dieser Nordwestecke (Eingabefelder), ohne Einrasten. Der nächste Fahrweg zählt ab der Mitte des Quadrats an der Ecke, das beide Ausrichtungen belegen. */
export function platzAbEcke(hof: Betriebshof, [x, y]: readonly [number, number], m: PlatzMass, ctx: HofKontext): PlatzLage {
  return ausgerichtet(hof, { x, y, b: m.kurz, t: m.lang }, { x, y, b: m.lang, t: m.kurz }, [x + m.kurz / 2, y + m.kurz / 2], ctx);
}
