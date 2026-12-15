# Entwicklungsprotokoll Badestellen-Finder

Dieses Protokoll hält in zeitlicher Reihenfolge fest, wie der Prototyp zum Paper „Badestellen-Finder. Cloud Service Konzept“ (COM503) entstanden ist. Es enthält alle Rückfragen mit Antworten, alle Entscheidungen mit Begründung sowie aufgetretene Probleme.

- **Datum:** 15.12.2026
- **Auftrag und Antworten auf Rückfragen:** Franziska Bartelme
- **Umsetzung:** Claude Code (KI-Assistent, Modell Claude Opus 5.5)

**Kennzeichnung:** **F** = Rückfrage an die Verfasserin, **E** = Entscheidung bei der Umsetzung, **P** = Problem und Lösung. Verweise wie „Kap. V.B“ beziehen sich auf das Paper.

## 1. Analyse des Papers und der Voraussetzungen

Das Paper wurde einschließlich der beiden Mockups und der Architekturgrafik ausgewertet. Danach wurden die externen Dienste mit echten Anfragen geprüft:

| Dienst | Ergebnis |
|---|---|
| AGES (`badegewaesser_db.json`) | erreichbar, 260 Badestellen mit Messwerten bis August 2026 |
| OpenFreeMap | erreichbar |
| Overpass API | erreichbar, aber oft überlastet (HTTP 502 und 504) |
| Photon (Ortssuche) | erreichbar |
| Valhalla (öffentliche Testinstanz) | erreichbar |

Auf dem Entwicklungsrechner (Windows 10) war nur Node.js 14.9 installiert. Das ist für Firebase und Vite zu alt. Java und Docker fehlten.

## 2. Rückfragen, erste Runde

**F1: Wo soll das Firebase-Backend laufen?** Der im Paper genannte Blaze-Tarif verlangt ein Google-Projekt mit Zahlungsart.
*Antwort:* lokale Firebase-Emulatoren.
*Folge:* Es entstehen keine Kosten, und es ist kein Konto nötig. Der Code verwendet die normalen Firebase-Schnittstellen.

**F2: Wie sollen aktuelles Node.js und Java bereitgestellt werden?**
*Antwort:* portabel im Projektordner.
*Folge:* `scripts/setup.ps1` lädt alles in den Ordner `.tools`, den Git ignoriert. Vorhandene Installationen bleiben unverändert.

**F3: Welche Valhalla-Instanz soll verwendet werden?** Empfohlen war die öffentliche Instanz.
*Antwort:* eigene lokale Instanz, wie im Paper beschrieben.

**F4: Für welches Gebiet sollen OSM-Einstiege importiert werden?** AGES-Daten werden immer für ganz Österreich geladen.
*Antwort:* Pilotregionen. Gewählt wurden Attersee (wie im Mockup) und Wien mit Alter und Neuer Donau.

## 3. Valhalla ohne Docker

**E1: Valhalla als Windows-Programm.** Für F3 war zunächst Docker Desktop vorgesehen. Bei der Prüfung zeigte sich, dass das offizielle Paket `pyvalhalla` fertige Windows-Programme enthält, darunter den HTTP-Dienst. Damit ist eine eigene Instanz ohne Docker möglich, ebenfalls portabel.

## 4. Rückfragen, zweite Runde

**F5: Welcher Name gilt?** Im Text steht „Badestellen-Finder“, in den Mockups „Badezugang Österreich“.
*Antwort:* Badestellen-Finder. Die Gestaltung folgt den Mockups.

**F6: Welcher Dienst wandelt Ortsnamen in Koordinaten um?** Das Paper sieht die Ortseingabe vor, nennt aber keinen Dienst.
*Antwort:* Photon.

**F7: Was bewirkt der Schalter „Zugänge anzeigen“ im Mockup?** Im Text wird er nicht erklärt.
*Antwort:* Er blendet die Fußwege zu den zwei schnellsten Einstiegen ein oder aus.

**F8: Welche Auswahl gilt beim ersten Öffnen?**
*Antwort:* wie im Mockup: offizielle Badestellen, See und Fluss aktiv, Meer aus.

## 5. Werkzeuge und Wegenetz (ab 19:23 Uhr)

**E2: Feste Versionen und Prüfsummen.** Node.js 24, Java 21, Python 3.12 und Valhalla 3.9.3. Downloads von Node.js, Java und Valhalla werden mit der Prüfsumme des Anbieters verglichen.

**P1: Falsches Entpackprogramm.** Das Setup-Skript fand in einer Git-Umgebung das `tar` von Git, das keine Windows-Pfade versteht. *Lösung:* Das Windows-eigene `tar.exe` wird mit vollem Pfad aufgerufen.

**P2: Valhalla-Programme beendeten sich ohne Meldung.** *Ursache:* Der Ordner mit den Programmbibliotheken fehlte im Suchpfad. *Lösung:* Die Skripte setzen den Pfad. Ein Test mit den Daten von Liechtenstein war danach erfolgreich.

Das Wegenetz für Österreich wurde aus dem Geofabrik-Auszug (818 MB) in rund neun Minuten aufgebaut und belegt 800 MB.

## 6. Backend

**E3: Aufbau.** Ein Projekt mit zwei Teilen, `functions` (Cloud Functions) und `web` (React). Beide verwenden dieselben Datentypen aus `functions/src/shared/api.ts`.

**E4: Alle externen Daten laufen über das Backend.** Das gilt auch für die Ortssuche, damit Photon die IP-Adresse der Nutzer nicht sieht. Nur die Kartenkacheln lädt der Browser direkt von OpenFreeMap, wie in der Architekturgrafik.

**E5: Datenstände als vollständige Kopien.** Jeder Import schreibt einen neuen Datenstand. Erst danach wird der Verweis darauf umgestellt (Kap. V.B). Bei einem Fehler gilt automatisch der alte Stand weiter. Ist ein neuer Datenstand leer oder weniger als halb so groß wie der bisherige, wird er verworfen.

**E6: Drei getrennte Zeitpunkte.** Gespeichert werden der Stand der Quelle, der Tag der Messung und der Zeitpunkt des Imports. Als Stand der Quelle gilt bei AGES die Angabe `Last-Modified` der Datei, bei OSM der von Overpass gemeldete Datenstand.

**E7: Bedeutung der AGES-Codes.** Die Datei erklärt die Bewertungen nicht. Die Anzahl der Codes für 2025 (251 A, 7 B, 1 C, 1 D) stimmt genau mit dem AGES-Bericht überein (ausgezeichnet, gut, ausreichend, mangelhaft). Zwei weitere Codes (F und G, nur in älteren Jahren) sind nicht belegt und werden unverändert als „Code F“ bzw. „Code G“ gezeigt.

**E8: Gewässertyp der AGES-Badestellen.** Die Datei enthält keinen Typ. Standard ist „See“, nur die Neue Donau gilt als Fluss. In den Pilotregionen hat die Angabe aus OSM Vorrang.

**E9: Fehlerhafter AGES-Eintrag.** „Wolfgangsee, St. Gilgen – Gamsjaga“ hat die Koordinaten 0/0. Der Eintrag wird abgelehnt und im Import vermerkt. Es bleiben 259 Badestellen.

**E10: Regeln für abgeleitete Einstiege.** Das Paper nennt keine Zahlenwerte. Nach Versuchen mit den echten Attersee-Daten gelten:

| Regel | Wert |
|---|---|
| Wegende ohne Anschluss gilt als Einstieg | höchstens 25 m vom Ufer |
| vorbeiführender Weg gilt als Einstieg | höchstens 10 m vom Ufer |
| Mindestabstand zwischen abgeleiteten Einstiegen am selben Ufer | 150 m |
| Badeort gehört zum Gewässer | höchstens 100 m vom Ufer |
| Seen ohne Namen | ab 10.000 m², mit Namen ab 2.000 m² |

Die Verbindung zum Ufer darf kein Gebäude, keinen Zaun, keine Mauer, kein Bahngleis und kein Wasser kreuzen. Ein offenes Tor gilt als Durchgang. Private Wege, Brücken und Grundstückszufahrten werden ausgelassen. Alle Werte stehen am Anfang von `functions/src/osm/derive.ts`.

**E11: Weitere OSM-Attribute.** Zusätzlich zu `leisure=bathing_place` werden `leisure=swimming_area`, `leisure=beach_resort` und `natural=beach` als Badeorte übernommen. Am Attersee sind die meisten Badeplätze so erfasst.

**E12: Zuordnung von AGES und OSM.** Eine AGES-ID wird nur übernommen, wenn Lage (höchstens 400 m), Gewässername und Ortsname zusammenpassen und genau ein Paar übrig bleibt. Beispiel: Litzlberg und Seewalchen sind eindeutig. Für Weyregg kommen zwei Badeorte infrage, daher bleibt die Zuordnung offen.

**E13: AGES-Koordinaten im Wasser.** Viele amtliche Punkte liegen im Gewässer. In den Pilotregionen wird für den Fußweg der nächste Uferpunkt verwendet. Welches Ufer gemeint ist, geht aus den Daten nicht hervor. Die Uferseite gilt dort deshalb als ungeprüft.

**E14: Prüfung der Uferseite.** Zu jedem OSM-Einstieg wird der Uferverlauf im Umkreis von 150 m gespeichert. Kreuzt die Linie vom Ende des Fußwegs zum Einstieg das Ufer, gilt der Einstieg als nicht erreicht. Außerhalb der Pilotregionen fehlt diese Information. Die App weist in der Einzelansicht darauf hin.

**E15: Bekannte Sperren.** Nicht empfohlen werden Badestellen mit amtlicher Sperre und Einstiege mit `access=private` oder `access=no`. Sie erscheinen weiterhin in der Liste. Strandbäder mit Eintritt gelten nicht als gesperrt.

**E16: Fähren.** Valhalla bezieht auch beim Gehen Fähren ein. Da am Attersee Schiffe verkehren, werden Fähren bei der Berechnung gemieden.

**E17: Importe von Hand.** Die Zeitpläne (OSM wöchentlich, AGES täglich von Mai bis September) sind als Cloud Functions angelegt. Die Emulatoren lösen sie nicht selbst aus. Lokal startet der Import daher mit `npm run import`.

## 7. Web-App

**E18: Verhalten bei Ausfällen** (Kap. V.C):

| Ausfall | Verhalten |
|---|---|
| Valhalla nicht erreichbar | Einstiege ohne Route, sortiert nach Luftlinie, mit Hinweis |
| nur ein Teil der Gehzeiten berechnet | keine Rangfolge und keine Empfehlung, mit Hinweis |
| Karte nicht verfügbar | Ergebnisse in der Liste |
| keine AGES-Daten | Wasserqualität „unbekannt“ |

**E19: Veraltete Messwerte.** Das Datum steht immer bei der Temperatur. Ist die Messung älter als 30 Tage, erscheint ein zusätzlicher Hinweis.

**E20: Datenschutz.** Der Standort wird nur auf Knopfdruck abgefragt und weder im Browser noch im Backend gespeichert. Nur die Einstellungen bleiben im Browser. Die Regeln von Firestore und Cloud Storage verbieten jeden direkten Zugriff.

**E21: Option „Meer“.** Sie ist wie im Mockup vorhanden. Küsten werden noch nicht importiert, da Österreich keine hat. Die App nennt das in der Beschreibung.

**P3: Leere Karte.** Das Stylesheet von MapLibre überschrieb die Positionierung, die Karte hatte dadurch keine Höhe. *Lösung:* Höhe statt Position festgelegt.

**P4: Unpassende Ortsvorschläge.** Bei „Seewalchen“ erschien eine Autobahnabfahrt vor der Gemeinde. *Lösung:* Städte und Gemeinden stehen zuerst.

## 8. Datenimport

**P5: Überlasteter Overpass-Server.** Eine einzelne Abfrage für Wien brach nach vier Minuten ab. *Lösung:* Die Regionen werden in Kacheln geladen. Der erste vollständige Import scheiterte trotzdem nach acht Versuchen, und die fertigen Kacheln gingen verloren. *Lösung:* Geladene Kacheln bleiben 24 Stunden in Cloud Storage, ein neuer Versuch lädt nur die fehlenden. Der zweite Import war nach etwa elf Minuten vollständig: 183 Einträge am Attersee und 748 in Wien.

## 9. Prüfung mit echten Daten

Die App wurde in Microsoft Edge in Smartphone- und Desktopgröße bedient. Geprüft wurden Standortfreigabe, Ortseingabe, Auswahl auf der Karte, Einstellungen und Einzelansicht. Der Ausfall von Valhalla, eine fehlende Karte und ein verweigerter Standort wurden ebenfalls ausgelöst.

| Suche | Dauer | Ergebnis |
|---|---|---|
| Seewalchen, offizielle Badestellen | 0,5 s | 2 Badestellen, beide mit Route |
| Wien Kaisermühlen, offizielle Badestellen | 0,6 bis 1,1 s | 12 Badestellen |
| Wien Kaisermühlen, alle Gewässer | 1,5 s | 418 Einstiege, alle mit Gehzeit geprüft |
| Donauinsel, offizielle Badestellen | 0,7 s | nächste Badestelle 500 m Luftlinie, aber 1,8 km Fußweg über die Brücke |

Die jeweils erste Suche nach einem Neustart dauerte 5 bis 8 Sekunden, weil die Cloud Function dann erst geladen wird.

**P6: Zu strenge Uferprüfung.** „Mühlwasser, Strandbad Stadlau“ wurde als nicht erreichbar angezeigt. Die AGES-Koordinate liegt im Wasser, und das angenommene Ufer war nicht zwingend das gemeinte. *Lösung:* siehe E13, die Uferseite gilt dort als ungeprüft.

**P7: Badestelle im Wasser.** „Alte Donau, Kaiserwasser“ wurde nicht ans Ufer verlegt, weil das Gewässer in OSM „Kaiserwasser“ heißt. *Lösung:* Auch der zweite Teil des AGES-Namens wird mit dem Gewässernamen verglichen. Damit sind es 749 Einträge in Wien.

**P8: Darstellung.** Die Einzelansicht war auf dem Smartphone zu breit, und die Liste verdeckte einen Teil der Quellenangabe. Beides wurde korrigiert.

**P9: Start-Skript.** Beim Test von `scripts/start.ps1` fielen zwei Schwächen auf. Ein zweiter Start bei laufender App führte zu Konflikten, und die App galt als bereit, bevor die Cloud Functions geladen waren. *Lösung:* Das Skript prüft zuerst die Ports und wartet dann auf eine Antwort des Backends.

## 10. Stand am Ende

- 36 automatische Tests (32 Backend, 4 Web-App) sind erfolgreich.
- Nicht getestet: Veröffentlichung in der Google-Cloud, Auslösung der Zeitpläne, Darstellung auf echten Smartphones.
- Bei den AGES-Daten war am Testtag keine Badestelle gesperrt. Die Anzeige von Sperren ist daher nur durch Tests mit Beispieldaten abgesichert.
