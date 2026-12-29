import { config } from "../config";
import { analysiereHof, platzErreichbar, zufahrtOhneWeg, type FlaechenInfo, type HofAnalyse, type HofMeldung, type Kapazitaet, type TrennGrund } from "../depot/analyse";
import {
  BAUBAR, BEFAHRBAR, baukostenEur, groessterJeBauart, hatStation, mindestmass, passtBus, pruefeBau, zukaufHoechstM, zukaufKostenEur,
  type BauFehler, type Bauteil, type BauteilTyp, type Betriebshof, type HofKontext, type StationsOrt,
} from "../depot/hof";
import { platzAbEcke, platzMass, platzUmPunkt, type PlatzLage } from "../depot/platz";
import { hoechstensStationen } from "../depot/hallenstationen";
import { kontakt, type Rechteck, type Seite } from "../depot/rechteck";
import type { Verbund } from "../depot/verbund";
import { berechneWege, type HofWege } from "../depot/wege";
import { aendereFlaeche, hallenplatzJeBus, loeseMerkmale, ohneStationen, planeFlaechenAenderung, type Belegung, type Geloest, type PlatzRef, type Schutz } from "../fleet/plaetze";
import {
  abrissErstattungEur, ausgebauteStationen, ausgebautInHalle, geplanteBelegung, kaufePlan, neuerPlan, planAendereFlaeche, planBaue, planBaueLadestation, planBaueLadestationAus, planBaueLadestationen, pruefeLadestationen, stationsPlaetze, planKaufeZu, planLeer, planOffen, planReisseAb, planSetzeHallenStationen, planSetzeLadeleistung, planUnterschied, planZurueck, pruefePlanKauf, verwerfePlan,
  type HofPlan, type KaufPruefung, type PlanKontext, type SchrittFolgen, type StationsPlatz,
} from "../fleet/plan";
import { musterOhneWeg, reihenRichtung, reihenTiefe, stellflaechenMuster, tiefenOhneWeg, ungenutztM2, type Aufstellung, type FlaechenMuster, type FlaechenPlatz, type Reihen } from "../depot/stellflaeche";
import { zieheOhneWeg, type GezogeneFlaeche } from "../depot/ziehen";
import { gasseVon, laengsterBus, platzbedarf, standardFlaeche, tiefePasst, type FlaechenWahl } from "../depot/hof";
import type { SpielZustand } from "../game/setup";
import { t, type TextKey } from "../i18n";
import { torAnbindung } from "../world/standorte";
import type { World } from "../world/world";
import { begrenze, grenzen, radFaktor, verschiebe, zelleAn, zoome, type Grenzen } from "./ausschnitt";
import { h } from "./dom";
import { hallenStationenText } from "./fahrzeugmarkt";
import { euro, zahl } from "./format";

export interface EditorKontext {
  spiel: SpielZustand;
  ctx: HofKontext;
  world: World;
  kontoGeaendert(): void;
  /** Nach jedem Schritt im Plan und nach dem Kauf: gleich speichern, damit er ein Neuladen der Seite übersteht. */
  planGeaendert?(): void;
  /** Editor wurde geschlossen (zurück zur Karte). */
  geschlossen(): void;
  /** Busse auf ihren jetzigen Plätzen im gebauten Hof. */
  belegung?(): Belegung[];
  /** Busse zum Zeichnen: Id, Platz, Maße, Lackierung, Flottennummer. */
  busse?(): { busId: number; platz: PlatzRef; laengeM: number; breiteM: number; farbe: string; flottennummer: string }[];
}

const cfg = config.betriebshof;
const Z = cfg.zeichnung.farben;
const SVG = "http://www.w3.org/2000/svg";
const NS = (tag: string, attrs: Record<string, string | number> = {}): SVGElement => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

export const bauteilName = (typ: BauteilTyp): string => t(`bauteil.${typ}` as TextKey);
const symbol = (typ: BauteilTyp): string => t(`bauteil.symbol.${typ}` as TextKey);
const bezeichnung = (b: Bauteil): string => t("editor.bauteilNr", { nr: b.id, name: bauteilName(b.typ) });

/**
 * Ladestation an einem Platz im Plan (A3d-25): gekauft ("da"), nur geplant ("neu") oder Ausbau geplant ("weg"), dazu die
 * Leistung. null: keine.
 */
type StationsStand = { art: "da" | "neu" | "weg"; kw: number } | null;
/** Ladestationen einer Halle im Plan: Anzahl und Leistung, davon nur geplante, und gekaufte, deren Ausbau geplant ist. */
type HallenStand = { anzahl: number; ladeleistungKw: number; neu: number; weg: number; andereLeistung: boolean } | null;

/** Stelle auf dem Bildschirm, wie in Maus- und Zeigerereignissen. */
interface Zeigerort {
  clientX: number;
  clientY: number;
}

let offen: { el: HTMLElement; schliessen(): void; aktualisiere(): void } | null = null;

export function editorOffen(): boolean {
  return offen !== null;
}

export function schliesseEditor(): void {
  offen?.schliessen();
}

/** Nach einer Buchung oder einer Änderung am Fuhrpark außerhalb des Editors: Kosten, Kaufsperre und gezeichnete Busse folgen. */
export function aktualisiereEditor(): void {
  offen?.aktualisiere();
}

/** Text zur Kapazität eines Bauteils. */
export function kapazitaetText(k: Kapazitaet): string {
  switch (k.art) {
    case "tor": return t("kap.tor");
    case "fahrweg": return t(k.gegenverkehr ? "kap.fahrweg.gegenverkehr" : "kap.fahrweg.einspurig", { m: zahl(cfg.gegenverkehrAbM) });
    case "stellplatz": {
      const werte = { laenge: zahl(k.maxLaengeM), breite: zahl(k.maxBreiteM) };
      return k.ladeleistungKw === undefined ? t("kap.stellplatz", werte) : t("kap.stellplatzStation", { ...werte, kw: k.ladeleistungKw });
    }
    case "ladeplatz": return t("kap.ladeplatz", { laenge: zahl(k.maxLaengeM), breite: zahl(k.maxBreiteM), kw: k.ladeleistungKw });
    case "halle": return t("kap.halle", { plaetze: k.plaetze, je: Object.entries(k.jeBauart).map(([b, n]) => `${b} ${n}`).join(", ") });
    case "werkstatt": return t("kap.werkstatt", { n: k.arbeitsplaetze });
    case "waschanlage": return t("kap.waschanlage", { n: k.busseJeStunde });
    case "tankstelle": return t("kap.tankstelle", { n: k.zapfsaeulen, min: cfg.betankungMin });
    case "lager": return t("kap.lager", { n: k.lagereinheiten });
    case "buero": return t("kap.buero");
    case "toilette": return t("kap.toilette", { n: k.toiletten, personen: k.beschaeftigte });
    case "kueche": return t("kap.kueche", { n: k.plaetze });
    case "pausenraum": return t("kap.pausenraum", { n: k.plaetze });
    case "stellflaeche": return t("kap.stellflaeche", { n: k.plaetze, kurz: zahl(k.platzKurzM), lang: zahl(k.platzLangM), aufstellung: t(`aufstellung.${k.aufstellung}`) });
  }
}

/**
 * Betriebshof-Editor: eigene Ansicht, getrennt von der Karte. Er zeigt und ändert den geplanten Hof; der gebaute Hof, das
 * Konto und die Plätze der Busse ändern sich erst mit "Kauf bestätigen" (A3d-24).
 */
export function oeffneEditor(k: EditorKontext): void {
  schliesseEditor();
  const gebaut: Betriebshof = k.spiel.betriebshof!;
  const planKontext: PlanKontext = {
    gebaut,
    get belegung() {
      return k.belegung?.() ?? [];
    },
    ctx: k.ctx,
    grundstueck: config.grundstueck,
  };
  // Busse können seit dem letzten Mal verkauft oder umgesetzt sein: Merkmale lösen, die keinen Platz mehr schützen (A3d-17).
  // Das ist keine Planung: Ohne offenen Plan geschieht es am gebauten Hof, danach beginnt der Plan als dessen Kopie. Ein
  // offener Plan bleibt unberührt, dort löst sie der nächste Schritt und steht damit im Verlauf.
  const offenerPlan = k.spiel.hofplan && planOffen(k.spiel.hofplan, gebaut) ? k.spiel.hofplan : null;
  const beimOeffnen: Geloest = offenerPlan ? { verschmolzen: [], gedreht: [] } : loeseMerkmale(gebaut, planKontext.belegung, k.ctx);
  const plan: HofPlan = (k.spiel.hofplan = offenerPlan ?? neuerPlan(gebaut));
  /** Der geplante Hof. Kauf und Verwerfen ersetzen ihn, `rechne` liest ihn neu. */
  let hof: Betriebshof = plan.hof;
  let werkzeug: BauteilTyp | "auswahl" = "auswahl";
  let raster = cfg.rasterStandard;
  let ausgewaehlt: number | null = null;
  /** Gewählter Platz einer Stellplatzfläche, "Verbund-Id:Nummer" (Klick oder Auswahlliste zeigt Weg und Zeit). */
  let ausgewaehlterPlatz: string | null = null;
  /** Alle Plätze für Ladestationen im geplanten Hof, und davon die Mehrfachauswahl (A3d-30), beide nach `platzSchluessel`. */
  let plaetze: Map<string, StationsPlatz>;
  let mehrere: ReadonlySet<string> = new Set();
  const platzSchluessel = (ort: StationsOrt, r: Rechteck) => [typeof ort === "number" ? "stellplatz" : "flaeche", ...[r.x, r.y, r.b, r.t].map((v) => Math.round(v * 1000))].join();
  let analyse: HofAnalyse;
  let wege: HofWege;
  /** Busse, wie sie nach dem Kauf stünden. */
  let belegt: Belegung[];
  let unterschied: ReturnType<typeof planUnterschied>;
  /** Gekaufte Ladestationen auf Flächen (Ids), und wo der Ausbau einer gekauften geplant ist. */
  let gekaufteStationen: Set<number>;
  let ausgebaut: ReturnType<typeof ausgebauteStationen>;
  const rechne = () => {
    hof = plan.hof;
    analyse = analysiereHof(hof, k.ctx);
    wege = berechneWege(hof, analyse, cfg);
    belegt = geplanteBelegung(plan, planKontext);
    unterschied = planUnterschied(plan, gebaut);
    gekaufteStationen = new Set(gebaut.bauteile.flatMap((b) => b.stationen ?? []).map((s) => s.id));
    ausgebaut = ausgebauteStationen(plan, gebaut, analyse);
    plaetze = new Map(stationsPlaetze(hof, analyse).map((p) => [platzSchluessel(p.ort, p.r), p]));
  };
  rechne();

  // Linke Spalte: Werkzeuge
  const meldung = h("p", { class: "meldung", role: "status", "aria-live": "polite", "data-testid": "editor-meldung" });
  // Rückfrage vor einem Bau, durch den erreichbare Plätze verloren gehen (A3d-17)
  const bauJa = h("button", { type: "button", class: "primaer", "data-testid": "editor-bauen-ja", hidden: true, text: t("editor.bauenJa") });
  bauJa.addEventListener("click", () => bestaetigeBau());
  // Eine gehaltene Enter-Taste aus den Feldern darf nicht gleich mit bestätigen
  bauJa.addEventListener("keydown", (e) => e.repeat && e.preventDefault());
  const werkzeuge = h("fieldset", { class: "werkzeuge" }, h("legend", { text: t("editor.werkzeug") }));
  const radio = (wert: string, text: string, farbe?: string, titel?: string) => {
    const id = `wz-${wert}`;
    const r = h("input", { type: "radio", name: "werkzeug", id, value: wert, "data-testid": `werkzeug-${wert}` });
    if (wert === "auswahl") r.checked = true;
    r.addEventListener("change", () => waehleWerkzeug(wert as BauteilTyp | "auswahl"));
    return h("label", { class: "option", for: id, title: titel }, r, farbe ? h("span", { class: "farbfeld", style: `background:${farbe}`, "aria-hidden": "true" }) : null, text);
  };
  werkzeuge.append(radio("auswahl", t("editor.auswaehlen")));
  for (const typ of BAUBAR) {
    const m = mindestmass(typ, k.ctx);
    werkzeuge.append(radio(typ, `${symbol(typ)}: ${bauteilName(typ)}`, cfg.bauteile[typ].farbe, t(typ === "stellplatz" ? "editor.werkzeugHilfeStellplatz" : "editor.werkzeugHilfe", { kosten: euro(cfg.bauteile[typ].kostenEurM2), kurz: zahl(m.kurz), lang: zahl(m.lang) })));
  }
  const rasterWahl = h("select", { id: "e-raster", "data-testid": "editor-raster" }, ...cfg.raster.map((r) => h("option", { value: r, text: t("einheit.m", { n: r }), selected: r === raster })));
  rasterWahl.addEventListener("change", () => ((raster = Number(rasterWahl.value)), zeichne()));
  const feld = (id: string, label: string) => {
    const i = h("input", { id, type: "number", step: 1, "data-testid": id });
    return [h("label", { for: id, text: label }), i] as const;
  };
  const [lx, ex] = feld("e-x", t("editor.x"));
  const [ly, ey] = feld("e-y", t("editor.y"));
  const [lb, eb] = feld("e-b", t("editor.breite"));
  const [lt, et] = feld("e-t", t("editor.tiefe"));
  // Platzgröße für Stellplatz und Stellplatzfläche (A3d-7, A3d-21), mit oder ohne Weg (A3d-28) und Aufstellung nur für die Fläche (A3d-9)
  const platzWahl = h("select", { id: "e-platzgroesse", "data-testid": "flaeche-platzgroesse", "aria-describedby": "e-baukosten" });
  const aufstellungWahl = h("select", { id: "e-aufstellung", "data-testid": "flaeche-aufstellung" },
    ...(["senkrecht", "laengs"] as Aufstellung[]).map((a) => h("option", { value: a, text: t(`aufstellung.${a}`) })));
  const la = h("label", { for: "e-aufstellung", text: t("editor.flaeche.aufstellung") });
  const wegWahl = h("select", { id: "e-weg", "data-testid": "flaeche-weg", "aria-describedby": "e-baukosten" },
    h("option", { value: "mit", text: t("editor.flaeche.wegMit"), selected: true }), h("option", { value: "ohne", text: t("editor.flaeche.wegOhne") }));
  const lw = h("label", { for: "e-weg", text: t("editor.flaeche.weg") });
  const ohneWegGewaehlt = () => wegWahl.value === "ohne";
  // Ohne Weg kann die eingerastete Tiefe größer sein als die Länge der Reihen: Der Text nennt die Reihen statt der Busse
  wegWahl.addEventListener("change", () => {
    for (const o of aufstellungWahl.options) o.text = t(`aufstellung.${ohneWegGewaehlt() ? "ohneWeg." : ""}${o.value as Aufstellung}`);
  });
  const flaechenEinstellung = h("div", { class: "zweispaltig", "data-testid": "flaeche-einstellung", hidden: true },
    h("label", { for: "e-platzgroesse", text: t("editor.flaeche.platzgroesse") }), platzWahl, lw, wegWahl, la, aufstellungWahl);
  for (const x of [platzWahl, wegWahl, aufstellungWahl]) x.addEventListener("change", () => (verwerfeBauFrage(), zeigeStelle()));
  const bauKnopf = h("button", { type: "submit", class: "primaer", "data-testid": "editor-bauen", text: t("editor.bauen") });
  const bauKosten = h("p", { id: "e-baukosten", class: "hilfe", "data-testid": "editor-baukosten" });
  const eingabe = h("form", { class: "eingabe", "data-testid": "editor-eingabe" }, h("h3", { text: t("editor.eingabe") }), h("div", { class: "zweispaltig" }, lx, ex, ly, ey, lb, eb, lt, et), flaechenEinstellung, bauKosten, bauKnopf);
  eingabe.addEventListener("submit", (e) => {
    e.preventDefault();
    if (werkzeug === "auswahl") return melde(t("editor.erstWerkzeug"));
    if (werkzeug === "stellplatz") return versucheBau(platzAusFeldern().platz);
    versucheBau({ x: Number(ex.value), y: Number(ey.value), b: Number(eb.value), t: Number(et.value) });
  });
  for (const i of [ex, ey, eb, et])
    i.addEventListener("input", () => {
      verwerfeBauFrage();
      if (werkzeug !== "auswahl") ausFeldern = true;
      zeigeStelle();
    });

  const seiteWahl = h("select", { id: "e-seite", "data-testid": "zukauf-seite" }, ...(["n", "o", "s", "w"] as Seite[]).map((s) => h("option", { value: s, text: t(`seite.${s}` as TextKey) })));
  const zukaufM = h("input", { id: "e-zukauf", type: "number", min: 1, step: 1, value: cfg.zukaufStandardM, "data-testid": "zukauf-meter" });
  const zukaufInfo = h("p", { class: "hilfe", "data-testid": "zukauf-info" });
  const zukaufKnopf = h("button", { type: "button", "data-testid": "zukauf-kaufen", text: t("editor.zukaufen") });
  const zukaufInfoSetzen = () => {
    const s = seiteWahl.value as Seite, m = Number(zukaufM.value);
    zukaufInfo.textContent = t("editor.zukaufInfo", { kosten: Number.isInteger(m) && m > 0 ? euro(zukaufKostenEur(hof, s, m)) : "", max: zukaufHoechstM(hof, s, config.grundstueck) });
    // Ein Tor an dieser Seite läge nach dem Zukauf nicht mehr am Rand
    const f = hof.grundstueck.flaeche;
    const anSeite = (b: Bauteil) => (s === "n" ? b.y === f.y : s === "s" ? b.y + b.t === f.y + f.t : s === "w" ? b.x === f.x : b.x + b.b === f.x + f.b);
    if (hof.bauteile.some((b) => b.typ === "tor" && anSeite(b))) zukaufInfo.textContent += " " + t("editor.zukaufTorWarnung");
  };
  seiteWahl.addEventListener("change", zukaufInfoSetzen);
  zukaufM.addEventListener("input", zukaufInfoSetzen);
  zukaufKnopf.addEventListener("click", () => {
    const e = planKaufeZu(plan, planKontext, seiteWahl.value as Seite, Number(zukaufM.value));
    if (e.ok) aenderung(t("editor.zukaufOk", { kosten: euro(e.kostenEur) }), e);
    else melde(t(`editor.zukaufFehler.${e.fehler}` as TextKey, { max: zahl(config.grundstueck.hoechstflaecheM2), ha: zahl(config.grundstueck.hoechstflaecheM2 / 10000), verhaeltnis: config.grundstueck.maxSeitenverhaeltnis }));
  });
  const zukauf = h("div", { class: "zukauf" }, h("h3", { text: t("editor.zukauf") }), h("div", { class: "zweispaltig" }, h("label", { for: "e-seite", text: t("editor.seite") }), seiteWahl, h("label", { for: "e-zukauf", text: t("editor.meter") }), zukaufM), zukaufInfo, zukaufKnopf);

  const zurueck = h("button", { type: "button", "data-testid": "editor-schliessen", text: t("editor.zurKarte") });
  zurueck.addEventListener("click", () => schliesseEditor());
  const links = h("aside", { class: "editor-links" },
    h("div", { class: "editor-kopf" }, h("h2", { text: t("editor.titel") }), zurueck),
    werkzeuge,
    h("div", { class: "zweispaltig" }, h("label", { for: "e-raster", text: t("editor.raster") }), rasterWahl),
    eingabe, meldung, bauJa, zukauf,
  );

  // Mitte: Draufsicht
  const svg = NS("svg", { "data-testid": "editor-flaeche", role: "img", "aria-label": t("editor.flaeche") }) as SVGSVGElement;
  // Zoom und Verschieben (A3d-22): Knöpfe über der Draufsicht; sie nimmt den Fokus, damit die Tasten nur dort wirken
  const zoomKnopf = (id: string, text: string, name: string | undefined, tun: () => void) => {
    const b = h("button", { type: "button", "data-testid": `zoom-${id}`, "aria-label": name, title: name, text });
    b.addEventListener("click", tun);
    return b;
  };
  const zoomLeiste = h("div", { class: "editor-zoom", role: "group", "aria-label": t("editor.zoom.gruppe") },
    zoomKnopf("plus", t("editor.zoom.plus"), t("editor.zoom.plusName"), () => zoomeMitte(cfg.zeichnung.zoom.knopfStufe)),
    zoomKnopf("minus", t("editor.zoom.minus"), t("editor.zoom.minusName"), () => zoomeMitte(1 / cfg.zeichnung.zoom.knopfStufe)),
    zoomKnopf("ganz", t("editor.zoom.ganz"), undefined, () => setzeAusschnitt(null)),
    h("p", { id: "e-zoomhinweis", class: "hilfe", text: t("editor.zoom.hinweis") }));
  const ansicht = h("div", { class: "editor-ansicht", tabindex: 0, role: "application", "aria-label": t("editor.flaeche"), "aria-describedby": "e-zoomhinweis", "data-testid": "editor-ansicht" }, svg);
  const mitte = h("div", { class: "editor-mitte" }, zoomLeiste, ansicht);

  // Rechte Spalte: Prüfung und Auswahl
  const pruefung = h("div", { "data-testid": "editor-pruefung", "aria-live": "polite" });
  const summen = h("div", { "data-testid": "editor-summen" });
  const auswahl = h("div", { "data-testid": "editor-auswahl" });
  // Mehrfachauswahl (A3d-30): Die Elemente bleiben stehen, damit Eingabe und Fokus beim Neuzeichnen erhalten bleiben
  const mehrfachAnzahl = h("p", { class: "fett", role: "status", "aria-live": "polite", "data-testid": "mehrfach-anzahl" });
  const mehrfachFolge = h("ul", { id: "e-mehrfach-folge", "data-testid": "mehrfach-folge" });
  const mehrfachKw = h("input", { id: "e-mehrfach-kw", type: "number", min: cfg.ladeleistungKw.min, max: cfg.ladeleistungKw.max, step: 1, value: cfg.ladeleistungKw.standard, "data-testid": "mehrfach-leistung" });
  const mehrfachEin = h("button", { type: "button", class: "primaer", "data-testid": "mehrfach-einbauen", "aria-describedby": "e-mehrfach-folge" });
  mehrfachEin.addEventListener("click", () => baueMehrere());
  const mehrfachAuf = h("button", { type: "button", "data-testid": "mehrfach-aufheben", text: t("mehrfach.aufheben") });
  mehrfachAuf.addEventListener("click", () => waehleMehrere([]));
  const mehrfach = h("section", { class: "mehrfach", "aria-label": t("mehrfach.titel"), "data-testid": "mehrfach", hidden: true },
    h("h3", { text: t("mehrfach.titel") }), mehrfachAnzahl, mehrfachFolge, h("div", { class: "zweispaltig" }, h("label", { for: "e-mehrfach-kw", text: t("mehrfach.leistung") }), mehrfachKw), mehrfachEin, mehrfachAuf);
  const liste = h("div", { class: "rollen kurz", "data-testid": "editor-liste" });
  const abrissListe = h("div", { "data-testid": "plan-abriss" });
  const rechts = h("aside", { class: "editor-rechts" }, pruefung, mehrfach, auswahl, summen, h("h3", { text: t("editor.bauteile") }), abrissListe, liste);

  // Leiste unten: Kosten des Plans und Kauf. Die Elemente bleiben stehen, damit der Fokus beim Neuzeichnen nicht verloren geht
  const planWert = (id: string, name: string) => {
    const wert = h("dd", { "data-testid": `plan-${id}` });
    return [wert, h("div", {}, h("dt", { text: name }), wert)] as const;
  };
  const [planNeu, zeileNeu] = planWert("neu", t("plan.neu"));
  const [planZukauf, zeileZukauf] = planWert("zukauf", t("plan.zukauf"));
  const [planErstattung, zeileErstattung] = planWert("erstattung", t("plan.erstattung"));
  const [planSumme, zeileSumme] = planWert("summe", t("plan.summe"));
  const [planDanach, zeileDanach] = planWert("danach", t("plan.danach"));
  const planKnopf = (id: string, text: string, tun: () => void, attrs: Record<string, string | boolean> = {}) => {
    const b = h("button", { type: "button", "data-testid": `plan-${id}`, "aria-describedby": "e-plangrund", text, ...attrs });
    b.addEventListener("click", tun);
    return b;
  };
  const kaufKnopf = planKnopf("kaufen", t("plan.kaufen"), () => bestaetigeKauf(), { class: "primaer" });
  const zurueckKnopf = planKnopf("zurueck", t("plan.zurueck"), () => {
    if (!planZurueck(plan)) return;
    planErsetzt(t("plan.zurueckOk"));
    behalteFokus(zurueckKnopf);
  });
  const verwerfenKnopf = planKnopf("verwerfen", t("plan.verwerfen"), () => {
    frageVerwerfen(!!verwerfenJa.hidden);
    if (!verwerfenJa.hidden) verwerfenJa.focus();
  });
  const verwerfenJa = planKnopf("verwerfen-ja", t("plan.verwerfenJa"), () => {
    verwerfePlan(plan, gebaut);
    // Der Id-Zähler beginnt wieder beim gebauten Hof: Dieselbe Id kann später ein anderes Teil meinen
    ausgewaehlt = ausgewaehlterPlatz = null;
    planErsetzt(t("plan.verworfen"));
    ansicht.focus({ preventScroll: true });
  }, { hidden: true });
  const planGrund = h("p", { id: "e-plangrund", role: "status", "aria-live": "polite", "data-testid": "plan-grund" });
  const planLeiste = h("section", { class: "editor-plan", "aria-label": t("plan.titel"), "data-testid": "editor-plan" },
    h("dl", { class: "plan-werte" }, zeileNeu, zeileZukauf, zeileErstattung, zeileSumme, zeileDanach),
    h("div", { class: "plan-knoepfe" }, kaufKnopf, zurueckKnopf, verwerfenKnopf, verwerfenJa),
    planGrund);

  const el = h("section", { id: "editor", "data-testid": "editor", "aria-label": t("editor.titel") }, links, mitte, rechts, planLeiste);
  document.body.append(el);
  document.body.classList.add("im-editor");
  // Solange eine Taste gedrückt ist, wartet das Neuzeichnen der rechten Spalte (siehe zeichneInfoDanach)
  el.addEventListener("pointerdown", (e) => (gedrueckt = e.button === 0), true);
  const losgelassen = ["pointerup", "pointercancel", "contextmenu"] as const;
  for (const typ of losgelassen) document.addEventListener(typ, losgelassenDanach, true);
  offen = {
    el,
    schliessen() {
      groesse.disconnect();
      for (const typ of losgelassen) document.removeEventListener(typ, losgelassenDanach, true);
      infoOffen = false;
      el.remove();
      document.body.classList.remove("im-editor");
      offen = null;
      k.geschlossen();
    },
    aktualisiere() {
      if (fuhrparkStand() !== gezeichneterFuhrpark) {
        verwerfeBauFrage();
        zeichneFuhrpark();
      }
      zeichnePlan();
    },
  };

  /** Fragt vor dem Verwerfen nach oder nimmt die Frage zurück. */
  function frageVerwerfen(offenlassen: boolean) {
    verwerfenJa.hidden = !offenlassen;
    verwerfenKnopf.textContent = t(offenlassen ? "plan.verwerfenNein" : "plan.verwerfen");
  }
  /** Ein Knopf, der gerade gesperrt wurde, verliert den Fokus: Er geht dann an die Draufsicht statt ins Leere. */
  function behalteFokus(knopf: HTMLButtonElement) {
    if (knopf.disabled) ansicht.focus({ preventScroll: true });
  }

  /** Nach Kauf, Rückgängig und Verwerfen: neu rechnen und zeichnen. Die Auswahl bleibt nur, wenn es sie noch gibt. */
  function planErsetzt(text: string) {
    rechne();
    if (!hof.bauteile.some((b) => b.id === ausgewaehlt)) ausgewaehlt = null;
    if (ausgewaehlterPlatz && !wege.flaechenPlaetze.has(ausgewaehlterPlatz)) ausgewaehlterPlatz = null;
    frageVerwerfen(false);
    melde([text, ...pruefeMehrere()].join(" "), true);
    zeichne();
    zeichnePlan();
    k.planGeaendert?.();
  }

  function bestaetigeKauf() {
    const e = kaufePlan(plan, k.spiel, k.spiel.fuhrpark.busse, planKontext);
    if (!e.ok) return zeichnePlan();
    const s = e.kosten.summeEur;
    planErsetzt(s === 0 ? t("plan.gekauftOhne") : t(s > 0 ? "plan.gekauft" : "plan.gekauftGutschrift", { betrag: euro(Math.abs(s)) }));
    k.kontoGeaendert();
    behalteFokus(kaufKnopf);
  }

  /** Was gegen den Kauf spricht, als Text; ohne Grund, dass erst der Kauf abbucht. */
  function grundText({ fehler, busse, fehltEur }: KaufPruefung): string {
    if (fehler === "hofGeaendert") return t("plan.grund.hofGeaendert");
    if (fehler === "leer") return t(plan.schritte.length ? "plan.grund.unveraendert" : "plan.grund.leer");
    const gruende: string[] = [];
    if (busse.length) {
      const nummern = new Map((k.busse?.() ?? []).map((b) => [b.busId, b.flottennummer]));
      const namen = busse.slice(0, cfg.planBusseGenannt).map((id) => t("plan.bus", { nr: nummern.get(id) ?? id }));
      const weitere = busse.length - namen.length;
      const liste = namen.join(", ") + (weitere ? " " + t("plan.weitere", { n: weitere }) : "");
      gruende.push(t(busse.length === 1 ? "plan.grund.busEins" : "plan.grund.busse", { busse: liste }), t(analyse.torSeite.size ? "plan.grund.busHilfe" : "plan.grund.torHilfe"));
    }
    if (fehltEur > 0) gruende.push(t("plan.grund.geldFehlt", { betrag: euro(fehltEur) }));
    return gruende.length ? t("zeichen.warnung", { text: t("plan.gesperrt", { grund: gruende.join(" ") }) }) : t("plan.bereit");
  }

  /** Leiste des Plans: Kosten, Kontostand danach, Knöpfe und der Grund, warum sie gesperrt sind. */
  function zeichnePlan() {
    const p = pruefePlanKauf(plan, k.spiel, planKontext), { kosten } = p;
    planNeu.textContent = euro(kosten.neuEur);
    planZukauf.textContent = euro(kosten.zukaufEur);
    planErstattung.textContent = euro(kosten.erstattungEur ? -kosten.erstattungEur : 0);
    planSumme.textContent = euro(kosten.summeEur);
    const danach = k.spiel.kontostandEur - kosten.summeEur;
    planDanach.textContent = euro(danach);
    planDanach.className = danach < 0 ? "schlecht" : "";
    kaufKnopf.disabled = p.fehler !== null;
    zurueckKnopf.disabled = !plan.schritte.length;
    verwerfenKnopf.disabled = !planOffen(plan, gebaut);
    const texte = [grundText(p), ...(p.fehler !== "leer" && !plan.schritte.length ? [t("plan.grund.verlaufEnde")] : [])].join(" ");
    if (planGrund.textContent !== texte) planGrund.textContent = texte;
    planGrund.className = p.fehler && p.fehler !== "leer" ? "schlecht" : "";
  }

  /** Platzgrößen zur Auswahl: längster Bus im Fuhrpark (Vorgabe, wenn es Busse gibt), Standard (Vorgabe bei leerem Fuhrpark), größter Bus je Bauart (A3d-7). */
  function platzGroessen(): { wert: string; text: string; wahl: Omit<FlaechenWahl, "aufstellung"> }[] {
    const out: { wert: string; text: string; wahl: Omit<FlaechenWahl, "aufstellung"> }[] = [];
    const mass = (m: { laengeM: number; breiteM: number }) => {
      const p = platzbedarf(m, cfg);
      return { platzKurzM: p.kurz, platzLangM: p.lang };
    };
    const laengster = laengsterBus(k.busse?.() ?? []);
    if (laengster) {
      out.push({ wert: "fuhrpark", text: t("editor.flaeche.fuhrpark", { l: zahl(laengster.laengeM), b: zahl(laengster.breiteM) }), wahl: mass(laengster) });
    }
    const sb = cfg.stellflaeche.standardBus;
    out.push({ wert: "standard", text: t("editor.flaeche.standard", { l: zahl(sb.laengeM), b: zahl(sb.breiteM) }), wahl: mass(sb) });
    for (const [bauart, m] of Object.entries(groessterJeBauart(k.ctx.busse))) out.push({ wert: `bauart:${bauart}`, text: t("editor.flaeche.bauart", { bauart, l: zahl(m.laengeM), b: zahl(m.breiteM) }), wahl: mass(m) });
    return out;
  }
  /** Auswahlliste der Platzgröße; die gewählte bleibt, wenn es sie noch gibt. */
  function fuellePlatzWahl() {
    const alt = platzWahl.value;
    platzWahl.replaceChildren(...platzGroessen().map((g) => h("option", { value: g.wert, text: g.text, selected: g.wert === alt })));
  }
  function flaechenWahl(): FlaechenWahl {
    const g = platzGroessen().find((x) => x.wert === platzWahl.value) ?? platzGroessen()[0];
    return g ? { ...g.wahl, aufstellung: aufstellungWahl.value as Aufstellung } : standardFlaeche(cfg);
  }
  /** Zuletzt gezogene Fläche ohne Weg. Stehen ihre Maße noch in den Feldern, gilt dort auch ihre Richtung der Reihen. */
  let zuletztGezogen: (GezogeneFlaeche & { aufstellung: Aufstellung }) | null = null;
  /** Einstellungen für eine neue Fläche mit diesen Maßen, ohne Weg mit der Richtung ihrer Reihen (A3d-28). */
  function neueFlaeche(r: Rechteck): FlaechenWahl {
    const w = flaechenWahl(), z = zuletztGezogen;
    if (!ohneWegGewaehlt()) return w;
    return { ...w, ohneWeg: z && z.r.b === r.b && z.r.t === r.t && z.aufstellung === w.aufstellung ? z.reihen : reihenRichtung(r, w.aufstellung) };
  }

  function waehleWerkzeug(w: BauteilTyp | "auswahl") {
    verwerfeBauFrage();
    werkzeug = w;
    entferneVorschau();
    const einzeln = w === "stellplatz", flaeche = w === "stellflaeche";
    flaechenEinstellung.hidden = !einzeln && !flaeche;
    for (const x of [lw, wegWahl, la, aufstellungWahl]) x.hidden = !flaeche;
    // Ein einzelner Stellplatz hat eine feste Größe (A3d-21): keine Eingabe von Breite und Tiefe
    for (const x of [lb, eb, lt, et]) x.hidden = einzeln;
    if (einzeln || flaeche) fuellePlatzWahl();
    if (w !== "auswahl") {
      const m = mindestmass(w, k.ctx);
      const r = (x: number) => Math.ceil(x / raster - 1e-9) * raster;
      eb.value = String(r(m.kurz));
      et.value = String(r(m.lang));
      if (ex.value === "") ex.value = String(hof.grundstueck.flaeche.x);
      if (ey.value === "") ey.value = String(hof.grundstueck.flaeche.y);
    }
    waehleMehrere([]);
    // Eine angeklickte Zelle bleibt beim Wechsel des Werkzeugs die Stelle
    zeigeStelle();
  }

  /** Feste Maße des einzelnen Stellplatzes nach der gewählten Platzgröße. */
  const einzelMass = () => {
    const w = flaechenWahl();
    return platzMass({ kurz: w.platzKurzM, lang: w.platzLangM });
  };
  const platzAusFeldern = () => platzAbEcke(hof, [Number(ex.value), Number(ey.value)], einzelMass(), k.ctx);

  function zeigeBaukosten() {
    if (werkzeug === "stellplatz") {
      entferneVorschau();
      const m = einzelMass();
      bauKosten.textContent = `${kostenText("stellplatz", { x: 0, y: 0, b: m.kurz, t: m.lang })} ${t("editor.stellplatz.mass", { kurz: m.kurz, lang: m.lang })}`;
      return;
    }
    const r = { x: 0, y: 0, b: Number(eb.value) || 0, t: Number(et.value) || 0 };
    bauKosten.textContent = werkzeug === "auswahl" ? t("editor.auswahlHilfe") : kostenText(werkzeug, r);
    // Stellplatzfläche: Zahl der Plätze sofort (Konzept)
    if (werkzeug === "stellflaeche") bauKosten.textContent += " " + flaechenText(r);
  }
  const kostenText = (typ: BauteilTyp, r: Rechteck) => t("editor.baukosten", { kosten: euro(baukostenEur(typ, r, cfg)) });
  /** Muster einer neuen Stellplatzfläche mit den gewählten Einstellungen. */
  function musterFuer(r: Rechteck, w = neueFlaeche(r)): FlaechenMuster {
    return w.ohneWeg ? musterOhneWeg(r, w.platzKurzM, w.platzLangM, w.ohneWeg) : stellflaechenMuster(r, w.platzKurzM, w.platzLangM, w.aufstellung, cfg.stellflaeche.gassenbreiteM);
  }
  /** Plätze einer neuen Fläche mit diesen Maßen, oder dass ihre Tiefe ohne Weg nicht passt. */
  function flaechenText(r: Rechteck): string {
    const w = neueFlaeche(r);
    return tiefePasst({ ...r, ...w }) ? plaetzeText(musterFuer(r, w), w.ohneWeg) : t("zeichen.warnung", { text: baufehlerText("tiefe", "stellflaeche", r, w) });
  }
  function plaetzeText(m: FlaechenMuster, ohneWeg?: Reihen): string {
    // Ungenutzte Restfläche sofort sichtbar (Vorbereitung 3d, Punkt 11; Regression Prüfung 3d, B5)
    const rest = ungenutztM2(m.ungenutzt);
    const plaetze = ohneWeg ? t("editor.flaeche.vorschauOhneWeg", { n: m.plaetze.length, reihen: t(`reihen.${ohneWeg}`) }) : t("editor.flaeche.vorschau", { n: m.plaetze.length, gassen: m.gassen.length });
    return plaetze + (rest > 0 ? " " + t("editor.flaeche.ungenutzt", { m: zahl(rest) }) : "");
  }
  /** Eine Fläche ohne Weg passt mit der neuen Wahl nicht mehr in ihre Tiefe (A3d-28). */
  const tiefeText = ([eine, zwei]: readonly [number, number], b: Bauteil) => t("editor.flaeche.aendernTiefe", { name: bezeichnung(b), eine: zahl(eine), zwei: zahl(zwei) });
  function baufehlerText(fehler: BauFehler, typ: BauteilTyp, r?: Rechteck, w?: FlaechenWahl): string {
    if (fehler === "tiefe" && r && w?.ohneWeg) {
      const [eine, zwei] = tiefenOhneWeg(w.platzLangM);
      return t(w.ohneWeg === "y" ? "editor.baufehler.tiefeInBreite" : "editor.baufehler.tiefe", { tiefe: zahl(reihenTiefe(r, w.ohneWeg)), eine: zahl(eine), zwei: zahl(zwei) });
    }
    const m = mindestmass(typ, k.ctx);
    return t(`editor.baufehler.${fehler}` as TextKey, { kurz: zahl(m.kurz), lang: zahl(m.lang), gasse: zahl(cfg.stellflaeche.gassenbreiteM) });
  }
  /** Beim Ziehen ohne Weg passt nicht einmal eine Reihe aufs Grundstück (A3d-28). */
  const keineReiheText = (freiM: number) => t("editor.baufehler.keineReihe", { frei: zahl(freiM), eine: zahl(tiefenOhneWeg(flaechenWahl().platzLangM)[0]) });

  /** Meldung unter dem Bauen: Fehler rot mit Warnzeichen, Erfolg neutral. */
  function melde(text: string, ok = false) {
    verwerfeBauFrage();
    meldung.className = ok ? "erfolg" : "meldung";
    meldung.textContent = ok ? text : t("zeichen.warnung", { text });
  }

  /** Gibt es Ladestationen auf Flächen, nennen die Hinweise zum Schutz sie mit (A3d-25). */
  const stationAufFlaeche = () => hof.bauteile.some((b) => b.stationen?.length);
  /** Warum ein Teil nicht verschmolzen ist. */
  const trennGrund = (grund: TrennGrund) => t(grund === "belegt" && stationAufFlaeche() ? "editor.nichtVerschmolzen.belegtStation" : `editor.nichtVerschmolzen.${grund}`, { gasse: zahl(cfg.stellflaeche.gassenbreiteM) });

  /** Hinweise zu den Merkmalen, die belegte Plätze schützen (A3d-17). */
  const schutzTexte = (s: Partial<Schutz>): string[] => [
    ...(s.getrennt?.length ? [trennGrund("belegt")] : []),
    ...(s.fest ? [t(stationAufFlaeche() ? "editor.reihenFestStation" : "editor.reihenFest")] : []),
  ];

  /** Ladestationen in Hallen ohne Platz (A3d-25). Beim Abriss nennt schon der Text davor die ganze Erstattung (`enthalten`). */
  const hallenTexte = ({ hallenStationen: s }: SchrittFolgen, enthalten: boolean): string[] => {
    if (!s) return [];
    const erstattung = !s.erstattungEur ? t("station.halleOhneErstattung") : t(enthalten ? "station.halleErstattungDavon" : "station.halleErstattung", { erstattung: euro(s.erstattungEur) });
    return [t(s.entfernt === 1 ? "station.halleEntfaelltEine" : "station.halleEntfallen", { n: s.entfernt, erstattung })];
  };

  /** Zerfallene Fläche: Busse, die jetzt zu einem anderen Teil gehören (A3d-17). */
  const zuordnungTexte = ({ zugeordnet: n }: SchrittFolgen): string[] => (n ? [t(n === 1 ? "editor.zugeordnetEins" : "editor.zugeordnet", { n })] : []);

  /** Sichtbare Folgen gelöster Merkmale (A3d-17). */
  const geloestTexte = (g: Geloest): string[] => [
    ...g.verschmolzen.map((id) => {
      const b = hof.bauteile.find((x) => x.id === id)!;
      return t(b.typ === "stellflaeche" ? "editor.geloest.flaeche" : "editor.geloest.teil", { name: bezeichnung(b) });
    }),
    ...g.gedreht.map((id) => t("editor.geloest.reihen", { name: bezeichnung(hof.bauteile.find((x) => x.id === id)!), n: analyse.flaechen.get(id)!.erreichbar })),
  ];

  /** Was gebaut wird: Teil, Lage und bei der Stellplatzfläche ihre Einstellungen. */
  type Bauwunsch = { typ: BauteilTyp; r: Rechteck; flaeche?: FlaechenWahl };
  /**
   * Offene Rückfrage "Ja, trotzdem bauen". Sie gilt nur für genau diesen Bau und verfällt, sobald sich Lage, Werkzeug,
   * Auswahl, Plan oder Fuhrpark ändern oder eine andere Meldung kommt. So lange zeigt die Draufsicht, was gebaut würde.
   */
  let bauFrage: { wunsch: Bauwunsch; auswahl: string; ausFeldern: boolean; fokus: HTMLElement } | null = null;
  const auswahlStand = () => [ausgewaehlt, ausgewaehlterPlatz, ...mehrere].join("/");
  function frageBau(wunsch: Bauwunsch, text: string) {
    melde(text);
    // Immer nur eine offene Rückfrage
    const andere = rueckfrageKnopf();
    if (andere) andere.hidden = true;
    const fokus = document.activeElement;
    bauFrage = { wunsch, auswahl: auswahlStand(), ausFeldern, fokus: fokus instanceof HTMLElement && eingabe.contains(fokus) ? fokus : ansicht };
    ausFeldern = true;
    zeigeStelle();
    bauJa.hidden = false;
    bauJa.focus();
  }
  function verwerfeBauFrage() {
    if (!bauFrage) return;
    ausFeldern = bauFrage.ausFeldern;
    bauFrage = null;
    if (document.activeElement === bauJa) ansicht.focus({ preventScroll: true });
    bauJa.hidden = true;
    meldung.className = "meldung";
    meldung.textContent = "";
    entferneVorschau();
    if (ausFeldern) zeigeStelle();
  }
  function bestaetigeBau() {
    if (!bauFrage) return;
    const { wunsch, fokus } = bauFrage;
    baue(wunsch, false);
    fokus.focus({ preventScroll: true });
  }

  function versucheBau(r: Rechteck) {
    if (werkzeug === "auswahl") return;
    baue({ typ: werkzeug, r, ...(werkzeug === "stellflaeche" ? { flaeche: neueFlaeche(r) } : {}) }, true);
  }
  function baue(wunsch: Bauwunsch, nachfragen: boolean) {
    verwerfeBauFrage();
    // Belegte Plätze bleiben: Verschöbe der Bau welche, bleiben Teile eigenständig (A3d-17); unter dem Mindestmaß nur, wenn er verschmilzt (A3d-19)
    const e = planBaue(plan, planKontext, wunsch.typ, wunsch.r, wunsch.flaeche, nachfragen ? analyse : undefined);
    if (!e.ok) return e.fehler === "platzverlust" ? frageBau(wunsch, t("editor.platzverlust", { vorher: e.vorher, nachher: e.nachher })) : melde(baufehlerText(e.fehler, wunsch.typ, wunsch.r, wunsch.flaeche));
    ausgewaehlt = e.bauteil.id;
    ausgewaehlterPlatz = null;
    ausFeldern = false;
    aenderung(t("editor.gebaut", { name: bezeichnung(e.bauteil), kosten: euro(e.kostenEur) }), e);
  }

  /**
   * Nach jedem Schritt im Plan: neu rechnen und melden. Die Meldung der Aktion steht zuerst, dahinter Schutz und gelöste
   * Merkmale. `ausFeld`: das Zahlenfeld der rechten Spalte, das den Schritt ausgelöst hat.
   */
  function aenderung(text?: string, folgen?: SchrittFolgen, erstattungGenannt = false, ausFeld?: HTMLInputElement) {
    verwerfeBauFrage();
    rechne();
    const texte = [...(text ? [text] : []), ...(folgen ? [...hallenTexte(folgen, erstattungGenannt), ...schutzTexte(folgen), ...zuordnungTexte(folgen), ...geloestTexte(folgen.geloest)] : []), ...pruefeMehrere()];
    if (texte.length) melde(texte.join(" "), true);
    frageVerwerfen(false);
    if (ausFeld) zeichneNachFeld(ausFeld);
    else zeichne();
    zeichnePlan();
    k.planGeaendert?.();
  }

  const meldungText = (m: HofMeldung) => {
    const b = hof.bauteile.find((x) => x.id === m.bauteil), fl = analyse.flaechen.get(m.bauteil ?? -1);
    // Eigener Grund, wenn dort nur Stellplätze liegen (A3d-29)
    const daneben = m.code === "nichtVerbunden" || m.code === "flaecheNichtErreichbar" ? hof.bauteile.find((x) => x.id === analyse.nurAnPlaetzen.get(m.bauteil ?? -1)) : undefined;
    if (b && daneben) return t(b.typ === "fahrweg" ? "editor.meldung.fahrwegNurAnPlaetzen" : "editor.meldung.flaecheNurAnPlaetzen", { bauteil: bezeichnung(b), daneben: bezeichnung(daneben) });
    return t(`editor.meldung.${m.code}` as TextKey, { bauteil: b ? bezeichnung(b) : "", n: fl?.erreichbar ?? 0, gesamt: fl?.muster.plaetze.length ?? 0, m: zahl(config.betriebshof.wendeflaecheMinM), breite: zahl(cfg.zufahrtMinM) });
  };

  /** Ist die linke Maustaste (oder der Finger) im Editor gedrückt? */
  let gedrueckt = false;
  /** Wird in der Auswahl gerade eine Zahl getippt, die noch nicht übernommen ist? */
  let tippt = false;
  /** Steht die rechte Spalte noch auf dem alten Stand? */
  let infoOffen = false;
  /**
   * Ein Zahlenfeld meldet seine Änderung oft erst, während schon der nächste Klick oder Tab läuft. Dessen Ziel in der
   * rechten Spalte darf dann nicht ersetzt werden: Gerechnet ist sofort, gezeichnet wird sie erst nach dem Klick. Ein
   * Feld mit einer halb getippten Zahl bleibt ebenfalls stehen, bis sie übernommen oder das Feld verlassen ist.
   */
  function zeichneInfoDanach() {
    infoOffen = true;
    if (!gedrueckt && !tippt) setTimeout(() => infoOffen && !gedrueckt && !tippt && zeichneInfoMitEingaben());
  }
  function losgelassenDanach() {
    gedrueckt = false;
    if (infoOffen) zeichneInfoDanach();
  }
  const zeichneNachFeld = (feld: HTMLInputElement) => (erledigt.set(feld.id, feld.value), zeichneHof(), zeichneInfoDanach());
  auswahl.addEventListener("input", (e) => (tippt ||= e.target instanceof HTMLInputElement));
  auswahl.addEventListener("change", () => fertigGetippt());
  // Wechselt nur das Fenster, behält das Feld seinen Platz und wird danach weiter ausgefüllt
  auswahl.addEventListener("focusout", (e) => e.target !== document.activeElement && fertigGetippt());
  function fertigGetippt() {
    if (!tippt) return;
    tippt = false;
    if (infoOffen) zeichneInfoDanach();
  }

  /** Zeichnet die rechte Spalte neu. Ein Element mit dem Fokus gibt ihn an sein neues Gegenstück weiter. */
  function zeichneInfo(danach?: () => void) {
    infoOffen = tippt = false;
    const fokus = document.activeElement, id = rechts.contains(fokus) ? fokus!.getAttribute("data-testid") : null;
    fuelleInfo();
    danach?.();
    if (id && !fokus!.isConnected) fokussiere(id);
  }
  function fokussiere(testid: string) {
    const ziel = rechts.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
    ziel?.focus({ preventScroll: true });
    if (ziel instanceof HTMLInputElement) ziel.select();
  }

  type Feld = HTMLInputElement | HTMLSelectElement;
  const auswahlFelder = () => [...auswahl.querySelectorAll<Feld>("input, select")];
  const rueckfrageKnopf = () => auswahl.querySelector<HTMLElement>("[data-testid=auswahl-flaeche-aendern-ja]");
  /** Gewählte Platzgröße und Aufstellung mit ihren Maßen: Dafür gilt eine offene Rückfrage. */
  const neueWahlText = () => auswahlFelder().map((x) => (x instanceof HTMLSelectElement && x.id !== "e-platz" ? x.selectedOptions[0]?.text : "")).join();
  /** Je Feld der Auswahl der Wert, der gezeichnet oder schon verarbeitet ist. Was davon abweicht, ist seitdem eingegeben. */
  let erledigt = new Map<string, string>();
  /** Bauteil und Platz, für die die Auswahl gezeichnet ist. */
  let gezeichnetFuer: { teil: number | null; platz: string | null } = { teil: null, platz: null };

  /**
   * Zeichnet die rechte Spalte neu, ohne dass der Spieler etwas an ihr geändert hätte: Was er seitdem eingegeben hat,
   * bleibt stehen, auch eine offene Rückfrage. Gehört es zu einem anderen Bauteil oder Platz, entfällt es.
   */
  function zeichneInfoMitEingaben() {
    const vorher = gezeichnetFuer, felder = auswahlFelder(), frage = rueckfrageKnopf();
    const neu = felder.filter((x) => x.value !== erledigt.get(x.id)), wahl = frage && !frage.hidden ? neueWahlText() : null;
    zeichneInfo(() => {
      if (gezeichnetFuer.teil !== vorher.teil) return;
      const jetzt = auswahlFelder();
      for (const alt of neu) {
        const x = jetzt.find((y) => y.id === alt.id);
        // Die Leistung gehört zum einzelnen Platz, alles andere zum Bauteil
        if (!x || (x.id === "e-kw" && gezeichnetFuer.platz !== vorher.platz)) continue;
        if (x instanceof HTMLInputElement || [...x.options].some((o) => o.value === alt.value)) x.value = alt.value;
      }
      const knopf = rueckfrageKnopf();
      if (knopf && wahl !== null && neueWahlText() === wahl) knopf.hidden = false;
    });
  }

  function fuelleInfo() {
    const a = analyse, neu = new Set(unterschied.neu.map((b) => b.id)), geaendert = new Set(unterschied.geaendert);
    // Prüfung und Kapazitäten gelten für den Plan, nicht für den gebauten Hof
    const imPlan = !planLeer(plan, gebaut);
    const kopf = (text: string) => h("h3", { text: imPlan ? t("plan.kopf", { text }) : text });
    pruefung.replaceChildren(
      ...[
      kopf(t("editor.pruefung")),
      h("p", { class: a.gueltig ? "ok" : "schlecht", "data-testid": "editor-gueltig", text: a.gueltig ? t("editor.gueltig") : t("editor.ungueltig") }),
      a.fehler.length ? h("ul", { "data-testid": "editor-fehler" }, ...a.fehler.map((f) => h("li", { text: meldungText(f) }))) : null,
      a.warnungen.length ? h("ul", { class: "warnung", "data-testid": "editor-warnungen" }, ...a.warnungen.map((f) => h("li", { text: t("zeichen.warnung", { text: meldungText(f) }) }))) : null,
      a.nichtVerschmolzenGrund.size
        ? h("ul", { class: "hilfe", "data-testid": "editor-hinweise" },
            ...[...a.nichtVerschmolzenGrund].map(([id, grund]) => {
              const b = hof.bauteile.find((x) => x.id === id)!;
              return h("li", { text: `${bezeichnung(b)}: ${trennGrund(grund)}` });
            }))
        : null,
      h("p", { "data-testid": "editor-betrieb", class: a.betriebsbereit ? "ok" : "schlecht", text: a.betriebsbereit ? t("editor.betriebsbereit") : t("editor.nichtBetriebsbereit", { fehlt: a.fehltFuerBetrieb.map(bauteilName).join(", ") || t("editor.keinWert") }) }),
      ].filter((x) => x !== null),
    );
    const s = a.summe, p = wege.pauschal;
    const f = hof.grundstueck.flaeche;
    const sek = (x: number | null) => (x === null ? t("editor.keinWert") : t("einheit.s", { n: zahl(x) }));
    summen.replaceChildren(
      kopf(t("editor.kapazitaeten")),
      h("dl", { class: "werte" },
        h("dt", { text: t("editor.sum.abstellplaetze") }), h("dd", { "data-testid": "sum-abstellplaetze", text: t("editor.sum.abstellplaetzeWert", { n: s.abstellplaetze, stell: s.stellplaetze, halle: s.hallenplaetze, flaeche: s.flaechenplaetze }) }),
        h("dt", { text: t("editor.sum.werkstatt") }), h("dd", { "data-testid": "sum-werkstatt", text: String(s.werkstattArbeitsplaetze) }),
        h("dt", { text: t("editor.sum.zapfsaeulen") }), h("dd", { text: String(s.zapfsaeulen) }),
        h("dt", { text: t("editor.sum.ladepunkte") }), h("dd", { "data-testid": "sum-ladepunkte", text: String(s.ladepunkte) }),
        h("dt", { text: t("editor.sum.waesche") }), h("dd", { text: String(s.waschBusseJeStunde) }),
        h("dt", { text: t("editor.sum.lager") }), h("dd", { text: String(s.lagereinheiten) }),
        h("dt", { text: t("editor.sum.sozial") }), h("dd", { text: t("editor.sum.sozialWert", { wc: s.toilettenBeschaeftigte, kueche: s.kuechenPlaetze, pause: s.pausenPlaetze }) }),
        h("dt", { text: t("editor.sum.pauschal") }), h("dd", { "data-testid": "sum-pauschal", text: t("editor.sum.pauschalWert", { stell: sek(p.zumAbstellplatzS), werkstatt: sek(p.zurWerkstattS), wasch: sek(p.zurWaschanlageS), tank: sek(p.zurTankstelleS), laden: sek(p.zumLadeplatzS) }) }),
        h("dt", { text: t("editor.grundstueck") }), h("dd", { "data-testid": "editor-grundstueck", text: t("editor.grundstueckWert", { b: f.b, t: f.t, flaeche: zahl(f.b * f.t), preis: hof.grundstueck.preisEurM2 }) }),
      ),
    );
    const knopfFuer = (b: Bauteil) => {
      const ohne = t(analyse.verbunden.has(b.id) ? "editor.listeneintrag" : "editor.listeneintragFehler", { name: bezeichnung(b), b: b.b, t: b.t });
      const st = stationImPlan(b), n = b.stationen?.length ?? 0, v = analyse.verbundVon.get(b.id)!;
      if (b.typ === "halle") {
        // Stationen gehören zur ganzen Halle: Bei mehreren Teilen stehen sie in der Überschrift
        const eintrag = v.teile.length > 1 ? ohne : mitHallenStationen(ohne, hallenStand(v));
        return listenKnopf(b, neu.has(b.id) ? t("plan.geplant", { eintrag }) : gebautesTeil(b.id)?.eigenstaendig !== b.eigenstaendig ? t("plan.geaendert", { eintrag }) : eintrag);
      }
      const eintrag = n ? t(n === 1 ? "station.eintragEine" : "station.eintragAnzahl", { eintrag: ohne, n }) : hatStation(b) ? t("station.eintrag", { eintrag: ohne, kw: b.ladeleistungKw! }) : ohne;
      const text = neu.has(b.id) ? t("plan.geplant", { eintrag })
        : st && st.art !== "da" ? mitStation(ohne, st)
        : geaendert.has(b.id) ? t("plan.geaendert", { eintrag }) : eintrag;
      return listenKnopf(b, text);
    };
    const listenKnopf = (b: Bauteil, text: string) => {
      const knopf = h("button", { type: "button", class: "listeneintrag", "aria-pressed": String(b.id === ausgewaehlt), "data-testid": `bauteil-${b.id}`, text });
      knopf.addEventListener("click", () => ((ausgewaehlt = b.id), (ausgewaehlterPlatz = null), zeichne()));
      return knopf;
    };
    // Verbünde mit mehreren Teilen: Überschrift mit der Kapazität des Verbunds, darunter die Teile (je ein Knopf)
    liste.replaceChildren(
      ...analyse.verbuende.flatMap((v) => {
        const teile = v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!);
        if (teile.length < 2) return [knopfFuer(teile[0])];
        return [
          h("p", { class: "verbundkopf", "data-testid": `verbund-${v.id}`, text: mitHallenStationen(t("editor.verbund", { name: bauteilName(v.typ), n: teile.length, kapazitaet: kapazitaetText(analyse.verbundKapazitaet.get(v.id)!) }), hallenStand(v)) }),
          ...teile.map(knopfFuer),
        ];
      }),
    );
    const weg = unterschied.entfernt;
    abrissListe.replaceChildren(
      ...(neu.size || weg.length || svg.querySelector("[data-station=neu], [data-station=weg]") ? [h("p", { class: "hilfe", text: t("plan.legende") })] : []),
      ...(weg.length ? [h("ul", {}, ...weg.map((b) => h("li", { text: t("plan.abriss", { eintrag: t("editor.listeneintrag", { name: bezeichnung(b), b: b.b, t: b.t }) }) })))] : []),
    );
    zeichneAuswahl();
    zukaufInfoSetzen();
  }

  const gebautesTeil = (id: number) => gebaut.bauteile.find((b) => b.id === id) ?? null;

  /** Ladestation am einzelnen Stellplatz. */
  const stationImPlan = (b: Bauteil): StationsStand => {
    const vorher = gebautesTeil(b.id), gekauft = !!vorher && hatStation(vorher);
    return hatStation(b) ? { art: gekauft ? "da" : "neu", kw: b.ladeleistungKw! } : gekauft ? { art: "weg", kw: vorher.ladeleistungKw! } : null;
  };
  /** Ladestation am Platz einer Stellplatzfläche. */
  const stationAmPlatz = (fl: FlaechenInfo, pl: FlaechenPlatz): StationsStand => {
    const s = fl.stationen.get(pl.nr), alt = s ? null : ausgebaut.find((x) => x.platz === pl);
    return s ? { art: gekaufteStationen.has(s.id) ? "da" : "neu", kw: s.ladeleistungKw } : alt ? { art: "weg", kw: alt.station.ladeleistungKw } : null;
  };
  /** Ladestationen eines Hallen-Verbunds; null: keine, auch kein geplanter Ausbau. */
  const hallenStand = (v: Verbund): HallenStand => {
    if (v.typ !== "halle") return null;
    const s = analyse.hallenStationen.get(v.id), gekauft = new Set(gebaut.bauteile.flatMap((b) => b.hallenStationen ?? []));
    // Zerfällt eine Halle, steht der Ausbau nur beim Rest mit der kleinsten Id
    const ausgebaute = ausgebautInHalle(plan, gebaut, v.teile, k.ctx).filter((x) => Math.min(...x.halle.map((id) => analyse.verbundVon.get(id)?.id ?? Infinity)) === v.id);
    if (!s && !ausgebaute.length) return null;
    const teile = hof.bauteile.filter((b) => v.teile.includes(b.id));
    return {
      anzahl: s?.anzahl ?? 0, ladeleistungKw: s?.ladeleistungKw ?? ausgebaute[0].kw, weg: ausgebaute.length,
      neu: teile.flatMap((b) => b.hallenStationen ?? []).filter((id) => !gekauft.has(id)).length,
      andereLeistung: !!s && gebaut.bauteile.some((b) => b.hallenStationen?.some((id) => teile.some((x) => x.hallenStationen?.includes(id))) && b.ladeleistungKw !== s.ladeleistungKw),
    };
  };
  /** Eintrag einer Halle mit ihren Ladestationen und dem, was davon geplant ist. */
  const mitHallenStationen = (eintrag: string, s: HallenStand): string => {
    if (!s) return eintrag;
    return [
      s.anzahl ? hallenStationenText(eintrag, s) : eintrag,
      ...(s.neu ? [t("station.halleGeplant", { n: s.neu })] : []),
      ...(s.weg ? [t(s.weg === 1 ? "station.halleAusbauEine" : "station.halleAusbau", { n: s.weg })] : []),
      ...(s.andereLeistung ? [t("station.halleLeistung")] : []),
    ].join(", ");
  };
  /** Eintrag eines Platzes mit seiner Ladestation. */
  const mitStation = (eintrag: string, s: StationsStand): string => {
    if (!s) return eintrag;
    if (s.art === "weg") return t("station.eintragAusbau", { eintrag });
    const text = t("station.eintrag", { eintrag, kw: s.kw });
    return s.art === "neu" ? t("station.eintragGeplant", { eintrag: text }) : text;
  };

  /** Feld für die Leistung des ausgewählten Ladeplatzes oder der Ladestation. */
  function leistungsFeld(ort: StationsOrt, wert: number): Node {
    const kw = h("input", { id: "e-kw", type: "number", min: cfg.ladeleistungKw.min, max: cfg.ladeleistungKw.max, step: 1, value: wert, "data-testid": "auswahl-ladeleistung" });
    kw.addEventListener("change", () => {
      if (planSetzeLadeleistung(plan, planKontext, ort, Number(kw.value))) aenderung(undefined, undefined, false, kw);
      else melde(t("editor.ladeleistungFehler", { min: cfg.ladeleistungKw.min, max: cfg.ladeleistungKw.max }));
    });
    return h("div", { class: "zweispaltig" }, h("label", { for: "e-kw", text: t("editor.ladeleistung") }), kw);
  }

  /** Ladestation am ausgewählten Platz: Leistung einstellen, ein- oder ausbauen (A3d-25). */
  function stationsAuswahl(ort: StationsOrt, name: string, stand: StationsStand): Node[] {
    // Nach dem Schritt steht der Knopf nicht mehr da: Der Fokus geht dorthin, wo es weitergeht
    const fokus = (testid: string) => auswahl.querySelector<HTMLElement>(`[data-testid=${testid}]`)?.focus();
    if (stand && stand.art !== "weg") {
      const aus = h("button", { type: "button", "data-testid": "station-ausbauen", text: stand.art === "da" ? t("station.ausbauen", { erstattung: euro(cfg.ladestationEur * cfg.abrissErstattung) }) : t("station.ausbauenGeplant") });
      aus.addEventListener("click", () => {
        const e = planBaueLadestationAus(plan, planKontext, ort);
        if (!e.ok) return;
        aenderung(e.geplant ? t("station.entfernt", { name }) : t("station.ausgebaut", { name, erstattung: euro(e.erstattungEur) }));
        fokus("station-einbauen");
      });
      return [leistungsFeld(ort, stand.kw), aus];
    }
    const ein = h("button", { type: "button", "data-testid": "station-einbauen", text: stand ? t("station.behalten") : t("station.einbauen", { kosten: euro(cfg.ladestationEur) }) });
    ein.addEventListener("click", () => {
      const e = planBaueLadestation(plan, planKontext, ort);
      if (!e.ok) return;
      aenderung(stand ? t("station.bleibt", { name }) : t("station.geplant", { name, kosten: euro(e.kostenEur) }));
      fokus("auswahl-ladeleistung");
    });
    return [ein];
  }

  /** Setzt die Mehrfachauswahl (A3d-30). Eingaben in der rechten Spalte bleiben stehen. */
  function waehleMehrere(neu: Iterable<string>) {
    const vorher = mehrere;
    mehrere = new Set(neu);
    if (!vorher.size && !mehrere.size) return;
    if (!mehrere.size && mehrfach.contains(document.activeElement)) ansicht.focus({ preventScroll: true });
    zeichneHof();
    zeichneInfoMitEingaben();
  }
  /** Umschalt mit Klick oder Ziehen: Die Mehrfachauswahl beginnt mit dem Platz, der gerade einzeln ausgewählt ist. */
  function bisherige(): ReadonlySet<string> {
    const nr = Number(ausgewaehlterPlatz?.split(":")[1]), fl = analyse.flaechen.get(Number(ausgewaehlterPlatz?.split(":")[0])), pl = fl?.muster.plaetze[nr - 1];
    const b = hof.bauteile.find((x) => x.id === ausgewaehlt && x.typ === "stellplatz");
    ausgewaehlt = ausgewaehlterPlatz = null;
    return mehrere.size ? mehrere : new Set(pl ? [platzSchluessel(pl, pl)] : b ? [platzSchluessel(b.id, b)] : []);
  }
  /** Fällt durch einen Schritt einer der Plätze weg, verfällt die ganze Auswahl. */
  function pruefeMehrere(): string[] {
    if ([...mehrere].every((s) => plaetze.has(s))) return [];
    mehrere = new Set();
    return [t("mehrfach.verfallen")];
  }
  const orteDerAuswahl = () => [...mehrere].map((s) => plaetze.get(s)!.ort);
  function zeichneMehrere() {
    mehrfach.hidden = !mehrere.size;
    if (!mehrere.size) return;
    const f = pruefeLadestationen(plan, planKontext, orteDerAuswahl())!, n = f.neu.length, z = f.zurueck.length, kosten = euro(f.kostenEur);
    const anzahl = mehrere.size === 1 ? t("mehrfach.anzahlEins") : t("mehrfach.anzahl", { n: mehrere.size });
    if (mehrfachAnzahl.textContent !== anzahl) mehrfachAnzahl.textContent = anzahl;
    mehrfachFolge.replaceChildren(...[
      t("mehrfach.neu", { n }), ...(z ? [t("mehrfach.zurueck", { n: z })] : []),
      ...(f.vorhanden ? [t("mehrfach.vorhanden", { n: f.vorhanden })] : []), ...(f.nichtErreichbar ? [t("mehrfach.nichtErreichbar", { n: f.nichtErreichbar })] : []),
      t("mehrfach.kosten", { kosten }),
    ].map((text) => h("li", { text })));
    mehrfachEin.disabled = !n && !z;
    mehrfachEin.textContent = n ? t(n === 1 ? "mehrfach.einbauenEine" : "mehrfach.einbauen", { n, kosten }) : z ? t(z === 1 ? "mehrfach.behaltenEine" : "mehrfach.behalten", { n: z }) : t("mehrfach.nichts");
    for (const s of mehrere) svg.append(mehrfachMarke(plaetze.get(s)!.r));
  }
  /** Kennzeichen eines Platzes der Mehrfachauswahl: dicker Rand und ein Haken, damit es nicht nur an der Farbe liegt. */
  function mehrfachMarke(p: Rechteck): SVGElement {
    const g = NS("g", { "data-testid": "mehrfach-marke", "pointer-events": "none" });
    const r = Math.min(p.b, p.t) * 0.3, x = p.x + (p.t >= p.b ? p.b / 2 : p.b * 0.28), y = p.y + (p.t >= p.b ? p.t * 0.28 : p.t / 2);
    g.append(
      NS("rect", { x: p.x, y: p.y, width: p.b, height: p.t, fill: Z.auswahl, "fill-opacity": 0.2, stroke: Z.auswahl, "stroke-width": 4, "vector-effect": "non-scaling-stroke" }),
      NS("circle", { cx: x, cy: y, r, fill: Z.auswahl, stroke: Z.text, "stroke-width": 1, "vector-effect": "non-scaling-stroke" }),
      NS("polyline", { points: [[-0.5, 0], [-0.1, 0.45], [0.55, -0.4]].map(([a, b]) => [x + a * r, y + b * r].join()).join(" "), fill: "none", stroke: Z.text, "stroke-width": 2.5, "vector-effect": "non-scaling-stroke" }),
    );
    return g;
  }
  function baueMehrere() {
    const kw = Number(mehrfachKw.value), e = planBaueLadestationen(plan, planKontext, orteDerAuswahl(), kw);
    if (!e.ok) return e.fehler === "leistung" ? melde(t("editor.ladeleistungFehler", { min: cfg.ladeleistungKw.min, max: cfg.ladeleistungKw.max })) : undefined;
    const n = e.neu.length, z = e.zurueck.length;
    aenderung([
      ...(n ? [t(n === 1 ? "mehrfach.geplantEine" : "mehrfach.geplant", { n, kw: zahl(kw), kosten: euro(e.kostenEur) })] : []),
      ...(z ? [t(z === 1 ? "mehrfach.bleibtEine" : "mehrfach.bleiben", { n: z })] : []),
    ].join(" "));
    behalteFokus(mehrfachEin);
  }
  /** Ohne Maus: den gewählten Platz zur Mehrfachauswahl nehmen oder wieder heraus. */
  function dazuKnopf(schluessel: string): Node {
    const drin = mehrere.has(schluessel), knopf = h("button", { type: "button", "data-testid": "mehrfach-dazu", text: t(drin ? "mehrfach.weg" : "mehrfach.dazu") });
    knopf.addEventListener("click", () => waehleMehrere(drin ? [...mehrere].filter((s) => s !== schluessel) : [...mehrere, schluessel]));
    return knopf;
  }

  /** Ladestationen der ausgewählten Halle (A3d-25): Anzahl für den ganzen Verbund, darunter die Leistung, wenn es welche gibt. */
  function hallenAuswahl(b: Bauteil, v: Verbund): Node[] {
    const s = analyse.hallenStationen.get(v.id), hoechstens = hoechstensStationen(analyse, v), name = bezeichnung(b);
    const feld = h("input", { id: "e-halle-stationen", type: "number", min: 0, max: hoechstens, step: 1, value: s?.anzahl ?? 0, disabled: !hoechstens, "data-testid": "halle-stationen", "aria-describedby": "e-halle-hinweis" });
    feld.addEventListener("change", () => {
      const e = feld.value === "" ? null : planSetzeHallenStationen(plan, planKontext, b.id, Number(feld.value));
      if (!e?.ok) {
        melde(e?.fehler === "zuViele" ? t(e.hoechstens === 1 ? "station.halleZuVieleEine" : "station.halleZuViele", { name, n: e.hoechstens }) : t("station.halleUngueltig"));
        feld.value = String(s?.anzahl ?? 0);
        return;
      }
      const werte = { name, n: e.anzahl, kosten: euro(e.kostenEur), erstattung: euro(e.erstattungEur) };
      aenderung(e.kostenEur > 0 ? t("station.halleMehr", werte) : e.erstattungEur > 0 ? t("station.halleWeniger", werte) : t("station.halleOhneKosten", werte), undefined, false, feld);
    });
    const erreichbar = analyse.verbunden.has(b.id);
    return [
      h("div", { class: "zweispaltig" }, h("label", { for: "e-halle-stationen", text: t("station.halleAnzahl") }), feld),
      h("p", { id: "e-halle-hinweis", class: "hilfe", "data-testid": "halle-stationen-hinweis", text: hoechstens ? t("station.halleHinweis", { n: hoechstens, kosten: euro(cfg.ladestationEur), erstattung: euro(cfg.ladestationEur * cfg.abrissErstattung) }) : t("station.halleKeinPlatz") }),
      ...(s && !erreichbar ? [h("p", { class: "warnung", "data-testid": "halle-stationen-warnung", text: t("station.halleNichtErreichbar") })] : []),
      ...(s ? [leistungsFeld(b.id, s.ladeleistungKw)] : []),
    ];
  }

  /** Seiten eines einzelnen Stellplatzes, an denen ein Fahrweg oder Tor liegt. */
  const zufahrtSeiten = (b: Bauteil) => new Set(hof.bauteile.filter((x) => BEFAHRBAR.includes(x.typ)).map((x) => kontakt(b, x)?.seite));

  /** Kennzeichen der Ladestation: Streifen am Ende des Platzes, das nicht an der Zufahrt liegt, auch neben einem Bus zu sehen. */
  function stationsZeichen(b: Rechteck, { art, kw }: NonNullable<StationsStand>, zufahrt: ReadonlySet<Seite | undefined>): SVGElement {
    return zeichenStreifen(b, b.t >= b.b, art, t("station.zeichen", { kw }), zufahrt);
  }
  /** Kennzeichen einer Halle: ein Streifen mit der Anzahl am größten Teil, gegenüber seiner Zufahrt. */
  function hallenZeichen(v: Verbund, s: NonNullable<HallenStand>): SVGElement {
    const teil = hof.bauteile.filter((b) => v.teile.includes(b.id)).reduce((p, q) => (q.b * q.t > p.b * p.t ? q : p));
    const zugang = [...(analyse.zugang.get(teil.id) ?? [])].sort((p, q) => q.bis - q.von - (p.bis - p.von))[0]?.seite;
    const hoch = zugang ? zugang === "n" || zugang === "s" : teil.t >= teil.b;
    return zeichenStreifen(teil, hoch, !s.anzahl ? "weg" : s.neu || s.weg || s.andereLeistung ? "neu" : "da", t("station.zeichenHalle", { n: s.anzahl, kw: s.ladeleistungKw }), new Set([zugang]));
  }
  /** Streifen quer über ein Ende des Rechtecks, `hoch`: am Nord- oder Südende. */
  function zeichenStreifen(b: Rechteck, hoch: boolean, stand: NonNullable<StationsStand>["art"], inhalt: string, zufahrt: ReadonlySet<Seite | undefined>): SVGElement {
    const weg = stand === "weg";
    const dicke = Math.min(cfg.rangierraumM, (hoch ? b.t : b.b) / 4);
    const s: Rechteck = hoch
      ? { x: b.x, y: zufahrt.has("n") && !zufahrt.has("s") ? b.y + b.t - dicke : b.y, b: b.b, t: dicke }
      : { x: zufahrt.has("w") && !zufahrt.has("o") ? b.x + b.b - dicke : b.x, y: b.y, b: dicke, t: b.t };
    const g = NS("g", { "data-station": stand, "data-testid": weg ? "station-weg" : "station-zeichen", "pointer-events": "none" });
    g.append(NS("rect", {
      x: s.x, y: s.y, width: s.b, height: s.t, fill: Z.station, "fill-opacity": weg ? 0.35 : 1, "vector-effect": "non-scaling-stroke",
      stroke: stand === "neu" ? Z.geplant : Z.bauteilRand, "stroke-width": stand === "neu" ? 2.5 : 1, ...(stand === "da" ? {} : { "stroke-dasharray": stand === "neu" ? "7 5" : "2 3" }),
    }));
    if (weg) {
      const linie = (y1: number, y2: number) => NS("line", { x1: s.x, y1, x2: s.x + s.b, y2, stroke: Z.bauteilRand, "stroke-width": 1, "stroke-dasharray": "2 3", "vector-effect": "non-scaling-stroke" });
      g.append(linie(s.y, s.y + s.t), linie(s.y + s.t, s.y));
      return g;
    }
    const x = s.x + s.b / 2, y = s.y + s.t / 2;
    const groesse = Math.min(dicke * 0.75, ((hoch ? s.b : s.t) * 0.9) / (inhalt.length * 0.7));
    const text = NS("text", { x, y, style: `font-size: min(${groesse}px, var(--schrift-max))`, "text-anchor": "middle", "dominant-baseline": "central", fill: Z.text, ...(hoch ? {} : { transform: `rotate(-90 ${x} ${y})` }) });
    text.textContent = inhalt;
    g.append(text);
    return g;
  }

  /** Auswahl, wie sie zuletzt gezeichnet wurde, ohne spätere Eingaben. */
  let auswahlHtml = "";
  function zeichneAuswahl() {
    const teile = auswahlTeile();
    auswahlHtml = htmlVon(teile);
    auswahl.replaceChildren(...teile);
    erledigt = new Map(auswahlFelder().map((x) => [x.id, x.value]));
    gezeichnetFuer = { teil: ausgewaehlt, platz: ausgewaehlterPlatz };
  }
  const htmlVon = (teile: Node[]) => teile.map((x) => (x as Element).outerHTML).join("");

  function auswahlTeile(): Node[] {
    const b = hof.bauteile.find((x) => x.id === ausgewaehlt);
    if (!b) return mehrere.size ? [] : [h("p", { class: "hilfe", text: t("editor.nichtsAusgewaehlt") })];
    const w = wege.je.get(b.id), neu = unterschied.neu.includes(b);
    const zeilen: (Node | null)[] = [
      h("h3", { text: bezeichnung(b) }),
      neu ? h("p", { class: "fett", text: t("plan.nichtGekauft") }) : null,
      h("p", { text: t("editor.lageMasse", { x: b.x, y: b.y, b: b.b, t: b.t, flaeche: zahl(b.b * b.t) }) }),
      h("p", { "data-testid": "auswahl-kapazitaet", text: b.ohneWeg ? ohneWegText(b, b.ohneWeg) : kapazitaetText(analyse.kapazitaet.get(b.id)!) }),
      h("p", { text: analyse.verbunden.has(b.id) ? t("editor.verbunden") : t("editor.nichtVerbunden") }),
    ];
    if (w) zeilen.push(h("p", { "data-testid": "auswahl-weg", class: "fett", text: t("editor.weg", { m: zahl(w.laengeM), s: zahl(w.fahrzeitS), kmh: cfg.hofGeschwindigkeitKmh }) }));
    const v = analyse.verbundVon.get(b.id);
    if (v && v.teile.length > 1) zeilen.push(h("p", { "data-testid": "auswahl-verbund", class: "fett", text: t("editor.verbund", { name: bauteilName(v.typ), n: v.teile.length, kapazitaet: kapazitaetText(analyse.verbundKapazitaet.get(v.id)!) }) }));
    const grund = analyse.nichtVerschmolzenGrund.get(b.id);
    if (grund) zeilen.push(h("p", { "data-testid": "auswahl-nicht-verschmolzen", class: "warnung", text: trennGrund(grund) }));
    if (b.typ === "stellflaeche" && v) zeilen.push(...flaechenAuswahl(b, v.id));
    if (b.typ === "stellplatz" || b.typ === "ladeplatz") {
      const passt = Object.entries(groessterJeBauart(k.ctx.busse)).filter(([, m]) => passtBus(m, b, cfg)).map(([n]) => n);
      zeilen.push(h("p", { text: t("editor.passendeBauarten", { liste: passt.join(", ") || t("editor.keinWert") }) }));
    }
    if (b.typ === "tor") {
      const s = analyse.torSeite.get(b.id);
      const anb = s ? torAnbindung(hof, b.id, s, k.world.network, config.grundstueck) : null;
      zeilen.push(h("p", { "data-testid": "auswahl-anbindung", text: anb ? t("editor.anbindung", { m: zahl(anb.distM), strasse: anb.strasse || t("grundstueck.ohneName") }) : t("editor.keineAnbindung") }));
    }
    if (b.typ === "ladeplatz") zeilen.push(leistungsFeld(b.id, b.ladeleistungKw ?? cfg.ladeleistungKw.standard));
    if (b.typ === "halle" && v) zeilen.push(...hallenAuswahl(b, v));
    if (b.typ === "stellplatz") zeilen.push(...stationsAuswahl(b.id, bezeichnung(b), stationImPlan(b)), dazuKnopf(platzSchluessel(b.id, b)));
    const erstattung = abrissErstattungEur(plan, planKontext, b.id, analyse);
    const abriss = h("button", { type: "button", "data-testid": "auswahl-abreissen", text: neu && !erstattung ? t("plan.entfernen") : t("editor.abreissen", { erstattung: euro(erstattung) }) });
    abriss.addEventListener("click", () => {
      const e = planReisseAb(plan, planKontext, b.id);
      // Kein Bus verliert seinen Platz (A3-22), kein Verbund bleibt unter dem Mindestmaß (A3d-19)
      if (!e.ok) return melde(t(e.fehler === "zuKlein" ? "editor.abrissZuKlein" : e.fehler === "ladestation" ? "editor.abrissStation" : "editor.abrissBelegt", { name: bezeichnung(b) }));
      const texte = [e.geplant && !e.erstattungEur ? t("plan.entfernt", { name: bezeichnung(b) }) : t("editor.abgerissen", { name: bezeichnung(b), erstattung: euro(e.erstattungEur) })];
      if (e.umgesetzt) texte.push(e.umgesetzt === 1 ? t("plan.umgesetztEins") : t("plan.umgesetzt", { n: e.umgesetzt }));
      if (e.stationenVerlegt) texte.push(e.stationenVerlegt === 1 ? t("station.verlegtEine") : t("station.verlegt", { n: e.stationenVerlegt }));
      if (e.stationenEntfernt) texte.push(e.stationenEntfernt === 1 ? t("station.mitAbgerissenEine") : t("station.mitAbgerissen", { n: e.stationenEntfernt }));
      ausgewaehlt = null;
      aenderung(texte.join(" "), e, true);
    });
    zeilen.push(abriss);
    return zeilen.filter((z): z is Node => !!z);
  }

  /** Kapazität einer Fläche ohne Weg: Statt der langen Seite steht da die Richtung der Reihen, sie stimmt bei jeder Form (A3d-28). */
  const ohneWegText = (b: Bauteil, reihen: Reihen) =>
    t("kap.stellflaecheOhneWeg", { n: analyse.flaechen.get(b.id)!.muster.plaetze.length, kurz: zahl(b.platzKurzM!), lang: zahl(b.platzLangM!), reihen: t(`reihen.${reihen}`) });

  /** Auswählen lassen sich erreichbare Plätze, und alle mit Ladestation, damit sie sich immer ausbauen lässt. */
  const waehlbar = (fl: FlaechenInfo, pl: FlaechenPlatz) => platzErreichbar(fl, pl) || !!stationAmPlatz(fl, pl);

  /** Stellplatzfläche in der Auswahl: erreichbare Plätze, Platz wählen (Weg und Zeit, ohne Maus), Platzgröße und Aufstellung ändern. */
  function flaechenAuswahl(b: Bauteil, verbundId: number): Node[] {
    const fl = analyse.flaechen.get(verbundId);
    if (!fl) return [];
    const out: Node[] = [h("p", { "data-testid": "auswahl-flaeche", text: t("editor.flaeche.erreichbar", { n: fl.erreichbar, gesamt: fl.muster.plaetze.length }) })];
    const rest = ungenutztM2(fl.muster.ungenutzt);
    if (rest > 0) out.push(h("p", { class: "hilfe", "data-testid": "auswahl-flaeche-rest", text: t("editor.flaeche.restHinweis", { m: zahl(rest) }) }));
    const wahl = h("select", { id: "e-platz", "data-testid": "auswahl-platz" },
      h("option", { value: "", text: t("editor.flaeche.platzWaehlen") }),
      ...fl.muster.plaetze.filter((pl) => waehlbar(fl, pl)).map((pl) => h("option", { value: `${verbundId}:${pl.nr}`, selected: ausgewaehlterPlatz === `${verbundId}:${pl.nr}`, text: mitStation(t("editor.flaeche.platz", { nr: pl.nr }), stationAmPlatz(fl, pl)) })));
    // Eine Liste meldet die Wahl sofort, nicht erst beim nächsten Klick: Auch der Rest zeigt gleich den neuen Platz
    wahl.addEventListener("change", () => ((ausgewaehlterPlatz = wahl.value || null), erledigt.set(wahl.id, wahl.value), zeichneHof(), zeichneInfoMitEingaben()));
    out.push(h("div", { class: "zweispaltig" }, h("label", { for: "e-platz", text: t("editor.flaeche.platzLabel") }), wahl));
    const pw = ausgewaehlterPlatz ? wege.flaechenPlaetze.get(ausgewaehlterPlatz) : undefined;
    if (pw) out.push(h("p", { "data-testid": "auswahl-platz-weg", class: "fett", text: t("editor.flaeche.platzWeg", { nr: ausgewaehlterPlatz!.split(":")[1], m: zahl(pw.laengeM), s: zahl(pw.fahrzeitS), kmh: cfg.hofGeschwindigkeitKmh }) }));
    const [flaeche, nr] = (ausgewaehlterPlatz ?? "").split(":").map(Number), pl = flaeche === verbundId ? fl.muster.plaetze[nr - 1] : undefined;
    if (pl) {
      if (!platzErreichbar(fl, pl)) out.push(h("p", { class: "warnung", text: t("station.nichtErreichbar", { nr }) }));
      out.push(...stationsAuswahl({ x: pl.x, y: pl.y }, t("platz.flaeche", { flaeche: verbundId, nr }), stationAmPlatz(fl, pl)), dazuKnopf(platzSchluessel(pl, pl)));
    }
    const alle = h("button", { type: "button", "data-testid": "mehrfach-flaeche", text: t("mehrfach.flaeche") });
    alle.addEventListener("click", () => waehleMehrere([...mehrere, ...fl.muster.plaetze.map((x) => platzSchluessel(x, x))]));
    out.push(alle);
    // Platzgröße oder Aufstellung ändern: gesperrt, wenn ein Bus seinen Platz verlöre, kein Platz bliebe oder ein zu kleines Teil allein stünde; bei weniger
    // Plätzen erst nach einer Bestätigung (A3d-13). Die aktuelle Größe ist vorausgewählt (A3d-7).
    const groessen = platzGroessen();
    const istAktuell = (g: { wahl: Omit<FlaechenWahl, "aufstellung"> }) => Math.abs(g.wahl.platzKurzM - b.platzKurzM!) < 1e-6 && Math.abs(g.wahl.platzLangM - b.platzLangM!) < 1e-6;
    if (!groessen.some(istAktuell))
      groessen.unshift({
        wert: "bisher", text: t("editor.flaeche.bisher", { l: zahl(b.platzLangM! - cfg.rangierraumM), b: zahl(b.platzKurzM! - cfg.seitenabstandM) }),
        wahl: { platzKurzM: b.platzKurzM!, platzLangM: b.platzLangM! },
      });
    const aktuell = groessen.find(istAktuell)!;
    const neuGroesse = h("select", { id: "e-neu-groesse", "data-testid": "auswahl-flaeche-groesse" }, ...groessen.map((g) => h("option", { value: g.wert, text: g.text, selected: g === aktuell })));
    const neuAufstellung = h("select", { id: "e-neu-aufstellung", "data-testid": "auswahl-flaeche-aufstellung" },
      ...(["senkrecht", "laengs"] as Aufstellung[]).map((a) => h("option", { value: a, text: b.ohneWeg ? t(`reihen.${a === b.aufstellung ? b.ohneWeg : b.ohneWeg === "x" ? "y" : "x"}`) : t(`aufstellung.${a}`), selected: a === b.aufstellung })));
    // Eine Fläche mit schmaleren Gassen aus einem älteren Spielstand bekommt dabei die neue Breite, auch bei gleicher Größe (A3d-27). Ohne Weg gibt es keine Gassen (A3d-28)
    const gasseNeu = cfg.stellflaeche.gassenbreiteM, gasse = b.ohneWeg ? gasseNeu : gasseVon(b, cfg);
    if (gasse !== gasseNeu) out.push(h("p", { class: "hilfe", "data-testid": "auswahl-flaeche-gasse", text: t("editor.flaeche.gasseAlt", { alt: zahl(gasse), neu: zahl(gasseNeu) }) }));
    const aendern = h("button", { type: "button", "data-testid": "auswahl-flaeche-aendern", text: gasse === gasseNeu ? t("editor.flaeche.aendern") : t("editor.flaeche.aendernGasse", { gasse: zahl(gasseNeu) }) });
    const bestaetigen = h("button", { type: "button", class: "primaer", "data-testid": "auswahl-flaeche-aendern-ja", hidden: true, text: t("editor.flaeche.aendernJa") });
    const neueWahl = (): FlaechenWahl => ({ ...groessen.find((x) => x.wert === neuGroesse.value)!.wahl, aufstellung: neuAufstellung.value as Aufstellung });
    const keinPlatzText = b.ohneWeg ? "editor.flaeche.aendernKeinPlatzOhneWeg" : "editor.flaeche.aendernKeinPlatz";
    const aendere = () => {
      const e = planAendereFlaeche(plan, planKontext, b.id, neueWahl());
      if (!e.ok && e.fehler === "tiefe") return melde(tiefeText(e.tiefen, b));
      if (!e.ok) return melde(t(e.fehler === "keinPlatz" ? keinPlatzText : e.fehler === "zuKlein" ? "editor.flaeche.aendernZuKlein" : e.fehler === "ladestation" ? "editor.flaeche.aendernStation" : "editor.flaeche.aendernBelegt", { name: bezeichnung(b) }));
      ausgewaehlterPlatz = null;
      aenderung(t("editor.flaeche.geaendert", { name: bezeichnung(b) }), e);
    };
    aendern.addEventListener("click", () => {
      const folge = planeFlaechenAenderung(hof, b.id, neueWahl(), k.ctx)!;
      if (folge.tiefen) return melde(tiefeText(folge.tiefen, b));
      // Belegte Plätze zuerst prüfen, an einer Kopie
      if (!aendereFlaeche(structuredClone(hof), b.id, neueWahl(), belegt, k.ctx))
        return melde(t(aendereFlaeche(ohneStationen(hof), b.id, neueWahl(), belegt, k.ctx) ? "editor.flaeche.aendernStation" : "editor.flaeche.aendernBelegt", { name: bezeichnung(b) }));
      if (folge.gesperrt) return melde(t(folge.zuKlein ? "editor.flaeche.aendernZuKlein" : keinPlatzText, { name: bezeichnung(b) }));
      if (!folge.warnen) return aendere();
      const { vorher, nachher, dahinter } = folge, weniger = nachher.alle < vorher.alle || nachher.erreichbar < vorher.erreichbar;
      const alleErreichbar = vorher.alle === vorher.erreichbar && nachher.alle === nachher.erreichbar;
      melde([
        weniger ? t(alleErreichbar ? "editor.flaeche.wenigerPlaetze" : "editor.flaeche.wenigerErreichbar", { vorher: vorher.alle, nachher: nachher.alle, erreichbarVorher: vorher.erreichbar, erreichbarNachher: nachher.erreichbar }) : "",
        dahinter ? t("editor.flaeche.wenigerDahinter", { n: dahinter }) : "",
      ].filter(Boolean).join(" "));
      bestaetigen.hidden = false;
      bestaetigen.focus();
    });
    bestaetigen.addEventListener("click", aendere);
    // Eine andere Auswahl braucht eine neue Bestätigung
    for (const x of [neuGroesse, neuAufstellung])
      x.addEventListener("change", () => {
        if (bestaetigen.hidden) return;
        bestaetigen.hidden = true;
        meldung.className = "meldung";
        meldung.textContent = "";
      });
    out.push(h("div", { class: "zweispaltig" }, h("label", { for: "e-neu-groesse", text: t("editor.flaeche.platzgroesse") }), neuGroesse, h("label", { for: "e-neu-aufstellung", text: t(b.ohneWeg ? "editor.flaeche.reihen" : "editor.flaeche.aufstellung") }), neuAufstellung), aendern, bestaetigen);
    return out;
  }

  /** Außenkanten eines Verbunds: Kanten der Teile ohne die gemeinsamen Kanten (Umriss als eine Form). */
  function aussenKanten(teile: Bauteil[]): [number, number, number, number][] {
    const out: [number, number, number, number][] = [];
    for (const a of teile) {
      const kanten: { s: "n" | "o" | "s" | "w"; von: number; bis: number }[] = [
        { s: "n", von: a.x, bis: a.x + a.b }, { s: "s", von: a.x, bis: a.x + a.b }, { s: "w", von: a.y, bis: a.y + a.t }, { s: "o", von: a.y, bis: a.y + a.t },
      ];
      for (const kante of kanten) {
        let stuecke: [number, number][] = [[kante.von, kante.bis]];
        for (const b of teile) {
          if (b === a) continue;
          const k2 = kontakt(a, b);
          if (!k2 || k2.seite !== kante.s) continue;
          stuecke = stuecke.flatMap(([p, q]) => [[p, Math.min(q, k2.von)], [Math.max(p, k2.bis), q]] as [number, number][]).filter(([p, q]) => q - p > 1e-9);
        }
        for (const [p, q] of stuecke) {
          if (kante.s === "n") out.push([p, a.y, q, a.y]);
          else if (kante.s === "s") out.push([p, a.y + a.t, q, a.y + a.t]);
          else if (kante.s === "w") out.push([a.x, p, a.x, q]);
          else out.push([a.x + a.b, p, a.x + a.b, q]);
        }
      }
    }
    return out;
  }

  // Zeichnen der Draufsicht
  /** Zeichnet das Muster einer Stellplatzfläche: Gassen, ungenutzte Fläche schraffiert, Plätze mit Nummer, nicht erreichbare blasser. Für den Hof und die Vorschau. */
  function zeichneMuster(g: SVGElement, m: FlaechenMuster, angeschlossen?: readonly boolean[], gewaehlteNr?: number) {
    m.gassen.forEach((r, gi) =>
      g.append(NS("rect", { x: r.x, y: r.y, width: r.b, height: r.t, fill: cfg.bauteile.fahrweg.farbe, "fill-opacity": angeschlossen?.[gi] ?? true ? 0.9 : 0.4, "data-testid": "flaeche-gasse" })));
    for (const r of m.ungenutzt) g.append(NS("rect", { x: r.x, y: r.y, width: r.b, height: r.t, fill: "url(#schraffur)", "data-testid": "flaeche-ungenutzt" }));
    for (const pl of m.plaetze) {
      const gewaehlt = pl.nr === gewaehlteNr, erreichbar = !angeschlossen || platzErreichbar({ angeschlossen }, pl);
      if (!erreichbar) g.append(NS("rect", { x: pl.x, y: pl.y, width: pl.b, height: pl.t, fill: Z.grund, "fill-opacity": cfg.zeichnung.unerreichbarDeckkraft, "data-testid": "flaeche-platz-blass" }));
      g.append(NS("rect", { x: pl.x, y: pl.y, width: pl.b, height: pl.t, fill: "none", stroke: gewaehlt ? Z.auswahl : Z.bauteilRand, "stroke-width": gewaehlt ? 3 : 0.5, "vector-effect": "non-scaling-stroke", "data-testid": "flaeche-platz" }));
      const nr = NS("text", { x: pl.x + pl.b / 2, y: pl.y + pl.t / 2, "font-size": Math.min(1.4, Math.min(pl.b, pl.t) * 0.4), "text-anchor": "middle", "dominant-baseline": "central", fill: Z.text, ...(erreichbar ? {} : { "fill-opacity": cfg.zeichnung.unerreichbarDeckkraft }) });
      nr.textContent = String(pl.nr);
      g.append(nr);
    }
  }

  let vorschau: SVGElement | null = null;
  /** Zeigt die Draufsicht die Stelle aus den Eingabefeldern: das gewählte Bauteil als Vorschau, bei "Auswählen" die Zelle (A3d-23)? */
  let ausFeldern = false;
  /** Sichtbarer Ausschnitt in Hofmetern; null zeigt den ganzen Hof, auch nach einem Zukauf. */
  let ausschnitt: Rechteck | null = null;
  function hofGrenzen(): Grenzen {
    const { width, height } = svg.getBoundingClientRect();
    return grenzen(hof.grundstueck.flaeche, width > 0 && height > 0 ? width / height : 1, cfg.zeichnung);
  }
  /** Setzt den Ausschnitt in den Grenzen des Hofs. Gezeichnet wird dabei nichts neu. */
  function setzeAusschnitt(neu: Rechteck | null) {
    const g = hofGrenzen();
    const a = neu ? begrenze(neu, g) : g.ganz;
    ausschnitt = neu && a.t < g.ganz.t - 1e-9 ? a : null;
    svg.setAttribute("viewBox", `${a.x} ${a.y} ${a.b} ${a.t}`);
    // Bauteilnamen wachsen mit, aber nur bis zu dieser Schriftgröße in Hofmetern
    svg.style.setProperty("--schrift-max", `${(a.b / (svg.getBoundingClientRect().width || a.b)) * cfg.zeichnung.schriftHoechstPx}px`);
    // Unter dem ruhenden Zeiger liegt jetzt eine andere Stelle
    if (zeiger) zeigerBewegt(zeiger);
  }
  const sichtbar = () => ausschnitt ?? hofGrenzen().ganz;
  function zoomeMitte(faktor: number) {
    const a = sichtbar();
    setzeAusschnitt(zoome(a, [a.x + a.b / 2, a.y + a.t / 2], faktor, hofGrenzen()));
  }
  const groesse = new ResizeObserver(() => setzeAusschnitt(ausschnitt));
  groesse.observe(svg);

  function zeichne() {
    zeichneHof();
    zeichneInfo();
  }

  /** Alles, was der Editor vom Fuhrpark zeigt; `gezeichneterFuhrpark` ist der Stand der letzten Zeichnung. */
  const fuhrparkStand = () => JSON.stringify([k.busse?.(), planKontext.belegung]);
  let gezeichneterFuhrpark = "";
  /**
   * Der Fuhrpark hat sich außerhalb geändert, der Plan nicht: Busse neu zeichnen und nur ersetzen, was wirklich anders ist.
   * Ein laufender Zug, begonnene Eingaben und der Fokus bleiben.
   */
  function zeichneFuhrpark() {
    belegt = geplanteBelegung(plan, planKontext);
    if (platzWahl.options.length) fuellePlatzWahl();
    const z = zeiger;
    zeiger = null;
    zeichneHof();
    zeiger = z;
    if (!ausFeldern && !(z && (start || werkzeug === "stellplatz"))) zeigeBaukosten();
    else if (!ausFeldern) zeigerBewegt(z!);
    if (infoOffen || htmlVon(auswahlTeile()) === auswahlHtml) return;
    if (gedrueckt || tippt) zeichneInfoDanach();
    else zeichneInfoMitEingaben();
  }

  function zeichneHof() {
    if (bauFrage && bauFrage.auswahl !== auswahlStand()) verwerfeBauFrage();
    const f = hof.grundstueck.flaeche;
    gezeichneterFuhrpark = fuhrparkStand();
    setzeAusschnitt(ausschnitt);
    svg.replaceChildren();
    const defs = NS("defs");
    const muster = NS("pattern", { id: "schraffur", width: 2, height: 2, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
    muster.append(NS("rect", { width: 1, height: 2, fill: Z.nichtVerbunden, "fill-opacity": 0.45 }));
    defs.append(muster);
    svg.append(defs);
    svg.append(NS("rect", { x: f.x, y: f.y, width: f.b, height: f.t, fill: Z.grund, stroke: Z.grundRand, "stroke-width": 2, "vector-effect": "non-scaling-stroke" }));
    // Rasterlinien
    const linien = NS("g", { stroke: Z.raster, "stroke-width": 1, "vector-effect": "non-scaling-stroke", "data-testid": "raster" });
    // bei sehr vielen Linien nur jede fünfte zeichnen, damit die Ansicht lesbar und schnell bleibt
    const viele = cfg.zeichnung.maxRasterLinien;
    const schritt = f.b / raster > viele || f.t / raster > viele ? raster * 5 : raster;
    // Vielfache des Rasters wie beim Ziehen und bei der Zelle, auch wenn das Grundstück nach einem Zukauf nicht dort beginnt
    const erste = (v: number) => (Math.floor(v / schritt) + 1) * schritt;
    for (let x = erste(f.x); x < f.x + f.b; x += schritt) linien.append(NS("line", { x1: x, y1: f.y, x2: x, y2: f.y + f.t, "vector-effect": "non-scaling-stroke" }));
    for (let y = erste(f.y); y < f.y + f.t; y += schritt) linien.append(NS("line", { x1: f.x, y1: y, x2: f.x + f.b, y2: y, "vector-effect": "non-scaling-stroke" }));
    svg.append(linien);
    // Zum Abriss Geplantes bleibt blass mit Kreuz sichtbar, Neues darf darüber liegen
    for (const b of unterschied.entfernt) {
      const g = NS("g", { "data-abriss": b.id, "pointer-events": "none", stroke: Z.bauteilRand, "stroke-width": 1, "stroke-dasharray": "2 3" });
      g.append(
        NS("rect", { x: b.x, y: b.y, width: b.b, height: b.t, fill: cfg.bauteile[b.typ].farbe, "fill-opacity": 0.25, "vector-effect": "non-scaling-stroke" }),
        NS("line", { x1: b.x, y1: b.y, x2: b.x + b.b, y2: b.y + b.t, "vector-effect": "non-scaling-stroke" }),
        NS("line", { x1: b.x + b.b, y1: b.y, x2: b.x, y2: b.y + b.t, "vector-effect": "non-scaling-stroke" }),
      );
      svg.append(g);
    }
    for (const b of hof.bauteile) {
      const g = NS("g", { "data-bauteil": b.id, "data-typ": b.typ });
      const imVerbund = (analyse.verbundVon.get(b.id)?.teile.length ?? 1) > 1;
      g.append(NS("rect", { x: b.x, y: b.y, width: b.b, height: b.t, fill: cfg.bauteile[b.typ].farbe, stroke: imVerbund ? "none" : Z.bauteilRand, "stroke-width": 1, "vector-effect": "non-scaling-stroke" }));
      const verbunden = analyse.verbunden.has(b.id);
      if (!verbunden) g.append(NS("rect", { x: b.x, y: b.y, width: b.b, height: b.t, fill: "url(#schraffur)", stroke: Z.nichtVerbunden, "stroke-width": 2, "stroke-dasharray": "4 3", "vector-effect": "non-scaling-stroke" }));
      const seite = analyse.torSeite.get(b.id);
      if (seite) {
        const [x1, y1, x2, y2] = seite === "n" ? [b.x, b.y, b.x + b.b, b.y] : seite === "s" ? [b.x, b.y + b.t, b.x + b.b, b.y + b.t] : seite === "w" ? [b.x, b.y, b.x, b.y + b.t] : [b.x + b.b, b.y, b.x + b.b, b.y + b.t];
        g.append(NS("line", { x1, y1, x2, y2, stroke: Z.torRand, "stroke-width": 5, "vector-effect": "non-scaling-stroke" }));
      }
      if (b.id === ausgewaehlt) g.append(NS("rect", { x: b.x, y: b.y, width: b.b, height: b.t, fill: "none", stroke: Z.auswahl, "stroke-width": 4, "vector-effect": "non-scaling-stroke" }));
      const beschriftung = verbunden ? symbol(b.typ) : t("editor.symbolFehler", { symbol: symbol(b.typ) });
      // Schrift passt in das Rechteck: höchstens 45 % der kurzen Seite und so schmal, dass der Text in die Breite passt
      const groesse = Math.max(0.6, Math.min(4, Math.min(b.b, b.t) * 0.45, (b.b * 0.9) / (beschriftung.length * 0.6)));
      const text = NS("text", { x: b.x + b.b / 2, y: b.y + b.t / 2, style: `font-size: min(${groesse}px, var(--schrift-max))`, "text-anchor": "middle", "dominant-baseline": "central", fill: Z.text, "pointer-events": "none" });
      text.textContent = beschriftung;
      g.append(text);
      svg.append(g);
    }
    // Verbünde als eine Form: Umriss aus den Außenkanten (Verschmelzen sichtbar)
    for (const v of analyse.verbuende) {
      if (v.teile.length < 2) continue;
      const g = NS("g", { "data-testid": "verbund-umriss", "data-verbund": v.id });
      for (const [x1, y1, x2, y2] of aussenKanten(v.teile.map((id) => hof.bauteile.find((b) => b.id === id)!)))
        g.append(NS("line", { x1, y1, x2, y2, stroke: Z.bauteilRand, "stroke-width": 2, "vector-effect": "non-scaling-stroke" }));
      svg.append(g);
    }
    // Stellplatzflächen: Gassen, Plätze mit Nummer, ungenutzte Fläche schraffiert
    for (const fl of analyse.flaechen.values()) {
      const g = NS("g", { "data-testid": "flaeche-muster", "data-flaeche": fl.id, "pointer-events": "none" });
      const [flaeche, nr] = (ausgewaehlterPlatz ?? "").split(":").map(Number);
      zeichneMuster(g, fl.muster, fl.angeschlossen, flaeche === fl.id ? nr : undefined);
      svg.append(g);
    }
    // Geplantes ist gestrichelt umrandet, über den Nachbarn, damit der Rand ganz zu sehen ist
    for (const b of unterschied.neu) {
      const g = NS("g", { "data-geplant": b.id, "pointer-events": "none" });
      const lage = { x: b.x, y: b.y, width: b.b, height: b.t, fill: "none", "vector-effect": "non-scaling-stroke" };
      if (b.id !== ausgewaehlt) g.append(NS("rect", { ...lage, stroke: Z.grund, "stroke-width": 3 }));
      g.append(NS("rect", { ...lage, stroke: Z.geplant, "stroke-width": 2.5, "stroke-dasharray": "7 5", "data-testid": "geplant-rand" }));
      svg.append(g);
    }
    // Busse als kleine Rechtecke auf ihren Plätzen (Konzept: Optik), in ihrer Lackierung; geplante Umzüge sind schon zu sehen
    const planPlatz = new Map(belegt.map((b) => [b.busId, b.platz]));
    const busse = (k.busse?.() ?? []).map((b) => ({ ...b, platz: planPlatz.get(b.busId) ?? b.platz }));
    const inHalle = hallenplatzJeBus(hof, analyse, busse.map((b) => ({ busId: b.busId, platz: b.platz, mass: b })), cfg);
    for (const bus of busse) {
      // Auf einer Stellplatzfläche steht der Bus auf seinem Platz im Muster (A3d-11)
      const fp = bus.platz;
      const flaechenPlatz = fp.art === "flaeche" ? [...analyse.flaechen.values()].flatMap((fl) => fl.muster.plaetze).find((pl) => Math.abs(pl.x - fp.x) < 1e-6 && Math.abs(pl.y - fp.y) < 1e-6) : undefined;
      // In der Halle auf seinem Streifen, mit der Stirnseite zur Zufahrt (A3d-5, A3d-18)
      // Ein Bus, dessen Platz der Plan abreißt, steht noch dort: Er sperrt den Kauf
      const p = flaechenPlatz ?? inHalle.get(bus.busId) ?? [...hof.bauteile, ...unterschied.entfernt].find((x) => x.id === bus.platz.id);
      if (!p) continue;
      const hoch = p.t >= p.b;
      const [bw, bh] = hoch ? [bus.breiteM, bus.laengeM] : [bus.laengeM, bus.breiteM];
      const x = p.x + (p.b - bw) / 2, y = p.y + (p.t - bh) / 2;
      const g = NS("g", { "data-testid": "bus-im-hof", "pointer-events": "none" });
      g.append(NS("rect", { x, y, width: bw, height: bh, rx: 0.4, fill: bus.farbe, stroke: Z.bauteilRand, "stroke-width": 1, "vector-effect": "non-scaling-stroke" }));
      const nr = NS("text", { x: x + bw / 2, y: y + bh / 2, "font-size": Math.min(1.6, Math.min(bw, bh) * 0.6), "text-anchor": "middle", "dominant-baseline": "central", fill: Z.text });
      nr.textContent = bus.flottennummer;
      g.append(nr);
      svg.append(g);
    }
    // Ladestationen über den Bussen, damit sie auch am belegten Platz zu sehen sind
    for (const b of hof.bauteile) {
      const stand = stationImPlan(b);
      if (stand) svg.append(stationsZeichen(b, stand, zufahrtSeiten(b)));
    }
    for (const v of analyse.verbuende) {
      const stand = hallenStand(v);
      if (stand) svg.append(hallenZeichen(v, stand));
    }
    const befahrbar = hof.bauteile.filter((b) => BEFAHRBAR.includes(b.typ) && analyse.verbunden.has(b.id));
    for (const fl of analyse.flaechen.values())
      for (const pl of fl.muster.plaetze) {
        const stand = stationAmPlatz(fl, pl);
        if (stand) svg.append(stationsZeichen(pl, stand, new Set(fl.ohneWeg && pl.gegenstirn ? zufahrtOhneWeg(pl, befahrbar).seiten : [pl.stirn])));
      }
    const w = ausgewaehlterPlatz ? wege.flaechenPlaetze.get(ausgewaehlterPlatz) : ausgewaehlt !== null ? wege.je.get(ausgewaehlt) : undefined;
    if (w) {
      svg.append(NS("polyline", { points: w.punkte.map((p) => p.join(",")).join(" "), fill: "none", stroke: Z.weg, "stroke-width": 3, "stroke-dasharray": "6 3", "vector-effect": "non-scaling-stroke", "data-testid": "weg-linie" }));
      const [sx, sy] = w.punkte[0];
      svg.append(NS("circle", { cx: sx, cy: sy, r: 0.6, fill: Z.weg }));
    }
    zeichneMehrere();
    if (wahlRahmen?.bewegt) svg.append(rahmenRand);
    vorschau = null;
    if (ausFeldern) zeigeStelle();
  }

  // Maus: Ziehen baut mit dem gewählten Werkzeug, Klick wählt ein Bauteil aus
  const hofPunkt = (e: Zeigerort): [number, number] => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };
  const amRaster = (v: number) => Math.round(v / raster) * raster;
  /** Letzte Stelle des Mauszeigers über der Draufsicht. */
  let zeiger: Zeigerort | null = null;
  let start: [number, number] | null = null;
  let startRoh: [number, number] | null = null;
  /** Beginn des Drucks auf dem Bildschirm, und ob der Zeiger sich seitdem weiter bewegt hat, als ein Klick erlaubt. */
  let startZeiger: Zeigerort | null = null;
  let gezogen = false;
  /** Eingabefelder vor dem Ziehen und das zuletzt gezeigte Rechteck einer Stellplatzfläche. */
  let felderVorher: string[] = [];
  let gezeigt = "";
  const setzeFelder = (werte: readonly (string | number)[]) => [ex, ey, eb, et].forEach((i, n) => (i.value = String(werte[n])));
  /** Dezente Markierung der angeklickten Zelle bei "Auswählen". */
  let marke: SVGElement | null = null;
  const vorschauMuster = NS("g", { "data-testid": "vorschau-muster", "pointer-events": "none" });

  function zeichneVorschau(typ: BauteilTyp, r: Rechteck): SVGElement {
    if (!vorschau) {
      vorschau = NS("rect", { fill: cfg.bauteile[typ].farbe, "fill-opacity": 0.5, stroke: Z.text, "stroke-dasharray": "4 2", "stroke-width": 2, "vector-effect": "non-scaling-stroke", "pointer-events": "none", "data-testid": "vorschau" });
      svg.append(vorschau);
      if (typ === "stellflaeche") svg.append(vorschauMuster);
      gezeigt = "";
    }
    for (const [a, v] of [["x", r.x], ["y", r.y], ["width", r.b], ["height", r.t]] as const) vorschau.setAttribute(a, String(v));
    return vorschau;
  }
  function entferneVorschau() {
    vorschau?.remove();
    vorschau = null;
    vorschauMuster.replaceChildren();
    vorschauMuster.remove();
    marke?.remove();
    marke = null;
    gezeigt = "";
  }
  /** Warum sich das Rechteck hier nicht bauen lässt (ohne belegte Plätze); der Rahmen wird dann rot und schraffiert. Geplant werden darf über den Kontostand hinaus. */
  function pruefeVorschau(rahmen: SVGElement, typ: BauteilTyp, r: Rechteck, w?: FlaechenWahl): BauFehler | null {
    const leer = r.b === 0 || r.t === 0;
    const grund = leer ? null : pruefeBau(hof, typ, r, k.ctx, w);
    rahmen.setAttribute("stroke", grund ? Z.nichtVerbunden : Z.text);
    rahmen.setAttribute("fill", grund ? "url(#schraffur)" : cfg.bauteile[typ].farbe);
    return grund;
  }

  /** Vorschau eines einzelnen Stellplatzes unter dem Zeiger oder aus den Feldern: Kosten, Maße und was dagegen spricht (A3d-21). */
  function zeigePlatzVorschau({ platz, amFahrweg }: PlatzLage) {
    const rahmen = zeichneVorschau("stellplatz", platz);
    const schluessel = [platz.x, platz.y, platz.b, platz.t].join();
    if (schluessel === gezeigt) return;
    gezeigt = schluessel;
    const grund = pruefeVorschau(rahmen, "stellplatz", platz);
    const m = einzelMass();
    const hinweis = grund ? baufehlerText(grund, "stellplatz") : amFahrweg ? "" : t("editor.meldung.stellplatzNichtErreichbar", { bauteil: t("editor.stellplatz.dieser") });
    bauKosten.textContent = `${kostenText("stellplatz", platz)} ${hinweis ? t("zeichen.warnung", { text: hinweis }) : t("editor.stellplatz.mass", { kurz: m.kurz, lang: m.lang })}`;
  }

  /**
   * Zeigt die Stelle aus den Eingabefeldern (A3d-23): das gewählte Bauteil mit seinen Maßen, genau so, wie Enter es
   * bauen würde, bei "Auswählen" nur die Zelle. Ohne angeklickte Zelle oder Eingabe stehen da nur die Baukosten.
   */
  function zeigeStelle() {
    if (bauFrage) {
      const { typ, r, flaeche } = bauFrage.wunsch;
      zeichneVorschau(typ, r);
      vorschauMuster.replaceChildren();
      if (typ === "stellflaeche") zeichneMuster(vorschauMuster, musterFuer(r, flaeche));
      return;
    }
    if (!ausFeldern) return zeigeBaukosten();
    if (werkzeug === "stellplatz") {
      gezeigt = "";
      return zeigePlatzVorschau(platzAusFeldern());
    }
    const r = { x: Number(ex.value), y: Number(ey.value), b: Number(eb.value), t: Number(et.value) };
    if (werkzeug === "auswahl" || !(r.b > 0 && r.t > 0)) {
      entferneVorschau();
      if (werkzeug === "auswahl") markiereZelle(r.x, r.y);
      return zeigeBaukosten();
    }
    const rahmen = zeichneVorschau(werkzeug, r);
    gezeigt = "";
    if (werkzeug === "stellflaeche") return zeigeFlaechenVorschau(rahmen, r);
    const grund = pruefeVorschau(rahmen, werkzeug, r);
    bauKosten.textContent = kostenText(werkzeug, r) + (grund ? " " + t("zeichen.warnung", { text: baufehlerText(grund, werkzeug) }) : "");
  }
  function markiereZelle(x: number, y: number) {
    const f = hof.grundstueck.flaeche, b = Math.min(raster, f.x + f.b - x), t = Math.min(raster, f.y + f.t - y);
    if (!(b > 0 && t > 0)) return;
    marke = NS("rect", { x, y, width: b, height: t, fill: Z.auswahl, "fill-opacity": 0.2, stroke: Z.auswahl, "stroke-width": 1.5, "vector-effect": "non-scaling-stroke", "pointer-events": "none", "data-testid": "zelle" });
    svg.append(marke);
  }

  /**
   * Vorschau einer Stellplatzfläche beim Ziehen und aus den Feldern: Plätze, Gassen, Zahl und Kosten, oder der Grund, warum sie hier nicht
   * gebaut werden kann. Gerechnet wird nur bei einem neuen Rechteck auf dem Raster und ohne Analyse des Hofs; Anschluss,
   * Verschmelzen und belegte Plätze prüft erst der Bau (A3d-20).
   */
  function zeigeFlaechenVorschau(rahmen: SVGElement, r: Rechteck, freiM?: number) {
    const w = neueFlaeche(r), schluessel = [r.x, r.y, r.b, r.t, w.ohneWeg].join();
    if (schluessel === gezeigt) return;
    gezeigt = schluessel;
    const grund = pruefeVorschau(rahmen, "stellflaeche", r, w);
    vorschauMuster.replaceChildren();
    if (grund) {
      bauKosten.textContent = `${kostenText("stellflaeche", r)} ${t("zeichen.warnung", { text: freiM === undefined ? baufehlerText(grund, "stellflaeche", r, w) : keineReiheText(freiM) })}`;
      return;
    }
    const m = musterFuer(r, w);
    zeichneMuster(vorschauMuster, m);
    bauKosten.textContent = `${kostenText("stellflaeche", r)} ${plaetzeText(m, w.ohneWeg)}`;
  }

  /**
   * Verschieben mit der rechten oder mittleren Maustaste oder mit Strg und der linken, bei "Auswählen" auch nur mit der
   * linken. Bis zur Toleranz bleibt es ein Klick.
   */
  let zieht: { von: Zeigerort; ausschnitt: Rechteck; bewegt: boolean } | null = null;
  const beendeZiehen = () => {
    zieht = null;
    ansicht.classList.remove("verschiebt");
  };
  /** Umschalt mit der linken Maustaste bei "Auswählen": bis zur Toleranz ein Klick auf einen Platz, danach ein Rahmen (A3d-30). */
  let wahlRahmen: { von: [number, number]; vonZeiger: Zeigerort; bewegt: boolean } | null = null;
  const rahmenRand = NS("rect", { fill: Z.auswahl, "fill-opacity": 0.15, stroke: Z.text, "stroke-width": 1.5, "stroke-dasharray": "6 3", "vector-effect": "non-scaling-stroke", "pointer-events": "none", "data-testid": "mehrfach-rahmen" });
  const beendeRahmen = () => {
    wahlRahmen = null;
    rahmenRand.remove();
  };
  function rahmenBis(e: Zeigerort): Rechteck {
    const [x, y] = hofPunkt(e), [vx, vy] = wahlRahmen!.von;
    return { x: Math.min(x, vx), y: Math.min(y, vy), b: Math.abs(x - vx), t: Math.abs(y - vy) };
  }
  function zeigeRahmen(e: Zeigerort) {
    const { vonZeiger: v } = wahlRahmen!;
    if (!wahlRahmen!.bewegt && Math.hypot(e.clientX - v.clientX, e.clientY - v.clientY) <= cfg.zeichnung.zoom.klickToleranzPx) return;
    if (!wahlRahmen!.bewegt) svg.append(rahmenRand);
    wahlRahmen!.bewegt = true;
    const r = rahmenBis(e);
    for (const [a, w] of [["x", r.x], ["y", r.y], ["width", r.b], ["height", r.t]] as const) rahmenRand.setAttribute(a, String(w));
  }
  function waehleImRahmen(e: Zeigerort) {
    zeigeRahmen(e);
    const { von: [x, y], bewegt } = wahlRahmen!, r = rahmenBis(e);
    beendeRahmen();
    const drin = [...plaetze].filter(([, { r: p }]) => {
      if (!bewegt) return x >= p.x && x <= p.x + p.b && y >= p.y && y <= p.y + p.t;
      const mx = p.x + p.b / 2, my = p.y + p.t / 2;
      return mx >= r.x && mx <= r.x + r.b && my >= r.y && my <= r.y + r.t;
    }).map(([s]) => s);
    if (!drin.length) return bewegt ? melde(t("mehrfach.rahmenLeer")) : undefined;
    // Ein Klick auf die Grenze zweier Plätze meint nur einen
    const neu = bewegt ? drin : drin.slice(0, 1), nimmWeg = !bewegt && mehrere.has(neu[0]);
    waehleMehrere(nimmWeg ? [...mehrere].filter((s) => s !== neu[0]) : [...bisherige(), ...neu]);
  }
  el.addEventListener("keydown", (e) => {
    // In einer Auswahlliste schließt Esc nur die Liste
    if (e.key !== "Escape" || e.target instanceof HTMLSelectElement || !(wahlRahmen || mehrere.size)) return;
    e.preventDefault();
    e.stopPropagation();
    // Beim Ziehen bricht Esc nur den Rahmen ab
    if (wahlRahmen) beendeRahmen();
    else waehleMehrere([]);
  });
  svg.addEventListener("pointerdown", (e) => {
    const nurSchieben = e.button !== 0 || e.ctrlKey;
    if (!nurSchieben && e.shiftKey && werkzeug === "auswahl") {
      wahlRahmen = { von: hofPunkt(e), vonZeiger: { clientX: e.clientX, clientY: e.clientY }, bewegt: false };
      return svg.setPointerCapture(e.pointerId);
    }
    if (nurSchieben || werkzeug === "auswahl") zieht = { von: { clientX: e.clientX, clientY: e.clientY }, ausschnitt: sichtbar(), bewegt: false };
    if (nurSchieben) return svg.setPointerCapture(e.pointerId);
    verwerfeBauFrage();
    startRoh = hofPunkt(e);
    start = [amRaster(startRoh[0]), amRaster(startRoh[1])];
    startZeiger = { clientX: e.clientX, clientY: e.clientY };
    gezogen = false;
    reihenBeimZiehen = null;
    svg.setPointerCapture(e.pointerId);
    felderVorher = [ex, ey, eb, et].map((i) => i.value);
  });
  /** Ab der Toleranz ist es Ziehen und kein Klick mehr; eine Vorschau aus den Feldern weicht dann der des Rechtecks. */
  const pruefeZiehen = (e: Zeigerort) => {
    if (!start || !startZeiger || gezogen || werkzeug === "auswahl" || werkzeug === "stellplatz") return;
    if (Math.hypot(e.clientX - startZeiger.clientX, e.clientY - startZeiger.clientY) <= cfg.zeichnung.zoom.klickToleranzPx) return;
    gezogen = true;
    ausFeldern = false;
    entferneVorschau();
  };
  /** Richtung der Reihen bei der letzten Bewegung, solange eine Fläche ohne Weg gezogen wird. */
  let reihenBeimZiehen: Reihen | null = null;
  /** Rechteck vom Beginn des Ziehens bis zum Zeiger; bei einer Fläche ohne Weg mit eingerasteter Tiefe (A3d-28). */
  const rechteckAus = (p: [number, number]): { r: Rechteck; freiM?: number } => {
    if (werkzeug === "stellflaeche" && ohneWegGewaehlt() && gezogen) {
      const { platzLangM, aufstellung } = flaechenWahl();
      const z = zieheOhneWeg({ start: start!, zeiger: p, raster, platzLangM, aufstellung, grund: hof.grundstueck.flaeche, vorher: reihenBeimZiehen });
      reihenBeimZiehen = z.reihen;
      zuletztGezogen = { ...z, aufstellung };
      return z;
    }
    const q = [amRaster(p[0]), amRaster(p[1])];
    return { r: { x: Math.min(start![0], q[0]), y: Math.min(start![1], q[1]), b: Math.abs(q[0] - start![0]), t: Math.abs(q[1] - start![1]) } };
  };
  const bauteilAn = ([x, y]: [number, number]) => hof.bauteile.find((b) => x >= b.x && x <= b.x + b.b && y >= b.y && y <= b.y + b.t);
  svg.addEventListener("pointermove", (e) => {
    zeiger = { clientX: e.clientX, clientY: e.clientY };
    if (!zieht) {
      pruefeZiehen(zeiger);
      return zeigerBewegt(zeiger);
    }
    const dx = e.clientX - zieht.von.clientX, dy = e.clientY - zieht.von.clientY;
    if (!zieht.bewegt && Math.hypot(dx, dy) <= cfg.zeichnung.zoom.klickToleranzPx) return;
    zieht.bewegt = true;
    ansicht.classList.add("verschiebt");
    const a = zieht.ausschnitt, jePunkt = a.b / svg.getBoundingClientRect().width;
    setzeAusschnitt(verschiebe(a, -dx * jePunkt, -dy * jePunkt, hofGrenzen()));
  });
  /** Vorschau zum Zeiger, auch wenn sich nur der Ausschnitt darunter bewegt hat. */
  function zeigerBewegt(e: Zeigerort) {
    if (wahlRahmen) return zeigeRahmen(e);
    // Bei offener Rückfrage bleibt die Vorschau an der Stelle, nach der gefragt ist
    if (bauFrage) return;
    if (werkzeug === "stellplatz") {
      // Der Platz folgt dem Zeiger ohne gedrückte Taste; über einem Bauteil wählt der Klick aus, dort gibt es keine Vorschau
      const p = hofPunkt(e);
      ausFeldern = false;
      return bauteilAn(p) ? zeigeBaukosten() : zeigePlatzVorschau(platzUmPunkt(hof, p, einzelMass(), raster, k.ctx));
    }
    if (!start || !gezogen || werkzeug === "auswahl") return;
    const { r, freiM } = rechteckAus(hofPunkt(e));
    const rahmen = zeichneVorschau(werkzeug, r);
    if (werkzeug !== "stellflaeche") return;
    setzeFelder([r.x, r.y, r.b, r.t]);
    zeigeFlaechenVorschau(rahmen, r, freiM);
  }
  svg.addEventListener("pointerleave", () => {
    zeiger = null;
    if (werkzeug === "stellplatz" && !bauFrage) zeigeBaukosten();
  });
  svg.addEventListener("pointercancel", () => {
    beendeRahmen();
    beendeZiehen();
    verwerfeBauFrage();
    start = startRoh = null;
    ausFeldern = false;
    entferneVorschau();
  });
  // Die mittlere Taste startet sonst das automatische Scrollen, die rechte öffnet das Menü des Browsers
  svg.addEventListener("mousedown", (e) => {
    if (e.button === 0) return;
    e.preventDefault();
    ansicht.focus({ preventScroll: true });
  });
  svg.addEventListener("contextmenu", (e) => e.preventDefault());
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (zieht?.bewegt) return;
    zeiger = { clientX: e.clientX, clientY: e.clientY };
    setzeAusschnitt(zoome(sichtbar(), hofPunkt(e), radFaktor(e, cfg.zeichnung.zoom), hofGrenzen()));
    // Taste schon gedrückt, aber noch nicht bewegt: Das Verschieben beginnt am neuen Ausschnitt
    if (zieht) zieht = { von: zeiger, ausschnitt: sichtbar(), bewegt: false };
  }, { passive: false });
  // WebKit (Safari, Desktop-App auf macOS) meldet Aufziehen nicht als Rad, sondern mit eigenen Ereignissen und dem Maßstab seit Beginn
  let massstab = 1;
  for (const typ of ["gesturestart", "gesturechange"])
    svg.addEventListener(typ, (e) => {
      e.preventDefault();
      const g = e as Event & Zeigerort & { scale: number };
      if (typ === "gesturechange" && g.scale > 0) setzeAusschnitt(zoome(sichtbar(), hofPunkt(g), g.scale / massstab, hofGrenzen()));
      massstab = typ === "gesturestart" || !(g.scale > 0) ? 1 : g.scale;
    });
  ansicht.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const a = sichtbar(), w = cfg.zeichnung.zoom;
    const pfeil = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (pfeil) setzeAusschnitt(verschiebe(a, pfeil[0] * a.b * w.verschiebenAnteil, pfeil[1] * a.t * w.verschiebenAnteil, hofGrenzen()));
    else if (e.key === "+" || e.key === "=") zoomeMitte(w.knopfStufe);
    else if (e.key === "-") zoomeMitte(1 / w.knopfStufe);
    else if (e.key === "0") setzeAusschnitt(null);
    else return;
    e.preventDefault();
  });
  svg.addEventListener("pointerup", (e) => {
    if (wahlRahmen) return waehleImRahmen(e);
    const verschoben = zieht?.bewegt ?? false;
    beendeZiehen();
    if (verschoben) start = startRoh = null;
    pruefeZiehen(e);
    if (!start || !startRoh) return;
    const p = hofPunkt(e);
    const { r, freiM } = rechteckAus(p);
    const einzeln = werkzeug === "stellplatz";
    const roh = einzeln ? p : startRoh;
    start = startRoh = null;
    entferneVorschau();
    if (einzeln && !bauteilAn(p)) {
      const { platz } = platzUmPunkt(hof, p, einzelMass(), raster, k.ctx);
      [ex.value, ey.value] = [String(platz.x), String(platz.y)];
      zeigeBaukosten();
      return versucheBau(platz);
    }
    const baut = gezogen && r.b > 0 && r.t > 0;
    // Gezogen, aber ohne Rechteck: Die Felder bekommen ihre Werte von vor dem Ziehen zurück
    if (baut) setzeFelder([r.x, r.y, r.b, r.t]);
    else if (gezogen && werkzeug === "stellflaeche") setzeFelder(felderVorher);
    if (baut) {
      zeigeBaukosten();
      return freiM === undefined ? versucheBau(r) : melde(keineReiheText(freiM));
    }
    const bauteil = bauteilAn(roh);
    // Klick auf eine freie Zelle: Sie wird die Stelle für "Bauen mit Eingabe" (A3d-23). Außerhalb des Grundstücks bleibt alles, wie es ist
    const zelle = gezogen || einzeln || bauteil ? null : zelleAn(roh, raster, hof.grundstueck.flaeche);
    if (zelle) [ex.value, ey.value] = zelle.map(String);
    if (zelle || bauteil) ausFeldern = !!zelle;
    if (!ausFeldern) zeigeBaukosten();
    ausgewaehlt = bauteil?.id ?? null;
    // Klick auf einen Platz einer Stellplatzfläche zeigt Weg und Zeit (Konzept)
    ausgewaehlterPlatz = null;
    for (const fl of analyse.flaechen.values()) {
      const pl = fl.muster.plaetze.find((q) => roh[0] >= q.x && roh[0] <= q.x + q.b && roh[1] >= q.y && roh[1] <= q.y + q.t);
      if (pl && waehlbar(fl, pl)) ausgewaehlterPlatz = `${fl.id}:${pl.nr}`;
    }
    zeichne();
    // Gleich die Maße tippen; Enter baut
    if (zelle && werkzeug !== "auswahl") {
      eb.focus();
      eb.select();
    }
  });

  const texte = geloestTexte(beimOeffnen);
  if (texte.length) melde(texte.join(" "), true);
  zeichne();
  zeichnePlan();
  zeigeBaukosten();
  (werkzeuge.querySelector("input") as HTMLInputElement).focus();
}
