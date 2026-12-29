import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { analysiereHof } from "../src/depot/analyse";
import { bauen, baueLadestation, ladeHof, neuerHof, serialisiereHof, type BauteilTyp, type Betriebshof, type BusMass, type FlaechenWahl, type HofKontext, type Kasse } from "../src/depot/hof";
import type { Rechteck } from "../src/depot/rechteck";
import { alleBusseHabenPlatz, baueMitBelegung, platzNummer, schuetzeNachLaden, stationAn, zukaufenMitBelegung, type Belegung, type PlatzRef } from "../src/fleet/plaetze";
import { geplanteBelegung, kaufePlan, ladePlan, neuerPlan, planBaue, planKaufeZu, planKosten, planReisseAb, planZurueck, pruefePlanKauf, serialisierePlan, type PlanKontext } from "../src/fleet/plan";

// Koko, Frage 4 nach 3d (A3d-17): Zerfällt eine Fläche, gehört jeder Bus zu dem Teil, auf dem sein Platz an derselben Stelle liegt.
const cfg = config.betriebshof;
const SOLO: BusMass = { laengeM: 12, breiteM: 2.55, bauart: "Solo" };
const ctx: HofKontext = { cfg, busse: [{ laengeM: 5.998, breiteM: 1.993, bauart: "Mini" }, SOLO] };
const PLATZ: FlaechenWahl = { platzKurzM: 3.45, platzLangM: 13.5, aufstellung: "senkrecht", gasseM: 3.5 };
const r = (x: number, y: number, b: number, t: number): Rechteck => ({ x, y, b, t });
const an = (h: Betriebshof) => analysiereHof(h, ctx);
const reich = (): Kasse => ({ kontostandEur: 1e9 });
const [A, B] = [4, 5];
const auf = (id: number, x: number, y: number): PlatzRef => ({ art: "flaeche", id, x, y });
const STICH = r(8, 40, 4, 5), NEUES_TOR = r(-10, 60, 10, 7);

/**
 * Der Hof aus dem Test "Zielkonflikt": Fläche A (4) 100 × 17 und B (5) 100 × 31 sind verschmolzen, erreichbar über den
 * Stichweg bei y 23. Mit einem zweiten bei y 40 bringen die Teile einzeln 84 statt 56 Plätze, der Verbund zerfällt. A allein
 * hat eine Reihe bei y 10, B allein zwei bei y 27 und 44; verschmolzen liegen die Reihen bei 10, 27 und 40,5.
 */
function verschmolzen(plaetze: PlatzRef[], stationen: { x: number; y: number }[] = []) {
  const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 200, 120), preisEurM2: 200, kaufpreisEur: 0 });
  for (const [typ, x] of [["tor", r(0, 60, 4, 7)], ["fahrweg", r(4, 0, 4, 67)], ["fahrweg", r(8, 23, 4, 5)], ["stellflaeche", r(12, 10, 100, 17)], ["stellflaeche", r(12, 27, 100, 31)]] as [BauteilTyp, Rechteck][])
    expect(bauen(gebaut, reich(), typ, x, ctx, PLATZ).ok).toBe(true);
  for (const s of stationen) expect(baueLadestation(gebaut, reich(), s, cfg).ok).toBe(true);
  return welt(gebaut, plaetze);
}
function welt(gebaut: Betriebshof, plaetze: PlatzRef[]) {
  const busse = plaetze.map((platz, i) => ({ id: i + 1, platz })), kasse: Kasse = { kontostandEur: 1e7 };
  // Wie im Spiel: Die Belegung zeigt auf denselben Platz wie der Bus
  const k: PlanKontext = { gebaut, get belegung() { return busse.map((x): Belegung => ({ busId: x.id, platz: x.platz, mass: SOLO })); }, ctx, grundstueck: config.grundstueck };
  return { gebaut, busse, kasse, k, plan: neuerPlan(gebaut) };
}
type Welt = ReturnType<typeof welt>;
const gelingt = <T extends { ok: boolean }>(e: T): T => {
  expect(e).toMatchObject({ ok: true });
  return e;
};
const geplant = (w: Welt) => geplanteBelegung(w.plan, w.k).map((b) => b.platz);
const alleDa = (h: Betriebshof, belegt: Belegung[]) => alleBusseHabenPlatz(h, an(h), belegt, cfg);
const teile = (h: Betriebshof) => an(h).verbundVon.get(B)!.teile;
const X2 = 12 + 3.45;

/** Der gebaute Hof einer früheren Fassung: Die Fläche ist zerfallen, die Busse zeigen noch auf A. */
function altstand(plaetze: PlatzRef[], stationen: { x: number; y: number }[] = []) {
  const w = verschmolzen(plaetze, stationen), h = structuredClone(w.gebaut), k = reich();
  gelingt(zukaufenMitBelegung(h, k, "w", 10, config.grundstueck, w.k.belegung, ctx));
  gelingt(baueMitBelegung(h, k, "fahrweg", STICH, w.k.belegung, ctx));
  gelingt(bauen(h, k, "tor", NEUES_TOR, ctx));
  expect(teile(h)).toEqual([B]);
  return welt(h, structuredClone(plaetze));
}

describe("Zerfallene Fläche im Plan", () => {
  /** Zukauf im Westen, zweiter Stichweg, neues Tor: Mit dem Tor zerfällt die Fläche. */
  const zerfaellt = (w: Welt) => {
    gelingt(planKaufeZu(w.plan, w.k, "w", 10));
    gelingt(planBaue(w.plan, w.k, "fahrweg", STICH));
    expect(teile(w.plan.hof)).toEqual([A, B]);
    const tor = gelingt(planBaue(w.plan, w.k, "tor", NEUES_TOR));
    expect(teile(w.plan.hof)).toEqual([B]);
    return tor;
  };

  it("Busse wechseln zu dem Teil, auf dem ihr Platz liegt, kostenlos und erst mit dem Kauf; der Editor nennt die Zahl", () => {
    // Bus 1 steht auf A, 2 und 3 stehen auf B; alle drei haben ihren Bezug auf A
    const w = verschmolzen([auf(A, 12, 10), auf(A, 12, 27), auf(A, X2, 27)]), vorher = structuredClone(w.busse);
    expect(alleDa(w.gebaut, w.k.belegung)).toBe(true);
    const tor = zerfaellt(w);
    expect(tor).toMatchObject({ zugeordnet: 2 });
    expect(geplant(w)).toEqual([auf(A, 12, 10), auf(B, 12, 27), auf(B, X2, 27)]);
    expect(w.plan.umzuege).toEqual([2, 3].map((busId) => ({ busId, von: vorher[busId - 1].platz, nach: { ...vorher[busId - 1].platz, id: B } })));
    expect(w.busse).toEqual(vorher);
    expect(pruefePlanKauf(w.plan, w.kasse, w.k)).toMatchObject({ fehler: null, busse: [] });
    // Die Kosten sind nur Zukauf, Stichweg und Tor
    const summe = 10 * 120 * 200 + 20 * cfg.bauteile.fahrweg.kostenEurM2 + 70 * cfg.bauteile.tor.kostenEurM2;
    expect(planKosten(w.plan, w.gebaut, cfg).summeEur).toBeCloseTo(summe, 2);
    // Auch nach Speichern und Laden des offenen Plans; der nächste Schritt meldet sie nicht noch einmal
    w.plan = ladePlan(serialisierePlan(w.plan), w.gebaut);
    expect(geplant(w)).toEqual([auf(A, 12, 10), auf(B, 12, 27), auf(B, X2, 27)]);
    expect(gelingt(planBaue(w.plan, w.k, "lager", r(130, 10, 5, 6)))).not.toHaveProperty("zugeordnet");
    gelingt(kaufePlan(w.plan, w.kasse, w.busse, w.k));
    expect(w.busse.map((b) => b.platz)).toEqual([auf(A, 12, 10), auf(B, 12, 27), auf(B, X2, 27)]);
    expect(alleDa(w.gebaut, w.k.belegung)).toBe(true);
  });

  it("Abriss des mittleren von drei Teilen: Gemeldet wird nur, wer zu einem anderen Teil gehört, dessen Fläche zerfallen ist", () => {
    const drei = () => {
      const gebaut = neuerHof({ standortId: 1, standortName: "Test", ursprung: [10, 53.7], flaeche: r(0, 0, 100, 60), preisEurM2: 200, kaufpreisEur: 0 }), klein: FlaechenWahl = { platzKurzM: 4, platzLangM: 15, aufstellung: "laengs" };
      for (const [typ, x] of [["tor", r(0, 0, 4, 7)], ["fahrweg", r(4, 0, 50, 7)], ["fahrweg", r(4, 7, 4, 40)], ["fahrweg", r(44, 7, 4, 40)], ["stellflaeche", r(8, 7, 12, 34)], ["stellflaeche", r(20, 7, 12, 34)], ["stellflaeche", r(32, 7, 12, 34)]] as [BauteilTyp, Rechteck][])
        expect(bauen(gebaut, reich(), typ, x, ctx, klein).ok).toBe(true);
      return gebaut;
    };
    const h = drei(), a = an(h);
    expect(a.verbundVon.get(7)!.teile).toEqual([5, 6, 7]);
    const plaetze = a.flaechen.get(5)!.muster.plaetze, links = plaetze.find((p) => p.x < 19)!, rechts = plaetze.find((p) => p.x > 31)!;
    const w = welt(h, [auf(5, links.x, links.y), auf(5, rechts.x, rechts.y)]);
    expect(gelingt(planReisseAb(w.plan, w.k, 6))).toMatchObject({ umgesetzt: 0, zugeordnet: 1 });
    expect(geplant(w)).toEqual([auf(5, links.x, links.y), auf(7, rechts.x, rechts.y)]);
    // Wird das Teil abgerissen, auf das der Bezug zeigt, ist nichts zerfallen
    const v = welt(drei(), [auf(5, rechts.x, rechts.y)]);
    expect(gelingt(planReisseAb(v.plan, v.k, 5))).not.toHaveProperty("zugeordnet");
    expect(alleDa(v.plan.hof, geplanteBelegung(v.plan, v.k))).toBe(true);
  });

  it("Rückgängig nimmt auch die Zuordnung zurück", () => {
    const w = verschmolzen([auf(A, 12, 27)]);
    zerfaellt(w);
    planZurueck(w.plan);
    expect([w.plan.umzuege, geplant(w), teile(w.plan.hof)]).toEqual([[], [auf(A, 12, 27)], [A, B]]);
  });

  it("ein Platz, den es an der Stelle nicht mehr gibt, bleibt ohne Zuordnung und sperrt den Kauf; der andere Bus wechselt", () => {
    // Drei Stichwege: Alle Reihen des Verbunds sind erreichbar. Ohne den bei y 53 zerfällt er. Die Busse kommen erst danach
    const w = verschmolzen([]);
    for (const x of [STICH, r(8, 53, 4, 5)]) expect(bauen(w.gebaut, reich(), "fahrweg", x, ctx).ok).toBe(true);
    const x = welt(w.gebaut, []);
    gelingt(planReisseAb(x.plan, x.k, 7));
    expect([teile(x.gebaut), teile(x.plan.hof)]).toEqual([[A, B], [B]]);
    x.busse.push({ id: 1, platz: auf(A, 12, 27) }, { id: 2, platz: auf(A, 12, 40.5) });
    expect(alleDa(x.gebaut, x.k.belegung)).toBe(true);
    expect(geplant(x)).toEqual([auf(B, 12, 27), auf(A, 12, 40.5)]);
    expect(kaufePlan(x.plan, x.kasse, x.busse, x.k)).toMatchObject({ ok: false, fehler: "busPlatz", pruefung: { busse: [2] } });
    // Ohne Bus 2 geht der Kauf, und Bus 1 gehört danach zu B
    x.busse.pop();
    gelingt(kaufePlan(x.plan, x.kasse, x.busse, x.k));
    expect(x.busse).toEqual([{ id: 1, platz: auf(B, 12, 27) }]);
  });

  it("ein neues Teil an derselben Stelle ist nicht der bisherige Platz", () => {
    const w = welt(verschmolzen([]).gebaut, []);
    gelingt(planReisseAb(w.plan, w.k, B));
    gelingt(planBaue(w.plan, w.k, "stellflaeche", r(12, 27, 100, 31), PLATZ));
    gelingt(planBaue(w.plan, w.k, "fahrweg", STICH));
    w.busse.push({ id: 1, platz: auf(A, 12, 27) });
    expect(platzNummer(an(w.plan.hof), auf(w.plan.hof.bauteile.find((b) => b.y === 27 && b.typ === "stellflaeche")!.id, 12, 27))).not.toBeNull();
    expect(geplant(w)).toEqual([auf(A, 12, 27)]);
    expect(pruefePlanKauf(w.plan, w.kasse, w.k)).toMatchObject({ fehler: "busPlatz", busse: [1] });
  });

  it("Bus ohne Platz auf einer zerfallenen Fläche: sperrt nicht mehr jeden Abriss, nur den seines eigenen Teils", () => {
    const w = altstand([auf(A, 12, 27)]);
    gelingt(planBaue(w.plan, w.k, "lager", r(130, 10, 5, 6)));
    expect(planReisseAb(w.plan, w.k, w.plan.hof.bauteile.at(-1)!.id)).toMatchObject({ ok: true, umgesetzt: 0 });
    expect(planReisseAb(w.plan, w.k, B)).toEqual({ ok: false, fehler: "belegterPlatz" });
    expect(planReisseAb(w.plan, w.k, A)).toMatchObject({ ok: true, umgesetzt: 0 });
    expect(geplant(w)).toEqual([auf(B, 12, 27)]);
  });

  it("ohne Zufahrt wartet der Bus auf dem richtigen Teil", () => {
    const w = altstand([auf(A, 12, 27)]), h = structuredClone(w.gebaut);
    // Ohne Tor ist nichts erreichbar; getrennt bleiben die Teile hier durch ihr Merkmal
    h.bauteile = h.bauteile.filter((b) => b.typ !== "tor").map((b) => (b.typ === "stellflaeche" ? { ...b, eigenstaendig: true } : b));
    const x = welt(h, [auf(A, 12, 27)]);
    expect([alleDa(h, x.k.belegung), geplant(x)]).toEqual([false, [auf(B, 12, 27)]]);
    schuetzeNachLaden(x.gebaut, x.k.belegung, ctx);
    expect(x.busse[0].platz).toEqual(auf(B, 12, 27));
  });
});

describe("Zerfallene Fläche beim Laden", () => {
  it("gebauter Hof: Der Bus gehört danach zum richtigen Teil und hat wieder einen gültigen Platz, ohne umzuziehen", () => {
    const w = altstand([auf(A, 12, 10), auf(A, 12, 27)], [{ x: 12, y: 27 }]), h = ladeHof(serialisiereHof(w.gebaut));
    expect([alleDa(h, w.k.belegung), stationAn(an(h), w.busse[1].platz)]).toEqual([false, null]);
    expect(schuetzeNachLaden(h, w.k.belegung, ctx)).toEqual([]);
    // Dieselben Busse, mit denen das Spiel weiterläuft
    expect(w.busse.map((b) => b.platz)).toEqual([auf(A, 12, 10), auf(B, 12, 27)]);
    expect(alleDa(h, w.k.belegung)).toBe(true);
    expect(stationAn(an(h), w.busse[1].platz)).not.toBeNull();
    expect(serialisiereHof(h)).toBe(serialisiereHof(w.gebaut));
    // Ein zweites Laden ändert nichts mehr
    const danach = structuredClone(w.busse);
    schuetzeNachLaden(h, w.k.belegung, ctx);
    expect(w.busse).toEqual(danach);
  });

  it("ein belegter Platz wird nicht doppelt vergeben, auch nicht an zwei verlorene Busse", () => {
    const w = altstand([auf(A, 12, 27), auf(A, X2, 27)]);
    // Bus 1 steht schon richtig auf B, Bus 2 zeigt über A auf denselben Platz; 3 und 4 zeigen beide auf den nächsten
    const x = welt(w.gebaut, [auf(B, 12, 27), auf(A, 12, 27), auf(A, X2, 27), auf(A, X2, 27)]);
    schuetzeNachLaden(x.gebaut, x.k.belegung, ctx);
    expect(x.busse.map((b) => b.platz)).toEqual([auf(B, 12, 27), auf(A, 12, 27), auf(B, X2, 27), auf(A, X2, 27)]);
  });

  it("andere Platzgröße auf dem anderen Teil: Der Bezug bleibt, auch wenn die Ecke stimmt", () => {
    const w = altstand([auf(A, 12, 27)]);
    Object.assign(w.gebaut.bauteile.find((b) => b.id === B)!, { platzKurzM: 4, platzLangM: 13 });
    expect(platzNummer(an(w.gebaut), auf(B, 12, 27))).not.toBeNull();
    schuetzeNachLaden(w.gebaut, w.k.belegung, ctx);
    expect(w.busse[0].platz).toEqual(auf(A, 12, 27));
  });

  it("offener Plan zum alten Hof: Ein geplanter Umzug gilt weiter, obwohl der Bezug im gebauten Hof wechselt", () => {
    const w = altstand([auf(A, 12, 27)]), nach = auf(B, X2, 27);
    w.plan.umzuege = [{ busId: 1, von: auf(A, 12, 27), nach }];
    schuetzeNachLaden(w.gebaut, w.k.belegung, ctx);
    expect(w.busse[0].platz).toEqual(auf(B, 12, 27));
    expect(geplant(w)).toEqual([nach]);
    // Ohne Umzug stünde er auch im Plan auf B
    w.plan.umzuege = [];
    expect(geplant(w)).toEqual([auf(B, 12, 27)]);
  });
});
