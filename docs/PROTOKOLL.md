# Entwicklungsprotokoll Badestellen-Finder

Dieses Protokoll hält in zeitlicher Reihenfolge fest, wie der Prototyp zum Paper „Badestellen-Finder. Cloud Service Konzept“ (COM503) entstanden ist. Es enthält alle Rückfragen mit Antworten, alle Entscheidungen mit Begründung sowie aufgetretene Probleme.

- **Datum:** 15.12.2026 (Abschnitte 1 bis 10), 16.12.2026 (Abschnitte 11 bis 16), 19.12.2026 (ab Abschnitt 17)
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

## 10. Stand am Ende der ersten Runde

- 36 automatische Tests (32 Backend, 4 Web-App) sind erfolgreich.
- Nicht getestet: Veröffentlichung in der Google-Cloud, Auslösung der Zeitpläne, Darstellung auf echten Smartphones.
- Bei den AGES-Daten war am Testtag keine Badestelle gesperrt. Die Anzeige von Sperren ist daher nur durch Tests mit Beispieldaten abgesichert.

## 11. Zweite Runde: Tests, einfacherer Code, Android-App (16.12.2026)

**Auftrag:** mehr Tests, für Programmieranfänger lesbarer Code, eine Beschreibung zu jeder Funktion und eine lauffähige kleine Anwendung, am liebsten eine App. Der Firebase-Zugang wird über das Team beschafft, bis dahin bleiben die lokalen Emulatoren.

**F9: In welcher Form soll die App entstehen?**
*Antwort:* nur als Android-App.
*Folge:* Es entsteht eine APK zum Installieren auf dem Handy. Das Backend läuft bis zum Firebase-Zugang weiter auf dem Rechner.

## 12. Vereinfachung des Codes

**E22: Kurze Dateien mit je einer Aufgabe.** Die Ableitung der Einstiege aus OSM war eine einzige lange Datei und ist nun auf acht verteilt. Verschachtelte Ausdrücke wurden zu benannten Zwischenschritten. Standortabfrage, Suche, Kartenebenen und Serveradresse haben in der Oberfläche eigene Dateien.

**E23: Weniger strenge Typprüfung.** Die Einstellung `noUncheckedIndexedAccess` wurde entfernt. Sie erzwang an vielen Stellen ein `!`, das Anfänger eher verwirrt. Alle anderen strengen Prüfungen sind weiterhin aktiv.

**Kontrolle:** Alte und neue Fassung haben dieselben echten Daten verarbeitet. Die Ergebnisse waren identisch: alle AGES-Badestellen, 183 Einträge am Attersee und 749 in Wien.

## 13. Tests

**E24: Drei Stufen.**

| Befehl | Prüft | Anzahl |
|---|---|---|
| `npm test` | einzelne Funktionen und die Bedienung der Oberfläche mit nachgebildetem Backend | 121 (86 Backend, 35 Oberfläche) |
| `npm run test:emulator` | Datenbank, Wechsel des Datenstands, fehlgeschlagener Import, Zugriffsregeln | 9 |
| `npm run test:system` | laufende App mit echten Daten und echten Fußwegen | 8 |

## 14. Android-App

**E25: Capacitor.** Die vorhandene Oberfläche wird in eine Android-App verpackt. So gibt es nur einen Code für Browser und Handy. Eine getrennt programmierte App hätte alles doppelt erfordert.

**E26: Adresse des Servers.** Die APK enthält die WLAN-Adresse des Rechners. Da sich diese ändern kann, lässt sie sich in den Einstellungen der App anpassen und testen. Für Firebase wird die APK mit einer anderen Adresse neu gebaut.

**E27: Unverschlüsselte Verbindung im WLAN.** Der eigene Rechner hat kein HTTPS-Zertifikat. Die App erlaubt deshalb vorläufig HTTP. Mit Firebase kann das abgeschaltet werden. Im WLAN ist nur die App selbst erreichbar, Datenbank und Speicher der Emulatoren bleiben auf den Rechner beschränkt.

**E28: Werkzeuge wieder portabel.** Das Android-SDK liegt in `.tools`. Ein vorhandenes Android Studio bleibt unverändert. Die Java-Laufzeit wurde durch das vollständige JDK 21 ersetzt, weil der Bau der App es braucht.

**P10: SDK-Installation ohne Wirkung.** `sdkmanager.bat` zerlegte die Paketnamen am Semikolon, installierte nichts und meldete trotzdem Erfolg. *Lösung:* Die Namen stehen in einer Datei, und das Skript prüft danach das Ergebnis.

**P11: Bau schien zu hängen.** Ein Hintergrundprozess von Gradle hielt die Ausgabe offen. *Lösung:* Option `--no-daemon`.

## 15. Prüfung auf einem virtuellen Android-Gerät

Auf einem virtuellen Gerät mit Android 14 wurden geprüft: Installation, Standortfreigabe, Suche, Karte, Einzelansicht, Ortssuche mit Bildschirmtastatur, Zurück-Taste, Einstellungen, Änderung der Serveradresse und fehlende Verbindung.

**P12: App wurde kurz nach dem Start des Geräts beendet.** Laut Systemprotokoll wurden auf dem überlasteten virtuellen Gerät die Google-Dienste beendet, und Android beendete die App gleich mit („DEPENDENCY DIED“). Nachdem das Gerät zur Ruhe gekommen war, trat das nicht mehr auf. An der App wurde dafür nichts geändert.

**P13: Lange Wartezeit ohne Server.** Die App wartete bis zu 60 Sekunden auf eine Verbindung. *Lösung:* Für den Verbindungsaufbau gelten jetzt 8 Sekunden, für die Antwort weiterhin 60.

**P14: Falscher Text im Suchfeld.** Wurde nach einer angefangenen Eingabe erneut der Standort gewählt, blieb die Eingabe stehen. *Lösung:* Das Feld reagiert auch auf eine neue Position mit gleicher Bezeichnung. Zu P13 und P14 gibt es nun Tests.

## 16. Stand und Verbesserungsbedarf

Alle 138 Tests sind erfolgreich. Nicht getestet sind ein echtes Handy, der Zugriff durch die Windows-Firewall und der Betrieb in der Google-Cloud.

**Vor einer Veröffentlichung nötig**

1. Firebase-Projekt, Valhalla auf einem Server mit HTTPS, danach HTTP in der App abschalten.
2. Schutz vor Missbrauch: Die Schnittstelle ist offen und hat keine Begrenzung der Anfragen. Infrage kommen Firebase App Check und ein Anfragelimit.
3. Für den Play Store: Entwicklerkonto, eigene Signatur, Datenschutzerklärung.
4. Test auf mehreren echten Handys, auch draußen mit schwachem Empfang.

**Fachlich sinnvoll**

5. OSM-Einstiege für ganz Österreich. Dafür sollten die Daten aus dem Geofabrik-Auszug kommen, weil der Overpass-Server oft überlastet ist. Damit wäre auch die Uferseite überall prüfbar.
6. Letzte Ergebnisse auf dem Handy speichern, damit die App ohne Empfang nutzbar bleibt.
7. Abgeleitete Einstiege vor Ort stichprobenartig prüfen, um die Regeln zu verbessern.
8. Rückmeldungen, Bewertungen und eigene Einstiege, wie im Paper für später vorgesehen.

**Technisch sinnvoll**

9. Erste Suche nach einer Pause beschleunigen (5 bis 8 Sekunden), zum Beispiel mit einer dauerhaft bereiten Instanz. Das kostet in der Cloud laufend Geld.
10. Tests bei jeder Änderung automatisch ausführen, etwa mit GitHub Actions.
11. Java 25 einsetzen, sobald die Firebase-Werkzeuge es ab Version 16 verlangen.
12. iPhone-Version: mit Capacitor möglich, erfordert aber einen Mac und ein Apple-Entwicklerkonto.

## 17. Dritte Runde: Aufräumen, Struktur, Clean Code (19.12.2026)

**Auftrag:** Nicht Benötigtes löschen, Unterlagen in passende Ordner verschieben, die README neu gliedern (Funktionsweise, Bauanleitung, Vergleich mit dem Paper, Weiterentwicklung) und den Code auf Clean-Code-Regeln prüfen.

**E29: Neue Ordnerstruktur.**

| Vorher | Nachher | Grund |
|---|---|---|
| Paper und Protokoll im Hauptordner | `docs/` | Unterlagen getrennt vom Code |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` im Hauptordner | `firebase/` | Hauptordner übersichtlicher. `firebase.json` muss im Hauptordner bleiben. |
| `Badestellen-Finder.apk` im Hauptordner | `apk/` | Erzeugte Datei, nicht im Git |
| Protokolle der Emulatoren im Hauptordner | `logs/` | Firebase startet nun aus diesem Ordner und legt auch seine eigenen Protokolle dort ab |
| `functions/test`, `test-emulator`, `test-system` | `functions/test/unit`, `emulator`, `system` | Alle Tests an einem Ort, nach Art getrennt |
| 19 Dateien direkt in `web/src` | `components/`, `map/`, `hooks/`, `services/`, `utils/` | Zusammengehörige Dateien liegen beieinander |
| `android-bauen.ps1`, `hilfen.ps1` | `build-android.ps1`, `helpers.ps1` | Alle Skripte einheitlich englisch benannt |

Gelöscht wurden nur erzeugte Dateien, nämlich die Protokolle der Emulatoren im Hauptordner. Quellcode war nicht überflüssig.

**E30: Clean-Code-Prüfung.** Der Code war nach der zweiten Runde bereits in kleine, kommentierte Funktionen geteilt. Geändert wurde, was gegen das Prinzip „Don't repeat yourself“, gegen eindeutige Namen oder gegen benannte Konstanten verstieß:

- **Gleiche Werte an mehreren Stellen:** Suchradius und Grenzen Österreichs standen im Backend und dreimal in der App, teils als „5 km“ im Text. Sie stehen jetzt nur noch in `functions/src/shared/constants.ts`.
- **Gleicher Ablauf an mehreren Stellen:** Vier Dateien setzten Kennung und Zeitlimit für externe Dienste selbst. Das erledigt jetzt `functions/src/http.ts`. Ebenso rechneten drei Dateien die Luftlinie selbst aus. Jede musste dabei Kilometer in Meter umrechnen und die ungewohnte Reihenfolge Breitengrad, Längengrad beachten. Dafür gibt es jetzt `geo/distance.ts`.
- **Gleicher Name für Verschiedenes:** `Candidate` bezeichnete zwei verschiedene Typen in der Suche und in der OSM-Auswertung. Der zweite heißt jetzt `DerivedEntry`.
- **Typen am falschen Ort:** `SourceName` stand in der Datenbankschicht, wurde aber von den Importen gebraucht. Er steht jetzt mit dem neuen Typ `Log` in `domain/types.ts`. Für den Zustand der Gehzeiten gibt es den eigenen Typ `RoutingStatus`.
- **Zahlen ohne Namen:** Zeitlimits, Wartezeiten und Abstände wie `300_000`, `0.98` oder `5` haben jetzt benannte Konstanten mit Erklärung.
- **Wiederholtes Markup:** Die Einzelansicht wiederholte zehnmal denselben Aufbau aus Abschnitt und Überschrift. Dafür gibt es jetzt die Komponente `Section`.

Bewusst nicht geändert wurde die gemischte Sprache: Die gespeicherten Werte sind deutsch (`'see'`, `'offiziell'`), die Bezeichner englisch. Eine Umstellung hätte neue Importe erfordert und wäre im Code kaum lesbarer geworden. Die README führt das als möglichen nächsten Schritt.

**E31: README neu gegliedert.** Sie enthält jetzt Bildschirmfotos und Diagramme zu Aufbau und Suchablauf. Dazu kommen eine Anleitung in vier Schritten, ein Vergleich aller Punkte des Papers mit der Umsetzung samt Begründung der Abweichungen und eine Liste möglicher Weiterentwicklungen mit der jeweiligen Stelle im Code.

**Kontrolle:** Alle 138 Tests sind erfolgreich, ebenso der Build. Das Start-Skript wurde mit den neuen Pfaden ausgeführt, die Systemtests liefen gegen die so gestartete App. Die APK wurde mit dem umbenannten Skript neu gebaut.

## 18. Vierte Runde: Weg in den Play Store, Sicherheit, Bewertung (19.12.2026)

**Auftrag:** eine ToDo-Liste bis zu einem offenen Test im Play Store am 15.01.2027, eine Sicherheitsprüfung, eine Einschätzung zum Nachladen weiterer Regionen und eine Bewertung anhand der Vorlesungsunterlagen.

**E32: „Early Exit“ als offener Test im Play Store verstanden.** Der Play Store nennt Apps im offenen Test „Early Access“. Nach den aktuellen Regeln von Google braucht ein neues privates Entwicklerkonto vorher einen geschlossenen Test: mindestens 12 Testende, 14 Tage ohne Unterbrechung, danach eine Prüfung des Produktionszugriffs. Daraus ergibt sich als spätester Start des geschlossenen Tests der 24.12.2026. Die Liste steht in `docs/TODO_Testphase_Android.md`. Sie enthält auch Plan B: Der geschlossene Test reicht für die Kommilitonen bereits aus.

**E33: Sicherheitsprüfung ohne Änderungen am Code.** Gefragt war nach einer Prüfung, nicht nach Änderungen. Die Ergebnisse stehen in der Antwort und als Aufgaben in der ToDo-Liste.

- `npm audit` findet 0 Lücken in den Paketen, die mit der App ausgeliefert werden. Alle 15 Meldungen betreffen Entwicklungswerkzeuge (`firebase-tools`).
- Die Eingabefelder werden im Backend mit zod geprüft.

**Kontrolle:** keine Codeänderung, daher keine neuen Tests nötig.

## 19. Fünfte Runde: Code-Aufgaben für den Play Store, Übergabe ans Team (19.12.2026)

**Auftrag:** den Stand in einem Commit speichern und die Code-Aufgaben aus der ToDo-Liste umsetzen. Während der Arbeit kam ein Nachtrag: Das Repository geht zur weiteren Bearbeitung an die Kommilitoninnen und Kommilitonen. Die ToDo-Liste soll ihnen als Hilfestellung dienen.

**E34: Begrenzung der Anfragen im Arbeitsspeicher.**

- **Grenzen:** höchstens 30 Suchen und 60 Ortsanfragen pro Minute und IP-Adresse (`functions/src/rateLimit.ts`). Wer darüber liegt, bekommt den Status 429 mit `Retry-After`.
- **Warum im Arbeitsspeicher:** Ein Zähler in Firestore hätte jede Suche langsamer und teurer gemacht. Dafür zählt jede Instanz für sich. Bei höchstens 10 Instanzen reicht das für den Test.
- **Einschränkung lokal:** Alle Anfragen laufen über den Hosting-Emulator und können dort als ein Absender gelten. Das ist für die wenigen Geräte im WLAN unkritisch.

**E35: Store-Version über Schalter beim Bauen.** `build-android.ps1 -Release` baut ein signiertes App Bundle. Die Schalter setzen Folgendes:

- **Signatur:** Der Schlüssel kommt aus `keys/`, angelegt mit `create-upload-key.ps1`, und steht nicht im Git.
- **Versionsnummer:** kommt aus `-VersionCode`.
- **Nur HTTPS:** `usesCleartextTraffic` ist jetzt je Build-Typ in `build.gradle` festgelegt: Debug `true`, Release `false`.
- **Feste Server-Adresse:** Vite bekommt `VITE_STORE_BUILD=true` und blendet damit die Eingabe der Server-Adresse aus. Die eingebaute Adresse gilt immer.
- **Kein Verkleinern des Codes:** In der Release-Version ist das Verkleinern durch R8 (`minifyEnabled`) abgeschaltet. Bei 5 MB lohnt es sich nicht, und R8 könnte Klassen entfernen, die Capacitor zur Laufzeit braucht. Ohne echtes Gerät hätte sich das nicht prüfen lassen.

**E36: Datenschutzerklärung als statische Seite.** Die Seite liegt in `web/public/datenschutz.html` und wird damit von Firebase Hosting ausgeliefert. Die Play Console braucht eine öffentliche Adresse. Die Kontaktadresse ist ein Platzhalter, weil keine öffentliche Adresse für die App festgelegt ist. In den Einstellungen gibt es dazu einen Abschnitt „Über die App“ mit Hinweis auf die Testversion, dem Link zur Datenschutzerklärung und, falls beim Bauen angegeben, einem Link für Rückmeldungen.

**E37: Links nur mit https.** Quellenlinks aus Server-Antworten sind nur noch mit `https://` anklickbar, weil der Server in der WLAN-Version frei wählbar ist.

**E38: App Check zurückgestellt.** Firebase App Check braucht ein echtes Firebase-Projekt und `google-services.json`. Ohne beides wäre der Code nicht prüfbar. Die Schritte stehen in der ToDo-Liste.

**E39: `npm audit fix` ohne `--force`.** Es entfernte eine verwundbare Kopie von `gaxios`, die Zahl der Meldungen sank von 15 auf 14. Die übrigen Meldungen lassen sich nur mit einer neuen Hauptversion von `firebase-tools` beheben. Das betrifft auch `tar`, das `firebase-tools` fest einbindet. Eine Überschreibung hätte die Emulatoren gefährden können. In den ausgelieferten Paketen gibt es weiterhin 0 Lücken.

**E40: ToDo-Liste und README für die Übergabe.**

- **ToDo-Liste:** Sie richtet sich jetzt an das Team. Erledigte Punkte sind abgehakt, offene haben Ansatzpunkte im Code, und jede Person trägt ihren Namen hinter die übernommene Aufgabe.
- **README:** neue Abschnitte „Weiterarbeiten im Team“, „Version für den Play Store“, „Sicherheit“ sowie „Team und KI-Einsatz“. Der letzte enthält Felder, die das Team selbst ausfüllt.

**Kontrolle:**

- 148 Tests erfolgreich: 91 im Backend, 40 in der Oberfläche, 9 mit Emulatoren, 8 Systemtests.
- Der Release-Build wurde mit einem Wegwerf-Schlüssel geprüft: Version 2, `usesCleartextTraffic=false`, signiert, Link für Rückmeldungen eingebaut. Schlüssel und damit signierte Dateien wurden danach gelöscht.
- Die WLAN-APK ist neu gebaut, mit `usesCleartextTraffic=true`.
- Am laufenden System geprüft: 429 bei der 61. Ortsanfrage, `/datenschutz.html` wird ausgeliefert.
