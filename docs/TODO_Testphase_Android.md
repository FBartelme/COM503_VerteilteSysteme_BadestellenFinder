# ToDo: Badestellen-Finder als offener Test im Google Play Store

Diese Liste ist für alle, die am Projekt weiterarbeiten. Sie zeigt, was bis zum Testbetrieb im Play Store noch fehlt, in welcher Reihenfolge es zu erledigen ist und wo im Code man ansetzt.

**Ziel:** Bis **15.01.2027** läuft ein offener Test der Android-App im Play Store. Kommilitoninnen und Kommilitonen installieren die App dort und testen sie.

**Stand 19.12.2026:**

- **Lauffähig:** Die App funktioniert vollständig mit dem Backend auf einem Rechner im WLAN (siehe [README](../README.md), Anleitung).
- **Vorbereitet für die Veröffentlichung:**
  - signierter Release-Build
  - Begrenzung der Anfragen
  - Datenschutzerklärung
  - Link für Rückmeldungen
- **Offen:** Konten, Cloud-Betrieb und Store-Eintrag. Diese Punkte brauchen Zugänge und Entscheidungen im Team.

Erledigte Punkte sind abgehakt. Wer eine Aufgabe übernimmt, trägt den eigenen Namen dahinter ein, z. B. `(Anna)`.

## Wichtige Termine

| Datum | Was |
|---|---|
| 22.12.2026 | Entwicklerkonto bestätigt, erste Version im geschlossenen Test hochgeladen |
| 24.12.2026 | **Spätester Termin:** mindestens 12 Testende sind im geschlossenen Test angemeldet |
| 07.01.2027 | Die 14 Tage sind um. Produktionszugriff beantragen. |
| 14.01.2027 | Prüfung durch Google abgeschlossen (laut Google meist bis zu 7 Tage) |
| 15.01.2027 | Offener Test startet |
| 17.01.2027, 23:59 | Abgabe des Prototyps: Binärdatei, Quellcode, README |
| 23.01.2027 | Präsentation mit Demo (MS Teams) |

## Die wichtigste Hürde: der Pflicht-Test von Google

Für private Entwicklerkonten, die nach dem 13.11.2023 angelegt wurden, verlangt Google vor dem offenen Test einen **geschlossenen Test**:

- mindestens **12 Testende**
- **14 Tage ohne Unterbrechung** angemeldet
- danach den Produktionszugriff beantragen und die Prüfung abwarten

Erst danach lässt sich der offene Test freischalten. Konten von Organisationen sind von dieser Regel ausgenommen.

Quellen: [Play Console Help: App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465), [Zusammenfassung der Regel](https://testerscommunity.com/blog/google-play-12-testers-policy)

**Folge für den Zeitplan:** Der 15.01. ist nur erreichbar, wenn der geschlossene Test **spätestens am 24.12.** mit 12 angemeldeten Personen läuft. Über die Feiertage arbeitet Google oft langsamer, der Zeitplan hat also kaum Puffer.

**Gute Nachricht:** Die Kommilitoninnen und Kommilitonen können genau diese 12 Testenden sein. Schon der geschlossene Test erfüllt also das eigentliche Ziel. Der offene Test ist danach nur noch eine Zugabe.

## Plan B, falls es knapp wird

| Weg | Vorteil | Nachteil |
|---|---|---|
| Beim **geschlossenen Test** bleiben | Testen über den Play Store, Updates kommen automatisch | Jede Person muss mit ihrem Google-Konto auf der Liste stehen |
| **Firebase App Distribution** | Ohne Prüfung durch Google, Einladung per E-Mail, kostenlos, gleiches Firebase-Projekt | Nicht im Play Store, Installation aus unbekannter Quelle nötig |
| APK direkt weitergeben | sofort möglich | Updates von Hand, Warnhinweise beim Installieren |

**Empfehlung:** Den geschlossenen Test so früh wie möglich starten und Firebase App Distribution als Reserve vorbereiten.

## 1. Konten und Organisatorisches (sofort, bis 22.12.)

Diese Punkte gehen nicht im Code. Wer sie übernimmt, braucht die jeweiligen Zugänge.

- [ ] **Google-Play-Entwicklerkonto** anlegen (privat, einmalig 25 US-Dollar) und die Identität bestätigen. Die Bestätigung kann einige Tage dauern.
  - Name und Kontakt-E-Mail des Kontos werden im Play Store öffentlich angezeigt. Am besten eine eigene E-Mail-Adresse für die App verwenden.
  - Im Team festlegen, wem das Konto gehört. Diese Person lädt die Versionen hoch und verwahrt den Signaturschlüssel.
- [ ] **Firebase-Projekt** über das Team besorgen: Blaze-Tarif und Rolle mit Berechtigung zum Veröffentlichen
- [ ] **Liste der Testenden** sammeln: mindestens 15 Personen, damit es auch bei Ausfällen reicht. Von jeder Person die E-Mail ihres Google-Kontos (meist Gmail).
  - Am einfachsten über eine Google-Gruppe, die in der Play Console als Testliste eingetragen wird
- [ ] Testende **vorwarnen**: Sie müssen den Einladungslink annehmen, die App installieren und **14 Tage angemeldet bleiben**.
- [ ] **Formular für Rückmeldungen** anlegen, z. B. Google Forms oder Microsoft Forms. Der Link kommt beim Bauen mit `-Feedback` in die App.
  - Google fragt beim Antrag auf Produktionszugriff nach den Rückmeldungen.

## 2. App für den Play Store vorbereiten (Code)

- [x] Signaturschlüssel für den Store erzeugen: `scripts/create-upload-key.ps1`
  - Ausführen muss es die Person, der das Entwicklerkonto gehört.
  - Der Schlüssel landet in `keys/` und steht nicht im Git. **Doppelt sichern**: Ohne ihn lassen sich keine Updates mehr hochladen.
- [x] Release-Build als **App Bundle (AAB)**:
  - Befehl: `scripts/build-android.ps1 -Release -Server https://<Projekt-ID>.web.app -VersionCode 1`
  - Der Build wurde mit einem Test-Schlüssel geprüft.
- [x] Versionsnummer über `-VersionCode`. Bei jedem Upload um 1 erhöhen.
- [x] Ziel-API: Neue Apps müssen mindestens Android 16 (API 36) als Ziel haben. Die App hat API 37. ([Quelle](https://support.google.com/googleplay/android-developer/answer/11926878))
- [x] Unverschlüsseltes HTTP nur noch in der Debug-Version erlaubt (`web/android/app/build.gradle`)
- [x] Einstellung „Server“ in der Store-Version ausgeblendet (`web/src/services/buildConfig.ts`)
- [x] Datenschutzerklärung `web/public/datenschutz.html`, in den Einstellungen verlinkt
- [x] Hinweis „Testversion“ und Link für Rückmeldungen in den Einstellungen
- [ ] **In der Datenschutzerklärung die Kontaktadresse eintragen** (Platzhalter `[E-Mail-Adresse eintragen]`) und prüfen, ob die Angaben zu Hosting und Diensten stimmen
- [ ] In der Play Console „Play App Signing“ aktivieren (Standard bei neuen Apps)
- [ ] Release-APK auf **mindestens zwei echten Handys** testen. Bisher lief die App nur im Emulator und als Debug-Version.

## 3. Backend in die Cloud bringen

Ausführlich in der README unter „Umstieg auf Firebase“.

- [ ] **Valhalla mit HTTPS** betreiben, am einfachsten im selben Google-Projekt:
  - Variante A: Container in **Cloud Run**, mit dem fertigen Wegenetz für Österreich im Image (`valhalla/data`, rund 1 GB). Das Wegenetz baut `scripts/build-valhalla.ps1`.
  - Variante B: kleine virtuelle Maschine mit Valhalla und einem HTTPS-Proxy
  - Läuft Valhalla woanders als bei Google, die Angaben in `web/public/datenschutz.html` anpassen
- [ ] Adresse als `VALHALLA_URL` in `functions/.env.<Projekt-ID>` eintragen
- [ ] **Budgetwarnung** im Google-Cloud-Projekt einrichten, z. B. bei 10 Euro
- [ ] `npm run build` und `npx firebase deploy --project <Projekt-ID>` ausführen
- [ ] **Importe einmal auslösen** (Cloud Scheduler → „Jetzt ausführen“): erst AGES, dann OSM
  - Der OSM-Import kann wegen des ausgelasteten Overpass-Servers mehrere Anläufe brauchen.
- [ ] Die Web-App unter `https://<Projekt-ID>.web.app` prüfen: Suche in Seewalchen und in Wien, Ortssuche, Einzelansicht, `/datenschutz.html`
- [ ] Systemtests gegen die Cloud laufen lassen (README, Abschnitt Tests)

## 4. Sicherheit

- [x] **Begrenzung der Anfragen:** höchstens 30 Suchen und 60 Ortsanfragen pro Minute und IP-Adresse (`functions/src/rateLimit.ts`)
  - Gezählt wird pro Instanz der Cloud Function. Das reicht für den Test.
- [x] Links aus Server-Antworten nur mit `https://` anklickbar (`web/src/utils/links.ts`)
- [x] `npm audit fix` ausgeführt: In den ausgelieferten Paketen gibt es 0 Lücken. Die verbleibenden 14 Meldungen betreffen nur das Entwicklungswerkzeug `firebase-tools` (siehe README).
- [x] Store-Version als Release-Build, nicht debugbar
- [ ] **Firebase App Check** mit Play Integrity, damit nur die echte App das Backend nutzen kann. Das geht erst mit dem Firebase-Projekt, weil Android dafür `google-services.json` braucht:
  1. App in der Firebase-Konsole registrieren, `google-services.json` nach `web/android/app/`
  2. In der Android-App ein App-Check-Token holen, z. B. mit dem Plugin `@capacitor-firebase/app-check`, und bei jeder Anfrage als Header `X-Firebase-AppCheck` mitschicken (`web/src/services/api.ts`)
  3. Im Backend den Header prüfen, mit `getAppCheck().verifyToken()` aus `firebase-admin/app-check` in `functions/src/index.ts`
  4. Erst prüfen, ob alles läuft, dann erzwingen
- [ ] Optional: Antworten des Servers in der App prüfen, statt sie ungeprüft zu übernehmen, z. B. mit den zod-Schemas des Backends
- [ ] Optional: `firebase-tools` auf Version 16 heben, sobald Java 25 in `scripts/setup.ps1` steckt. Das behebt die übrigen Meldungen von `npm audit`.

## 5. Store-Eintrag in der Play Console

- [ ] **App anlegen:** Name „Badestellen-Finder“, Sprache Deutsch, App (kein Spiel), kostenlos
- [ ] **Kurzbeschreibung** (höchstens 80 Zeichen), z. B. „Badestellen und Einstiege in Seen und Flüsse finden, mit Fußweg und Wasserqualität“
- [ ] **Ausführliche Beschreibung** (höchstens 4000 Zeichen), mit Hinweis auf Testversion, Pilotregionen Attersee und Wien und dem Sicherheitshinweis
- [ ] **Grafiken:**
  - App-Symbol 512 × 512 px
  - Vorschaugrafik 1024 × 500 px
  - mindestens 2 Bildschirmfotos vom Handy (Vorlagen in `docs/bilder/`)
- [ ] **Link zur Datenschutzerklärung:** `https://<Projekt-ID>.web.app/datenschutz.html`
- [ ] **Datensicherheit** ausfüllen:
  - Standort (genau und ungefähr): wird an den eigenen Server geschickt, nur für die Suche verarbeitet, nicht gespeichert, nicht weitergegeben, Übertragung verschlüsselt
  - Suchtext der Ortssuche: wird über den eigenen Server an Photon weitergegeben
  - keine Konten, keine Werbung, keine Analyse
- [ ] **Altersfreigabe:** Fragebogen ausfüllen
- [ ] **Zielgruppe:** Erwachsene, nicht für Kinder
- [ ] **Weitere Angaben:** keine Werbung, keine Anmeldung nötig
- [ ] **Geschlossenen Test** anlegen, Testliste zuweisen, `apk/Badestellen-Finder.aab` hochladen, zur Prüfung senden
- [ ] **Einladungslink** an die Testenden schicken und prüfen, ob mindestens 12 angemeldet sind

## 6. Rechtliches prüfen

- [ ] Nutzungsbedingungen der **AGES-Daten** für die Verwendung in einer App prüfen. Die Quelle wird in der App bereits angegeben.
- [ ] Nutzungsregeln von **Photon** und **Overpass** prüfen. Beide öffentlichen Server sind nur für geringe Last gedacht. Für einen Test mit wenigen Personen reicht das.
- [ ] Klären, ob für die App ein **Impressum** nötig ist (österreichisches E-Commerce- und Mediengesetz)

## 7. Während des geschlossenen Tests (24.12. bis 07.01.)

- [ ] Rückmeldungen sammeln und Fehler beheben
  - Neue Versionen lassen sich jederzeit hochladen, mit höherem `-VersionCode`. Die 14 Tage laufen dabei weiter.
- [ ] Kosten und Fehlerprotokolle in Firebase im Blick behalten
- [ ] Am **07.01.** in der Play Console den **Produktionszugriff beantragen** und die Fragen zum Test beantworten: Ablauf, Rückmeldungen, Änderungen

## 8. Offener Test (ab ca. 14.01.)

- [ ] Nach der Freigabe einen **offenen Test** anlegen und die geprüfte Version übernehmen
- [ ] Länder festlegen: Österreich, eventuell auch Deutschland
- [ ] Link zum Play Store verteilen

## 9. Abgabe an der Hochschule (17.01.2027)

Laut LV-Konzept: „Software im Binär- und Sourcecode hochladen. Kurze Dokumentation im ‚ReadMe‘ Stil.“

- [ ] In der README den Abschnitt **Team und KI-Einsatz** ausfüllen: Gruppenmitglieder, Aufgabenverteilung, eigener Anteil
  - Das LV-Konzept verlangt einen KI-Hinweis mit Tool, Modell und Art der Nutzung.
- [ ] Aktuellen Stand committen und pushen
- [ ] ZIP mit Quellcode und APK hochladen, ohne `node_modules`, `.tools`, `keys` und `valhalla/data`
- [ ] Präsentation mit Demo vorbereiten. Als Reserve ein **Video der Demo** aufnehmen, falls Netz oder Backend ausfallen.
  - Inhalt: Konzepte verteilter Systeme zeigen, z. B. Client-Server, REST, synchrone Suche und zeitgesteuerte Importe, Skalierung, Fehlertoleranz

## Mögliche Weiterentwicklung nach dem Test

- **Weitere Regionen:** Die OSM-Daten gibt es bisher nur für Attersee und Wien.
  - Statt live bei jeder Suche besser einmal pro Woche ganz Österreich aus dem Geofabrik-Auszug vorberechnen.
  - Alternativ gebietsweise im Hintergrund nachladen, z. B. über Cloud Tasks.
  - Ansatzpunkte im Code:
    - `PILOT_REGIONS` in `functions/src/config.ts`
    - `fetchRegion` in `functions/src/osm/overpass.ts`
    - `functions/src/imports/run.ts`
    - `osmCovered` in `functions/src/search/candidates.ts`
- Weitere Ideen stehen in der README unter „Verbesserungen und Weiterentwicklung“.
