import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { ladeKatalog, type Bus } from "../src/catalog/katalog";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { busMasseAusKatalog, type Betriebshof, type HofKontext } from "../src/depot/hof";
import { belegung } from "../src/fleet/fuhrpark";
import { geplanteBelegung, planZurueck, pruefePlanKauf } from "../src/fleet/plan";
import { alleBusseHabenPlatz, platzNummer, schuetzeNachLaden, stationAn, type Belegung } from "../src/fleet/plaetze";
import { ladeSpielstand, spielstandDaten, type LadeHinweis } from "../src/game/spielstand";
import type { SaveRecord } from "../src/storage/types";

/**
 * Spielstand, gespeichert mit dem Stand e319a64 (29.12.2026), Firma und Hof erfunden. Er hat 6 Busse, Ladestationen am
 * Stellplatz, auf der Fläche und in der Halle, eine Fläche aus zwei Teilen und einen offenen Plan mit 8 Schritten. Er wird
 * nie neu erzeugt: Er belegt, dass alte Stände auch nach Änderungen an Fahrgassen und Flächen unverändert laden.
 */
const datei = (): SaveRecord => JSON.parse(readFileSync("tests/helpers/spielstand-e319a64.json", "utf8"));
/** Inhalt samt der Teile, die als Text im Stand stehen; die Reihenfolge der Felder ist gleichgültig. */
const inhalt = (payload: unknown) =>
  Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(payload))).map(([k, v]) => [k, ["betriebshof", "hofplan", "fuhrpark", "personal"].includes(k) ? JSON.parse(v as string) : v]));

describe("Alter Spielstand aus e319a64", () => {
  let modelle: Map<string, Bus>, ctx: HofKontext;
  beforeAll(async () => {
    const kat = await ladeKatalog(readFileSync(config.catalog.fileName), config.catalog);
    modelle = new Map(kat.modelle.map((m) => [m.modell_id!, m]));
    ctx = { cfg: config.betriebshof, busse: busMasseAusKatalog(kat.modelle) };
  });
  const lade = (rec = datei()) => {
    const hinweise: LadeHinweis[] = [], s = ladeSpielstand(rec, new Set(modelle.keys()), hinweise);
    expect(hinweise).toEqual([]);
    return { s, gebaut: s.betriebshof!, plan: s.hofplan!, belegt: belegung(s.fuhrpark, modelle) };
  };
  /** Nummer des Flächenplatzes je Bus, Leistung der Station an seinem Platz, Summen; dazu: Haben alle Busse einen gültigen Platz? */
  const bild = (h: Betriebshof, belegt: Belegung[]) => {
    const a = analysiereHof(h, ctx), { stellplaetze, hallenplaetze, flaechenplaetze, ladepunkte } = a.summe;
    return {
      alle: alleBusseHabenPlatz(h, a, belegt, config.betriebshof), nummern: belegt.map((b) => platzNummer(a, b.platz)), stationen: belegt.map((b) => stationAn(a, b.platz)),
      jeFlaeche: [...a.flaechen.values()].map((f) => [f.muster.plaetze.length, f.erreichbar, [...f.stationen.keys()].sort((p, q) => p - q)]), summe: [stellplaetze, hallenplaetze, flaechenplaetze, ladepunkte],
    };
  };
  const GEBAUT = { alle: true, nummern: [null, null, null, 5, 22, 16], stationen: [300, null, null, 150, null, 100], jeFlaeche: [[40, 40, [5, 16, 25]]], summe: [4, 5, 40, 8] };

  it("lädt ohne Hinweis, alle Busse und Stationen haben ihren Platz, auch im offenen Plan", () => {
    const { gebaut, plan, belegt, s } = lade();
    expect(schuetzeNachLaden(gebaut, belegt, ctx)).toEqual([]);
    expect(bild(gebaut, belegt)).toEqual(GEBAUT);
    const k = { gebaut, belegung: belegt, ctx, grundstueck: config.grundstueck }, nachher = geplanteBelegung(plan, k);
    expect(schuetzeNachLaden(plan.hof, nachher, ctx)).toEqual([]);
    expect(bild(plan.hof, nachher)).toEqual({ alle: true, nummern: [null, null, null, 5, 22, 16], stationen: [200, null, null, 150, null, 100], jeFlaeche: [[60, 60, [5, 16, 30]]], summe: [3, 2, 60, 7] });
    expect(pruefePlanKauf(plan, s, k)).toMatchObject({ busse: [], fehler: null });
  });

  it("gespeichert und wieder geladen ist er unverändert, der Verlauf führt zurück zum gebauten Hof", () => {
    const { s, gebaut, plan } = lade(), rec = datei();
    expect(inhalt(spielstandDaten(s))).toEqual(inhalt(rec.payload));
    expect(lade({ ...rec, payload: JSON.parse(JSON.stringify(spielstandDaten(s))) }).s).toEqual(s);
    expect(plan.schritte).toHaveLength(8);
    while (planZurueck(plan));
    expect({ ...plan.hof, naechsteId: 0 }).toEqual({ ...gebaut, naechsteId: 0 });
    expect(plan.umzuege).toEqual([]);
  });
});
