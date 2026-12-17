# Badestellen-Finder

Prototyp zum Paper „Badestellen-Finder. Cloud Service Konzept“ (COM503 Verteilte Systeme, Ferdinand Porsche FernFH).

Die App findet Badestellen und mögliche Einstiege in Seen und Flüsse im Umkreis von 5 km. Sie zeigt die Fußwege zu den zwei am schnellsten erreichbaren Einstiegen sowie Wasserqualität und Wassertemperatur der AGES. Es gibt sie als Android-App und im Browser.

- [Paper](BadestellenFinder_Bartelme_Franziska.pdf)
- [Entwicklungsprotokoll](PROTOKOLL.md) mit allen Rückfragen und Entscheidungen

## Backend starten (Windows 10 oder neuer)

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
| http://127.0.0.1:5000 | App im Browser |
| http://127.0.0.1:4000 | Übersicht der Firebase-Emulatoren (Datenbank, Speicher, Protokolle) |

Beispiele zum Ausprobieren: „Seewalchen am Attersee“ oder „Wien Donaustadt“. In den Einstellungen zeigt „Alle Gewässer in der Nähe“ auch Einstiege aus OpenStreetMap.

## Android-App

Die App läuft ab Android 8. Solange es noch kein Firebase-Projekt gibt, holt sie ihre Daten vom Rechner. Das Backend muss also laufen, und Handy und Rechner müssen im selben WLAN sein.

1. `Badestellen-Finder.apk` auf das Handy übertragen (USB-Kabel oder Cloud-Speicher) und dort öffnen. Android fragt einmalig, ob Apps aus dieser Quelle installiert werden dürfen.
2. Backend mit `scripts\start.ps1` starten. Fragt die Windows-Firewall nach `node.exe`, den Zugriff für das verwendete Netzwerk erlauben. Ist das WLAN in Windows als „Öffentlich“ eingestuft, muss „Öffentliche Netzwerke“ erlaubt sein.
3. App öffnen. Findet sie den Server nicht, unter *Einstellungen → Server* die Adresse eintragen, die das Start-Skript anzeigt, und „Speichern und testen“ antippen.

Manche WLANs, zum Beispiel an Hochschulen, trennen die Geräte voneinander. Dann hilft ein USB-Kabel. Auf dem Handy muss USB-Debugging aktiv sein:

```powershell
.tools\android-sdk\platform-tools\adb.exe reverse tcp:5000 tcp:5000
```

In der App gilt dann die Adresse `127.0.0.1:5000`.

### APK selbst bauen

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-android.ps1    # einmalig, rund 1 GB
powershell -ExecutionPolicy Bypass -File scripts\android-bauen.ps1    # erzeugt Badestellen-Finder.apk
```

Die APK enthält die aktuelle WLAN-Adresse des Rechners als Voreinstellung. Eine andere Adresse lässt sich mit `-Server https://…` angeben. Die APK liegt nicht im Git-Repository.

## Umstieg auf Firebase

Sobald der Zugang vorhanden ist:

1. Firebase-Projekt im Blaze-Tarif mit Hosting, Functions, Firestore und Storage anlegen.
2. Valhalla auf einem Server mit HTTPS betreiben und die Adresse in `functions/.env.<Projekt-ID>` eintragen.
3. `npm run build` und `npx firebase deploy --project <Projekt-ID>` ausführen, danach die Importe einmal auslösen.
4. Die APK mit `-Server https://<Projekt-ID>.web.app` neu bauen. In `web/android/app/src/main/AndroidManifest.xml` kann `usesCleartextTraffic` dann auf `false` stehen.

Diese Schritte sind noch nicht erprobt.

## Aufbau

```
App (React, MapLibre) ──────── Kartenkacheln ──── OpenFreeMap
   │ JSON und GeoJSON (HTTPS, lokal HTTP)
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
| `web/src` | Oberfläche, gemeinsam für Browser und Android |
| `web/android` | Android-Projekt (Capacitor) |
| `functions/test*`, `web/test` | Tests |
| `scripts`, `valhalla` | Einrichtung und Start der lokalen Dienste |

Schnittstellen: `POST /api/search` (Standort und Filter) und `GET /api/places?q=…` (Ortsvorschläge).

## Entwicklung

Die Werkzeuge liegen in `.tools`. In PowerShell zuerst den Pfad setzen:

```powershell
$env:PATH = "$PWD\.tools\node;$PWD\.tools\java\bin;$env:PATH"
npm test                 # schnelle Tests ohne Dienste
npm run test:emulator    # Datenbank und Zugriffsregeln (App vorher beenden)
npm run test:system      # ganze Kette mit echten Daten (App muss laufen)
npm run build            # Backend und Web-App bauen
npm run import -- ages   # Daten neu importieren: ages, osm oder all (Emulatoren müssen laufen)
npm run dev -w web       # Web-App mit automatischer Aktualisierung
```

Weitere Pilotregionen lassen sich in `functions/src/config.ts` ergänzen.

## Grenzen des Prototyps

- OSM-Einstiege gibt es nur für Attersee und Wien, offizielle Badestellen für ganz Österreich.
- Außerhalb der Pilotregionen wird nicht geprüft, ob der Fußweg am richtigen Ufer endet.
- Das Backend läuft lokal in den Firebase-Emulatoren, eine Veröffentlichung in der Cloud wurde nicht getestet.
- Die Android-App wurde auf einem virtuellen Gerät mit Android 14 geprüft, nicht auf einem echten Handy. Die APK ist nur für Tests signiert, nicht für den Play Store.
- Benutzerkonten, Bewertungen und eigene Einstiege sind laut Paper erst für eine spätere Version vorgesehen.
- Abgeleitete Einstiege sind Vorschläge. Ob man dort baden darf, muss vor Ort geprüft werden.

## Datenquellen

© OpenStreetMap-Mitwirkende ([ODbL](https://www.openstreetmap.org/copyright)), [AGES](https://www.ages.at/umwelt/wasser/badegewaesser-monitoring), [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/)
