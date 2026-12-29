import type { SaveStore } from "./types";

/**
 * Automatisches Speichern in einen festen Platz. Jeder neue Stand geht sofort an den Speicher, auch während ein älterer
 * noch geschrieben wird. Verglichen wird mit dem zuletzt übergebenen Stand, nicht mit dem zuletzt fertig geschriebenen:
 * Sonst fiele die Rückkehr zum vorigen Stand weg, solange der dazwischen noch unterwegs ist, und dieser bliebe stehen.
 */
export class Autosave {
  private letzter = "";
  private laufend: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: SaveStore,
    private readonly platz: string,
  ) {}

  /** Fertig, wenn der Stand geschrieben ist. false: Er war schon übergeben. */
  async speichere(daten: unknown): Promise<boolean> {
    const text = JSON.stringify(daten);
    if (text === this.letzter) {
      await this.laufend;
      return false;
    }
    this.letzter = text;
    this.laufend = this.store.save(this.platz, daten);
    try {
      await this.laufend;
    } catch (e) {
      // Nicht geschrieben: Der nächste Anlass versucht denselben Stand noch einmal
      if (this.letzter === text) this.letzter = "";
      throw e;
    }
    return true;
  }
}
