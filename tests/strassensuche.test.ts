import { beforeAll, describe, expect, it } from "vitest";
import { config } from "../src/config";
import type { OsmExtract } from "../src/data/osm";
import { LocalProj, type LonLat, type XY } from "../src/world/geo";
import type { RoadNetwork } from "../src/world/roads";
import { naechsteStrasse, verdichte } from "../src/world/standorte";
import { buildWorld, type World } from "../src/world/world";
import { vergleichsSuche } from "./helpers/naechste-strasse";
import { ladeNorderstedt } from "./helpers/norderstedt";

// Die Straßensuche beim Weltaufbau ist schneller, das Ergebnis muss exakt dasselbe sein wie mit dem früheren Verfahren.
const g = config.grundstueck;

describe("Datensatz Norderstedt", () => {
  let extract: OsmExtract, world: World, alt: ReturnType<typeof vergleichsSuche>;
  beforeAll(async () => {
    extract = await ladeNorderstedt();
    world = buildWorld(extract, config);
    alt = vergleichsSuche(world.network, g.indexZelleM);
  }, 120000);
  const neu = (punkte: LonLat[], radiusM = g.anbindungSuchradiusM) => naechsteStrasse(world.network, punkte, radiusM, g.indexZelleM);

  it("jeder Standort hat dieselbe Straße, Entfernung und denselben Punkt wie bisher", () => {
    expect(world.standorte.length).toBeGreaterThan(10);
    for (const s of world.standorte) {
      const punkte = verdichte(s.ring, g.anbindungStuetzabstandM), soll = alt(punkte, g.anbindungSuchradiusM)!;
      expect(neu(punkte), s.name).toEqual(soll);
      expect([s.anbindungM, s.strasse]).toEqual([Math.round(soll.distM), soll.strasse]);
    }
  }, 60000);

  it("einzelne Punkte im ganzen Gebiet und weit außerhalb, mit verschiedenen Radien", () => {
    const k = world.network.nodeCoords, x = k.map((p) => p[0]), y = k.map((p) => p[1]);
    const von = [Math.min(...x) - 0.03, Math.min(...y) - 0.02], bis = [Math.max(...x) + 0.03, Math.max(...y) + 0.02];
    let gefunden = 0, leer = 0;
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 12; j++) {
        const p: LonLat = [von[0] + ((bis[0] - von[0]) * i) / 11, von[1] + ((bis[1] - von[1]) * j) / 11], radius = [60, 150, 900, 1500][(i + j) % 4];
        const soll = alt([p], radius);
        expect(neu([p], radius)).toEqual(soll);
        if (soll) gefunden++;
        else leer++;
      }
    expect([gefunden > 20, leer > 20], `${gefunden}, ${leer}`).toEqual([true, true]);
  }, 60000);
});

describe("Erfundene Randfälle", () => {
  const p = new LocalProj(10, 53.7), geo = (l: XY[]) => l.map((q) => p.toLonLat(q));
  /** Netz aus Linien in Metern um den Bezugspunkt; der erste Knoten legt die Projektion fest. */
  const netz = (...linien: XY[][]) =>
    ({ nodeCoords: [[10, 53.7]], edges: linien.map((l, id) => ({ id, name: `Straße ${id}`, coords: geo(l) })) }) as unknown as RoadNetwork;
  const vergleiche = (net: RoadNetwork, punkte: XY[], radius = 1500) => {
    const soll = vergleichsSuche(net, 100)(geo(punkte), radius);
    expect(naechsteStrasse(net, geo(punkte), radius, 100)).toEqual(soll);
    return soll;
  };

  it("Gleichstand der Entfernung: der Abschnitt mit der kleineren Nummer, dann der frühere Punkt", () => {
    // Beide Fahrtrichtungen derselben Straße liegen aufeinander, wie im echten Netz
    expect(vergleiche(netz([[0, 250], [400, 250]], [[400, 250], [0, 250]]), [[100, 0], [200, 0]])?.edge).toBe(0);
    // Gleich weit nach Süden und Norden, der Abschnitt im Süden hat die kleinere Nummer
    expect(vergleiche(netz([[-500, -130], [500, -130]], [[-500, 130], [500, 130]]), [[0, 0]])?.edge).toBe(0);
    // Der erste Punkt gewinnt, auch wenn der zweite einen Abschnitt mit kleinerer Nummer ebenso nah hat
    expect(vergleiche(netz([[1000, 0], [1000, 64]], [[0, 0], [0, 64]]), [[32, 32], [968, 32]])).not.toBeNull();
  });

  it("keine Busstraße in der Nähe: nichts, wenn sie außerhalb des Radius liegt, sonst die ferne Straße", () => {
    const fern = netz([[1400, -500], [1400, 500]]);
    expect(vergleiche(fern, [[0, 0], [-50, 0]])?.edge).toBe(0);
    expect(vergleiche(fern, [[0, 0], [-50, 0]], 1300)).toBeNull();
    expect(vergleiche(fern, [[-200, 0], [50, 0]])?.edge).toBe(0);
    expect(vergleiche(netz(), [[0, 0]])).toBeNull();
    for (const radius of [1399.999, 1400, 1400.001]) vergleiche(fern, [[0, 0]], radius);
  });

  it("Fläche am Rand des Netzes, auf einer Zellgrenze und auf der Straße selbst", () => {
    const net = netz([[-900, -900], [-900, 900]], [[-900, 900], [900, 900]], [[0, 0], [100, 0], [100, 100]]);
    for (const q of [[-1300, -1300], [-900, 900], [-1000, 1000], [100, 100], [0, 0], [200, 200], [899.9999, 900.0001]] as XY[]) vergleiche(net, [q, [q[0] + 20, q[1]]]);
  });

  it("ein langer schräger Abschnitt in der eigenen Zelle verdeckt keinen näheren in einer entfernten", () => {
    // Das Gitter führt den schrägen Abschnitt (rund 700 m weit weg) auch in der Zelle des Punktes, der nähere liegt 450 m entfernt
    expect(vergleiche(netz([[-50, 1000], [1000, -50]], [[-450, -100], [-450, 100]]), [[0, 0]])?.edge).toBe(1);
  });

  it("zufällige Netze", () => {
    let s = 7;
    const z = () => ((s = (s * 48271) % 2147483647), (s / 2147483647) * 3000 - 1500);
    for (let i = 0; i < 60; i++) {
      const net = netz(...Array.from({ length: 1 + (i % 12) }, (): XY[] => [[z(), z()], [z(), z()], [z(), z()]]));
      vergleiche(net, Array.from({ length: 4 }, (): XY => [z(), z()]), [200, 700, 1500][i % 3]);
    }
  });
});
