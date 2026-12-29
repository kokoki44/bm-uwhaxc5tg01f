import "fake-indexeddb/auto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { Autosave } from "../src/storage/autosave";
import { IndexedDbStore } from "../src/storage/indexeddb";
import { SqliteStore } from "../src/storage/sqlite";
import type { SaveStore } from "../src/storage/types";

const neu = async () => {
  const store = new IndexedDbStore("autosave-" + Math.random(), "s", 1);
  await store.init();
  return { store, auto: new Autosave(store, "a"), stand: async () => (await store.load("a"))?.payload };
};

describe("Automatisches Speichern", () => {
  it("überspringt die Rückkehr zum vorigen Stand nicht, solange der dazwischen noch geschrieben wird", async () => {
    const { auto, stand } = await neu();
    await auto.speichere({ geld: 1 });
    const zwischen = auto.speichere({ geld: 2 }), zurueck = auto.speichere({ geld: 1 });
    expect(await Promise.all([zwischen, zurueck])).toEqual([true, true]);
    expect(await stand()).toEqual({ geld: 1 });
  });

  it("schreibt einen unveränderten Stand nicht noch einmal, wartet aber, bis er geschrieben ist", async () => {
    const { store, auto, stand } = await neu();
    const save = vi.spyOn(store, "save");
    void auto.speichere({ geld: 1 });
    expect(await auto.speichere({ geld: 1 })).toBe(false);
    expect(await stand()).toEqual({ geld: 1 });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("versucht einen Stand nach einem Fehler erneut", async () => {
    const { store, auto, stand } = await neu();
    vi.spyOn(store, "save").mockRejectedValueOnce(new Error("voll"));
    await expect(auto.speichere({ geld: 1 })).rejects.toThrow("voll");
    expect(await auto.speichere({ geld: 1 })).toBe(true);
    expect(await stand()).toEqual({ geld: 1 });
  });

  it("IndexedDB: schließt das Schreiben sofort ab, ohne auf die Antwort an die Seite zu warten", async () => {
    const { store } = await neu();
    const commit = vi.spyOn(IDBTransaction.prototype, "commit");
    const fertig = store.save("a", 1);
    expect(commit).toHaveBeenCalledTimes(1);
    await fertig;
    await store.load("a");
    expect(commit).toHaveBeenCalledTimes(1);
    commit.mockRestore();
  });

  it("SQLite: überlappende Aufträge gelten in der Reihenfolge, in der sie kamen, auch nach einem Fehler", async () => {
    const db = new DatabaseSync(":memory:");
    // Wie das Plugin der Desktop-App: Jeder Auftrag läuft für sich, der erste ist hier der langsamste
    const dauer = [0, 40, 20, 0];
    let n = 0;
    const store: SaveStore = new SqliteStore(
      {
        execute: async (sql, p = []) => {
          const nr = n++;
          await new Promise((f) => setTimeout(f, dauer[nr] ?? 0));
          if (nr === 2) throw new Error("gesperrt");
          db.prepare(sql).run(...(p as never[]));
        },
        select: async <T>(sql: string, p: unknown[] = []) => db.prepare(sql).all(...(p as never[])) as T[],
      },
      1,
    );
    await store.init();
    const ergebnis = await Promise.allSettled([store.save("a", "alt"), store.save("a", "fehlt"), store.save("a", "neu")]);
    expect(ergebnis.map((x) => x.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect((await store.load("a"))?.payload).toBe("neu");
  });
});
