import { config } from "../config";
import { t } from "../i18n";
import type { Ladeanzeige } from "./setup";

/** Was ein Versuch meldet. Nach einem neuen Versuch oder dem Ende haben seine Meldungen keine Wirkung mehr. */
export interface Versuch<T> {
  fortschritt(text: string, anteil: number): void;
  fertig(ergebnis: T): void;
  /** Der Programmteil selbst fällt aus, zum Beispiel weil seine Datei nicht lädt: Ein neuer Versuch kann helfen. */
  ausfall(): void;
  /** Der Programmteil läuft, das Laden ist aber gescheitert (zum Beispiel eine falsche Datei). */
  fehler(text: string): void;
}

/**
 * Startet einen Programmteil in einem Worker und wartet nicht ohne Ende auf ihn (A3d-33). `starte` beginnt einen Versuch
 * und liefert, wie er sich beenden lässt. Fällt er aus, zeigt das Ladefenster den Fehler mit "Erneut versuchen". Bleibt der
 * Fortschritt aus, zeigt es denselben Knopf als Hinweis, der Versuch läuft dabei weiter. Es gibt immer nur einen Versuch:
 * Vor dem nächsten wird der alte beendet. `zurueck` führt zur Einrichtung, das Ergebnis ist dann null.
 */
export function starteBeaufsichtigt<T>(laden: Ladeanzeige, starte: (v: Versuch<T>) => () => void, zurueck: () => void): Promise<T | null> {
  const wartezeitS = config.start.hinweisOhneFortschrittS;
  return new Promise((resolve) => {
    let aktuell = 0, uhr: ReturnType<typeof setTimeout> | undefined, beende = () => {};
    const schluss = () => {
      aktuell++;
      clearTimeout(uhr);
    };
    const beginne = () => {
      schluss();
      const nr = aktuell;
      const warte = () => {
        clearTimeout(uhr);
        uhr = setTimeout(() => laden.hinweis(t("laden.keinFortschritt", { s: wartezeitS }), erneut), wartezeitS * 1000);
      };
      const versuch: Versuch<T> = {
        fortschritt(text, anteil) {
          if (nr !== aktuell) return;
          laden.setze(text, anteil);
          warte();
        },
        fertig(ergebnis) {
          if (nr !== aktuell) return;
          schluss();
          laden.ohneHinweis();
          resolve(ergebnis);
        },
        ausfall() {
          if (nr !== aktuell) return;
          schluss();
          beende();
          laden.fehler(t("fehler.programmteil"), aufgeben, erneut);
        },
        fehler(text) {
          if (nr !== aktuell) return;
          schluss();
          beende();
          laden.fehler(text, aufgeben);
        },
      };
      beende = () => {};
      warte();
      try {
        beende = starte(versuch);
      } catch (e) {
        console.error(e);
        versuch.ausfall();
      }
    };
    const erneut = () => {
      beende();
      beginne();
    };
    const aufgeben = () => {
      resolve(null);
      zurueck();
    };
    beginne();
  });
}
