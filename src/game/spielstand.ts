import { config } from "../config";
import { ladeHof, serialisiereHof } from "../depot/hof";
import { ladePlan, planLeer, serialisierePlan, type HofPlan } from "../fleet/plan";
import { ladeFuhrpark, serialisiereFuhrpark } from "../fleet/speichern";
import { ladeNetz } from "../linien/speichern";
import { neuesNetz, type Netz } from "../linien/typen";
import { ladeDienstplan } from "../dienste/dienste";
import { neuerDienstplan, type Dienstplan } from "../dienste/typen";
import { ladePersonal, serialisierePersonal } from "../personal/personal";
import type { SaveRecord } from "../storage/types";
import type { SpielZustand } from "./setup";

/**
 * Spielstand als Datenstruktur mit Version (Konzept: Speicherstände tragen eine Version).
 * Version 1: Stand nach Etappe 3a (ohne Linien). Version 2: mit Liniennetz (Etappe 3b). Version 3: mit Dienstplan (3c-1).
 * Karten-Auszüge werden nicht gespeichert, nur referenziert (Gemeinde und Quelle).
 */
export interface SpielstandDaten {
  firma: SpielZustand["firma"];
  kontostandEur: number;
  startZeit: number;
  gemeinde: SpielZustand["gemeinde"];
  freischaltungen: SpielZustand["freischaltungen"];
  betriebshof: string | null;
  /** Offener Plan zum Betriebshof (A3d-24); fehlt in älteren Ständen und wenn nichts geplant ist. */
  hofplan?: string;
  zeit: number;
  zufall: number;
  fuhrpark: string;
  personal: string;
  /** Ab Version 2. */
  netz?: Netz;
  /** Ab Version 3. */
  dienste?: Dienstplan;
}

export class SpielstandFehler extends Error {}

/** Was beim Laden wegfiel, ohne dass der Stand deshalb unladbar ist: ein beschädigter oder nicht passender Plan. */
export type LadeHinweis = "planVerworfen";

export function spielstandDaten(s: SpielZustand): SpielstandDaten {
  return {
    firma: { ...s.firma },
    kontostandEur: s.kontostandEur,
    startZeit: s.startZeit,
    gemeinde: structuredClone(s.gemeinde),
    freischaltungen: structuredClone(s.freischaltungen),
    betriebshof: s.betriebshof ? serialisiereHof(s.betriebshof) : null,
    ...(s.betriebshof && s.hofplan && (s.hofplan.schritte.length || !planLeer(s.hofplan, s.betriebshof)) ? { hofplan: serialisierePlan(s.hofplan) } : {}),
    zeit: s.zeit,
    zufall: s.zufall.zustand,
    fuhrpark: serialisiereFuhrpark(s.fuhrpark),
    personal: serialisierePersonal(s.personal),
    netz: structuredClone(s.netz),
    dienste: structuredClone(s.dienste),
  };
}

/**
 * Bringt ältere Stände auf die aktuelle Version. Version 1 (Etappe 3a) bekommt ein leeres Liniennetz, Version 2
 * (Etappe 3b) einen leeren Dienstplan.
 */
export function migriere(version: number, p: SpielstandDaten): SpielstandDaten {
  if (version > config.storage.saveVersion) throw new SpielstandFehler(`Spielstand hat Version ${version}, bekannt ist nur ${config.storage.saveVersion}`);
  let q = p;
  if (version < 2) q = { ...q, netz: neuesNetz() };
  if (version < 3) q = { ...q, dienste: neuerDienstplan() };
  return q;
}

const zahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Lädt einen Spielstand. Mit `modellIds` muss jedes Modell des Fuhrparks im Katalog vorkommen. Wirft SpielstandFehler. Was
 * ohne diesen Fehler wegfiel, steht danach in `hinweise`.
 */
export function ladeSpielstand(rec: SaveRecord, modellIds?: ReadonlySet<string>, hinweise: LadeHinweis[] = []): SpielZustand {
  try {
    const p = migriere(rec.version, rec.payload as SpielstandDaten);
    if (!p?.firma || typeof p.firma.name !== "string" || typeof p.firma.farbe !== "string") throw new SpielstandFehler("Firma fehlt");
    if (![p.kontostandEur, p.startZeit, p.zeit, p.zufall].every(zahl)) throw new SpielstandFehler("Zahlen fehlen");
    if (!p.gemeinde?.name || !p.gemeinde.quelle || !p.freischaltungen?.gebiete) throw new SpielstandFehler("Gemeinde fehlt");
    const fuhrpark = ladeFuhrpark(p.fuhrpark, modellIds);
    const betriebshof = p.betriebshof ? ladeHof(p.betriebshof) : null;
    let hofplan: HofPlan | null = null;
    if (p.hofplan !== undefined) {
      try {
        if (betriebshof) hofplan = ladePlan(p.hofplan, betriebshof);
      } catch {
        // Ein Plan ist noch nichts Gekauftes: Er fällt weg, das Spiel geht weiter
      }
      if (!hofplan) hinweise.push("planVerworfen");
    }
    return {
      firma: { name: p.firma.name, farbe: p.firma.farbe },
      kontostandEur: p.kontostandEur,
      startZeit: p.startZeit,
      gemeinde: structuredClone(p.gemeinde),
      freischaltungen: structuredClone(p.freischaltungen),
      betriebshof,
      ...(hofplan ? { hofplan } : {}),
      zeit: p.zeit,
      zufall: { zustand: p.zufall >>> 0 },
      fuhrpark,
      personal: ladePersonal(p.personal, config.personal),
      netz: ladeNetz(p.netz, new Set(fuhrpark.busse.map((b) => b.id))),
      dienste: ladeDienstplan(p.dienste),
    };
  } catch (e) {
    if (e instanceof SpielstandFehler) throw e;
    throw new SpielstandFehler(String(e instanceof Error ? e.message : e));
  }
}

/** Kurzinfo für den Einrichtungsdialog ("Weiterspielen"), ohne den ganzen Stand zu prüfen. */
export function spielstandInfo(rec: SaveRecord | null): { firma: string; gemeinde: string; zeit: number; datei: string | null } | null {
  const p = rec?.payload as SpielstandDaten | undefined;
  if (!p?.firma?.name || !p.gemeinde?.name || !zahl(p.zeit)) return null;
  return { firma: p.firma.name, gemeinde: p.gemeinde.name, zeit: p.zeit, datei: p.gemeinde.quelle?.art === "datei" ? p.gemeinde.quelle.dateiname : null };
}
