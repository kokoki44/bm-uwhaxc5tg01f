import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../src/config";
import { t } from "../src/i18n";
import type { Ladeanzeige } from "../src/ui/setup";
import { starteBeaufsichtigt, vorab, type Versuch } from "../src/ui/start";

// Koko, Frage 8 nach 3d (A3d-33): Das Laden wartet nicht ohne Ende, und ein alter Versuch wirkt nicht nach.
const WARTE_MS = config.start.hinweisOhneFortschrittS * 1000;

function aufbau() {
  const anzeige = { text: "", hinweis: "", fehler: "", erneut: null as (() => void) | null, zurueck: null as (() => void) | null };
  const laden: Ladeanzeige = {
    setze: (text) => Object.assign(anzeige, { text, hinweis: "", fehler: "", erneut: null, zurueck: null }),
    hinweis: (hinweis, erneut) => Object.assign(anzeige, { hinweis, erneut }),
    ohneHinweis: () => Object.assign(anzeige, { hinweis: "", erneut: null }),
    fehler: (fehler, zurueck, erneut) => Object.assign(anzeige, { fehler, zurueck, erneut: erneut ?? null }),
    schliessen: () => {},
  };
  const versuche: Versuch<string>[] = [], beendet: number[] = [], zurueck = vi.fn(), fertig = vi.fn();
  void starteBeaufsichtigt<string>(laden, (v) => {
    const nr = versuche.push(v);
    return () => void beendet.push(nr);
  }, zurueck).then(fertig);
  return { anzeige, versuche, beendet, zurueck, fertig };
}

describe("Programmteil unter Aufsicht starten", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("Ausfall: Fehler mit beiden Wegen, der alte Versuch wird beendet, der zweite liefert das Ergebnis", async () => {
    const a = aufbau();
    a.versuche[0].ausfall();
    expect([a.anzeige.fehler, a.beendet]).toEqual([t("fehler.programmteil"), [1]]);
    expect(a.anzeige.zurueck).not.toBeNull();
    a.anzeige.erneut!();
    expect(a.versuche).toHaveLength(2);
    // Verspätete Meldungen des alten Versuchs ändern nichts
    a.versuche[0].fortschritt("alt", 0.5);
    a.versuche[0].fertig("alt");
    a.versuche[0].ausfall();
    a.versuche[1].fortschritt("neu", 0.1);
    await vi.advanceTimersByTimeAsync(0);
    expect([a.anzeige.text, a.anzeige.fehler, a.fertig.mock.calls.length]).toEqual(["neu", "", 0]);
    a.versuche[1].fertig("neu");
    a.versuche[1].fertig("doppelt");
    await vi.advanceTimersByTimeAsync(2 * WARTE_MS);
    expect(a.fertig.mock.calls).toEqual([["neu"]]);
    expect([a.anzeige.hinweis, a.zurueck.mock.calls.length]).toEqual(["", 0]);
  });

  it("30 s ohne Fortschritt: Hinweis, der Versuch läuft weiter; Fortschritt nimmt ihn zurück und zählt neu", async () => {
    const a = aufbau(), text = t("laden.keinFortschritt", { s: 30 });
    vi.advanceTimersByTime(WARTE_MS - 1);
    expect(a.anzeige.hinweis).toBe("");
    vi.advanceTimersByTime(1);
    expect([a.anzeige.hinweis, a.beendet]).toEqual([text, []]);
    a.versuche[0].fortschritt("geht weiter", 0.3);
    expect(a.anzeige.hinweis).toBe("");
    vi.advanceTimersByTime(WARTE_MS);
    expect(a.anzeige.hinweis).toBe(text);
    a.versuche[0].fertig("ok");
    await vi.advanceTimersByTimeAsync(0);
    expect([a.fertig.mock.calls, a.anzeige.hinweis, a.beendet]).toEqual([[["ok"]], "", []]);
  });

  it("neuer Versuch aus dem Hinweis: Der alte wird zuerst beendet, auch er wird überwacht", () => {
    const a = aufbau();
    vi.advanceTimersByTime(WARTE_MS);
    a.anzeige.erneut!();
    expect([a.beendet, a.versuche.length]).toEqual([[1], 2]);
    a.versuche[1].fortschritt("neu", 0);
    vi.advanceTimersByTime(WARTE_MS);
    expect(a.anzeige.hinweis).not.toBe("");
  });

  it("Fehler beim Laden: nur zurück zur Einrichtung, das Ergebnis ist leer", async () => {
    const a = aufbau();
    a.versuche[0].fehler("falsche Datei");
    expect([a.anzeige.fehler, a.anzeige.erneut, a.beendet]).toEqual(["falsche Datei", null, [1]]);
    a.anzeige.zurueck!();
    await vi.advanceTimersByTimeAsync(WARTE_MS);
    expect([a.zurueck.mock.calls.length, a.fertig.mock.calls, a.anzeige.hinweis]).toEqual([1, [[null]], ""]);
  });

  it("lässt sich der Worker gar nicht anlegen, gilt das als Ausfall", () => {
    const melden = vi.spyOn(console, "error").mockImplementation(() => {});
    let fehler = "";
    const laden = { setze() {}, hinweis() {}, ohneHinweis() {}, schliessen() {}, fehler: (x: string) => void (fehler = x) };
    void starteBeaufsichtigt(laden, () => { throw new Error("gesperrt"); }, () => {});
    expect(fehler).toBe(t("fehler.programmteil"));
    melden.mockRestore();
  });
});

// Koko, 29.12.2026: Dieselbe Aufsicht gilt für Fahrzeugkatalog und Optionsdatei, die schon vor der Einrichtung laden.
describe("Dateien, die vorab laden, unter Aufsicht", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function datei() {
    const anzeige = { text: "", hinweis: "", fehler: "", erneut: null as (() => void) | null };
    const laden: Ladeanzeige = {
      setze: (text) => Object.assign(anzeige, { text, hinweis: "", erneut: null }),
      hinweis: (hinweis, erneut) => Object.assign(anzeige, { hinweis, erneut }),
      ohneHinweis: () => Object.assign(anzeige, { hinweis: "", erneut: null }),
      fehler: (fehler, _zurueck, erneut) => Object.assign(anzeige, { fehler, erneut: erneut ?? null }),
      schliessen: () => {},
    };
    const laeufe: { signal: AbortSignal; antwort(x: string): void; bruch(e: Error): void }[] = [];
    const lade = vorab<string>((signal) => new Promise((antwort, bruch) => void laeufe.push({ signal, antwort, bruch })));
    const fertig = vi.fn(), warte = () => void lade(laden, "Datei wird gelesen", 0.9, () => {}).then(fertig);
    return { anzeige, laeufe, fertig, warte };
  }

  it("sie lädt sofort und genau einmal, eine fertige Datei hält den Start nicht auf", async () => {
    const d = datei();
    expect(d.laeufe).toHaveLength(1);
    d.laeufe[0].antwort("da");
    d.warte();
    d.warte();
    await vi.advanceTimersByTimeAsync(2 * WARTE_MS);
    expect([d.laeufe.length, d.fertig.mock.calls, d.anzeige.hinweis]).toEqual([1, [["da"], ["da"]], ""]);
  });

  it("bleibt die Antwort aus: Hinweis nach 30 s, der zweite Versuch lädt, die verspätete erste Antwort zählt nicht", async () => {
    const d = datei();
    // Solange niemand auf sie wartet, läuft keine Uhr
    await vi.advanceTimersByTimeAsync(3 * WARTE_MS);
    expect(d.anzeige.hinweis).toBe("");
    d.warte();
    expect(d.anzeige.text).toBe("Datei wird gelesen");
    await vi.advanceTimersByTimeAsync(WARTE_MS);
    expect(d.anzeige.hinweis).toBe(t("laden.keinFortschritt", { s: 30 }));
    expect([d.laeufe.length, d.laeufe[0].signal.aborted]).toEqual([1, false]);
    d.anzeige.erneut!();
    // Der alte Versuch ist abgebrochen, bevor der neue beginnt
    expect([d.laeufe.length, d.laeufe[0].signal.aborted, d.laeufe[1].signal.aborted]).toEqual([2, true, false]);
    d.laeufe[0].antwort("alt");
    await vi.advanceTimersByTimeAsync(0);
    expect(d.fertig).not.toHaveBeenCalled();
    d.laeufe[1].antwort("neu");
    await vi.advanceTimersByTimeAsync(2 * WARTE_MS);
    expect([d.fertig.mock.calls, d.anzeige.hinweis, d.laeufe[1].signal.aborted]).toEqual([[["neu"]], "", false]);
    // Zurück in der Einrichtung und noch einmal gestartet: Es gilt die geladene Datei
    d.warte();
    await vi.advanceTimersByTimeAsync(0);
    expect([d.laeufe.length, d.fertig.mock.calls.length, d.fertig.mock.lastCall]).toEqual([2, 2, ["neu"]]);
  });

  it("kommt die erste Antwort nach dem Hinweis doch noch, geht es ohne neuen Versuch weiter", async () => {
    const d = datei();
    d.warte();
    await vi.advanceTimersByTimeAsync(WARTE_MS);
    d.laeufe[0].antwort("spät");
    await vi.advanceTimersByTimeAsync(0);
    expect([d.fertig.mock.calls, d.anzeige.hinweis, d.laeufe.length]).toEqual([[["spät"]], "", 1]);
  });
});
