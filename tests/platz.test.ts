import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, neuerHof, platzbedarf, pruefeLage, type BauteilTyp, type Betriebshof, type BusMass, type HofKontext } from "../src/depot/hof";
import { platzAbEcke, platzMass, platzUmPunkt } from "../src/depot/platz";
import type { Rechteck } from "../src/depot/rechteck";

// Nachbesserung des Editors, Schritt 1: einzelner Stellplatz in fester Größe, Lage und Ausrichtung automatisch (A3d-21).
const cfg = config.betriebshof;
const MINI: BusMass = { laengeM: 5.998, breiteM: 1.993, bauart: "Mini" };
const ctx: HofKontext = { cfg, busse: [MINI] };
const STANDARD = platzMass(platzbedarf(cfg.stellflaeche.standardBus, cfg));

/** Hof 100 × 100 m mit den genannten Teilen. */
function hof(teile: [BauteilTyp, Rechteck][] = []): Betriebshof {
  const h = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: { x: 0, y: 0, b: 100, t: 100 }, preisEurM2: 200, kaufpreisEur: 0 });
  for (const [typ, r] of teile) {
    const e = bauen(h, { kontostandEur: 1e9 }, typ, r, ctx);
    if (!e.ok) throw new Error(`${typ} ${JSON.stringify(r)}: ${e.fehler}`);
  }
  return h;
}
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const um = (h: Betriebshof, x: number, y: number, raster = 1) => platzUmPunkt(h, [x, y], STANDARD, raster, ctx);
const NS = (x: number, y: number) => r(x, y, 4, 15);
const OW = (x: number, y: number) => r(x, y, 15, 4);

describe("Einzelner Stellplatz: feste Maße und automatische Ausrichtung (A3d-21)", () => {
  it("Maße: auf ganze Meter aufgerundet, Standard 4 × 15 m", () => {
    expect(STANDARD).toEqual({ kurz: 4, lang: 15 });
    expect(platzMass(platzbedarf({ laengeM: 12, breiteM: 2.55 } as BusMass, cfg))).toEqual({ kurz: 4, lang: 14 });
    // Rundungsrest beim Addieren zählt nicht als weiterer Meter
    expect(platzMass({ kurz: 3.0000000001, lang: 15.0000000001 })).toEqual({ kurz: 3, lang: 15 });
  });

  it("Fahrweg im Norden, Süden, Westen, Osten: die kurze Seite liegt am Weg, der Platz ist erreichbar", () => {
    const faelle: [string, Rechteck, [number, number], Rechteck][] = [
      ["Norden", r(0, 40, 100, 4), [50, 51.5], NS(48, 44)],
      ["Süden", r(0, 60, 100, 4), [50, 52.5], NS(48, 45)],
      ["Westen", r(40, 0, 4, 100), [51.5, 50], OW(44, 48)],
      ["Osten", r(60, 0, 4, 100), [52.5, 50], OW(45, 48)],
    ];
    for (const [name, weg, p, soll] of faelle) {
      const tor: Rechteck = weg.b > weg.t ? r(0, weg.y - 4, 4, 4) : r(weg.x - 4, 0, 4, 4);
      const h = hof([["tor", tor], ["fahrweg", weg]]);
      const lage = um(h, ...p);
      expect(lage, name).toEqual({ platz: soll, amFahrweg: true });
      const e = bauen(h, { kontostandEur: 1e9 }, "stellplatz", lage.platz, ctx);
      expect(e.ok && analysiereHof(h, ctx).verbunden.has(e.bauteil.id), name).toBe(true);
    }
  });

  it("ein Tor zählt wie ein Fahrweg, auch zwei aneinanderstoßende Fahrflächen zusammen", () => {
    expect(um(hof([["tor", r(0, 40, 4, 10)]]), 11.5, 45)).toEqual({ platz: OW(4, 43), amFahrweg: true });
    const fuge = hof([["tor", r(0, 40, 4, 4)], ["fahrweg", r(0, 44, 4, 20)]]);
    expect(um(fuge, 11.5, 44)).toEqual({ platz: OW(4, 42), amFahrweg: true });
  });

  it("Ecke zwischen zwei Fahrwegen, beide Richtungen passen: der nächste Fahrweg zählt, bei Gleichstand Nord-Süd", () => {
    // Fahrweg im Norden (y 40 bis 44) und im Westen (x 40 bis 44)
    const ecke = hof([["fahrweg", r(40, 40, 60, 4)], ["fahrweg", r(40, 44, 4, 56)]]);
    expect(um(ecke, 51.5, 51.5)).toEqual({ platz: NS(50, 44), amFahrweg: true });
    expect(um(ecke, 51.3, 51.7)).toEqual({ platz: OW(44, 50), amFahrweg: true });
    expect(um(ecke, 51.7, 51.3)).toEqual({ platz: NS(50, 44), amFahrweg: true });
    // Mit Eingabe beginnt der Platz an der genannten Ecke
    expect(platzAbEcke(ecke, [44, 44], STANDARD, ctx)).toEqual({ platz: NS(44, 44), amFahrweg: true });
    // Ist eine der beiden Richtungen verbaut, gilt die andere
    const verbaut = hof([["fahrweg", r(40, 40, 60, 4)], ["fahrweg", r(40, 44, 4, 56)], ["lager", r(44, 52, 4, 4)]]);
    expect(platzAbEcke(verbaut, [44, 44], STANDARD, ctx)).toEqual({ platz: OW(44, 44), amFahrweg: true });
  });

  it("keine Richtung passt: Ausrichtung nach dem nächsten Fahrweg, nicht erreichbar", () => {
    const h = hof([["fahrweg", r(0, 0, 100, 4)], ["fahrweg", r(0, 4, 4, 96)]]);
    expect(um(h, 60, 30)).toEqual({ platz: NS(58, 23), amFahrweg: false });
    expect(um(h, 30, 60)).toEqual({ platz: OW(23, 58), amFahrweg: false });
  });

  it("gar kein Fahrweg: Nord-Süd", () => {
    expect(um(hof(), 50, 50)).toEqual({ platz: NS(48, 43), amFahrweg: false });
    expect(um(hof([["lager", r(20, 48, 4, 4)]]), 50, 50)).toEqual({ platz: NS(48, 43), amFahrweg: false });
    expect(platzAbEcke(hof(), [3, 7], STANDARD, ctx)).toEqual({ platz: NS(3, 7), amFahrweg: false });
  });

  it("Raster 1 und 5 m: Die Nordwestecke liegt auf dem Raster, die Maße bleiben", () => {
    const h = hof([["fahrweg", r(0, 36, 100, 4)]]);
    expect(um(h, 51.2, 47.4)).toEqual({ platz: NS(49, 40), amFahrweg: true });
    expect(um(h, 51.2, 47.4, 5)).toEqual({ platz: NS(50, 40), amFahrweg: true });
    expect(um(h, 53.9, 54, 5)).toEqual({ platz: NS(50, 45), amFahrweg: false });
  });

  it("am Rand des Grundstücks: ganz am Rand ist erlaubt; ragt eine Richtung hinaus, gilt die andere, wenn sie passt", () => {
    const h = hof([["fahrweg", r(0, 80, 100, 5)]]);
    const am = um(h, 98, 92.5);
    expect(am).toEqual({ platz: NS(96, 85), amFahrweg: true });
    expect(pruefeLage(h, "stellplatz", am.platz, ctx)).toBeNull();
    expect(pruefeLage(h, "stellplatz", um(h, 99.5, 92.5).platz, ctx)).toBe("ausserhalb");
    // Eingabe (85, 90): Nord-Süd reicht bis y 105 und liegt am Weg im Norden, West-Ost liegt im Osten am Weg und passt
    const rand = hof([["fahrweg", r(60, 86, 40, 4)], ["fahrweg", r(60, 90, 25, 4)]]);
    expect(platzAbEcke(rand, [85, 90], STANDARD, ctx)).toEqual({ platz: OW(85, 90), amFahrweg: true });
  });

  describe("Einrasten am Fahrweg", () => {
    const E = cfg.stellplatzEinrastenM;
    /** Weg in jeder Richtung; `bei` nennt den Zeiger für eine Lücke in m (unter 0: Überlappung), dazu die eingerastete Lage. */
    const richtungen: { name: string; weg: Rechteck; bei: (luecke: number) => [number, number]; soll: Rechteck }[] = [
      { name: "Norden", weg: r(0, 40, 100, 4), bei: (l) => [50, 51.5 + l], soll: NS(48, 44) },
      { name: "Süden", weg: r(0, 60, 100, 4), bei: (l) => [50, 52.5 - l], soll: NS(48, 45) },
      { name: "Westen", weg: r(40, 0, 4, 100), bei: (l) => [51.5 + l, 50], soll: OW(44, 48) },
      { name: "Osten", weg: r(60, 0, 4, 100), bei: (l) => [52.5 - l, 50], soll: OW(45, 48) },
    ];

    it("Lücke bis zur Schwelle: bündig am Weg, in jeder Richtung; knapp darüber folgt er frei der Maus", () => {
      expect(E).toBe(5);
      for (const { name, weg, bei, soll } of richtungen) {
        const h = hof([["fahrweg", weg]]);
        for (const l of [0, 0.4, 1, 2, 3, 4, E]) expect(um(h, ...bei(l)), `${name} ${l} m`).toEqual({ platz: soll, amFahrweg: true });
        const frei = um(h, ...bei(E + 0.1));
        expect(frei.amFahrweg, name).toBe(false);
        const [x, y] = bei(E + 0.1);
        expect([frei.platz.x, frei.platz.y], name).toEqual([Math.round(x - frei.platz.b / 2), Math.round(y - frei.platz.t / 2)]);
      }
    });

    it("überlappt der Platz den Weg, wird er herausgeschoben, bis der Zeiger den Weg erreicht", () => {
      for (const { name, weg, bei, soll } of richtungen)
        for (const l of [-0.6, -2, -5, -7.4]) expect(um(hof([["fahrweg", weg]]), ...bei(l)), `${name} ${l} m`).toEqual({ platz: soll, amFahrweg: true });
    });

    it("ein Tor zählt wie ein Fahrweg", () => {
      expect(um(hof([["tor", r(0, 40, 4, 10)]]), 14, 45)).toEqual({ platz: OW(4, 43), amFahrweg: true });
    });

    it("Ecke zwischen zwei Fahrwegen: der Weg, der dem Zeiger am nächsten ist, bei Gleichstand Nord-Süd; auf einer Bahn wechselt es nur einmal", () => {
      const ecke = hof([["fahrweg", r(40, 40, 60, 4)], ["fahrweg", r(40, 44, 4, 56)]]);
      expect(um(ecke, 53, 53)).toEqual({ platz: NS(51, 44), amFahrweg: true });
      expect(um(ecke, 52.9, 53)).toEqual({ platz: OW(44, 51), amFahrweg: true });
      expect(um(ecke, 53, 52.9)).toEqual({ platz: NS(51, 44), amFahrweg: true });
      // Quer über die Ecke in Schritten von 10 cm: erst am Weg im Westen, dann am Weg im Norden
      const richtung: string[] = [];
      for (let i = 0; i <= 80; i++) {
        const lage = um(ecke, 47 + i / 10, 55 - i / 10);
        expect(lage.amFahrweg).toBe(true);
        richtung.push(lage.platz.b > lage.platz.t ? "w" : "n");
      }
      expect(richtung.join("")).toMatch(/^w+n+$/);
      // Zwischen zwei parallelen Wegen, die beide in Reichweite sind, ebenso
      const parallel = hof([["fahrweg", r(0, 40, 100, 4)], ["fahrweg", r(0, 64, 100, 4)]]);
      expect([53.9, 54, 54.1].map((y) => um(parallel, 50, y).platz)).toEqual([NS(48, 44), NS(48, 44), NS(48, 49)]);
    });

    it("Raster 5 m und ein Weg daneben: quer bündig am Weg, längs auf dem Raster, alles in ganzen Metern", () => {
      const h = hof([["fahrweg", r(0, 37, 100, 4)]]), w = hof([["fahrweg", r(33, 0, 4, 100)]]);
      expect(um(h, 51.2, 50.3, 5)).toEqual({ platz: NS(50, 41), amFahrweg: true });
      expect(um(w, 46.3, 51.2, 5)).toEqual({ platz: OW(37, 50), amFahrweg: true });
    });

    it("rastet nicht ein, wenn die Stirnseite nicht ganz anläge", () => {
      // Weg endet bei x 50, der Platz läge von 48 bis 52; mit einem zweiten Weg daneben liegt er ganz an
      expect(um(hof([["fahrweg", r(0, 40, 50, 4)]]), 50, 53.5)).toEqual({ platz: NS(48, 46), amFahrweg: false });
      expect(um(hof([["fahrweg", r(0, 40, 50, 4)], ["fahrweg", r(50, 40, 20, 4)]]), 50, 53.5)).toEqual({ platz: NS(48, 44), amFahrweg: true });
    });

    it("rastet nicht ein, wo der Platz nicht gebaut werden darf; die freie Lage oder ein anderer Weg gilt", () => {
      // Lager direkt am Weg: bündig überlappte es, 4 m weiter ist frei
      const lager = hof([["fahrweg", r(0, 40, 100, 4)], ["lager", r(48, 44, 4, 4)]]);
      expect(um(lager, 50, 55.6)).toEqual({ platz: NS(48, 48), amFahrweg: false });
      expect(pruefeLage(lager, "stellplatz", NS(48, 48), ctx)).toBeNull();
      // Zwischen Weg und Rand sind nur 14 m: bündig ragte er hinaus
      expect(um(hof([["fahrweg", r(0, 82, 100, 4)]]), 50, 91.5)).toEqual({ platz: NS(48, 84), amFahrweg: false });
      // Ist der nächste Weg verbaut, gilt der andere in Reichweite
      const ecke = hof([["fahrweg", r(40, 40, 60, 4)], ["fahrweg", r(40, 44, 4, 56)], ["lager", r(51, 44, 4, 4)]]);
      expect(um(ecke, 53, 52)).toEqual({ platz: OW(44, 50), amFahrweg: true });
    });

    it("Plätze entlang des Wegs liegen lückenlos nebeneinander", () => {
      const h = hof([["tor", r(0, 40, 4, 4)], ["fahrweg", r(4, 40, 96, 4)]]);
      const plaetze = [52.3, 55.8, 60.2, 64].map((x, i) => {
        const { platz } = um(h, x, 49 + i * 2);
        const e = bauen(h, { kontostandEur: 1e9 }, "stellplatz", platz, ctx);
        expect(e.ok && analysiereHof(h, ctx).verbunden.has(e.bauteil.id)).toBe(true);
        return platz;
      });
      expect(plaetze).toEqual([NS(50, 44), NS(54, 44), NS(58, 44), NS(62, 44)]);
    });

    it("mit Eingabe gibt es kein Einrasten: Die Ecke gilt genau", () => {
      expect(platzAbEcke(hof([["fahrweg", r(0, 40, 100, 4)]]), [48, 46], STANDARD, ctx)).toEqual({ platz: NS(48, 46), amFahrweg: false });
    });
  });

  it("eine nur teilweise anliegende Stirnseite passt nicht", () => {
    // Weg endet bei x 50, der Platz reicht von 48 bis 52
    expect(um(hof([["fahrweg", r(0, 40, 50, 4)]]), 50, 51.5)).toEqual({ platz: NS(48, 44), amFahrweg: false });
    expect(um(hof([["fahrweg", r(0, 40, 52, 4)]]), 50, 51.5)).toEqual({ platz: NS(48, 44), amFahrweg: true });
    // Nur die lange Seite am Weg reicht auch nicht
    expect(platzAbEcke(hof([["fahrweg", r(40, 32, 4, 60)]]), [44, 30], STANDARD, ctx).amFahrweg).toBe(false);
  });
});
