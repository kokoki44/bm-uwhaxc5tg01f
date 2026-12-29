# Fortschritt

## Etappe 0: Projektgerüst und Testinfrastruktur (freigegeben von Koko)

Fertig:
- Projektgerüst: Vite, TypeScript, MapLibre GL, Tauri 2 für die Desktop-App.
- Simulation als Web Worker mit festem Takt (`src/sim`), Pause und Zeitraffer-Stufen.
- Speicherschnittstelle mit SQLite (Desktop) und IndexedDB (Browser), Versionsprüfung (`src/storage`).
- Zentrale Konfiguration (`src/config/config.json`) und Sprachdatei Deutsch (`src/i18n/de.json`).
- Testdatensatz Norderstedt mit Quellenangabe nach ODbL (`public/data/norderstedt`).
- Fahrzeugkatalog wird gelesen, 63 Spaltennamen werden geprüft, Hash-Test (Datei nur gelesen).
- Tests mit `npm test`: Einzeltests, Rauchtest-Grundgerüst, Oberflächentest der Web-Version.
- GitHub-Workflow (`.github/workflows/ci.yml`): Bau und Test auf Windows und macOS, Web-Version auf GitHub Pages, Test der Pages-Adresse. Bau und Veröffentlichung in getrennten Jobs.
- README mit Einrichtung für Windows und macOS, `npm test` meldet fehlenden Browser verständlich.

## Etappe 1: Karte, Welt und Zeit (freigegeben von Koko, Nachträge vom 25.11.2026 eingearbeitet)

Bestätigte Abnahmekriterien (Koko, 24.11.2026; Kriterien 4 und 8 am 25.11.2026 angepasst):

1. Norderstedt lädt offline: Der Test sperrt das Netz und lädt nur den Datensatz im Projekt. Kein Test fragt Overpass live ab.
2. Das Straßennetz entsteht aus dem Auszug mit Geschwindigkeit je Abschnitt (maxspeed, sonst Standardwert je Straßenklasse aus der Konfiguration), Einbahnstraßen (auch Kreisverkehre) und Abbiegeregeln. Nur Straßen, die ein Bus befahren darf, gehören zum Busnetz. Ampeln werden eingelesen und im Straßennetz gespeichert, mit pauschalem Zeitzuschlag aus der Konfiguration.
3. Routing zwischen zwei Haltestellen liefert eine Route auf dem Straßennetz. Die Route ist zusammenhängend, nicht kürzer als die Luftlinie, respektiert Einbahnstraßen und Abbiegeverbote (geprüft an einem kleinen Testnetz mit bekanntem Ergebnis und an echten Haltestellenpaaren in Norderstedt), und die Fahrzeit ergibt sich aus Länge und Geschwindigkeit.
4. Haltestellen aus OSM sind eingelesen, jede ist einem Straßenabschnitt zugeordnet, die Anzahl liegt in einem plausiblen Bereich. Dank eines Randes von 2 km mit Busstraßen liegen alle Haltestellen im zusammenhängenden Netz (Ausnahmen nur mit Begründung in annahmen.md).
5. Das Nachfragegitter ist nicht leer. Zellen tragen geschätzte Einwohner und Arbeitsplätze aus Gebäudeflächen und Landnutzung sowie Orte von Interesse. Einwohner und Arbeitsplätze liegen in den Zielkorridoren aus annahmen.md. Die Berechnung ist deterministisch.
6. Die Gemeindegrenze aus OSM wird erkannt. Der Schwellenwert für die Teilung in Subdivisionen steht in der Konfiguration: Norderstedt wird nicht geteilt, mit künstlich niedrigem Schwellenwert im Test schon.
7. Der Kalender kennt Uhrzeit, Wochentag, Feiertage, Schulferien und Jahreszeit. Feiertage werden per Regel für alle 16 Bundesländer berechnet und für mehrere Bundesländer und Jahre an bekannten Tagen geprüft. Schulferien aus amtlichen Tabellen für Schleswig-Holstein und Hamburg.
8. Die Zeit läuft in festen Schritten und steht bei Pause still. Pause, 1-, 10-, 60-, 240- und 600-fach sind über Bedienelemente und Tasten (Leertaste, 1 bis 5) wählbar. Ein Spieltag dauert bei 60-fach 24 Minuten, bei 240-fach 6 Minuten und bei 600-fach 2,4 Minuten. Der Worker schafft 600-fach ohne Stocken (Messung im Browsertest).
9. Der Einrichtungsdialog nimmt Startgemeinde, Startkapital, Firmenname und Firmenfarbe entgegen und prüft sie. Danach lädt das Spiel die Welt mit Fortschrittsanzeige, ohne dass die Oberfläche einfriert. Alle Texte stehen in der Sprachdatei.
10. Die Karte zeigt Straßen nach Bedeutung, Gebäude, Grün, Wasser und Haltestellen. Verschieben und Zoomen funktionieren. Ein Oberflächentest mit Screenshot prüft das auf Windows und macOS.
11. Alles ist mit der Tastatur bedienbar, Informationen stehen nicht nur in Farbe.
12. Der Rauchtest hat den Schritt "Gemeinde wählen" als echten Schritt. Alle bisherigen Tests bleiben grün, der Workflow ist auf Windows, macOS und für die Pages-Adresse grün.

Fertig:
- Datensatz Norderstedt neu geladen (Abbiegeverbote, Ampeln, Knotenlisten, Wasser, Grün), Skript `npm run daten:norderstedt`, Prüfsumme und Quellenangabe.
- Welt (`src/world`): Verwaltungsgrenzen und Bundesland, Straßennetz mit Einbahnstraßen, Abbiegeregeln, Ampeln und Kreuzungen, Routing, Haltestellen mit Zuordnung zum Netz, Nachfragegitter, Gebiete mit Schwellenwert für Subdivisionen, Datenstruktur für Konzessionen und Aufträge.
- Kalender (`src/calendar`): Feiertage per Regel für alle 16 Länder, Schulferien SH und HH aus amtlichen Tabellen (`src/config/schulferien.json`), Tagesart, Jahreszeit.
- Oberfläche: Einrichtungsdialog, Ladeanzeige (Welt-Worker), Kopfleiste mit Kontostand, Datum und Uhrzeit, Zeitsteuerung, Hilfe-Fenster, Haltestellen-Fenster, Tastenkürzel, Kartenstil.

Nachträge nach der Freigabe (25.11.2026):
- Datensatz mit 2 km Rand (nur Busstraßen), alle 259 Haltestellen im zusammenhängenden Netz.
- Geschwindigkeitsstufen 1, 10, 60, 240, 600 auf den Tasten 1 bis 5, Messung bei 600-fach.
- Statuszeile nur als Testansicht, F3 schaltet sie ein und aus.
- Fahrzeugkatalog v19 übernommen (gegenüber v18 nur ein Anleitungstext geändert), Hash neu gesetzt.
- Neue Regeln in CLAUDE.md (Dateikodierung, Subagenten).

Geändert gegenüber Konzept: nichts. Das Konzept (`docs/konzept.md`) wurde von Koko aktualisiert und ist im Repository.

## Etappe 2: Fahrzeugkatalog und Betriebshof (freigegeben von Koko am 25.11.2026, Nachträge eingearbeitet)

Stand vor Beginn: Git-Tag `etappe-1-fertig`. Freigegebener Stand: Git-Tag `etappe-2-fertig` (Commit mit Kokos Konzeptfassung vom 25.11.2026).

Bestätigte Abnahmekriterien (Koko, 25.11.2026):

1. Katalog einlesen: in App und Web direkt aus der xlsx-Datei, nie verändert. Spalten nach Namen. Fehlende, falsche oder verschobene Spaltennamen und eine falsche Spaltenzahl werden mit Text gemeldet. Geprüft mit fehlerhaften Testdateien.
2. Werte prüfen nach Blatt "Spalten" (Pflicht, erlaubte Werte, Verhalten wenn leer). Leere Felder aus "Standardwerte" der Klasse. Zeilen ohne Identität oder ohne Länge und Breite werden mit Zeilennummer gemeldet und nicht genutzt.
3. Formelspalten: gesamtplaetze und verbrauch_datenblatt_kwh_100km rechnet das Spiel selbst, das Ergebnis stimmt mit der Datei überein.
4. Standortwahl: Grundstücke aus Gewerbe- und Industrieflächen der freigeschalteten Gemeinde mit Preis je m², verfügbarer Fläche und Anbindung. Zentrale Lagen nachweislich teurer als Randlagen.
5. Grundstückskauf bucht den Preis ab. Zukauf bis höchstens 10 Hektar, mehr wird abgelehnt.
6. Editor als eigene Ansicht, Raster wählbar (kleinste 1 m), alle Bauteile sofort baubar, Mindestmaße aus der Konfiguration, keine Überlappung, nur innerhalb des Grundstücks.
7. Baukosten je m² je Bauteil, Abriss erstattet die Hälfte, keine Bauzeit.
8. Kapazitäten je Bauteil, die Zahl der Stellplätze begrenzt den Fuhrpark.
9. Layout-Gültigkeit: ohne Zufahrt ungültig, nicht verbundene Bauteile ungültig, Bus erreicht jeden Stellplatz, Warnungen bei Sackgassen und fehlender Zufahrt, für den Betrieb nötig: Tor, Stellplatz, Werkstatt, Büro.
10. Wege im Hof: Weglänge und Fahrzeit auf dem Raster, Hofgeschwindigkeit in der Konfiguration, Pauschalwerte für hohen Zeitraffer.
11. Draufsicht aus flachen Farbflächen, je Bauteiltyp Farbe plus Symbol, Tastaturbedienung, Oberflächentest mit Screenshot.
12. Rauchtest "Betriebshof bauen" als echter Schritt, alle Tests und Workflow grün inklusive Pages-Adresse.
13. Zustand des Betriebshofs (Grundstück, Bauteile, Layout) lässt sich als Datenstruktur speichern und laden und ergibt dasselbe Layout.

Festlegungen von Koko (25.11.2026), sollen laut Koko auch im Konzept stehen:
- Startgrundstück: Rechteck in der OSM-Fläche, vom Spieler gewählt, mindestens Mindestgröße. Die verfügbare Fläche begrenzt nur das Startgrundstück. Zukauf verlängert eine gewählte Seite, auch über die OSM-Fläche hinaus, bis 10 ha, zum Preis der Lage.
- Bus passt auf Stell- oder Ladeplatz, wenn Länge plus Rangierraum und Breite plus Seitenabstand hineinpassen. Funktion "passt Bus X auf Stellplatz Y" ist vorbereitet, die Prüfung beim Kauf kommt in 3a.
- Halle: Plätze nebeneinander, jeder von der Stirnseite erreichbar, keine Blockabstellung.
- Werkstatt: Arbeitsplätze = volle Felder 5 × 15 m.
- Kauf und Bau nur bei ausreichendem Kontostand.
- Tor an die nächste Busstraße.
- Alle Bauteile sofort baubar, keine Ausbaustufen.
- Prüfanzeige im Editor: Klick auf Stellplatz zeigt Weg vom Tor und Fahrzeit.
- Katalogfehler: Fenster beim Start nur bei Fehlern, zusätzlich in der Testansicht.

Fertig:
- Fahrzeugkatalog (`src/catalog`): alle Blätter lesen, Kopfzeile, Werteprüfung nach Blatt Spalten, Standardwerte, Formelspalten, Batterieoptionen. Fehlerfenster beim Start, Zusammenfassung in der Testansicht (F3). Subagent.
- Standorte (`src/world/standorte.ts`): Gewerbe- und Industrieflächen mit Preis nach Lage, Anbindung, Vorschlag für die Lage; Startgrundstück prüfen und kaufen; Tor-Anbindung.
- Betriebshof (`src/depot`): Datenmodell, Bauen, Abriss, Zukauf, Ladeleistung, Mindestmaße, Prüfung des Layouts, Kapazitäten, Fuhrparkgrenze, Wege auf dem Raster, Pauschalwerte, Speichern und Laden.
- Oberfläche: Standortliste und Grundstücksfenster (`src/ui/standortwahl.ts`), Standorte auf der Karte, Editor (`src/ui/editor.ts`), Knopf "Betriebshof" in der Kopfleiste, Hilfe ergänzt.
- Tests: `tests/katalog.test.ts`, `tests/betriebshof.test.ts`, `tests/standorte.test.ts`, `tests/texte.test.ts`, Rauchtest-Schritt "Betriebshof bauen", Oberflächentest `e2e/betriebshof.spec.ts`.

Unabhängige Prüfung (Subagent, 25.11.2026): alle 13 Kriterien erfüllt, keine Erfindungen, keine Gedankenstriche. Behoben nach der Prüfung (mit Regressionstests): Wege nutzten Durchgänge schmaler als 3,5 m; Anbindung nur an den Ecken der Fläche gemessen; Zukauf an der Torseite ohne Warnung; feste Farben und Werte im Editor (jetzt in der Konfiguration); Einheiten und Zeichen außerhalb der Sprachdatei; leere Kopfzelle wurde ohne Namen gemeldet; Tastaturauswahl über die Bauteilliste ungetestet.

Nachträge nach der Freigabe (25.11.2026), Antworten von Koko auf die offenen Fragen:
- Konzept: Kokos Fassung vom 25.11.2026 (Festlegungen zum Betriebshof, Kernzyklus ohne Ausbaustufen, Seitenverhältnis) ist committet.
- Seitenverhältnis des Grundstücks höchstens 1 zu 10 bei Startgrundstück und Zukauf, mit Meldung; die Zukauf-Anzeige nennt den kleineren Höchstwert aus Fläche und Seitenverhältnis (A2-33).
- Standortliste unverändert: alle Gewerbe- und Industrieflächen, OSM-Gebäude auf dem Grundstück zählen nicht.
- Batteriebereich ohne Schritt: Standardschritt 50 kWh, das Maximum bleibt wählbar (A2-30). Hinweis zum leeren Batterieschritt nur bei einem Bereich (jetzt 184 statt 235 Elektro-Hinweise).
- verbrauchseinheit wird gegen "Liter, kWh, kg" geprüft, Abweichung ist ein Hinweis.
- Ein Layout muss ein zusammenhängendes Netz sein, mehrere Tore im selben Netz sind erlaubt; getrennte Netze sind ein Fehler (A2-32).
- Warnung bei Fahrwegen mit Stellplätzen ohne Wendemöglichkeit, Layout bleibt gültig (A2-31). Das Beispiel-Layout hat deshalb zwei Tore als Durchfahrt, die Summe bleibt 1.319.620 € bzw. 1.615.620 €.
- baujahr_von leer: Regel für den Gebrauchtmarkt als A2-34 festgehalten, gebaut wird sie in 3a. Die 16 fehlenden Standardwerte für fiktive Busse bleiben bis Etappe 7a liegen.
- Altas Novus Cityline und Ecoline bleiben gemeldet und ungenutzt, bis Koko die Länge ergänzt.

Prüfung der Nachträge (Subagent): alle Vorgaben erfüllt. Behoben mit Regressionstest: Die Meldung "getrennte Netze" hing am zuletzt gebauten Tor statt am kleineren Netz; ein Zukauf, der ein schon zu schmales Grundstück verbessert, wurde abgelehnt. Offen als Frage: Die Wendemöglichkeit wird über das Netz der Rechtecke erkannt. Zwei Tore direkt nebeneinander oder drei Fahrwege, die sich an einer Einmündung gegenseitig berühren, gelten dadurch als Rundweg, obwohl ein Bus dort nicht wenden kann.

Ebenfalls behoben (Regressionstest): Der Oberflächentest "600-fach" schlug auf macOS fehl, weil die Messung begann, bevor der Worker umgestellt hatte. Der Welttest bekam für den Aufbau der Welt dasselbe Zeitlimit wie der Standorttest.

Geändert gegenüber Konzept: nichts.

## Etappe 3a: Fahrzeugmarkt und Personal (freigegeben von Koko am 25.11.2026)

Stand vor Beginn: Git-Tag `etappe-2-fertig`. Freigegebener Stand: Git-Tag `etappe-3a-fertig`.

Nachträge nach der Freigabe (25.11.2026): Arbeitgeberanteil auf die Jahressonderzahlung bestätigt. Batteriebereich ohne Schritt, der kleiner als der Standardschritt ist, bietet nur das Maximum (A3-33, Yutong U12 LE nur 466 kWh, Regressionstest). Detailansicht: Modellreihe als Überschrift, Variante als Zusatz; in Listen "Reihe, Variante". A3-20 bis A3-32 bestätigt. Konzept mit Kokos Festlegungen zu Kauf, Ausstattung und Lohn (25.11.2026) committet.

Bestätigte Abnahmekriterien (Koko, 25.11.2026):
1. Neukauf: Liste der neu kaufbaren Modelle (im_neukauf = ja, nur Fahrzeugart Bus), filterbar nach Hersteller, Bauart und Antrieb. Zeilen mit gleichem Hersteller, Modellfamilie und Modell erscheinen als ein Modell mit wählbarer Variante. Die Ansicht zeigt die Daten aus dem Katalog.
2. Konfiguration: Batteriegröße (nur Elektro), Lackierung (Standard Firmenfarbe), Bestuhlung, Spiegelart, weitere Ausstattung aus der Optionsdatei. Preis = neupreis_eur plus Aufpreise, laufend angezeigt, geprüft gegen Handrechnung.
3. Kauf nur mit freiem Platz, auf den der Bus passt (Stellplatz nach passtBus, Hallenplatz nach Busgröße), und ausreichendem Kontostand, sonst lesbare Meldung ohne Buchung. Der Neukauf bucht genau den Preis ab und stellt den Bus sofort auf einen freien Platz. Die gewählte Batteriegröße bestimmt Preis und Platzzahl, geprüft gegen Handrechnung an einem MAN-Modell.
4. Jeder gekaufte Bus bekommt automatisch Flottennummer und Kennzeichen (vorläufig aus dem Kreisschlüssel der Startgemeinde und einem Zufallsrest).
5. Gebrauchtmarkt: Angebote aus dem Katalog, auch eingestellte Modelle, passend zu Region und Zeitraum (A2-34). Jedes Angebot zeigt Modell, Baujahr, Laufleistung, Preis, Restzeit der HU, Konfiguration, Lackierung des Vorbesitzers und den Zustand als Spanne (Elektro auch Batteriezustand). Mit fester Zufallszahl immer dieselben Angebote.
6. Preis aus Neupreis, Wertverlust nach Alter und Zustand, Streuung; geprüft gegen Handrechnung.
7. Die Angebote erneuern sich wöchentlich, geprüft über einen Wochenwechsel der Spielzeit.
8. Inspektion gegen Gebühr zeigt den genauen Zustand. Gebrauchtkauf mit denselben Bedingungen wie Neukauf, der Bus startet mit seinem Zustand. Umlackieren gegen Bezahlung.
9. Fahrzeugliste mit Flottennummer, Modell, Baujahr, Zustand und Platz; im Editor stehen die Busse als kleine Rechtecke auf ihren Plätzen.
10. Personal: Ausschreibung für alle sechs Personalarten; nach einer Wartezeit erscheinen Bewerber, Zahl und Erfahrung hängen vom Lohn im Verhältnis zum Marktlohn ab (Test mit fester Zufallszahl). Einstellen ergibt eine Person mit Namen, Personalart, Lohn, Arbeitszeit, Erfahrung, Zufriedenheit, Gesundheit und Qualifikationen.
11. Probezeit und Kündigungsfrist: Der Spieler kann kündigen, der Lohn läuft bis zum Ende der Frist.
12. Lohn je Personalart und Erfahrungsstufe pro Stunde (Marktlohn nach TV-N SH in der Konfiguration). Abbuchung am Monatsende, anteilig bei Eintritt oder Austritt im Monat; das Konto darf dadurch ins Minus. Test: eine eingestellte Person kostet genau den erwarteten Betrag.
13. Wochenwechsel und Monatsende werden aus der Spielzeit auch bei 600-fach genau einmal ausgelöst.
14. Menüleiste am Rand mit Fahrzeuge, Fahrzeugmarkt, Personal und Betriebshof, alles per Tastatur, Texte in der Sprachdatei.
15. Fuhrpark, Angebote, Ausschreibungen und Personal lassen sich als Datenstruktur speichern und laden und ergeben denselben Zustand.
16. Rauchtest mit den echten Schritten "Bus kaufen" und "Fahrer einstellen", Oberflächentest mit Screenshot, alle Tests und Workflow grün inklusive Pages-Adresse.
17. Verkauf an den Händler: Wert ohne Streuung abzüglich Abschlag, der Bus verschwindet aus der Flotte, der Platz ist wieder frei, im Spielstand abgebildet; ein Test prüft Betrag und Platz.

Fertig:
- Zufall mit Startwert (`src/game/zufall.ts`), Konfiguration (`optionen`, `fahrzeugmarkt`, `personal`), Kreisschlüssel der Gemeinde, Monatsaddition im Kalender.
- Optionsdatei `optionen.xlsx` mit Leser und Prüfung der Spalten (`src/catalog/optionen.ts`, Subagent). Batteriegrößen als eigenes kleines Modul ohne Excel-Leser.
- Fuhrpark (`src/fleet`): Plätze im Hof, Neukauf mit Konfiguration, Plätze und Preis nach Batterie, Wert, Verkauf, Umsetzen, Umlackieren, Kennzeichen, Flottennummer, Gebrauchtmarkt mit Inspektion, Speichern und Laden, Abriss belegter Plätze gesperrt.
- Personal (`src/personal`, Subagent): Lohntabelle, Ausschreibung, Bewerber, Einstellen, Kündigung, Stufenaufstieg, Monatslohn, Speichern und Laden.
- Spielzustand und Zeitereignisse (`src/game/spiel.ts`): Wochenwechsel und Monatsende genau einmal.
- Oberfläche: Menüleiste am linken Rand, Fenster Fahrzeugmarkt (Neukauf, Gebrauchtmarkt), Fahrzeuge, Personal; Busse im Editor; Fehler der Optionsdatei im Startfenster und in F3; Hilfe ergänzt.
- Tests: `tests/fuhrpark.test.ts`, `tests/spiel.test.ts`, `tests/optionen.test.ts`, `tests/personal.test.ts`, Ergänzungen in `tests/betriebshof.test.ts` und `tests/texte.test.ts`, Rauchtest mit "Bus kaufen" und "Fahrer einstellen", Oberflächentest `e2e/markt.spec.ts` mit drei Screenshots.
- Nachtrag Etappe 2 (Antwort 15): Durchfahrt nur bei mindestens 27 m Torabstand, Rundweg nur wenn er eine Fläche umschließt und im Netz einen Kreis bildet.
- Annahmen A3-1 bis A3-32 in `annahmen.md` (A3-20 bis A3-32 warten auf Bestätigung).

Unabhängige Prüfung (Subagent, 25.11.2026): keine erfundenen Funktionen, keine Gedankenstriche, Annahmen passen zum Code. Behoben nach der Prüfung (mit Regressionstests): Abriss belegter Plätze ohne Test; Scheintest zum HU-Datum; schwacher Speichertest der Ausschreibungen; Ecken-Kontakt galt als Rundweg; Zahlen im Code (Erfahrungsspanne, Fahrerqualifikationen, HU-Standard); Laden kaputter Fuhrpark-Daten warf falsche Fehler und prüfte Kennzeichen, Plätze und Modelle nicht; gemischte Reihen öffneten die falsche Variante; Gebrauchtangebote zeigten die Standardausstattung nicht; Lackierung und Auswahl nur über Farbe; Neuzeichnen beim Tageswechsel zerstörte Eingaben und Bestätigungen; Personaltabelle ohne Zufriedenheit, Gesundheit, Qualifikationen und Erfahrung; abgelaufene Angebote noch kaufbar; Bewerber erschienen erst zum Tageswechsel; Testzugang im normalen Spiel; doppelte Formeln; Batterieeinheiten bei Maximum ohne volles Vielfaches.

Ebenfalls behoben (Regressionstest): Der Oberflächentest aus Etappe 1 prüfte die Pause, bevor der Worker angehalten hatte (im Workflow kam auf Windows und macOS noch ein Takt dazu).

Offene Fragen an Koko:
1. Arbeitgeberanteil auf die Jahressonderzahlung: Gerechnet wird (Bruttolohn + Sonderzahlung / 12) × 1,22, also der Arbeitgeberanteil auch auf die Sonderzahlung (sachlich richtig, A3-18). Bestätigen?
2. Yutong U12 LE hat einen Batteriebereich von 465 bis 466 kWh ohne Schritt; nach der Regel A2-30 sind beide Größen wählbar (1 kWh für 700 €). Katalogwert prüfen?
3. Annahmen A3-20 bis A3-32 bestätigen.

Geändert gegenüber Konzept: nichts.

## Etappe 3b: Linien und Fahrplan (freigegeben von Koko am 26.11.2026, Nachträge eingearbeitet)

Kriterien, Antworten F1 bis F16 und Annahmen A3b-1 bis A3b-14 von Koko am 25.11.2026 bestätigt (mit Ergänzungen: Route nach kürzester Fahrzeit, Meldung ohne Route, Zuschläge nicht mit dem Faktor multipliziert, minimaler Autosave, Beispiellinie; Faktoren nie unter 1).

Fertig:
- Haltestellen: vorhandene aus OSM, neue per Klick oder Kartenmitte (Fangradius 60 m, rechte Fahrbahnseite, nur in freigeschalteten Gebieten, kostenlos), Umbenennen im Haltestellenfenster, Löschen ungenutzter neuer Haltestellen. Suche mit Straße und Fahrtrichtung (`src/linien/linien.ts`, `src/linien/fangen.ts`, `src/ui/linien.ts`, `src/ui/perlen.ts`).
- Linie als Perlenkette: Nummer (eindeutig, höchstens 6 Zeichen), Name, Farbe, aktiv/inaktiv; Haltestellen und Wegpunkte per Karte, Suche oder Kartenmitte; Route nach kürzester Fahrzeit über Busstraßen mit Einbahnstraßen und Abbiegeverboten; Lücken werden an der Stelle gemeldet, die Linie bleibt gespeichert (`src/linien/strecke.ts`).
- Varianten: Hin und Rück aus der Grundlinie (Rück mit Gegenhaltestellen), jede einzeln bearbeitbar (eigene Route, ⇄ Haltestelle ersetzen), Kurzläufer als Teilstrecke, eigene Wendezeit, Standzeit je Haltestelle.
- Fahrzeiten automatisch aus Länge, erlaubter Geschwindigkeit (höchstens 80 km/h), Verkehrsfaktor nach Tagesart und Uhrzeit, Ampeln, Kreuzungen und Halt-Zuschlag, je Abschnitt auf 10 s gerundet (`src/linien/fahrplan.ts`).
- Takt je Variante und Tagesart (sechs Tagesarten, Ferien nur auf Wunsch eigen), Vorlagen, Fahrten verschieben, streichen, wiederherstellen und zusätzlich einfügen; Änderungen bleiben bei neuer Berechnung, verwaiste werden verworfen und gemeldet.
- Busbedarf je Linie und Tagesart durch Verkettung zu Umläufen, Warnung bei zu wenigen Bussen je Linie und im Fuhrpark, Ausrückzeit je Umlauf (`src/linien/plan.ts`).
- Bus zuweisen (Stammlinie) mit Warnung nach Länge und Wendekreis, Meldung bei fehlendem Wendekreis (`src/linien/pruefung.ts`); Busse im Betriebshof-Editor in der Linienfarbe mit Liniennummer; Fahrzeugdetail zeigt die Linie.
- Tagesart eines Datums mit Betriebstag ab 4 Uhr (`src/linien/tagesart.ts`), in der Linienliste als "Heute gilt".
- Berechnung im Simulations-Worker: Das Straßennetz geht beim Start einmal hinüber, danach Anfragen ohne Netzzugriff, deterministisch (`src/sim/worker.ts`, `src/sim/client.ts`).
- Spielstand mit Version 2 und Migration vom Stand 3a (Version 1), geprüft mit SQLite und IndexedDB (`src/game/spielstand.ts`, `src/linien/speichern.ts`). Minimaler Autosave alle 10 s und beim Verlassen, "Weiterspielen" im Einrichtungsdialog.
- Oberfläche: Menüpunkt "Linien", Linienliste, Linieneditor, Varianteneditor mit Takt und Fahrzeitprobe, Fahrplan mit Umläufen, Linien in ihrer Farbe auf der Karte (inaktive gestrichelt), Hervorhebung der bearbeiteten Variante. Schriftgrößen der neuen Ansichten relativ.

Tests: `tests/linien.test.ts` (Handrechnungen Fahrzeit, Kurzläufer, Busbedarf, Routen, Takt, Tagesart), `tests/linien-norderstedt.test.ts` (Beispiellinie auf dem echten Netz), `tests/spielstand.test.ts` (beide Speicher, Migration), Rauchtest mit "Linie anlegen", "Takt setzen", "Fahrplan erzeugen", "Bus zuweisen" und Laden des ganzen Spielstands, Oberflächentest `e2e/linien.spec.ts` mit Screenshots und Neuladen.

Unabhängige Prüfung (Subagent, 25.11.2026): kein Fehler, der ein Kriterium bricht; Handrechnungen nachgerechnet, Annahmen passen zum Code, keine Gedankenstriche, UTF-8 ohne BOM. Behoben nach der Prüfung (Regressionstests in `tests/linien-pruefung.test.ts` und `tests/spiel.test.ts`): gespeicherte Netzanschlüsse wurden beim Laden nicht gegen die Karte geprüft; Verkauf nahm den Bus nur in der Oberfläche aus der Linie; Gegenhaltestelle konnte in einem gesperrten Gebiet liegen; Ersetzen erlaubte dieselbe Haltestelle doppelt; verwaiste neue Haltestelle bei gescheitertem Einfügen; Fehler des Workers blieben unbemerkt (jetzt Hinweis in der Linienliste); Zahlen im Code (neue Taktzeile, Probezeit, Zellgröße) und in Texten (60 m, 4 Uhr) jetzt aus der Konfiguration; Einheit und Symbole außerhalb der Sprachdatei; "Es fehlen 1 Busse" jetzt "Es fehlt 1 Bus"; fehlende Tests für die Prüfung der Verkehrsfaktoren, zusätzliche Fahrten, Kreuzungszuschlag und eigenen Ferientakt; zwei Füllaussagen in Tests entfernt. Annahmen ergänzt: A3b-21 (Halt-Zuschlag bei der Ausrückfahrt), A3-32 (Testzugang speichert), A3b-29 bis A3b-31.

Geändert gegenüber Konzept: nichts. Annahmen A3b-15 bis A3b-31 mit der Freigabe bestätigt (A3b-23 mit Rückfrage vor dem Überschreiben).

Nachträge zur Freigabe (26.11.2026):
- Lücken: Linienliste und Kopf des Linieneditors nennen deutlich die Varianten, die wegen einer Lücke keine Fahrten erzeugen (A3b-34). Oberflächentest mit einem Wegpunkt, dessen Anschluss beim Laden wegfällt.
- Erschließungswege: nachgerechnet, keine Änderung nötig. Im Busnetz sind nur Erschließungswege mit bus oder psv freigegeben (60 Abschnitte, alle freigegeben), alle 259 Haltestellen in beide Richtungen erreichbar, Haltestellen und Hofanschluss unverändert, Beispiellinie gleich (A3b-32, Regressionstest in `tests/linien-norderstedt.test.ts`).
- Gegenhaltestelle bleibt bei 100 m, Wendekreis bleibt wie gebaut (Nachtrag zu A3b-12: 12,5 m Außenradius nicht recherchiert).
- Autosave: Ein neues Spiel fragt vor dem Überschreiben nach, Vorgabe Abbrechen (A3b-23, Regressionstest in `e2e/linien.spec.ts`).
- Karte: Beim Öffnen einer Linie zoomt die Karte auf die Linie, neben den Fenstern sichtbar (A3b-33, Tests in `tests/linien-pruefung.test.ts` und `e2e/linien.spec.ts`).
- Fahrtrichtung in der Suche: Die Richtung des Straßenstücks an der Haltestelle ist geographisch richtig, die Segeberger Chaussee knickt am Kirchenweg von etwa 15° auf etwa 55° ab. Ein längeres Straßenstück ändert daran nichts. Nicht geändert, Vorschlag im Bericht.

Anleitung Beispiellinie (berichtigt): Linien, Nummer 1, "Linie anlegen". In der Suche nacheinander "Harksheide, Wilhelm-Busch-Platz" und "Harksheide, Kielort" mit "Segeberger Chaussee, Fahrtrichtung Osten" und "Glashütte, Glashütter Kirchenweg" mit "Segeberger Chaussee, Fahrtrichtung Nordosten" einfügen. "Hin- und Rückrichtung aus der Grundlinie erzeugen", in beiden Richtungen Takt 06:00 bis 20:00 alle 20 min. Erwartung Werktag 7 Uhr: Hin 6:30 min, Rück 6:40 min, 84 Fahrten, 2 Busse.

Tag `etappe-3b-fertig` auf dem grünen Stand 3b481b2 gesetzt (26.11.2026).

## Etappe 3c-1: Dienste und Regelwerk (freigegeben von Koko am 26.11.2026, Tag etappe-3c-1-fertig auf 3d77cc3)

Bei der Freigabe: A3c-15 bis A3c-29 bestätigt; Schalter für die strengere Lesart der "ununterbrochenen Lenkzeit" in `regelwerk/de.json` (`lenkSechstel.lesart`) ergänzt; neue Konzeptfassung (Stellplatzfläche mit Anbindung in Fahrwegbreite, Hof-Vorlagen und Planungsassistent nicht Teil von 3d) übernommen.

Von Koko am 26.11.2026 bestätigt: Teilung in 3c-1 (Dienste, Regelwerk, freie Fahrten) und 3c-2 (Wochenplan je Fahrer, Regeln über mehrere Tage), die 15 Abnahmekriterien von 3c-1, F1 bis F12 mit den Empfehlungen, Annahmen A3c-1 bis A3c-14. Nachträge vor dem Bau: Regelwerk gegen die Originaltexte prüfen, A3c-1 als vereinfachende Annahme kennzeichnen, Fahrtrichtung in der Suche als "weiter Richtung <nächste Haltestelle>". Neue Konzeptfassung (3c-1, 3c-2, 3d, Bauteil-Verbund, Stellplatzfläche, Hof-Vorlagen) in docs/ übernommen.

Fertig (gebaut, wartet auf Kokos Freigabe):
- Regelwerk als Datei je Land (`regelwerk/de.json`) mit Quelle, Fundstelle und Sinn je Regel, Prüfung beim Start mit Fehlerfenster wie bei der Optionsdatei (`src/dienste/regelwerk.ts`, `src/dienste/laden.ts`). Gegen die Originaltexte geprüft.
- Dienste je Tagesart aus Dienststücken (zusammenhängende Teile von Umläufen), Aufbau mit Vorbereitung, Ausrücken, Fahrten, Wendezeiten, Wegen, Pausen, Einrücken, Abschluss; Prüfung von Ablauf, Lenkzeitunterbrechung (FPersV Nr. 2, Nr. 1, VO Art. 7), Tageslenkzeit, Arbeitszeit, Ruhepausen mit Abgeltung nach TV-N SH, Tarifwarnungen, Dienstart (`src/dienste/pruefung.ts`, `src/dienste/dienste.ts`).
- Prüfung im Simulations-Worker, freie Fahrten je Linie und Tagesart; Einrückfahrt im Linienplan (`src/linien/plan.ts`).
- Oberfläche: Menüpunkt "Dienste" mit Zeitleiste der Umläufe (belegt in Linienfarbe, frei schraffiert), Dienstliste, Dienst-Editor ohne Maus bedienbar ("Ganzen Umlauf übernehmen", "Umlauf bis zur Ablösung", "Rest des Umlaufs in neuen Dienst"), Befunde mit Regel, Wert, Grenze und Quelle; freie Fahrten in Linienliste und Fahrplan, Einrücken im Fahrplan (`src/ui/dienste.ts`, `src/ui/dienstbereich.ts`).
- Spielstand Version 3 mit Migration vom Stand 3b (leerer Dienstplan), beide Speicher getestet.
- Fahrtrichtung in Suche und Haltestellenfenster: "Straße, weiter Richtung <nächste Haltestelle>" (`src/linien/richtung.ts`).

Tests: `tests/dienste.test.ts` (Handrechnungen und Grenzfälle aller Regeln), `tests/dienste.leistung.ts` (1.000 Dienste, läuft in `npm test` allein), `tests/dienste-norderstedt.test.ts` (Beispiel D1, D2, D3 auf dem echten Netz), `tests/spielstand.test.ts` (Version 3, Migration 2 nach 3), Rauchtest mit "Dienst anlegen", Oberflächentest `e2e/dienste.spec.ts` mit Screenshots und reinem Tastaturdurchlauf.

Unabhängige Prüfung (Subagent, 26.11.2026): kein Fehler, der ein Kriterium ganz bricht; Regeln stimmen mit den Normtexten und Annahmen überein. Behoben mit Regressionstests: Klick in der Zeitleiste wirkte nach dem Ersetzen des Editors nicht mehr; "Neuer Dienst" und "Bearbeiten" verwarfen einen Entwurf mit ungespeicherten Änderungen ohne Hinweis; "Umlauf bis zur Ablösung" nahm den ersten freien Bereich statt des Bereichs vor der Ablösung; "Rest des Umlaufs" nahm das letzte Stück im Array statt des zeitlich letzten; fehlendes Leerzeichen in der Haltestellensuche; aneinandergrenzende Stücke ergaben eine Pause statt Wendezeit; Variante ohne Start oder Ziel galt still als Betriebshof; Feld "hart" ohne Wirkung bei Abgeltung und Nachtarbeit entfernt; Ausnahme 9,5 h im Tarif ergänzt; leere Stücke und zu lange Nummern beim Laden abgelehnt; fehlende Grenzfälle (Abgeltung genau ein Sechstel, 6:00 h am Stück, 9:00 h Arbeit, Teilungen über echte Pausen, VO 15 dann 30, Tarifwarnungen, Nachtdienst genau 2:00 h, Teilung 1:59:50 h). Beim Testen selbst gefunden: Nach einer Änderung der Dienstnummer zeigte Esc keinen neuen Hinweis.

## Etappe 3d: Betriebshof-Ausbau (in Arbeit)

Von Koko am 28.11.2026 bestätigt: Abnahmekriterien 1 bis 15 (Kriterium 12 mit Kokos Änderung: Stellplatzflächen verschmelzen nur zu genau einem Rechteck), Annahmen A3d-1 bis A3d-18. Bau in zehn Schritten mit je einem Commit: Annahmen und Konfiguration; Verbund mit Lager und Räumen; Werkstatt und Tankstelle; Halle; Stellplatzfläche mit Speichern; Anbindung und Wege; Platzzuweisung und Abriss; Editor; Nachtrag Haltestellensuche; Rauchtest und Browsertest.

Gebaut (Commits 3ad74e1 bis 91ec1bc):

1. Annahmen A3d-1 bis A3d-18 und Konfiguration (`betriebshof.verbundKontaktMinM`, `verbundTypen`, `stellflaeche`, Bauteil `stellflaeche`).
2. Verbund-Erkennung bei der Analyse (Kante ab 1 m, Ecke zählt nicht), Grundregel "größerer Wert aus Verbund und Summe der Teile", Lager und Räume.
3. Werkstatt und Tankstelle im Verbund (Felder auf dem 1-m-Raster), Mindestmaß im Verbund. Von Koko entschieden: A3d-19, ein Anbau darf kleiner als das Mindestmaß sein.
4. Halle im Verbund (Streifen über alle Zufahrtskanten), Busse im Hallen-Verbund (A3d-18) mit Umzug beim Teilabriss.
5. Stellplatzfläche: Muster ab der Nordwestecke, Kosten 120 €/m², Spielstand Version 4, Betriebshof Version 2, Migration alter Stände.
6. Anbindung der Fahrgassen, Gassen im Wegenetz, Weg und Fahrzeit zu jedem Platz, Pauschalwerte.
7. Platzzuweisung (kleinster passender Platz), Platznummern, Umsetzen, Teilabriss, Änderung von Platzgröße und Aufstellung, A3d-17.
8. Editor: Werkzeug Stellplatzfläche mit Platzgröße und Aufstellung, Vorschau der Plätze, Verbund-Umriss, Teileliste nach Verbund, Hinweis "nicht verschmolzen", Klick auf einen Platz zeigt den Weg, alles per Tastatur bedienbar.
9. Nachtrag Haltestellensuche: "weiter Richtung" ohne Ortsteil, solange der Name eindeutig ist (Nachtrag bei A3c-26). Nach Kokos Entscheidung erwartet `e2e/linien.spec.ts` den neuen Text.
10. Rauchtest mit dem Schritt "Stellplatzfläche bauen", Browsertest `e2e/hofausbau.spec.ts` mit Screenshots.

Tests: `tests/verbund.test.ts`, `tests/stellflaeche.test.ts`, `tests/spielstand.test.ts` (Version 4, Migration von 3c-1), Regressionstest in `tests/linien-norderstedt.test.ts`, Rauchtest, `e2e/hofausbau.spec.ts`. Der Versionstest prüft nach Kokos Entscheidung die aktuelle Speicherversion.

Unabhängige Prüfung (Subagent, nur lesend, Bereich 7c3b802 bis 91ec1bc). Behoben, je mit Regressionstest in `tests/pruefung3d.test.ts`:

- B1: Stellplatzflächen verschmelzen nur, wenn der Verbund mindestens so viele Plätze und mindestens so viele erreichbare Plätze hat wie die Teile einzeln (vorher nur alle Plätze; eine verschobene Gasse konnte ihren Anschluss verlieren).
- B2: Die Sperre nach A3d-17 greift bei jeder Änderung der Verbünde, auch wenn ein Anbau eine verschmolzene Fläche zerlegen würde.
- B3: Teilabriss einer verschmolzenen Fläche: Der Bezug eines Busses wechselt auf ein verbleibendes Teil, wenn es den Platz an derselben Stelle gibt.
- B4: Ein Anbau unter dem Mindestmaß wird nur gebaut, wenn er tatsächlich verschmilzt (auch nicht, wenn er wegen A3d-17 eigenständig bliebe).
- B5: Ungenutzte Restfläche in der Vorschau und als Hinweis in der Auswahl.
- B6: Test mit dem Beispielhof.
- B7: Platzgröße "längster Bus im Fuhrpark" nimmt die Maße dieses Busses (vorher die größte Breite aller Busse).
- B8: Text für eine unbekannte Platznummer in `de.json`.
- V3: Die Prüfung des Mindestmaßes beim Teilabriss sieht dieselben Verbünde wie die Analyse.

Im Test "A3d-17" aus Schritt 7 kam ein Fahrweg im Westen dazu, weil der Aufbau nach B1 sonst nicht verschmilzt; die Erwartungen sind unverändert. Fragen an Koko: Nummerierung bei "längs" (V1), ob "eigenständig" dauerhaft bleibt (V4), Zeichnung der Busse in einer L-Halle (V5).

### Korrekturen nach der Abnahme von 3d (umgesetzt, wartet auf Kokos Abnahme)

Nach Kokos freigegebenem Plan, je Schritt ein Commit mit Regressionstest:

1. Schutz belegter Plätze beim Bau jedes Bauteils und beim Abriss eines unbeteiligten Teils (A3d-17). Vorher konnte ein neuer Fahrweg Flächen verschmelzen lassen, sodass ein Bus seinen Platz verlor, und der Abriss des leeren dritten Teils einer L-Form war gesperrt.
2. Fehler 1: Eine Gasse, die an der Fuge zweier aneinanderstoßender Fahrwege endet, ist angeschlossen (A3d-10, A3d-16), Wege und Wendewarnung kennen beide Fahrwege. Vorher waren es im gemeldeten Fall 0 statt 11 Plätze. Der Schutz belegter Plätze läuft auch nach dem Laden, weil alte Flächen dadurch neu verschmelzen können.
3. Fahrwegfuge (aus Etappe 2): Ein Fahrweg oder Tor, das an der Fuge zweier aneinanderstoßender Fahrflächen endet, ist verbunden (A2-35). Nach Kokos Entscheidung "Fuge zählt immer" hat der Regressionstest zum schmalen Durchgang in `tests/betriebshof.test.ts` einen neuen Aufbau mit gleich strengen Erwartungen, der alte Aufbau ist ein eigener Test mit dem kürzeren Weg (64,5 m statt über 120 m).
4. Platznummern laufen Reihe für Reihe (A3d-11, V1). Vorher sprangen sie über die Gasse, wenn die Reihen von Nord nach Süd laufen. In alten Spielständen bleibt jeder Bus stehen, nur die angezeigte Nummer kann sich ändern.
5. Fehler 2: Beim Teilabriss einer Stellplatzfläche rücken Busse, die ganz auf dem Rest stehen, auf den nächsten freien Platz, mit Meldung (A3d-13). Vorher war der Abriss meist gesperrt, weil das Muster auf dem Rest neu beginnt.
6. Fehler 3: Eine Änderung von Platzgröße oder Aufstellung auf 0 Plätze ist gesperrt, bei weniger Plätzen warnt der Editor und ändert erst nach Bestätigung (A3d-13). "Standard" ist immer wählbar, und die aktuelle Größe ist vorausgewählt (A3d-7), sodass sie beim Ändern der Aufstellung gleich bleibt.
7. Standardplatz für 13,5 m lange Busse statt 12 m, also Platz 3,45 × 15,0 m (A3d-7, § 32 Abs. 3 StVZO). 92 von 106 Solomodellen passen darauf, vorher 24. Bestehende Flächen behalten ihre Platzgröße, der Editor zeigt sie als "Bisherige Größe", wenn sie keinem Eintrag entspricht. Der Test für den Standardplatz in `tests/stellflaeche.test.ts` erwartet mit Kokos Freigabe den neuen Wert.
8. Verschmelzen mit Wahl der Ausrichtung (A3d-9a): Die Reihen eines Verbunds laufen nach der langen Seite des Ganzen oder so, wie sie in allen Teilen schon liefen, je nachdem, was mehr erreichbare Plätze ergibt. Zwei Flächen 40 × 40 m übereinander mit Fahrweg im Westen sind so eine Fläche mit 44 Plätzen (12-m-Platz: 55), zwei Flächen 30 × 40 m nebeneinander mit Fahrweg im Süden haben 33 statt 22. Eine einzeln gezogene Fläche 40 × 80 m senkrecht hat weiter 46. Damit sich belegte Flächen nicht drehen, hält das neue Feld `reihenFest` ihre Reihen fest, bei Bau, Abriss und Laden (A3d-14, A3d-17); eine neue Aufstellung oder Platzgröße löscht es. Der Hinweis "Nicht verschmolzen" nennt jetzt auch die erreichbaren Plätze. Zwei Tests in `tests/pruefung3d.test.ts` sind nach Kokos Entscheidung angepasst: Nach dem Abriss des dritten Teils einer L-Form verschmelzen die beiden übrigen Flächen mit festgehaltenen Reihen (33 statt 22 Plätze, der Bus bleibt stehen), und beim Rest, der in zwei Flächen zerfällt, hält nur der Aufbau die Reihen fest, die Erwartungen sind gleich.
9. Merkmale lösen (A3d-17): "Eigenständig" und festgehaltene Reihen fallen weg, sobald ohne sie kein belegter Platz mehr verschoben würde, beim Öffnen des Editors und nach jeder Änderung darin, mit Meldung. Vorher blieb eine Fläche für immer getrennt, auch wenn der Bus längst woanders stand. Das Merkmal bleibt, wenn sonst eine verschmolzene Fläche zerfiele oder Plätze wegfielen, der Hinweis "Nicht verschmolzen" nennt das jetzt mit.
10. Vorschau beim Ziehen einer Stellplatzfläche (A3d-20): Plätze und Fahrgassen erscheinen schon beim Ziehen, Zahl, Kosten und Eingabefelder laufen mit. Vorher war nur ein leeres Rechteck zu sehen. An einer Stelle, an der sich nicht bauen lässt, stehen statt der Plätze ein roter, schraffierter Rahmen und der Grund. Andere Bauteile werden gezogen wie bisher.
11. Zeichnung der Busse in Hallen (A3d-5, A3d-18): Jeder Bus steht im Editor auf einem eigenen Streifen ganz in der Halle, mit der Stirnseite zur Zufahrt. Vorher richtete sich die Zeichnung nach der langen Seite des Rechtecks, in dem der Bus steht: In breiten Hallen standen Busse quer, und bei mehreren Bussen liefen sie aus der Halle. Zahl und Zeichnung kommen jetzt aus derselben Rechnung, die Platzzahlen sind unverändert.
12. Unabhängige Prüfung der Schritte 1 bis 11: ein Fehler (F1), eine Testlücke (P1), zwei vorbestehende Punkte (V1, V2).
    - F1, behoben (A3d-17): Nach einem Zukauf an der Torseite war kein Platz erreichbar, und damit schützte nichts mehr die belegten Plätze. Beim nächsten Umbau oder beim neuen Tor konnten Flächen verschmelzen oder ihre Reihen drehen, und der Bus verlor seinen Platz. Schon der Zukauf selbst konnte das auslösen. Jetzt bleibt der Platz erhalten, bis er wieder erreichbar ist, auch über Speichern und Laden. Das neue Tor ist nie wegen eines wartenden Busses gesperrt.
    - P1, ergänzt: Die Zufallsprobe zu Bau und Abriss prüft jetzt auch, dass ein Verbund nie weniger erreichbare Plätze hat als seine Teile einzeln und dass ein neuer Fahrweg ihre Zahl nie senkt.
    - V1, offen, Koko entscheidet: Der Anbau zu einer L-Form kann ohne Rückfrage alle erreichbaren Plätze kosten. Beispiel: Tor (0, 0, 4 × 4), Fahrweg (4, 0, 4 × 80), Flächen (8, 0, 30 × 40) und (38, 0, 30 × 40) mit 34 Plätzen; nach der dritten Fläche (38, 40, 30 × 40) sind 0 erreichbar.
    - V2, offen, Koko entscheidet: Löst eine Änderung von Platzgröße oder Aufstellung einen Verbund auf, kann ein Teil unter dem Mindestmaß allein übrig bleiben.
    - Zielkonflikt nach F1, offen, Koko entscheidet: Baut man nach einem Zukauf ohne Tor einen Fahrweg, mit dem die Teile einer Fläche einzeln mehr Plätze erreichen als zusammen, zerfällt die Fläche mit dem neuen Tor, und Busse darauf haben ohne Meldung keinen gültigen Platz (A3d-17).

### Nachbesserung des Editors nach Kokos Test (in Arbeit)

Nach Kokos freigegebenem Plan, je Schritt ein Commit mit Tests:

1. Einzelner Stellplatz in fester Größe (A3d-21): Platzgröße wählen, jeder Klick setzt einen Platz, die Ausrichtung ergibt sich aus dem Fahrweg. Die Vorschau folgt dem Zeiger und warnt schon vor dem Klick, wenn dort kein Bus hinkommt. In der Nähe eines Fahrwegs oder Tors (bis 5 m Lücke) legt sich der Platz bündig an, entlang des Fahrwegs bleibt er auf dem Raster. Vorher wurde der ganze gezogene Bereich ein einziger Platz. "P: Stellplatzfläche" steht in der Liste jetzt direkt unter "P: Stellplatz". Das Feld "Platzgröße" ist nur noch bei diesen beiden zu sehen; vorher stand es auch bei den anderen Bauteilen da, nach dem Öffnen des Editors sogar leer.
2. Zoom und Verschieben in der Draufsicht (A3d-22): Mausrad, Knöpfe und Tasten zoomen, rechte oder mittlere Maustaste und Pfeiltasten verschieben. Bauen und Auswählen treffen auch vergrößert genau, der Ausschnitt bleibt dabei stehen.
3. Klick auf eine Zelle (A3d-23): Ein Klick auf eine freie Zelle trägt x und y bei "Bauen mit Eingabe" ein und zeigt das gewählte Bauteil dort als Vorschau, die beim Tippen mitläuft. Enter baut. Ein leicht verwackelter Klick baut kein winziges Rechteck mehr. Die Rasterlinien passen jetzt auch nach einem Zukauf im Westen oder Norden zu den Stellen, an denen gebaut wird.
4. Planen und einmal kaufen (A3d-24), Rechenkern (`src/fleet/plan.ts`): Planen an einer Kopie, Kosten, Kauf, Rückgängig, Prüfung der Busse, Speichern.
5. Der Editor arbeitet mit dem Plan (A3d-24): Bau, Abriss, Zukauf und Änderungen an Flächen und Ladeplätzen sind zuerst nur geplant. Eine Leiste unten zeigt laufend neue Teile, Zukauf, Erstattung, Summe und Kontostand danach, dazu "Kauf bestätigen", "Letzten Schritt rückgängig" und "Plan verwerfen". Erst der Kauf bucht einmal ab. Der Plan bleibt beim Schließen und Neuladen erhalten; bis zum Kauf nutzt das übrige Spiel den gebauten Hof.
6. Ladestation am einzelnen Stellplatz (A3d-25): Stellplatz auswählen, "Ladestation einbauen" (75.000 €), Leistung einstellen, wieder ausbauen; alles über den Plan. Der Platz bleibt ein normaler Stellplatz. Gekennzeichnet in der Draufsicht, in der Liste und beim Umsetzen von Bussen. Die Übersicht zählt Ladeplätze und Stationen zusammen als Ladepunkte.
7. Ladestation an jedem Platz einer Stellplatzfläche einzeln (A3d-25): Platz anklicken oder in der Liste wählen, Station einbauen, Leistung einstellen, ausbauen. Ein Platz mit Station ist geschützt wie ein belegter: Anbau, Zukauf, neue Platzgröße und Laden verschieben oder verlieren keine Station. Beim Teilabriss rücken Stationen auf dem Rest kostenlos nach, ein Bus und seine Station gemeinsam; was auf dem abgerissenen Teil steht, wird zur Hälfte erstattet. Gekennzeichnet in der Draufsicht, in der Platzauswahl, in der Bauteilliste (Anzahl) und beim Umsetzen von Bussen.
8. Ladestationen in der Halle als Anzahl (A3d-25): Halle auswählen, Anzahl (höchstens so viele wie Plätze) und eine Leistung für die ganze Halle einstellen. Verschmelzen und Trennen von Hallen kostet nichts und verliert nichts, solange Platz ist. Verliert die Halle Plätze, werden überzählige Stationen ausgebaut und zur Hälfte erstattet, mit Meldung. Eine Halle ohne Zufahrt behält ihre Stationen, sie zählen dann nicht. Gekennzeichnet in der Draufsicht, in der Bauteilliste und beim Umsetzen in die Halle.
9. Der Ladeplatz steht nicht mehr in der Werkzeugliste (A3d-26), geladen wird an Ladestationen. Schon gebaute und schon geplante Ladeplätze aus älteren Spielständen bleiben nutzbar, einstellbar und abreißbar. Das Konzept ist angepasst: Ladestationen statt Ladeplätze, erst planen und dann einmal kaufen, einzelner Stellplatz in fester Größe.
10. Befunde der unabhängigen Prüfung behoben. Abriss und Zukauf auf Höfen mit vielen verschmolzenen Flächen rechnen mit denselben Ergebnissen viel schneller (schlimmster Hof der Prüfung: vorher über eine Minute, jetzt unter einer Sekunde), weil die Proben für den Schutz belegter Plätze Zwischenergebnisse wiederverwenden. Kaufsperre und Zeichnung folgen sofort, wenn bei offenem Editor ein Bus umgesetzt, gekauft, verkauft oder lackiert wird. Die Zahlenfelder der Ladestationen verlieren weder Fokus noch den Klick direkt nach dem Eintippen. Pläne mit unmöglicher Lage fallen beim Laden weg und sind nicht kaufbar. Der Bau einer zweiten Fläche setzt die Platzauswahl zurück. Dazu Tests für drei Stellen, an denen ein Fehler bisher nicht aufgefallen wäre.
11. Zwei Fehler behoben, die auf langsamen Rechnern auffielen. Was man rechts im Editor direkt nach einer Änderung eingibt (Aufstellung, Platzgröße, halb getippte Zahl, offene Rückfrage), geht beim verzögerten Neuzeichnen nicht mehr verloren. Wird die Seite unmittelbar nach einem Schritt im Plan neu geladen, ist dieser Schritt gespeichert. Überlappende Speichervorgänge gelten in der Reihenfolge, in der sie kamen.

### Fragen 1 bis 8 und fünf Änderungen am Editor (in Arbeit)

Nach Kokos freigegebenem Plan vom 29.12.2026, je Schritt ein Commit mit Tests:

1. Altes Tor nach einem Zukauf: Liegt es nicht mehr am Rand, lässt es sich im Plan abreißen, solange es den Platz jedes wartenden Busses noch gibt (A3d-13). Gekauft wird erst, wenn alle Busse wieder Zufahrt haben. Ein Tor in Betrieb bleibt gesperrt. Dazu ein Spielstand aus der Fassung davor als Testdatei: Er belegt in den nächsten Schritten, dass alte Stände unverändert laden.
2. Ziehen mit der Maus: In der Draufsicht wird kein Text mehr markiert, auch nicht, wenn das Ziehen auf einer Beschriftung beginnt oder über den Rand hinausgeht. Pfeiltasten, Zoom und die Übernahme von Eingabefeldern arbeiten weiter, in allen anderen Bereichen bleibt Text markierbar.
3. Sofort speichern: Kauf, Verkauf, Umsetzen, Lackieren, Inspektion, Grundstückskauf und die Zuordnung eines Busses zu einer Linie stehen sofort im Spielstand, je Aktion mit einem Speichern. Der Takt von 10 s und das Speichern beim Verlassen bleiben.
4. Zerfallene Fläche: Ein Bus gehört zu dem Teil, auf dem sein Platz an derselben Stelle liegt (A3d-17), im Plan mit Meldung und erst mit dem Kauf, bei älteren Ständen nach dem Laden. Er steht nicht mehr ohne Platz da und sperrt keinen Abriss anderer Teile. Ladestationen waren nicht betroffen.
5. Anbau zur L-Form: Gehen durch einen Bau erreichbare Abstellplätze verloren, zum Beispiel 34 auf 0, nennt der Editor beide Zahlen und baut erst nach "Ja, trotzdem bauen" (A3d-17). Eigene Plätze des neuen Teils verdecken den Verlust nicht. Gilt für jedes Bauteil, beim Ziehen, beim Klick und bei "Bauen mit Eingabe".
6. Zu kleines Reststück: Bliebe nach einer neuen Platzgröße oder Aufstellung ein Teil unter dem Mindestmaß allein übrig, ist die Änderung gesperrt, mit eigenem Grund wie beim Teilabriss (A3d-13). Das gilt auch für Teile am Nachbarn, nicht für solche, die schon vorher allein standen.
   Zusatz zu 4: Ein Bau, Abriss oder Zukauf, durch den eine Fläche zerfällt, ist erlaubt, wenn jeder Bus und jede Ladestation an derselben Stelle einen gleichen Platz behält (A3d-17). Vorher war er gesperrt.
   Zusatz zum Laden: Die Suche nach der nächsten Straße für jeden Standort prüft nur noch die Nähe statt den ganzen Umkreis von 1.500 m. Das Ergebnis ist exakt dasselbe, der Weltaufbau für Norderstedt dauert deutlich kürzer.
8. Hänger beim Start: Lässt sich der Programmteil für die Welt oder die Simulation nicht laden, zeigt das Ladefenster den Fehler mit "Erneut versuchen" (A3d-33). Nach 30 s ohne Fortschritt erscheint ein Hinweis mit demselben Knopf, das Laden läuft weiter.
9. Fahrgasse 4 m: Neue Stellplatzflächen haben 4 m breite Fahrgassen und speichern die Breite (A3d-27). Flächen aus älteren Spielständen und offenen Plänen behalten 3,5 m, dort bewegt sich nichts. Verschieden breite Gassen verschmelzen nicht, der Editor nennt den Grund. "Ändern und Fahrgassen auf 4 m umstellen" gleicht eine alte Fläche an, auch bei gleicher Platzgröße, gesperrt, solange ein Bus oder eine Ladestation den Platz verlöre.
10. Stellplatzfläche ohne Weg, Rechenkern (A3d-28): eine Reihe oder zwei Reihen Rücken an Rücken ohne Fahrgasse, nur in passenden Tiefen (Standardplatz 15 oder 30 m). Ein Platz zählt, sobald seine ganze Stirnseite an Tor oder Fahrweg liegt. Kaufen geht auch vor dem Fahrweg, mit Warnung. Solche Flächen verschmelzen nie.
11. Stellplatzfläche ohne Weg im Editor (A3d-28): Auswahl "mit Weg" oder "ohne Weg" vor dem Ziehen und bei "Bauen mit Eingabe". Beim Ziehen rastet die Tiefe auf eine oder zwei Reihen ein, die Anfangsecke bleibt stehen. Eine unpassende Tiefe bei der Eingabe wird mit den passenden Werten abgelehnt. Nicht erreichbare Plätze sind blasser, dazu steht "11 von 22 Plätzen erreichbar".
12. Anschluss über eine Fläche (A3d-29): Fahrwege, Hallen und Stellplätze hinter einer Stellplatzfläche sind über deren Fahrgasse mit dem Tor verbunden. Eine Gasse am Rand der Fläche ist auch an ihrer Längsseite offen, auch über einen ungenutzten Streifen. Grenzt ein Fahrweg nur an Stellplätze, nennt der Editor diesen Grund. Beim Ändern einer Fläche warnt er, wenn dahinter Plätze ihre Zufahrt verlieren. Bestehende Höfe behalten alle Plätze. Die Wege werden auf Höfen mit vielen Flächen deutlich schneller berechnet.
   Zusatz zu 6: Auch ein Bau ist gesperrt, wenn danach ein Teil unter dem Mindestmaß allein übrig bliebe, das vorher zu einem Verbund gehörte (A3d-19), mit eigenem Grund und vor jeder Rückfrage.
   Zusatz zu 8: Auch Fahrzeugkatalog und Optionsdatei stehen unter der Aufsicht beim Start (A3d-33): Hinweis nach 30 s ohne Antwort, "Erneut versuchen" liest die Datei neu. Fehlerhafte Dateien werden wie bisher gemeldet.
13. Mehrere Plätze auf einmal mit Ladestationen ausrüsten (A3d-30): Bei "Auswählen" nimmt Umschalt mit Klick einen Platz dazu oder weg, Umschalt mit Ziehen alle Plätze im Rahmen, Esc hebt auf. Ohne Maus gibt es Knöpfe für den gewählten Platz und für alle Plätze einer Fläche. Vor dem Einbau stehen Anzahl, übersprungene Plätze mit Grund und Gesamtkosten da. Eine Leistung gilt für alle neuen, und "Letzten Schritt rückgängig" nimmt alles auf einmal zurück.

## Merkposten für spätere Etappen

- Krankheit, Urlaub und Reservefahrer (Ausfälle): Etappe 5 (Kokos Entscheidung zu F11 vom 26.11.2026).
- Wochenarbeitszeit: Der TV-N SH senkt sie ab 01.01.2027 auf 37,5 h. Wird in 4b mit dem Lohn geregelt, bis dahin bleibt die Spanne 10 bis 38 h (`personal.wochenstundenMin/Max`).
- Reihenfolge ab 26.11.2026 (Kokos Vorgabe): erst Etappe 3d (Betriebshof-Ausbau: nur Bauteil-Verbund und Stellplatzfläche), danach 3c-2 (Wochenplan je Fahrer, Ruhezeit und Wochenregeln). 4a braucht erst 3c-2.
- Hof-Vorlagen und Planungsassistent: weiter Vorschlag, nicht Teil von 3d.
- Etappe 3c-2: Ziehen mit der Maus auf der Fahrer-Zeitleiste (Frage 6 aus 3c-1).
- Etappe 6: Wendezeit als planmäßige Pause nach TV-N SH Anlage 3 § 4 Abs. 2 erneut ansehen (betrifft Linien mit Haltestellenabstand über 3 km, Frage 3 aus 3c-1).
