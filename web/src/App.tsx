/** Hauptansicht: verbindet Startpunkt, Einstellungen, Suche, Karte und Liste */
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { LonLat, SearchResponse } from '@shared/api';
import { searchEntries } from './api';
import { EntryDetail } from './EntryDetail';
import { EntryList } from './EntryList';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon, Logo } from './Icons';
import { PlaceSearch } from './PlaceSearch';
import { SettingsView } from './SettingsView';
import { loadSettings, saveSettings } from './settings';

// Die Karte wird getrennt geladen, damit Suche und Liste sofort bereitstehen
const MapView = lazy(() => import('./MapView'));

interface Start {
  position: LonLat;
  label: string;
}

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [start, setStart] = useState<Start | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => saveSettings(settings), [settings]);

  // Nur diese beiden Einstellungen verändern das Suchergebnis
  const { officialOnly } = settings;
  const waterTypes = settings.waterTypes.join(',');

  // Suche bei neuem Startpunkt oder geänderten Filtern
  useEffect(() => {
    if (!start) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSelectedId(null);
    searchEntries(
      {
        lon: start.position[0],
        lat: start.position[1],
        officialOnly,
        waterTypes: waterTypes ? (waterTypes.split(',') as typeof settings.waterTypes) : [],
      },
      controller.signal,
    )
      .then((response) => {
        setResult(response);
        setLoading(false);
      })
      .catch((cause: Error) => {
        // Abgebrochene Suchen wurden durch eine neuere ersetzt
        if (controller.signal.aborted) return;
        setResult(null);
        setError(cause.message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [start, officialOnly, waterTypes, attempt]);

  const pickStart = useCallback((position: LonLat) => {
    setStart({ position, label: 'Punkt auf der Karte' });
  }, []);
  const failMap = useCallback(() => setMapFailed(true), []);

  /** Der Standort wird nur auf Knopfdruck abgefragt und nicht gespeichert */
  function locate() {
    if (!('geolocation' in navigator)) {
      setError('Dieser Browser unterstützt keine Standortabfrage.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        setStart({ position: [coords.longitude, coords.latitude], label: 'Mein Standort' });
      },
      (cause) => {
        setLocating(false);
        setError(
          cause.code === cause.PERMISSION_DENIED
            ? 'Der Standort ist nicht freigegeben. Du kannst stattdessen einen Ort eingeben.'
            : 'Der Standort konnte nicht ermittelt werden. Bitte gib einen Ort ein.',
        );
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  const selected = result?.entries.find((entry) => entry.id === selectedId);

  return (
    <div className={`app${mapFailed ? ' no-map' : ''}`}>
      <header>
        {showSettings && (
          <button type="button" aria-label="Zurück" onClick={() => setShowSettings(false)}>
            <Icon name="back" />
          </button>
        )}
        <Logo />
        {!showSettings && (
          <button type="button" aria-label="Einstellungen" onClick={() => setShowSettings(true)}>
            <Icon name="menu" />
          </button>
        )}
      </header>

      {showSettings && <SettingsView settings={settings} onChange={setSettings} />}

      {/* Nur ausblenden statt entfernen, damit die Karte nicht neu lädt */}
      <div className="finder" hidden={showSettings}>
        <div className="start">
          <PlaceSearch
            label={start?.label ?? ''}
            onSelect={(place) => setStart({ position: place.position, label: place.name })}
          />
          <button
            type="button"
            className="locate"
            aria-label="Meinen Standort verwenden"
            title="Meinen Standort verwenden"
            disabled={locating}
            onClick={locate}
          >
            <Icon name="locate" />
          </button>
        </div>

        {!mapFailed && (
          <div className="map-area">
            <ErrorBoundary onError={failMap}>
              <Suspense fallback={<p className="map-loading">Karte wird geladen …</p>}>
                <MapView
                  start={start?.position ?? null}
                  result={loading ? null : result}
                  showRoutes={settings.showRoutes}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onPickStart={pickStart}
                  onFail={failMap}
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        )}

        <main className="sheet" aria-busy={loading}>
          {mapFailed && (
            <p className="notice" role="status">
              Die Karte ist derzeit nicht verfügbar. Alle Ergebnisse stehen in der Liste.
            </p>
          )}
          {error && (
            <div className="notice error" role="alert">
              <p>{error}</p>
              {start && !result && (
                <button type="button" onClick={() => setAttempt(attempt + 1)}>
                  Erneut versuchen
                </button>
              )}
            </div>
          )}
          {loading && <p role="status">Einstiege werden gesucht und Fußwege berechnet …</p>}
          {!start && !error && (
            <div className="empty-state">
              <h2>Wo möchtest du schwimmen?</h2>
              <p>
                Gib einen Ort ein, tippe auf die Karte oder verwende deinen Standort. Gesucht wird
                im Umkreis von 5 km.
              </p>
              <button type="button" className="primary" disabled={locating} onClick={locate}>
                <Icon name="locate" /> {locating ? 'Standort wird ermittelt …' : 'Meinen Standort verwenden'}
              </button>
            </div>
          )}
          {!loading && result && selected && (
            <EntryDetail
              entry={selected}
              showTemperature={settings.showTemperature}
              onClose={() => setSelectedId(null)}
            />
          )}
          {!loading && result && !selected && (
            <EntryList
              result={result}
              officialOnly={officialOnly}
              showTemperature={settings.showTemperature}
              onSelect={setSelectedId}
              onShowAll={() => setSettings({ ...settings, officialOnly: false })}
            />
          )}
          <footer>
            <p>
              Alle Angaben sind Vorschläge. Bitte prüfe vor Ort, ob der Zugang erlaubt und das
              Schwimmen sicher ist.
            </p>
            <p>
              Daten: ©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                OpenStreetMap-Mitwirkende
              </a>{' '}
              (ODbL),{' '}
              <a
                href="https://www.ages.at/umwelt/wasser/badegewaesser-monitoring"
                target="_blank"
                rel="noreferrer"
              >
                AGES
              </a>
            </p>
          </footer>
        </main>
      </div>
    </div>
  );
}
