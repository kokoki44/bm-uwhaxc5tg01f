import raw from "./config.json";
import ferienRaw from "./schulferien.json";

type Farben = Record<
  | "hintergrund" | "wasser" | "gruen" | "gebaeude" | "gebaeudeRand" | "strasseRand"
  | "autobahn" | "hauptstrasse" | "nebenstrasse" | "grenze" | "haltestelle" | "standort",
  string
>;

export interface RoadsConfig {
  busHighways: string[];
  defaultSpeedKmh: Record<string, number>;
  fallbackSpeedKmh: number;
  maxspeedNamed: Record<string, number>;
  ampelZuschlagS: number;
  kreuzungZuschlagS: number;
}

export interface StopsConfig {
  fangradiusM: number;
  gleichAbstandToleranzM: number;
  aufLinieToleranzM: number;
  verkehrsseite: "rechts" | "links";
  dublettenRadiusM: number;
}

export interface DemandConfig {
  zellgroesseM: number;
  mindestflaecheM2: number;
  wohnflaecheProEinwohnerM2: number;
  wohnanteilGeschossflaeche: number;
  nebengebaeude: string[];
  nebenAmenity: string[];
  wohngebaeude: string[];
  geschosseStandard: Record<string, number>;
  flaecheProArbeitsplatzM2: Record<string, number>;
  landnutzungWohnen: string[];
  landnutzungArbeit: Record<string, string>;
  unbekanntWohnanteil: number;
  poiKategorien: Record<string, Record<string, string[]>>;
}

export interface Config {
  sim: { tickRealMs: number; maxCatchUpTicks: number; speeds: number[]; startSpeed: number };
  map: {
    center: [number, number];
    zoom: number;
    minZoom: number;
    maxZoom: number;
    zoomGebaeude: number;
    zoomNebenstrassen: number;
    zoomServicewege: number;
    zoomHaltestellen: number;
    backgroundColor: string;
    farben: Farben;
  };
  roads: RoadsConfig;
  stops: StopsConfig;
  demand: DemandConfig;
  world: { teilungAbEinwohnern: number };
  /** Kommt beim Laden so lange kein Fortschritt, bietet das Ladefenster einen neuen Versuch an (A3d-33). */
  start: { hinweisOhneFortschrittS: number };
  setup: {
    startkapitalStandard: number;
    startkapitalMin: number;
    startkapitalMax: number;
    firmennameMaxLaenge: number;
    firmenfarbeStandard: string;
  };
  storage: { saveVersion: number; databaseName: string; indexedDbStore: string; autosaveSlot: string; autosaveSekunden: number };
  data: { norderstedtPath: string };
  grundstueck: GrundstueckConfig;
  betriebshof: BetriebshofConfig;
  catalog: CatalogConfig;
  optionen: OptionenConfig;
  fahrzeugmarkt: FahrzeugmarktConfig;
  personal: PersonalConfig;
  linien: LinienConfig;
  dienste: DiensteConfig;
}

/** Dienstplan (Etappe 3c-1). Die Regeln selbst stehen im Regelwerk (`regelwerk/<land>.json`), hier nur Spielwerte. */
export interface DiensteConfig {
  /** Kennung der Regelwerk-Datei (Land). */
  regelwerk: string;
  /** Vorbereitung vor jedem Ausrücken (Abfahrtkontrolle), Arbeitszeit (A3c-3). */
  vorbereitungS: number;
  /** Abschluss am Dienstende (Abrechnung), Arbeitszeit (A3c-3). */
  abschlussS: number;
  /** Weg zwischen Betriebshof und Ablösestelle je Richtung, Arbeitszeit (A3c-4). */
  wegS: number;
  /** Ab dieser Unterbrechung zwischen zwei Dienststücken ist der Dienst ein geteilter Dienst (A3c-6). */
  geteiltAbS: number;
  /** Beginnt ein Dienst vor dieser Stunde, ist er ein Frühdienst, sonst ein Spätdienst (A3c-7). */
  fruehdienstBisH: number;
  nummerMaxLaenge: number;
}

/** Tagesart eines Fahrplans: Werktag, Samstag, Sonn- und Feiertag, jeweils ohne und mit Schulferien. */
export type PlanTag = "werktag" | "werktagFerien" | "samstag" | "samstagFerien" | "sonnFeiertag" | "sonnFeiertagFerien";
export const PLAN_TAGE: readonly PlanTag[] = ["werktag", "werktagFerien", "samstag", "samstagFerien", "sonnFeiertag", "sonnFeiertagFerien"];

export interface LinienConfig {
  nummerMaxLaenge: number;
  nameMaxLaenge: number;
  /** Alle Zeiten auf diese Schrittweite (Konzept: 10 Sekunden). */
  rundungS: number;
  abschnittMinS: number;
  /** Zuschlag für Bremsen und Anfahren je Haltestellenabschnitt. */
  haltZuschlagS: number;
  hoechstgeschwindigkeitKmh: number;
  standzeitStandardS: number;
  standzeitMaxS: number;
  wendezeitStandardS: number;
  wendezeitMaxS: number;
  taktMinMin: number;
  taktMaxMin: number;
  /** Beginn des Betriebstags (Stunde); Fahrten davor gehören zum Vortag. */
  betriebstagBeginnH: number;
  gegenhaltestelleRadiusM: number;
  /** Busse über dieser Länge bekommen auf engen Straßenklassen eine Warnung. */
  engLaengeM: number;
  engKlassen: string[];
  /** Wendekreisdurchmesser, ab dem das Wenden in einer Sackgasse eine Warnung gibt. */
  wendekreisMaxM: number;
  farben: string[];
  /** Faktor auf die reine Fahrzeit je Tagesart: [von Stunde, bis Stunde, Faktor]. */
  verkehrsfaktor: Record<PlanTag, [number, number, number][]>;
  /** Vorlagen für den Takt: [von Stunde, bis Stunde, Takt in Minuten]. */
  taktVorlage: Record<"werktag" | "samstag" | "sonnFeiertag", [number, number, number][]>;
  routenCacheGroesse: number;
  /** Zellgröße des räumlichen Index beim Einrasten neuer Haltestellen und Wegpunkte. */
  fangZelleM: number;
  /** Vorgabe für eine neue Zeile im Takteditor (Beginn, Dauer, Takt), wenn es noch keine Zeile gibt. */
  neueTaktzeile: { vonH: number; dauerMin: number; taktMin: number };
  /** Voreingestellte Abfahrt der Fahrzeitprobe im Varianteneditor (Stunde). */
  probeStunde: number;
  /** Zoom auf eine Linie beim Öffnen des Editors: Rand neben den Fenstern, kleinste freie Breite, größter Zoom. */
  zoom: { randPx: number; mindestBreitePx: number; maxZoom: number };
  /** Suchweite für "weiter Richtung <nächste Haltestelle>" in Suche und Listen (Meter auf dem Netz). */
  richtungSucheM: number;
}

/** Optionsdatei (Ausstattung beim Neukauf), wie der Katalog nur gelesen. */
export interface OptionenConfig {
  fileName: string;
  sheetName: string;
  /** Wert der Spalte freischaltung für Optionen ohne Forschung. */
  frei: string;
}

export interface FahrzeugmarktConfig {
  batterieAufpreisEurKwh: number;
  /** Welche Werte der Katalogspalte region zu Gemeinden eines Landes passen (Land aus dem ISO-Code der Region). */
  regionenNachLand: Record<string, string[]>;
  /** Fahrzeugarten, die (noch) nicht kaufbar sind. */
  ausgeschlosseneFahrzeugarten: string[];
  flottennummer: { schema: string; start: number };
  kennzeichen: {
    schema: string;
    buchstaben: string;
    buchstabenMin: number;
    buchstabenMax: number;
    zahlMin: number;
    zahlMax: number;
    /** Unterscheidungszeichen, wenn der Kreisschlüssel der Startgemeinde unbekannt ist. */
    ersatzKreis: string;
    kreisNachSchluessel: Record<string, string>;
  };
  haendlerAbschlag: number;
  umlackierenEur: number;
  inspektionEur: number;
  /** HU-Intervall, wenn der Katalog keines nennt. */
  huMonateStandard: number;
  /** Restwert am Ende der Lebensdauer (Anteil am Neupreis). */
  restwertMin: number;
  /** Preisanteil, der nicht vom Zustand abhängt: Faktor = Basis + (1 − Basis) × Zustand. */
  zustandPreisBasis: number;
  gebraucht: GebrauchtConfig;
}

export interface GebrauchtConfig {
  angebote: number;
  laufzeitWochenMin: number;
  laufzeitWochenMax: number;
  mindestAlterJahre: number;
  kmJeJahr: number;
  kmStreuung: number;
  zustandAbnahmeUeberLebensdauer: number;
  zustandAbschlagJeZuverlaessigkeitspunkt: number;
  zustandStreuung: number;
  zustandMin: number;
  zustandSpanne: number;
  batterieZustandEnde: number;
  batterieZustandMin: number;
  batterieSpanne: number;
  preisStreuung: number;
  assistentenPflichtAbBaujahr: number;
  assistentenAnteilVorher: number;
  palette: string[];
}

export type PersonalArt = "fahrer" | "mechaniker" | "buero" | "kontrolle" | "reinigung" | "kundenservice";

export interface PersonalConfig {
  arten: PersonalArt[];
  /** Marktlohn je Personalart und Erfahrungsstufe (Index 0 = Stufe 1), Euro je Stunde. */
  marktlohnEurH: Record<PersonalArt, number[]>;
  /** Stufe n gilt ab so vielen Jahren Erfahrung (Index 0 = Stufe 1). */
  stufeAbJahren: number[];
  wochenstundenMin: number;
  wochenstundenMax: number;
  wochenstundenStandard: number;
  /** Wochen je Monat für den Monatslohn (TV-N SH § 7). */
  wochenFaktor: number;
  arbeitgeberAnteil: number;
  /** Jahressonderzahlung bei Vollzeit (wochenstundenMax), anteilig bei Teilzeit. */
  jahressonderzahlungEur: number;
  probezeitMonate: number;
  kuendigung: {
    probezeitWochen: number;
    bisEinJahrMonate: number;
    abEinJahrWochen: number;
    /** [ab Jahren Betriebszugehörigkeit, Monate Frist zum Quartalsende] */
    staffelJahreMonate: [number, number][];
  };
  bewerbung: {
    laufzeitTage: number;
    wartezeitTageMin: number;
    wartezeitTageMax: number;
    mittelBeiMarktlohn: Record<PersonalArt, number>;
    lohnExponent: number;
    hoechstens: number;
    stufenGewichte: number[];
    /** Stufen mehr je 100 % über dem Marktlohn (10 heißt: je 10 % eine Stufe). */
    stufenJeLohnanteil: number;
  };
  zufriedenheitStart: [number, number];
  gesundheitStart: [number, number];
  /** Spanne der Erfahrungsjahre von Bewerbern in der letzten Stufe (ab deren Schwelle). */
  erfahrungSpanneLetzteStufe: number;
  /** Qualifikationen, die jeder Fahrer hat (Führerschein Klasse D, Berufskraftfahrer-Qualifikation). */
  fahrerQualifikationen: string[];
  einweisungen: string[];
  einweisungAnteilBasis: number;
  einweisungAnteilJeStufe: number;
  fachrichtungen: string[];
}

export interface GrundstueckConfig {
  /** OSM-Landnutzung, aus der Standorte für Betriebshöfe entstehen. */
  landnutzung: string[];
  bodenpreisMinEurM2: number;
  bodenpreisMaxEurM2: number;
  /** Umkreis, in dem Einwohner und Arbeitsplätze die Lage (und damit den Preis) bestimmen. */
  dichteRadiusM: number;
  mindestflaecheM2: number;
  mindestSeiteM: number;
  hoechstflaecheM2: number;
  /** Größtes erlaubtes Verhältnis lange zu kurze Seite des Grundstücks (10 heißt 1 zu 10). */
  maxSeitenverhaeltnis: number;
  anbindungSuchradiusM: number;
  /** Abstand der Messpunkte entlang der Grenze einer Fläche für die Anbindung. */
  anbindungStuetzabstandM: number;
  /** Zellgröße des räumlichen Index der Straßenabschnitte. */
  indexZelleM: number;
  lageSuchschrittM: number;
  startBreiteM: number;
  startTiefeM: number;
}

export interface BauteilConfig {
  /** Mindestmaß der kurzen und der langen Seite in m (Rechteck darf gedreht sein). */
  minA: number;
  minB: number;
  /** Mindestmaß folgt aus dem kleinsten Bus im Katalog plus Rangierraum und Seitenabstand. */
  nachBus?: boolean;
  /** Feldgröße für Arbeitsplätze oder Zapfsäulen. */
  feldA?: number;
  feldB?: number;
  kostenEurM2: number;
  farbe: string;
}

export interface BetriebshofConfig {
  raster: number[];
  rasterStandard: number;
  zukaufStandardM: number;
  /** Darstellung im Editor: Rand um das Grundstück, Höchstzahl Rasterlinien, Farben. */
  zeichnung: {
    randAnteil: number;
    randMinM: number;
    maxRasterLinien: number;
    /** Größte Schrift der Bauteilnamen auf dem Bildschirm, damit sie vergrößert nichts verdecken. */
    schriftHoechstPx: number;
    /**
     * Zoom der Draufsicht (A3d-22): kleinster Ausschnitt an der kurzen Seite in m, Stufe je Knopfdruck, Stufe je 100
     * Bildpunkte am Mausrad, Bildpunkte je Zeile, höchstens gewertete Bildpunkte je Ereignis, Verstärkung beim Aufziehen
     * mit zwei Fingern, Anteil des Ausschnitts je Pfeiltaste, Bewegung in Bildpunkten, die noch als Klick gilt.
     */
    zoom: Record<"minAusschnittM" | "knopfStufe" | "radStufe" | "radZeilePx" | "radHoechstPx" | "aufziehenFaktor" | "verschiebenAnteil" | "klickToleranzPx", number>;
    /** Aufhellung nicht erreichbarer Plätze einer Stellplatzfläche und Deckkraft ihrer Nummern (A3d-28). */
    unerreichbarDeckkraft: number;
    farben: Record<"grund" | "grundRand" | "raster" | "bauteilRand" | "text" | "torRand" | "nichtVerbunden" | "auswahl" | "weg" | "geplant" | "station", string>;
  };
  seitenabstandM: number;
  rangierraumM: number;
  zufahrtMinM: number;
  gegenverkehrAbM: number;
  gebaeudeKontaktMinM: number;
  /** Planen im Editor: so viele Schritte lassen sich höchstens zurücknehmen, sie stehen mit im Spielstand (A3d-24). */
  planSchritteMax: number;
  /** So viele Busse nennt die Leiste des Editors, wenn sie den Kauf sperren; die übrigen als Zahl. */
  planBusseGenannt: number;
  /** Einzelner Stellplatz: größte Lücke zu Fahrweg oder Tor, bis zu der er sich unter dem Zeiger bündig anlegt (A3d-21). */
  stellplatzEinrastenM: number;
  /** Bauteil-Verbund: gemeinsame Kante, ab der zwei Rechtecke gleichen Typs ein Bauteil werden (Konzept: 1 m, A3d-1). */
  verbundKontaktMinM: number;
  /** Typen, die zu einem Verbund verschmelzen (A3d-2). Stellplatz, Ladeplatz, Tor und Fahrweg verschmelzen nie. */
  verbundTypen: string[];
  /** Stellplatzfläche: Breite der Fahrgassen neuer Flächen (A3d-8) und der Flächen ohne gespeicherte Breite (`gassenbreiteAltM`, A3d-27), dazu der Bus für die Platzgröße "Standard", Vorgabe bei leerem Fuhrpark: 13,5 m, Höchstlänge zweiachsiger Kraftomnibusse (A3d-7). */
  stellflaeche: { gassenbreiteM: number; gassenbreiteAltM: number; standardBus: { laengeM: number; breiteM: number } };
  /** Kleinste Seite einer Fahrfläche, auf der ein Bus vorwärts wenden kann (Wendemöglichkeit). */
  wendeflaecheMinM: number;
  hofGeschwindigkeitKmh: number;
  waschDurchsatzProStunde: number;
  betankungMin: number;
  abrissErstattung: number;
  /** Einbau einer Ladestation am Platz, unabhängig von der Leistung (A3d-25). Beim Ladeplatz steckt sie im Preis je m². */
  ladestationEur: number;
  ladeleistungKw: { min: number; max: number; standard: number };
  lagereinheitenProM2: number;
  pausenraumGrundM2: number;
  pausenraumM2ProPerson: number;
  kuecheM2ProPlatz: number;
  toiletteM2ProKabine: number;
  /** ASR A4.1: [bis Beschäftigte, nötige Toiletten], aufsteigend. */
  toilettenNachBeschaeftigten: [number, number][];
  /** ASR A4.1: über der Tabelle eine Toilette mehr je so viele weitere Beschäftigte. */
  toilettenBeschaeftigteJeWeitere: number;
  bauteile: Record<string, BauteilConfig>;
}

export interface CatalogConfig {
  fileName: string;
  sheetName: string;
  columnCount: number;
  /** Blatt mit den Regeln je Spalte (Pflicht, erlaubte Werte, Verhalten wenn leer). */
  spaltenBlatt: string;
  /** Blatt mit den Ersatzwerten je Klasse (Bauart und Antrieb). */
  standardwerteBlatt: string;
  /** Zeile mit den Spaltennamen im Blatt Standardwerte. */
  standardwerteKopfZeile: number;
  /** Ohne diese Felder ist eine Zeile nicht nutzbar (Identität, Länge und Breite). */
  pflichtFuerNutzung: string[];
  /** Erlaubte relative Abweichung zwischen gerechneter Formel und Wert in der Datei. */
  formelToleranz: number;
  /** Schritt der wählbaren Batteriegrößen, wenn ein Bereich ohne eigenen Schritt angegeben ist. */
  batterieStandardSchrittKwh: number;
}

export interface FerienEintrag {
  name: string;
  von: string;
  bis: string;
}
export interface SchulferienConfig {
  quellen: Record<string, { url: string; stand: string; titel: string }>;
  ferien: Record<string, FerienEintrag[]>;
}

/** Prüft die Konfiguration beim Laden, damit fehlende Werte sofort auffallen. */
export function validateConfig(c: unknown): Config {
  const cfg = c as Config;
  const bad = (msg: string): never => {
    throw new Error(`Konfiguration ungültig: ${msg}`);
  };
  if (!cfg?.sim || !(cfg.sim.tickRealMs > 0)) bad("sim.tickRealMs");
  if (!Array.isArray(cfg.sim.speeds) || !cfg.sim.speeds.includes(cfg.sim.startSpeed)) bad("sim.speeds/startSpeed");
  if (cfg.sim.speeds.length !== 6 || cfg.sim.speeds[0] !== 0) bad("sim.speeds: Pause und fünf Stufen (Tasten 1 bis 5)");
  if (!(cfg.sim.maxCatchUpTicks >= 1)) bad("sim.maxCatchUpTicks");
  if (!cfg.map || cfg.map.center?.length !== 2 || !cfg.map.farben) bad("map");
  if (!cfg.roads || !(cfg.roads.fallbackSpeedKmh > 0) || !(cfg.roads.ampelZuschlagS >= 0)) bad("roads");
  for (const [k, v] of Object.entries(cfg.roads.defaultSpeedKmh)) if (!(v > 0)) bad(`roads.defaultSpeedKmh.${k}`);
  if (!cfg.stops || !(cfg.stops.fangradiusM > 0)) bad("stops.fangradiusM");
  if (!cfg.demand || !(cfg.demand.zellgroesseM > 0) || !(cfg.demand.wohnflaecheProEinwohnerM2 > 0)) bad("demand");
  if (!(cfg.world?.teilungAbEinwohnern > 0)) bad("world.teilungAbEinwohnern");
  if (!(cfg.start?.hinweisOhneFortschrittS > 0)) bad("start.hinweisOhneFortschrittS");
  if (!cfg.setup || !(cfg.setup.startkapitalMin > 0)) bad("setup");
  if (!(cfg.storage?.saveVersion >= 1)) bad("storage.saveVersion");
  if (!cfg.storage.databaseName || !cfg.storage.indexedDbStore) bad("storage.*");
  if (!cfg.data?.norderstedtPath) bad("data.norderstedtPath");
  if (!cfg.catalog?.fileName || cfg.catalog.columnCount !== 63) bad("catalog");
  if (!(cfg.catalog.batterieStandardSchrittKwh > 0)) bad("catalog.batterieStandardSchrittKwh");
  const g = cfg.grundstueck;
  if (!g || !(g.bodenpreisMinEurM2 > 0) || !(g.bodenpreisMaxEurM2 >= g.bodenpreisMinEurM2)) bad("grundstueck.bodenpreis");
  if (!(g.mindestflaecheM2 > 0) || !(g.hoechstflaecheM2 >= g.mindestflaecheM2) || !(g.mindestSeiteM > 0)) bad("grundstueck.flaechen");
  if (!(g.maxSeitenverhaeltnis >= 1)) bad("grundstueck.maxSeitenverhaeltnis");
  const b = cfg.betriebshof;
  if (!b || !b.raster?.length || b.raster.some((r) => !(r >= 1) || !Number.isInteger(r)) || !b.raster.includes(b.rasterStandard)) bad("betriebshof.raster (ganze Meter, kleinste Stufe 1 m)");
  if (Math.min(...b.raster) !== 1) bad("betriebshof.raster: kleinste Rastergröße 1 m");
  if (!(b.hofGeschwindigkeitKmh > 0) || !(b.abrissErstattung >= 0 && b.abrissErstattung <= 1)) bad("betriebshof");
  if (!(b.ladestationEur >= 0)) bad("betriebshof.ladestationEur");
  if (!(b.wendeflaecheMinM > 0)) bad("betriebshof.wendeflaecheMinM");
  if (!Number.isInteger(b.planSchritteMax) || b.planSchritteMax < 1) bad("betriebshof.planSchritteMax");
  if (!Number.isInteger(b.planBusseGenannt) || b.planBusseGenannt < 1) bad("betriebshof.planBusseGenannt");
  if (!(b.stellplatzEinrastenM >= 0)) bad("betriebshof.stellplatzEinrastenM");
  if (!(b.verbundKontaktMinM > 0) || !Array.isArray(b.verbundTypen) || b.verbundTypen.some((x) => ["tor", "fahrweg", "stellplatz", "ladeplatz"].includes(x))) bad("betriebshof.verbund");
  const sf = b.stellflaeche;
  if (!sf || !(sf.gassenbreiteM >= b.zufahrtMinM) || !(sf.gassenbreiteAltM >= b.zufahrtMinM) || !(sf.standardBus?.laengeM > 0) || !(sf.standardBus?.breiteM > 0)) bad("betriebshof.stellflaeche");
  for (const typ of ["tor", "fahrweg", "stellplatz", "halle", "werkstatt", "waschanlage", "lager", "buero", "tankstelle", "ladeplatz", "toilette", "kueche", "pausenraum", "stellflaeche"]) {
    const bt = b.bauteile?.[typ];
    if (!bt || !(bt.kostenEurM2 >= 0) || !/^#[0-9a-f]{6}$/i.test(bt.farbe) || (!bt.nachBus && !(bt.minA > 0 && bt.minB >= bt.minA))) bad(`betriebshof.bauteile.${typ}`);
  }
  if (!cfg.optionen?.fileName || !cfg.optionen.sheetName || !cfg.optionen.frei) bad("optionen");
  const m = cfg.fahrzeugmarkt;
  if (!m || !(m.batterieAufpreisEurKwh >= 0) || !(m.haendlerAbschlag >= 0 && m.haendlerAbschlag < 1)) bad("fahrzeugmarkt");
  if (!(m.restwertMin >= 0 && m.restwertMin <= 1) || !(m.zustandPreisBasis >= 0 && m.zustandPreisBasis <= 1)) bad("fahrzeugmarkt.restwert");
  const gb = m.gebraucht;
  if (!gb || !(gb.angebote >= 1) || !(gb.laufzeitWochenMin >= 1 && gb.laufzeitWochenMax >= gb.laufzeitWochenMin) || !gb.palette?.length) bad("fahrzeugmarkt.gebraucht");
  if (!(m.kennzeichen?.buchstaben?.length > 0) || !(m.kennzeichen.zahlMax >= m.kennzeichen.zahlMin)) bad("fahrzeugmarkt.kennzeichen");
  const p = cfg.personal;
  if (!p?.arten?.length || p.stufeAbJahren?.[0] !== 0) bad("personal");
  for (const a of p.arten) {
    const l = p.marktlohnEurH[a];
    if (!l?.length || l.length > p.stufeAbJahren.length || l.some((x) => !(x > 0))) bad(`personal.marktlohnEurH.${a}`);
    if (!(p.bewerbung.mittelBeiMarktlohn[a] >= 0)) bad(`personal.bewerbung.mittelBeiMarktlohn.${a}`);
  }
  if (!(p.wochenstundenMin > 0 && p.wochenstundenMax >= p.wochenstundenMin)) bad("personal.wochenstunden");
  if (p.bewerbung.stufenGewichte.length !== p.stufeAbJahren.length) bad("personal.bewerbung.stufenGewichte");
  if (!cfg.storage.autosaveSlot || !(cfg.storage.autosaveSekunden > 0)) bad("storage.autosave");
  const l = cfg.linien;
  if (!l || !(l.nummerMaxLaenge >= 1) || !(l.nameMaxLaenge >= 1) || !(l.rundungS > 0) || !(l.abschnittMinS >= l.rundungS) || !(l.haltZuschlagS >= 0)) bad("linien");
  if (!(l.hoechstgeschwindigkeitKmh > 0) || !(l.standzeitMaxS >= l.standzeitStandardS && l.standzeitStandardS >= 0)) bad("linien.standzeit");
  if (!(l.wendezeitMaxS >= l.wendezeitStandardS && l.wendezeitStandardS >= 0)) bad("linien.wendezeit");
  if (!(l.taktMinMin >= 1 && l.taktMaxMin >= l.taktMinMin) || !(l.betriebstagBeginnH >= 0 && l.betriebstagBeginnH < 24)) bad("linien.takt");
  if (!l.farben?.length || l.farben.some((f) => !/^#[0-9a-f]{6}$/i.test(f))) bad("linien.farben");
  for (const tag of PLAN_TAGE) {
    const b = l.verkehrsfaktor?.[tag];
    // Lückenlos von 0 bis 24 Uhr, kein Faktor unter 1 (sonst wären Busse schneller als erlaubt)
    if (!b?.length || b[0][0] !== 0 || b[b.length - 1][1] !== 24 || b.some((x, i) => !(x[2] >= 1) || !(x[1] > x[0]) || (i > 0 && b[i - 1][1] !== x[0]))) bad(`linien.verkehrsfaktor.${tag}`);
  }
  if (!(l.fangZelleM > 0) || !(l.probeStunde >= 0 && l.probeStunde < 24)) bad("linien.fangZelleM/probeStunde");
  if (!l.zoom || !(l.zoom.randPx >= 0) || !(l.zoom.mindestBreitePx > 0) || !(l.zoom.maxZoom > 0)) bad("linien.zoom");
  if (!(l.richtungSucheM > 0)) bad("linien.richtungSucheM");
  const nz = l.neueTaktzeile;
  if (!nz || !(nz.dauerMin > 0) || !(nz.taktMin >= l.taktMinMin && nz.taktMin <= l.taktMaxMin) || !(nz.vonH >= l.betriebstagBeginnH && nz.vonH < 24 + l.betriebstagBeginnH)) bad("linien.neueTaktzeile");
  for (const [tag, v] of Object.entries(l.taktVorlage ?? {})) if (v.some((x) => !(x[1] > x[0]) || !(x[2] >= l.taktMinMin && x[2] <= l.taktMaxMin))) bad(`linien.taktVorlage.${tag}`);
  const d = cfg.dienste;
  if (!d) bad("dienste");
  for (const k of ["vorbereitungS", "abschlussS", "wegS", "geteiltAbS"] as const) if (!(Number.isInteger(d[k]) && d[k] >= 0 && d[k] % l.rundungS === 0)) bad(`dienste.${k}`);
  if (!(d.fruehdienstBisH > 0 && d.fruehdienstBisH < 24 + l.betriebstagBeginnH) || !(d.nummerMaxLaenge > 0) || !/^[a-z]{2}$/.test(d.regelwerk)) bad("dienste.fruehdienstBisH/nummerMaxLaenge/regelwerk");
  return cfg;
}

/** Prüft die Schulferientabellen: gültige Daten, Beginn nicht nach Ende, Quelle je Region. */
export function validateSchulferien(c: unknown): SchulferienConfig {
  const f = c as SchulferienConfig;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  for (const [region, liste] of Object.entries(f.ferien ?? {})) {
    if (!f.quellen?.[region]) throw new Error(`Schulferien ${region}: Quelle fehlt`);
    for (const e of liste) {
      if (!iso.test(e.von) || !iso.test(e.bis) || e.von > e.bis) throw new Error(`Schulferien ${region}: ${e.name} ${e.von}`);
    }
  }
  return f;
}

export const config: Config = validateConfig(raw);
export const schulferien: SchulferienConfig = validateSchulferien(ferienRaw);
