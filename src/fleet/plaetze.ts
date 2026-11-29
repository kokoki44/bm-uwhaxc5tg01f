import type { BetriebshofConfig } from "../config";
import { analysiereHof, hallenPlaetzeImVerbund, type HofAnalyse } from "../depot/analyse";
import {
  bauen, passtBus, platzbedarf, unterMindestmass, type BauErgebnis, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl,
  type HofKontext, type Kasse,
} from "../depot/hof";
import type { Rechteck } from "../depot/rechteck";
import { SEITEN, seitenTiefe } from "../depot/rechteck";

/**
 * Platz eines Busses im Betriebshof: ein Stellplatz (ein Bus) oder ein Platz in einer Halle. In der Halle ist `id` ein
 * Teil des Hallen-Verbunds; die Plätze zählen über den ganzen Verbund (A3d-18).
 */
export type PlatzRef =
  | {
      art: "stellplatz" | "halle";
      /** Id des Bauteils. */
      id: number;
    }
  | {
      /** Platz auf einer Stellplatzfläche (A3d-11): Teil der Fläche und Nordwestecke des Platzes in Hofmetern. */
      art: "flaeche";
      id: number;
      x: number;
      y: number;
    };

export interface Belegung {
  busId: number;
  platz: PlatzRef;
  mass: BusMass;
}

export interface FreierPlatz {
  platz: PlatzRef;
  /** Nummer des Platzes auf einer Stellplatzfläche (nur Anzeige, A3d-11). */
  nr?: number;
  /** Fläche des Platzes in m² (Hallenplatz: Platzbreite des Busses mal Hallentiefe). Bestimmt "kleinster passender Platz". */
  flaecheM2: number;
}

const gleich = (a: PlatzRef, b: PlatzRef) => a.art === b.art && a.id === b.id;
/** Gleicher Platz; in der Halle zählt der Verbund (A3d-18), auf der Fläche Verbund und Lage (A3d-11). */
export function gleicherPlatz(a: PlatzRef, b: PlatzRef, an: HofAnalyse): boolean {
  if (a.art !== b.art) return false;
  if (a.art === "stellplatz") return a.id === b.id;
  const va = an.verbundVon.get(a.id), vb = an.verbundVon.get(b.id);
  if (!va || va !== vb) return false;
  if (a.art === "flaeche" && b.art === "flaeche") return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
  return true;
}

/** Größte Maße einer Gruppe von Bussen (für die Halle: alle Plätze nebeneinander in der Breite des größten). */
function groesste(busse: BusMass[]): BusMass {
  return { laengeM: Math.max(...busse.map((b) => b.laengeM)), breiteM: Math.max(...busse.map((b) => b.breiteM)) };
}

/** Tiefe der Halle auf der Seite mit Zufahrt, die für diesen Bus reicht (kleinste solche Tiefe). */
function hallenTiefe(halle: { x: number; y: number; b: number; t: number }, a: HofAnalyse, id: number, bus: BusMass, cfg: BetriebshofConfig): number {
  const p = platzbedarf(bus, cfg);
  const zug = a.zugang.get(id) ?? [];
  const tiefen = SEITEN.filter((s) => zug.some((k) => k.seite === s) && seitenTiefe(halle, s) >= p.lang - 1e-9).map((s) => seitenTiefe(halle, s));
  return tiefen.length ? Math.min(...tiefen) : Math.max(halle.b, halle.t);
}

/**
 * Freie Plätze, auf die der Bus passt, kleinster zuerst (Annahme A3-20).
 * Stellplatz: erreichbar, frei, Bus passt (passtBus). Halle: erreichbar und nach dem Einstellen reichen die Plätze
 * für alle Busse darin, gerechnet mit den größten Maßen der Busse in der Halle (Annahme A3-21).
 */
export function freiePlaetze(hof: Betriebshof, a: HofAnalyse, belegung: Belegung[], bus: BusMass, cfg: BetriebshofConfig, ohneBusId?: number): FreierPlatz[] {
  const andere = belegung.filter((b) => b.busId !== ohneBusId);
  const out: FreierPlatz[] = [];
  for (const b of hof.bauteile) {
    if (!a.verbunden.has(b.id)) continue;
    if (b.typ === "stellplatz") {
      if (andere.some((x) => gleich(x.platz, { art: "stellplatz", id: b.id }))) continue;
      if (passtBus(bus, b, cfg)) out.push({ platz: { art: "stellplatz", id: b.id }, flaecheM2: b.b * b.t });
    }
  }
  // Hallen je Verbund: alle Busse, deren Teil zum Verbund gehört, teilen sich dessen Plätze (A3-21, A3d-18)
  for (const v of a.verbuende) {
    if (v.typ !== "halle" || !v.teile.some((id) => a.verbunden.has(id))) continue;
    const teile = v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!);
    const drin = andere.filter((x) => x.platz.art === "halle" && v.teile.includes(x.platz.id)).map((x) => x.mass);
    const alle = [...drin, bus];
    if (hallenPlaetzeImVerbund(teile, a.zugang, groesste(alle), cfg) >= alle.length) {
      const tiefe = Math.min(...teile.map((t) => hallenTiefe(t, a, t.id, bus, cfg)));
      out.push({ platz: { art: "halle", id: v.id }, flaecheM2: platzbedarf(bus, cfg).kurz * tiefe });
    }
  }
  // Plätze auf Stellplatzflächen: erreichbar, frei, Bus passt auf das Platzmaß (A3d-11)
  for (const fl of a.flaechen.values()) {
    if (!fl.erreichbar) continue;
    for (const pl of fl.muster.plaetze) {
      if (!fl.angeschlossen[pl.gasse] || !passtBus(bus, pl, cfg)) continue;
      const ref: PlatzRef = { art: "flaeche", id: fl.id, x: pl.x, y: pl.y };
      if (andere.some((x) => gleicherPlatz(x.platz, ref, a))) continue;
      out.push({ platz: ref, flaecheM2: pl.b * pl.t, nr: pl.nr });
    }
  }
  // Kleinster passender Platz nach Fläche, dann Bauteil-Id, dann Nummer (A3-20, A3d-12)
  return out.sort((p, q) => p.flaecheM2 - q.flaecheM2 || p.platz.id - q.platz.id || (p.nr ?? 0) - (q.nr ?? 0));
}

/** Nummer eines Flächenplatzes (Anzeige), oder null, wenn es ihn im aktuellen Muster nicht gibt. */
export function platzNummer(a: HofAnalyse, p: PlatzRef): number | null {
  if (p.art !== "flaeche") return null;
  const v = a.verbundVon.get(p.id);
  const fl = v ? a.flaechen.get(v.id) : undefined;
  return fl?.muster.plaetze.find((pl) => Math.abs(pl.x - p.x) < 1e-6 && Math.abs(pl.y - p.y) < 1e-6)?.nr ?? null;
}

/**
 * Würde ein angebautes Teil belegte Plätze verschieben (A3d-17)? Dann bleibt es eigenständig. Prüft mit dem Hof samt
 * neuem Teil, ob jeder Bus seinen Platz behält. Das gilt für jede Änderung der Verbünde, auch wenn das neue Teil eine
 * verschmolzene Fläche zerlegt (Regression Prüfung 3d, B2).
 */
export function anbauVerschiebtBelegte(hof: Betriebshof, neuId: number, belegung: Belegung[], ctx: HofKontext): boolean {
  if (!belegung.length) return false;
  const neu = hof.bauteile.find((b) => b.id === neuId);
  if (!neu || !ctx.cfg.verbundTypen.includes(neu.typ)) return false;
  return !alleBusseHabenPlatz(hof, analysiereHof(hof, ctx), belegung, ctx.cfg);
}

/**
 * Bauen im Editor mit den Regeln für Anbauten: Würde das neue Teil belegte Plätze verschieben, bleibt es eigenständig
 * (A3d-17). Ein Teil unter dem Mindestmaß wird nur gebaut, wenn es tatsächlich mit einem Nachbarn verschmilzt (A3d-19;
 * Regression Prüfung 3d, B4). Geprüft wird an einer Kopie des Hofs; erst dann wird gebaut und abgebucht.
 */
export function baueMitBelegung(
  hof: Betriebshof, kasse: Kasse, typ: BauteilTyp, r: Rechteck, belegung: Belegung[], ctx: HofKontext, flaeche?: FlaechenWahl,
): BauErgebnis & { eigenstaendig?: boolean } {
  const probe = structuredClone(hof);
  const p = bauen(probe, { kontostandEur: kasse.kontostandEur }, typ, r, ctx, flaeche);
  if (!p.ok) return p;
  const eigenstaendig = anbauVerschiebtBelegte(probe, p.bauteil.id, belegung, ctx);
  if (eigenstaendig) p.bauteil.eigenstaendig = true;
  if (unterMindestmass(typ, r, ctx) && (analysiereHof(probe, ctx).verbundVon.get(p.bauteil.id)?.teile.length ?? 0) < 2) return { ok: false, fehler: "zuKlein" };
  const e = bauen(hof, kasse, typ, r, ctx, flaeche);
  if (e.ok && eigenstaendig) e.bauteil.eigenstaendig = true;
  return e.ok ? { ...e, eigenstaendig } : e;
}

/**
 * Platzgröße oder Aufstellung einer Stellplatzfläche ändern (für alle Teile ihres Verbunds). Gesperrt, wenn danach ein
 * Bus keinen gültigen Platz hätte (A3d-13). Liefert true, wenn geändert.
 */
export function aendereFlaeche(hof: Betriebshof, bauteilId: number, wahl: FlaechenWahl, belegung: Belegung[], ctx: HofKontext): boolean {
  const a = analysiereHof(hof, ctx);
  const v = a.verbundVon.get(bauteilId);
  if (!v || v.typ !== "stellflaeche") return false;
  const probe: Betriebshof = { ...hof, bauteile: hof.bauteile.map((b) => (v.teile.includes(b.id) ? { ...b, ...wahl } : b)) };
  if (belegung.length && !alleBusseHabenPlatz(probe, analysiereHof(probe, ctx), belegung, ctx.cfg)) return false;
  for (const b of hof.bauteile) if (v.teile.includes(b.id)) Object.assign(b, wahl);
  return true;
}

/** Ist der Platz für diesen Bus frei und passend? */
export function platzFrei(hof: Betriebshof, a: HofAnalyse, belegung: Belegung[], bus: BusMass, platz: PlatzRef, cfg: BetriebshofConfig, ohneBusId?: number): boolean {
  return freiePlaetze(hof, a, belegung, bus, cfg, ohneBusId).some((f) => gleicherPlatz(f.platz, platz, a));
}

/**
 * Haben nach einer Änderung des Hofs noch alle Busse einen gültigen Platz? Prüft jeden Bus gegen den Hof ohne ihn
 * selbst. Wird vor dem Abriss verwendet: Ein Bauteil, ohne das ein Bus keinen gültigen Platz mehr hätte, bleibt stehen.
 */
export function alleBusseHabenPlatz(hof: Betriebshof, a: HofAnalyse, belegung: Belegung[], cfg: BetriebshofConfig): boolean {
  return belegung.every((b) => platzFrei(hof, a, belegung, b.mass, b.platz, cfg, b.busId));
}

/**
 * Umzüge beim Abriss eines Teils.
 * Halle (A3d-18): Ein Bus, dessen Teil abgerissen wird, wechselt in das verbleibende Teil desselben bisherigen Verbunds
 * mit der kleinsten Bauteil-Id, dessen Verbund nach dem Abriss für alle seine Busse einschließlich dieses Busses reicht.
 * Stellplatzfläche (A3d-11, A3d-13): Ein Bus auf dem bisherigen Verbund behält seine Lage; sein Bezug wechselt, wenn
 * nötig, auf das verbleibende Teil mit der kleinsten Id, auf dessen Verbund es den Platz an derselben Stelle gibt
 * (Regression Prüfung 3d, B3). Liefert die neuen Plätze je Bus, oder null, wenn ein Bus keinen Platz fände.
 */
export function umzuegeBeimAbriss(hof: Betriebshof, bauteilId: number, belegung: Belegung[], ctx: HofKontext): Map<number, PlatzRef> | null {
  const umzug = new Map<number, PlatzRef>();
  const vor = analysiereHof(hof, ctx);
  const vorher = vor.verbundVon.get(bauteilId);
  const betroffen = belegung
    .filter((b) => (b.platz.art === "halle" && b.platz.id === bauteilId) || (b.platz.art === "flaeche" && !!vorher && vor.verbundVon.get(b.platz.id) === vorher))
    .sort((p, q) => p.busId - q.busId);
  if (!betroffen.length) return umzug;
  const probe: Betriebshof = { ...hof, bauteile: hof.bauteile.filter((x) => x.id !== bauteilId) };
  const a = analysiereHof(probe, ctx);
  const rest = (vorher?.teile ?? []).filter((id) => id !== bauteilId);
  const aktuell = belegung.map((b) => ({ ...b }));
  for (const b of betroffen) {
    const alt = b.platz;
    const ref = (id: number): PlatzRef => (alt.art === "flaeche" ? { art: "flaeche", id, x: alt.x, y: alt.y } : { art: "halle", id });
    // Auf der Fläche bleibt ein gültiger Bezug, wie er ist
    const kandidaten = alt.art === "flaeche" && alt.id !== bauteilId ? [alt.id, ...rest.filter((id) => id !== alt.id)] : rest;
    const ziel = kandidaten.find((id) => {
      const versuch = aktuell.map((x) => (x.busId === b.busId ? { ...x, platz: ref(id) } : x));
      return platzFrei(probe, a, versuch, b.mass, ref(id), ctx.cfg, b.busId);
    });
    if (ziel === undefined) return null;
    aktuell.find((x) => x.busId === b.busId)!.platz = ref(ziel);
    if (ziel !== alt.id) umzug.set(b.busId, ref(ziel));
  }
  return umzug;
}

/** Darf das Bauteil abgerissen werden? Nein, wenn danach ein Bus keinen gültigen Platz mehr hätte (A3-22, A3d-13, A3d-18). */
export function abrissErlaubt(hof: Betriebshof, bauteilId: number, belegung: Belegung[], ctx: HofKontext): boolean {
  if (!belegung.length) return true;
  const umzug = umzuegeBeimAbriss(hof, bauteilId, belegung, ctx);
  if (!umzug) return false;
  const neu = belegung.map((b) => (umzug.has(b.busId) ? { ...b, platz: umzug.get(b.busId)! } : b));
  const probe: Betriebshof = { ...hof, bauteile: hof.bauteile.filter((x) => x.id !== bauteilId) };
  return alleBusseHabenPlatz(probe, analysiereHof(probe, ctx), neu, ctx.cfg);
}
