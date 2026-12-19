# Badestellen-Finder

Prototyp zum Paper „Badestellen-Finder. Cloud Service Konzept“ (COM503 Verteilte Systeme, Ferdinand Porsche FernFH).

Die App zeigt Badestellen und mögliche Einstiege in Seen und Flüsse im Umkreis von 5 km. Zu den zwei am schnellsten erreichbaren Einstiegen zeichnet sie den Fußweg ein. Wo die AGES misst, zeigt sie außerdem Wasserqualität und Wassertemperatur an. Es gibt sie als Android-App und als Web-App im Browser.

<p>
  <img src="docs/bilder/start.png" width="240" alt="Startbildschirm mit Karte und Knopf zur Standortfreigabe">
  <img src="docs/bilder/ergebnis.png" width="240" alt="Ergebnis am Attersee mit zwei Fußwegen und Wassertemperaturen">
  <img src="docs/bilder/einstellungen.png" width="240" alt="Einstellungen mit Gewässertypen, Anzeige und Server-Adresse">
</p>

**Unterlagen:** [Paper](docs/BadestellenFinder_Bartelme_Franziska.pdf) · [Entwicklungsprotokoll](docs/PROTOKOLL.md) mit allen Rückfragen, Entscheidungen und Problemen · [ToDo-Liste bis zum Testbetrieb im Play Store](docs/TODO_Testphase_Android.md)

**Weiterarbeiten im Team:**

1. Mit der [Anleitung](#4-anleitung-einrichten-starten-bauen) die App auf dem eigenen Rechner zum Laufen bringen.
2. In der [ToDo-Liste](docs/TODO_Testphase_Android.md) eine offene Aufgabe übernehmen und den eigenen Namen dahinter eintragen.
3. Entscheidungen im [Entwicklungsprotokoll](docs/PROTOKOLL.md) ergänzen.

## Inhalt

1. [Funktionen](#1-funktionen)
2. [Funktionsweise](#2-funktionsweise)
3. [Projektstruktur](#3-projektstruktur)
4. [Anleitung: Einrichten, Starten, Bauen](#4-anleitung-einrichten-starten-bauen)
5. [Tests](#5-tests)
6. [Paper und Umsetzung im Vergleich](#6-paper-und-umsetzung-im-vergleich)
7. [Verbesserungen und Weiterentwicklung](#7-verbesserungen-und-weiterentwicklung)
8. [Sicherheit](#8-sicherheit)
9. [Team und KI-Einsatz](#9-team-und-ki-einsatz)
10. [Datenquellen und Lizenzen](#10-datenquellen-und-lizenzen)

## 1. Funktionen

- **Startpunkt wählen:** eigener Standort (nur auf Knopfdruck), Tippen auf die Karte oder Ortseingabe mit Vorschlägen
- **Suche im Umkreis von 5 km** nach offiziellen Badestellen der AGES oder, wenn gewünscht, auch nach Badeorten und möglichen Einstiegen aus OpenStreetMap
- **Fußwege:** Gehzeit und Weglänge zu jedem Einstieg. Die zwei schnellsten Einstiege ohne bekannte Sperre bekommen eine Route auf der Karte.
- **Einzelansicht:** Zugang, Jahresbewertung der Wasserqualität, einzelne Messungen, Temperatur mit Messdatum, Quelle und Datenstand
- **Einstellungen:** offizielle Badestellen oder alle Gewässer, Gewässertypen See, Fluss und Meer, Temperatur und Fußwege ein- oder ausblenden. In der Android-App zusätzlich die Adresse des Servers.
- **Verhalten bei Ausfällen:** Fällt der Routingdienst aus, sortiert die App nach Luftlinie. Fehlt die Karte, bleibt die Liste. Fehlen Messwerte, steht dort „unbekannt“ oder „keine Daten“.

## 2. Funktionsweise

### Aufbau

```mermaid
flowchart LR
  App["App<br>React, MapLibre<br>(Browser oder Android)"]
  OFM["OpenFreeMap<br>Hintergrundkarte"]
  subgraph Firebase["Firebase (lokal: Emulatoren)"]
    Hosting["Hosting"]
    Functions["Cloud Functions<br>search, places, Importe"]
    Firestore[("Cloud Firestore<br>Einstiege")]
    Storage[("Cloud Storage<br>Rohdaten, Geometrien")]
  end
  Valhalla["Valhalla<br>Fußwege"]
  Photon["Photon<br>Ortssuche"]
  AGES["AGES<br>Badegewässer"]
  Overpass["Overpass API<br>OpenStreetMap"]

  App -- Kartenkacheln --> OFM
  App -- "JSON, GeoJSON" --> Hosting --> Functions
  Functions --> Firestore
  Functions --> Storage
  Functions --> Valhalla
  Functions --> Photon
  Functions -- Import --> AGES
  Functions -- Import --> Overpass
```

Alle Daten außer den Kartenkacheln laufen über das eigene Backend. So sieht etwa der Dienst für die Ortssuche die IP-Adresse der Nutzer nicht.

### Ablauf einer Suche

```mermaid
sequenceDiagram
  participant A as App
  participant F as Cloud Function "search"
  participant D as Firestore
  participant V as Valhalla
  A->>F: POST /api/search (Startpunkt, Filter)
  F->>D: Einträge im Umkreis über Geohash
  D-->>F: AGES-Badestellen und OSM-Einstiege
  F->>F: genaue Entfernung prüfen, Filter anwenden
  F->>V: Gehzeiten zu allen Kandidaten (Matrix)
  V-->>F: Sekunden und Meter je Ziel
  F->>F: Prüfung der Uferseite, nach Gehzeit sortieren
  F->>V: genaue Route zu den zwei schnellsten
  V-->>F: Wegverlauf als Polyline6
  F-->>A: Einstiege, Gehzeiten, zwei Routen als GeoJSON
```

Das Backend fragt die Gehzeiten zu allen Kandidaten ab, nicht nur zu den nächstgelegenen. Ein Einstieg in 600 m Luftlinie kann nämlich auf der anderen Flussseite liegen und erst über eine Brücke erreichbar sein. Bei Flüssen prüft das Backend außerdem anhand der gespeicherten Uferlinie, ob der Fußweg am richtigen Ufer endet.

### Datenimport

Die Suche liest nur aus der Datenbank. Die Daten kommen aus zwei Importen, die unabhängig davon laufen:

| Import | Quelle | Ablauf |
|---|---|---|
| AGES | `badegewaesser_db.json`, ganz Österreich | Format prüfen, Koordinaten und Messwerte umwandeln, Sperren und Bewertungen übernehmen |
| OSM | Overpass API, Pilotregionen Attersee und Wien | Gewässer, Ufer, Badeorte, Wege und Hindernisse laden. Daraus Einstiege ableiten und mit den AGES-Badestellen verknüpfen. |

Jeder Import schreibt einen vollständigen neuen Datenstand. Erst wenn alles gespeichert ist, wird er freigeschaltet. Scheitert ein Import oder ist das Ergebnis weniger als halb so groß wie bisher, bleibt der alte Stand gültig. In der Cloud lösen Zeitpläne die Importe aus: OSM wöchentlich, AGES von Mai bis September täglich. Lokal geschieht das beim ersten Start oder von Hand.

### Wie mögliche Einstiege erkannt werden

Aus den OSM-Daten einer Region leitet [functions/src/osm/derive.ts](functions/src/osm/derive.ts) in sechs Schritten Einstiege ab:

1. Gewässer und Uferlinien bestimmen ([water.ts](functions/src/osm/water.ts))
2. Hindernisse sammeln: Gebäude, Zäune, Bahngleise, Schnellstraßen ([obstacles.ts](functions/src/osm/obstacles.ts))
3. kartierte Badeorte und Strände übernehmen ([bathing.ts](functions/src/osm/bathing.ts))
4. Wege finden, die am Ufer enden oder nah am Ufer vorbeiführen, ohne dass Wasser oder ein Hindernis dazwischen liegt ([accesses.ts](functions/src/osm/accesses.ts))
5. Badeorte mit AGES-Badestellen verknüpfen, wenn Lage, Name und Gewässer eindeutig passen ([match.ts](functions/src/osm/match.ts))
6. übrige AGES-Badestellen um Gewässer und Uferpunkt ergänzen ([stations.ts](functions/src/osm/stations.ts))

Abgeleitete Einstiege sind Vorschläge. Ob man dort baden darf, muss man vor Ort prüfen. Die App weist darauf hin.

## 3. Projektstruktur

```
├── apk/                      fertige Android-App (wird gebaut, nicht im Git)
├── docs/                     Paper, Entwicklungsprotokoll, ToDo-Liste, Bilder für diese Datei
├── firebase/                 Zugriffsregeln für Firestore und Storage, Datenbank-Indizes
├── functions/                Backend (Cloud Functions, TypeScript)
│   ├── src/
│   │   ├── index.ts          Einstiegspunkt: HTTP-Funktionen und Zeitpläne
│   │   ├── config.ts         zentrale Einstellungen (Regionen, Adressen, Zeitlimits)
│   │   ├── http.ts           Aufruf externer Dienste
│   │   ├── rateLimit.ts      Begrenzung der Anfragen pro Absender
│   │   ├── shared/           gemeinsame Typen und Werte von App und Backend
│   │   ├── domain/           Datensätze in der Datenbank
│   │   ├── data/             Zugriff auf Firestore und Cloud Storage
│   │   ├── imports/          Ablauf der Importe
│   │   ├── ages/             Prüfung und Umwandlung der AGES-Daten
│   │   ├── osm/              Abruf der OSM-Daten und Ableitung der Einstiege
│   │   ├── search/           Suche, Valhalla, Prüfung der Uferseite, Ortssuche
│   │   ├── geo/              Geometrie, Entfernungen, Polyline6
│   │   └── cli/              Import von Hand
│   └── test/
│       ├── unit/             schnelle Tests ohne externe Dienste
│       ├── emulator/         Tests gegen die Firebase-Emulatoren
│       └── system/           Tests gegen die laufende App
├── web/                      Oberfläche für Browser und Android (React)
│   ├── src/
│   │   ├── App.tsx           Hauptansicht, verbindet alle Teile
│   │   ├── components/       Ansichten: Liste, Einzelansicht, Einstellungen, Ortssuche
│   │   ├── map/              Karte mit MapLibre und ihre Ebenen
│   │   ├── hooks/            Suche und Standortabfrage
│   │   ├── services/         Backend-Aufrufe, Server-Adresse, Einstellungen, Android
│   │   └── utils/            Formatierung von Zahlen, Daten und Texten, Prüfung von Links
│   ├── public/               unveränderte Dateien, z. B. die Datenschutzerklärung
│   ├── test/                 Tests der Oberfläche
│   └── android/              Android-Projekt (Capacitor)
├── keys/                     Signaturschlüssel für den Play Store (nicht im Git)
├── scripts/                  Einrichten, Starten, Bauen, Signaturschlüssel (PowerShell)
├── valhalla/                 Konfiguration des Routingdienstes, Wegenetz in data/ (nicht im Git)
└── firebase.json             Einstellungen für Firebase und die Emulatoren
```

Schnittstellen des Backends:

| Aufruf | Zweck |
|---|---|
| `POST /api/search` | Suche mit Startpunkt (`lat`, `lon`) und Filtern (`officialOnly`, `waterTypes`) |
| `GET /api/places?q=…` | Ortsvorschläge zur Eingabe |

Die Datentypen beider Aufrufe stehen in [functions/src/shared/api.ts](functions/src/shared/api.ts).

## 4. Anleitung: Einrichten, Starten, Bauen

### Voraussetzungen

- Windows 10 oder neuer, rund 5 GB freier Speicherplatz und eine Internetverbindung
- Für die Android-App: ein Handy mit Android 8 oder neuer
- Sonst nichts. Die Skripte laden Node.js, Java, Python, Valhalla und das Android-SDK in den Ordner `.tools`. Am System wird nichts installiert oder verändert.

Alle Befehle werden in PowerShell im Projektordner ausgeführt.

### Schritt 1: Einmalig einrichten

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

Das Skript lädt die Werkzeuge und die npm-Pakete, dazu die OSM-Daten für Österreich (rund 800 MB). Daraus baut es das Wegenetz für Valhalla, was etwa zehn Minuten dauert. Mit `-SkipValhalla` geht es schneller, die App läuft dann aber ohne Fußwege.

### Schritt 2: Backend und Web-App starten

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

Beim ersten Start importiert das Skript die AGES- und OSM-Daten. Das dauert einige Minuten. Der öffentliche OSM-Server ist oft ausgelastet. Bricht der Import ab, genügt ein neuer Start: Bereits geladene Teile werden wiederverwendet.

| Adresse | Inhalt |
|---|---|
| http://127.0.0.1:5000 | Web-App |
| http://127.0.0.1:4000 | Übersicht der Firebase-Emulatoren (Datenbank, Speicher, Protokolle) |

Zum Ausprobieren eignen sich „Seewalchen am Attersee“ oder „Wien Donaustadt“. Unter *Einstellungen → Alle Gewässer in der Nähe* erscheinen auch die Einstiege aus OpenStreetMap. Beenden lässt sich alles mit Strg+C. Protokolle stehen im Ordner `logs`.

### Schritt 3: Android-App bauen

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-android.ps1   # einmalig, rund 1 GB
powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1   # erzeugt apk\Badestellen-Finder.apk
```

Der erste Bau dauert einige Minuten, spätere gehen schneller. Die APK enthält die aktuelle WLAN-Adresse des Rechners als Server. Mit `-Server https://…` lässt sich eine andere Adresse eintragen, zum Beispiel später die des Firebase-Projekts. Die Version für den Play Store beschreibt der Abschnitt [Version für den Play Store](#version-für-den-play-store).

### Schritt 4: App auf dem Handy installieren

1. `apk\Badestellen-Finder.apk` auf das Handy übertragen, etwa per USB-Kabel oder Cloud-Speicher, und dort öffnen. Android fragt einmalig, ob Apps aus dieser Quelle installiert werden dürfen.
2. Am Rechner das Backend starten (Schritt 2). Handy und Rechner müssen im selben WLAN sein.
3. Wenn die Windows-Firewall nach `node.exe` fragt, den Zugriff erlauben. Ist das WLAN in Windows als „Öffentlich“ eingestuft, muss „Öffentliche Netzwerke“ angehakt sein.
4. App öffnen. Findet sie den Server nicht, unter *Einstellungen → Server* die Adresse eintragen, die das Start-Skript anzeigt, und „Speichern und testen“ antippen.

Manche WLANs, etwa an Hochschulen, trennen die Geräte voneinander. Dann hilft ein USB-Kabel mit aktiviertem USB-Debugging am Handy:

```powershell
.tools\android-sdk\platform-tools\adb.exe reverse tcp:5000 tcp:5000
```

In der App gilt dann die Adresse `127.0.0.1:5000`.

### Für die Entwicklung

Die Werkzeuge liegen in `.tools`. In einem neuen PowerShell-Fenster zuerst den Pfad setzen:

```powershell
$env:PATH = "$PWD\.tools\node;$PWD\.tools\java\bin;$env:PATH"
npm run build            # Backend und Web-App bauen
npm run dev -w web       # Web-App mit automatischer Aktualisierung (Backend muss laufen)
npm run import -- ages   # Daten neu importieren: ages, osm oder all (Backend muss laufen)
```

Konventionen im Code:

- Bezeichner sind englisch, Kommentare und Texte der App deutsch.
- Jede Funktion hat einen kurzen Kommentar.
- Feste Werte stehen als benannte Konstanten am Dateianfang.
- Werte, die App und Backend brauchen, stehen nur in [functions/src/shared](functions/src/shared).

### Umstieg auf Firebase

Sobald der Zugang zu einem Firebase-Projekt besteht:

1. Projekt im Blaze-Tarif mit Hosting, Functions, Firestore und Storage anlegen.
2. Valhalla auf einem Server mit HTTPS betreiben und dessen Adresse als `VALHALLA_URL` in `functions/.env.<Projekt-ID>` eintragen.
3. `npm run build` und danach `npx firebase deploy --project <Projekt-ID>` ausführen. Anschließend die beiden Importe einmal auslösen.
4. Die App für den Play Store bauen, siehe nächster Abschnitt.

Diese Schritte sind noch nicht erprobt.

### Version für den Play Store

Die Store-Version unterscheidet sich von der WLAN-Version:

- Sie ist mit einem eigenen Schlüssel signiert.
- Sie spricht nur verschlüsselt (HTTPS) mit der Cloud.
- In den Einstellungen fehlt die Eingabe der Server-Adresse.

```powershell
# Einmalig: Signaturschlüssel anlegen (fragt nach Name und Passwort)
powershell -ExecutionPolicy Bypass -File scripts\create-upload-key.ps1
# Bei jeder neuen Version: VersionCode um 1 erhöhen
powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1 -Release -Server https://<Projekt-ID>.web.app -VersionCode 1 -Feedback https://<Link zum Formular>
```

Das Ergebnis ist `apk\Badestellen-Finder.aab` zum Hochladen in die Play Console und `apk\Badestellen-Finder-release.apk` zum Ausprobieren auf dem Handy.

- **Der Schlüssel in `keys/` darf nicht verloren gehen:** Ohne ihn lassen sich keine Updates mehr hochladen. Er gehört nicht ins Git.
- `-Feedback` ist optional und blendet in den Einstellungen einen Link für Rückmeldungen ein.
- Alle weiteren Schritte bis zum Test im Play Store stehen in der [ToDo-Liste](docs/TODO_Testphase_Android.md).

## 5. Tests

| Befehl | Prüft | Voraussetzung | Anzahl |
|---|---|---|---|
| `npm test` | einzelne Funktionen des Backends, Bedienung der Oberfläche mit nachgebildetem Backend | keine | 131 |
| `npm run test:emulator` | Datenbank, Wechsel des Datenstands, fehlgeschlagener Import, Zugriffsregeln | App darf nicht laufen | 9 |
| `npm run test:system` | ganze Kette mit echten Daten und echten Fußwegen | App muss laufen | 8 |

Die Android-App wurde zusätzlich von Hand auf einem virtuellen Gerät mit Android 14 geprüft: Installation, Standortfreigabe, Suche, Karte, Einzelansicht, Ortssuche, Zurück-Taste, Einstellungen und fehlende Verbindung zum Server.

## 6. Paper und Umsetzung im Vergleich

✅ wie geplant umgesetzt · ⚠️ umgesetzt mit Abweichung · ❌ nicht umgesetzt

### Funktionen der App (Kap. III)

| Geplant | Stand | Umsetzung und Begründung |
|---|---|---|
| Standort freigeben, Punkt auf der Karte wählen oder Ort eingeben | ⚠️ | Umgesetzt. Das Paper nennt keinen Dienst für die Ortssuche, gewählt wurde Photon (Rückfrage F6). Die Anfrage läuft über das Backend, damit Photon keine Nutzerdaten sieht. |
| Suche im Umkreis von 5 km | ✅ | |
| Einstellungen: offizielle Badestellen oder alle Gewässer, See, Fluss und Meer, Temperatur | ✅ | Startwerte wie im Mockup (F8). Die Option „Meer“ ist vorhanden, liefert in Österreich aber keine Treffer, da Küsten nicht importiert werden. |
| Schalter „Zugänge anzeigen“ aus dem Mockup | ⚠️ | Im Text nicht beschrieben. Er blendet die Fußwege ein und aus (F7). |
| Fußweglänge und Gehzeit, zwei schnellste Einstiege ohne Sperre mit Route | ✅ | |
| Offizielle Badestellen mit eigener Farbe und eigenem Symbol | ✅ | Badeorte aus OSM sind blau, abgeleitete Einstiege kleine Punkte, gesperrte grau. |
| Angaben zu Zugang, Wasserqualität, Quelle, Datenstand, fehlenden Werten und Sperren | ✅ | Ist eine Messung älter als 30 Tage, gibt es einen zusätzlichen Hinweis. |
| Name laut Mockup „Badezugang Österreich“ | ⚠️ | Laut Text „Badestellen-Finder“. Nach Rückfrage (F5) gilt dieser Name, die Gestaltung folgt dem Mockup. |

### Architektur und Daten (Kap. IV und V)

| Geplant | Stand | Umsetzung und Begründung |
|---|---|---|
| Mobile Webanwendung, von Firebase Hosting ausgeliefert | ⚠️ | Zusätzlich gibt es eine Android-App mit derselben Oberfläche (Capacitor), weil eine App gewünscht war. So gibt es keinen doppelten Code. |
| Firebase im Blaze-Tarif: Hosting, Cloud Functions, Firestore, Storage | ⚠️ | Der Code verwendet die echten Firebase-Schnittstellen, läuft aber in den lokalen Emulatoren (F1). Der Zugang zu einem Firebase-Projekt wird noch über das Team beschafft. |
| Übertragung über HTTPS | ⚠️ | Lokal HTTP, da der eigene Rechner kein Zertifikat hat. Firebase Hosting liefert HTTPS von selbst. |
| JSON, GeoJSON in der Reihenfolge [Längengrad, Breitengrad], Polyline6 | ✅ | |
| Speicherung je Einstieg mit ID, Position, Geohash, Gewässertyp, Zugangsstatus und Herkunft | ✅ | Zusätzlich der Uferverlauf im Umkreis von 150 m für die Prüfung der Uferseite. |
| Geohash-Suche, danach genaue Entfernung, Duplikate über die ID entfernen | ✅ | |
| Alle passenden Kandidaten an Valhalla, nicht nur die nächstgelegenen | ✅ | |
| Zeitgesteuerte Importe: OSM wöchentlich, AGES von Mai bis September täglich | ⚠️ | Als Cloud Functions mit Zeitplan angelegt. Die Emulatoren lösen Zeitpläne nicht aus, lokal laufen die Importe daher beim ersten Start oder von Hand (E17). |
| Prüfung von Format und Duplikaten, neuer Datenstand erst nach vollständiger Verarbeitung, getrennte Zeitpunkte | ✅ | Zusätzlich wird ein neuer Datenstand verworfen, wenn er leer oder weniger als halb so groß wie der bisherige ist (E5). |
| Verhalten bei Ausfall von Import, Valhalla, AGES oder Karte | ✅ | Alle Fälle wurden ausgelöst und getestet. |
| Standort freiwillig, keine Bewegungsprofile, Zugriffsregeln, Prüfung der Eingaben | ✅ | Der Standort wird nur auf Knopfdruck abgefragt und nirgends gespeichert. Die Regeln verbieten jeden direkten Zugriff auf Datenbank und Speicher. |

### Datenquellen und Dienste (Kap. VI bis VIII)

| Geplant | Stand | Umsetzung und Begründung |
|---|---|---|
| OSM über die Overpass API, Umwandlung in GeoJSON, mehrteilige Flächen zusammensetzen | ✅ | Die Regionen werden in Kacheln geladen und zwischengespeichert, weil große Abfragen den öffentlichen Server überfordern (P5). |
| OSM-Daten für Österreich | ⚠️ | Einstiege aus OSM gibt es nur für die Pilotregionen Attersee und Wien (F4). Ganz Österreich ist über den ausgelasteten Overpass-Server nicht in vertretbarer Zeit ladbar. Offizielle Badestellen gibt es für ganz Österreich. |
| Ufer von Seen und beide Seiten von Flüssen, Badeorte, Wege zum Ufer, Gebäude, Zäune, Tore, Zugangsbeschränkungen | ✅ | Flüsse, die nur als Linie erfasst sind, bekommen eine angenommene Breite. |
| OSM-Badeorte nicht als amtliche Badestelle zeigen | ✅ | |
| AGES-Datei mit Bewertungen, Messungen, Sperren, Koordinaten als Text | ✅ | |
| Zuordnung AGES zu OSM nur bei eindeutiger Übereinstimmung von Lage, Name und Gewässer | ✅ | Zusätzlich wird der zweite Namensteil verglichen, z. B. „Alte Donau, Kaiserwasser“ (P7). |
| Valhalla als eigener Dienst mit Wegenetz für Österreich | ⚠️ | Eigene Instanz wie geplant (F3), allerdings als Windows-Programm statt in Docker (E1), da Docker auf dem Rechner fehlte. |
| Matrix über `/sources_to_targets`, bei vielen Zielen mehrere Anfragen, Routen über `/route` | ✅ | Ergänzt: Ein einziges unerreichbares Ziel lässt bei Valhalla die ganze Anfrage scheitern. Die Gruppe wird dann halbiert, bis das Ziel gefunden ist. Fähren werden gemieden (E16). |
| Prüfen, ob die Route am richtigen Ufer endet | ⚠️ | Umgesetzt mit der gespeicherten Uferlinie. Außerhalb der Pilotregionen fehlt sie, die App weist dann auf die fehlende Prüfung hin. |
| Hintergrundkarte von OpenFreeMap, Darstellung mit MapLibre, Quellenangabe | ✅ | |

### Ausblick und Kosten (Kap. IX und X)

| Geplant | Stand | Umsetzung und Begründung |
|---|---|---|
| Prototyp prüft Erreichbarkeit, Zuordnung der Messstellen und Antwortzeiten | ✅ | Mit echten Daten geprüft. Eine Suche dauert 0,5 bis 1,5 Sekunden, die erste nach einem Neustart 5 bis 8 Sekunden. Ergebnisse stehen im Protokoll, Abschnitt 9. |
| Konten, eigene Einstiege teilen, Bewertungen, Probleme melden | ❌ | Laut Paper erst für eine spätere Version vorgesehen |
| Andere Länder und Meereszugänge | ❌ | Laut Paper Ausblick |
| Finanzierung über Werbung oder „Pro-Konto“ | ❌ | Für einen Prototyp ohne Bedeutung |

## 7. Verbesserungen und Weiterentwicklung

### Vor einer Veröffentlichung nötig

| Aufgabe | Wo anzusetzen ist |
|---|---|
Die vollständige Liste mit Terminen steht in der [ToDo-Liste](docs/TODO_Testphase_Android.md). Im Code vorbereitet sind bereits:

- signierter Release-Build
- HTTPS-Pflicht in der Store-Version
- Begrenzung der Anfragen
- Datenschutzerklärung

| Aufgabe | Wo anzusetzen ist |
|---|---|
| Betrieb in Firebase und Valhalla mit HTTPS (siehe [Umstieg auf Firebase](#umstieg-auf-firebase)) | [firebase.json](firebase.json), `functions/.env.<Projekt-ID>` |
| Kontaktadresse in der Datenschutzerklärung eintragen | [web/public/datenschutz.html](web/public/datenschutz.html) |
| Firebase App Check, damit nur die echte App das Backend nutzt. Braucht das Firebase-Projekt. | [functions/src/index.ts](functions/src/index.ts), [web/src/services/api.ts](web/src/services/api.ts) |
| Play Store: Entwicklerkonto, Store-Eintrag, geschlossener Test mit 12 Personen | Play Console |
| Tests auf echten Handys, auch draußen mit schwachem Empfang | |

### Fachlich sinnvoll

| Idee | Wo anzusetzen ist |
|---|---|
| Weitere Pilotregionen | Liste `PILOT_REGIONS` in [functions/src/config.ts](functions/src/config.ts) |
| OSM-Einstiege für ganz Österreich aus dem Geofabrik-Auszug statt über Overpass. Damit wäre auch die Uferseite überall prüfbar. | [functions/src/osm/overpass.ts](functions/src/osm/overpass.ts) ersetzen. Die Ableitung in `derive.ts` kann bleiben, sie erwartet nur eine Liste von OSM-Objekten. |
| Bessere Erkennung von Einstiegen, z. B. Steilufer, Schilf oder Privatgrundstücke | Konstanten und Regeln in [accesses.ts](functions/src/osm/accesses.ts) und [tags.ts](functions/src/osm/tags.ts). Vorher sollten Einstiege vor Ort stichprobenartig geprüft werden. |
| Letzte Ergebnisse speichern, damit die App ohne Empfang nutzbar bleibt | [web/src/hooks/useSearch.ts](web/src/hooks/useSearch.ts) |
| Konten, eigene Einstiege, Bewertungen und Meldungen, wie im Paper vorgesehen | Firebase Authentication, neue Sammlung in Firestore samt [Regeln](firebase/firestore.rules), neue Function in [index.ts](functions/src/index.ts), Typen in [shared/api.ts](functions/src/shared/api.ts), neue Ansicht in `web/src/components` |
| Meereszugänge | Küstenlinien (`natural=coastline`) in der Abfrage von [overpass.ts](functions/src/osm/overpass.ts) und in [water.ts](functions/src/osm/water.ts) |
| Weitere Länder | Landesgrenzen in [shared/constants.ts](functions/src/shared/constants.ts), je Land eine Quelle für amtliche Badestellen nach dem Vorbild von [functions/src/ages](functions/src/ages), Länderfilter in [places.ts](functions/src/search/places.ts) |

### Technisch sinnvoll

| Idee | Wo anzusetzen ist |
|---|---|
| Erste Suche nach einer Pause beschleunigen. Eine dauerhaft bereite Instanz kostet allerdings laufend Geld. | `minInstances` in [functions/src/index.ts](functions/src/index.ts) |
| Tests bei jeder Änderung automatisch ausführen | z. B. GitHub Actions in `.github/workflows` |
| Einheitliche Sprache im Code. Die gespeicherten Werte sind deutsch (`'see'`, `'offiziell'`), die Bezeichner englisch. Eine Umstellung erfordert neue Importe. | [shared/api.ts](functions/src/shared/api.ts), [domain/types.ts](functions/src/domain/types.ts) |
| Java 25, sobald die Firebase-Werkzeuge es ab Version 16 verlangen | `Install-Java` in [scripts/helpers.ps1](scripts/helpers.ps1) |
| iPhone-Version: mit Capacitor möglich, erfordert aber einen Mac und ein Apple-Entwicklerkonto | `npx cap add ios` im Ordner `web` |

## 8. Sicherheit

Stand der Prüfung vom 19.12.2026:

| Bereich | Umsetzung |
|---|---|
| Eingaben | Das Backend prüft jede Anfrage mit zod. Der Startpunkt muss in Österreich liegen. Gewässertypen kommen aus einer festen Liste, die Ortssuche nimmt 2 bis 100 Zeichen. Der Suchtext wird kodiert an Photon weitergegeben. |
| Antworten | Fehlermeldungen verraten keine internen Details. Jede Schnittstelle nimmt nur ihre HTTP-Methode an. Ergebnisse werden nicht zwischengespeichert (`Cache-Control: no-store`). |
| Missbrauch | Höchstens 30 Suchen und 60 Ortsanfragen pro Minute und IP-Adresse ([rateLimit.ts](functions/src/rateLimit.ts)), höchstens 10 Instanzen. Firebase App Check fehlt noch. |
| Darstellung | React maskiert alle Texte. Es gibt kein `innerHTML` und kein `eval`. Links aus Server-Antworten sind nur mit `https://` anklickbar ([links.ts](web/src/utils/links.ts)). |
| Datenbank | Die Regeln für Firestore und Storage verbieten jeden direkten Zugriff. Nur das Backend liest und schreibt. |
| Android | Die Store-Version erlaubt nur HTTPS und hat eine feste Server-Adresse. Die WLAN-Version erlaubt HTTP, weil der Rechner im WLAN kein HTTPS hat. |
| Bibliotheken | `npm audit` findet in den ausgelieferten Paketen 0 Lücken. 14 Meldungen betreffen nur das Entwicklungswerkzeug `firebase-tools`. Sie lassen sich erst mit Version 16 beheben, die Java 25 verlangt. |
| Downloads der Skripte | Node.js, Java, Valhalla und die Android-Werkzeuge werden mit Prüfsummen geprüft. Bei Python und dem Geofabrik-Auszug fehlt eine Prüfsumme. |

## 9. Team und KI-Einsatz

Der Prototyp ist eine Gruppenarbeit.

**Team:** *Vom Team auszufüllen.*

| Name | Aufgaben |
|---|---|
| | |

**KI-Einsatz:** Das LV-Konzept verlangt Angaben zum Einsatz von KI.

- **Werkzeug:** Claude Code von Anthropic, Modell Claude Opus 5.5
- **Grundlage:** das Paper „Badestellen-Finder. Cloud Service Konzept“ von Franziska Bartelme
- **Mit KI erstellt:** Quellcode, Tests, Skripte, diese README und die ToDo-Liste
- **Ablauf:** Rückfragen, Entscheidungen und Prüfschritte stehen chronologisch im [Entwicklungsprotokoll](docs/PROTOKOLL.md). Die Entscheidungen F1 bis F9 hat Franziska Bartelme getroffen.
- **Eigener Anteil:** *Vom Team auszufüllen, z. B. Konzept, Entscheidungen, Tests auf Geräten, Betrieb in der Cloud, Store-Eintrag.*

## 10. Datenquellen und Lizenzen

© OpenStreetMap-Mitwirkende ([ODbL](https://www.openstreetmap.org/copyright)), [AGES](https://www.ages.at/umwelt/wasser/badegewaesser-monitoring), [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/), [Photon](https://photon.komoot.io/), [Valhalla](https://github.com/valhalla/valhalla)
