import { analysiereHof, gleicheFlaeche, hallenPlaetzeImVerbund, type HofAnalyse } from "./analyse";
import { haeufigsteLeistung, kleinsterBus, type Bauteil, type Betriebshof, type HofKontext } from "./hof";
import { SEITEN, type Kontakt } from "./rechteck";
import { bildeVerbuende, type Verbund } from "./verbund";

/**
 * Ladestationen in der Halle (A3d-25). Der Spieler stellt eine Anzahl und eine Leistung je Hallen-Verbund ein. Gespeichert
 * sind die Stationen mit eigener Id an dem Teil, für das sie eingebaut wurden: So kostet Verschmelzen und Trennen nichts,
 * und eine wieder getrennte Halle hat dieselben Stationen wie vorher.
 */

const teileVon = (hof: Betriebshof, v: Verbund): Bauteil[] => v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!);
const plaetzeVon = (a: HofAnalyse, v: Verbund): number => {
  const k = a.verbundKapazitaet.get(v.id);
  return k?.art === "halle" ? k.plaetze : 0;
};

/** Zufahrt an allen Seiten, in ganzer Länge. */
export const zufahrtRundum = (b: Bauteil): Kontakt[] => SEITEN.map((seite) => (seite === "n" || seite === "s" ? { seite, von: b.x, bis: b.x + b.b } : { seite, von: b.y, bis: b.y + b.t }));

/**
 * So viele Stationen kann eine Halle behalten: ihre angezeigten Plätze. Ohne Zufahrt sind das 0, zum Beispiel nach einem
 * Zukauf an der Torseite, bis das neue Tor liegt; dann zählen die Plätze, die sie mit Zufahrt an allen Seiten hätte.
 */
function hoechstensBehalten(hof: Betriebshof, a: HofAnalyse, v: Verbund, ctx: HofKontext): number {
  const plaetze = plaetzeVon(a, v);
  if (plaetze) return plaetze;
  const teile = teileVon(hof, v);
  return hallenPlaetzeImVerbund(teile, new Map(teile.map((b) => [b.id, zufahrtRundum(b)])), kleinsterBus(ctx.busse), ctx.cfg);
}

/** Hallen-Verbünde eines Hofs, ohne ihn ganz zu analysieren. */
export const hallenVerbuende = (hof: Betriebshof, ctx: HofKontext): Verbund[] => bildeVerbuende(hof.bauteile.filter((b) => b.typ === "halle"), ctx.cfg, gleicheFlaeche(ctx.cfg)).verbuende;

/** Verteilt neue Stationen auf die Teile eines Verbunds: der Reihe nach, jedes bis zu seinen eigenen Plätzen, der Rest ins erste. */
function legeAb(hof: Betriebshof, a: HofAnalyse, v: Verbund, ids: readonly number[]): void {
  const teile = teileVon(hof, v);
  for (const id of ids) {
    const teil = teile.find((b) => {
      const k = a.kapazitaet.get(b.id);
      return k?.art === "halle" && (b.hallenStationen?.length ?? 0) < k.plaetze;
    }) ?? teile[0];
    teil.hallenStationen = [...(teil.hallenStationen ?? []), id].sort((p, q) => p - q);
  }
}

/** Dieselbe Leistung an allen Teilen mit Station, an den übrigen keine. */
function setzeLeistung(teile: readonly Bauteil[], kw: number): void {
  for (const b of teile) {
    if (b.hallenStationen?.length) b.ladeleistungKw = kw;
    else (delete b.hallenStationen, delete b.ladeleistungKw);
  }
}

/**
 * Bringt die Stationen nach einer Änderung des Hofs in Ordnung: `vorher` ist der Hof davor. Jede bleibt an ihrem Teil,
 * solange seine Halle Platz hat. Sonst wechselt sie in einen anderen Rest derselben Halle, erreichbare zuerst, dann nach Id.
 * Hat keiner Platz, entfällt sie, die neuesten zuerst, also nur geplante vor gekauften. Treffen verschiedene Leistungen
 * aufeinander, gilt die der meisten Stationen, bei Gleichstand die des älteren Teils. Liefert die entfallenen Ids.
 */
export function ordneHallenStationen(vorher: Betriebshof, hof: Betriebshof, ctx: HofKontext): number[] {
  if (!vorher.bauteile.some((b) => b.hallenStationen?.length)) return [];
  const a = analysiereHof(hof, ctx), hallen = a.verbuende.filter((v) => v.typ === "halle");
  const frei = new Map(hallen.map((v) => [v.id, hoechstensBehalten(hof, a, v, ctx)]));
  const alte = hallenVerbuende(vorher, ctx).flatMap((v) => {
    const reste = hallen.filter((x) => x.teile.some((id) => v.teile.includes(id))).sort((p, q) => Number(plaetzeVon(a, q) > 0) - Number(plaetzeVon(a, p) > 0) || p.id - q.id);
    return teileVon(vorher, v).flatMap((b) => (b.hallenStationen ?? []).map((id) => ({ id, teil: b.id, kw: b.ladeleistungKw!, reste })));
  });
  for (const b of hof.bauteile) if (b.typ === "halle") delete b.hallenStationen;
  const entfallen: number[] = [], wechseln: { id: number; ziel: Verbund }[] = [];
  const leistung = new Map<number, { kw: number; teil: number; n: number }[]>();
  for (const s of alte.sort((p, q) => p.id - q.id)) {
    const eigene = a.verbundVon.get(s.teil);
    const ziel = [...(eigene ? [eigene] : []), ...s.reste].find((v) => frei.get(v.id)! > 0);
    if (!ziel) {
      entfallen.push(s.id);
      continue;
    }
    frei.set(ziel.id, frei.get(ziel.id)! - 1);
    leistung.set(ziel.id, [...(leistung.get(ziel.id) ?? []), { kw: s.kw, teil: s.teil, n: 1 }]);
    if (ziel !== eigene) wechseln.push({ id: s.id, ziel });
    else {
      const b = hof.bauteile.find((x) => x.id === s.teil)!;
      b.hallenStationen = [...(b.hallenStationen ?? []), s.id];
    }
  }
  for (const { id, ziel } of wechseln) legeAb(hof, a, ziel, [id]);
  for (const v of hallen) setzeLeistung(teileVon(hof, v), haeufigsteLeistung(leistung.get(v.id) ?? []) ?? 0);
  return entfallen;
}

/** Höchste Anzahl, die sich einstellen lässt: die angezeigten Plätze; ohne Zufahrt nur, was schon da ist. */
export function hoechstensStationen(a: HofAnalyse, v: Verbund): number {
  return plaetzeVon(a, v) || (a.hallenStationen.get(v.id)?.anzahl ?? 0);
}

/**
 * Stellt die Anzahl einer Halle ein. Weniger: die neuesten zuerst weg. Mehr: zuerst `zurueck` (gekaufte, deren Ausbau
 * geplant ist, mit ihrem Teil und ihrer Leistung), dann neue. Die Grenze prüft der Aufrufer.
 */
export function setzeHallenStationen(hof: Betriebshof, a: HofAnalyse, v: Verbund, anzahl: number, ctx: HofKontext, zurueck: readonly { id: number; teil: number; kw: number }[] = []): void {
  const teile = teileVon(hof, v), da = teile.flatMap((b) => b.hallenStationen ?? []).sort((p, q) => p - q);
  const holen = zurueck.slice(0, Math.max(0, anzahl - da.length));
  const kw = a.hallenStationen.get(v.id)?.ladeleistungKw ?? haeufigsteLeistung(holen.map((s) => ({ ...s, n: 1 }))) ?? ctx.cfg.ladeleistungKw.standard;
  const weg = new Set(da.slice(anzahl));
  if (weg.size) for (const b of teile) if (b.hallenStationen) b.hallenStationen = b.hallenStationen.filter((id) => !weg.has(id));
  for (const s of holen) {
    const b = teile.find((x) => x.id === s.teil);
    if (b) b.hallenStationen = [...(b.hallenStationen ?? []), s.id].sort((p, q) => p - q);
    else legeAb(hof, a, v, [s.id]);
  }
  for (let n = da.length + holen.length; n < anzahl; n++) legeAb(hof, a, v, [hof.naechsteId++]);
  setzeLeistung(teile, kw);
}
