import type { LonLat } from "../../src/world/geo";
import { LocalProj, projectOnLine } from "../../src/world/geo";
import type { RoadNetwork } from "../../src/world/roads";
import { EdgeIndex } from "../../src/world/stops";

/**
 * Vergleichsfassung der Straßensuche: das Verfahren vor der Beschleunigung. Es prüft für jeden Punkt alle Abschnitte im
 * ganzen Suchradius. Bei gleicher Entfernung gewinnt der frühere Punkt, dann der Abschnitt mit der kleineren Nummer.
 */
export function vergleichsSuche(net: RoadNetwork, zelleM: number) {
  const c = net.nodeCoords[0] ?? [0, 0];
  const proj = new LocalProj(c[0], c[1]), index = new EdgeIndex(net, proj, zelleM);
  return (punkte: LonLat[], radiusM: number) => {
    let best: { edge: number; distM: number; punkt: LonLat; strasse: string } | null = null;
    for (const q of punkte)
      for (const id of index.near(q, radiusM)) {
        const pr = projectOnLine(q, net.edges[id].coords, proj);
        if (pr.dist <= radiusM && (!best || pr.dist < best.distM)) best = { edge: id, distM: pr.dist, punkt: pr.point, strasse: net.edges[id].name };
      }
    return best;
  };
}
