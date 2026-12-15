# Badestellen-Finder

Prototyp zum Paper „Badestellen-Finder. Cloud Service Konzept“ (COM503 Verteilte Systeme, Ferdinand Porsche FernFH).

Die Web-App findet Badestellen und mögliche Einstiege in Seen und Flüsse im Umkreis von 5 km. Sie zeigt die Fußwege zu den zwei am schnellsten erreichbaren Einstiegen sowie Wasserqualität und Wassertemperatur der AGES.

- [Paper](BadestellenFinder_Bartelme_Franziska.pdf)
- [Entwicklungsprotokoll](PROTOKOLL.md) mit allen Rückfragen und Entscheidungen

## Starten (Windows 10 oder neuer)

Einmalig einrichten. Das Skript lädt Node.js, Java, Valhalla und die Österreich-Karte in den Projektordner. Dafür werden rund 4 GB Speicherplatz und etwas Geduld benötigt. Am System wird nichts verändert.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

Danach die App starten:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

Beim ersten Start werden die AGES- und OSM-Daten importiert. Der öffentliche OSM-Server ist oft ausgelastet. Bricht der Import ab, genügt ein neuer Start.

| Adresse | Inhalt |
|---|---|
| http://127.0.0.1:5000 | App |
| http://127.0.0.1:4000 | Übersicht der Firebase-Emulatoren (Datenbank, Speicher, Protokolle) |

Beispiele zum Ausprobieren: „Seewalchen am Attersee“ oder „Wien Donaustadt“. In den Einstellungen zeigt „Alle Gewässer in der Nähe“ auch Einstiege aus OpenStreetMap.

## Aufbau

```
Browser (React, MapLibre) ──── Kartenkacheln ──── OpenFreeMap
   │ HTTPS, JSON und GeoJSON
Firebase Hosting ── Cloud Functions ─┬─ Cloud Firestore (Einstiege)
                                     ├─ Cloud Storage (Rohdaten, Geometrien)
                                     ├─ Valhalla (Gehzeiten, Routen)
                                     ├─ Photon (Ortssuche)
                                     └─ AGES, Overpass API (Importe)
```

| Ordner | Inhalt |
|---|---|
| `functions/src/ages` | Prüfung und Umwandlung der AGES-Daten |
| `functions/src/osm` | Abruf der OSM-Daten, Ableitung der Einstiege, Zuordnung zu AGES |
| `functions/src/search` | Suche, Valhalla, Prüfung der Uferseite, Ortssuche |
| `functions/src/data`, `imports` | Datenbankzugriff und Ablauf der Importe |
| `functions/src/shared/api.ts` | gemeinsame Datentypen von App und Backend |
| `web/src` | Web-App |
| `scripts`, `valhalla` | Einrichtung und Start der lokalen Dienste |

Schnittstellen: `POST /api/search` (Standort und Filter) und `GET /api/places?q=…` (Ortsvorschläge).

## Entwicklung

Die Werkzeuge liegen in `.tools`. In PowerShell zuerst den Pfad setzen:

```powershell
$env:PATH = "$PWD\.tools\node;$PWD\.tools\java\bin;$env:PATH"
npm test                 # automatische Tests
npm run build            # Backend und Web-App bauen
npm run import -- ages   # Daten neu importieren: ages, osm oder all (Emulatoren müssen laufen)
npm run dev -w web       # Web-App mit automatischer Aktualisierung
```

Weitere Pilotregionen lassen sich in `functions/src/config.ts` ergänzen.

## Grenzen des Prototyps

- OSM-Einstiege gibt es nur für Attersee und Wien, offizielle Badestellen für ganz Österreich.
- Außerhalb der Pilotregionen wird nicht geprüft, ob der Fußweg am richtigen Ufer endet.
- Die App läuft lokal in den Firebase-Emulatoren. Eine Veröffentlichung in der Cloud wurde nicht getestet. Sie erfordert ein Firebase-Projekt im Blaze-Tarif und eine über HTTPS erreichbare Valhalla-Instanz. Deren Adresse gehört in `functions/.env.<Projekt-ID>`.
- Benutzerkonten, Bewertungen und eigene Einstiege sind laut Paper erst für eine spätere Version vorgesehen.
- Abgeleitete Einstiege sind Vorschläge. Ob man dort baden darf, muss vor Ort geprüft werden.

## Datenquellen

© OpenStreetMap-Mitwirkende ([ODbL](https://www.openstreetmap.org/copyright)), [AGES](https://www.ages.at/umwelt/wasser/badegewaesser-monitoring), [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/)
