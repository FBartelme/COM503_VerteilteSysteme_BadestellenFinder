/** Hauptansicht: verbindet Startpunkt, Einstellungen, Suche, Karte und Liste */
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { LonLat, Place } from '@shared/api';
import { SEARCH_RADIUS_M } from '@shared/constants';
import { EntryDetail } from './components/EntryDetail';
import { EntryList } from './components/EntryList';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Icon, Logo } from './components/Icons';
import { PlaceSearch } from './components/PlaceSearch';
import { SettingsView } from './components/SettingsView';
import { useBackButton } from './services/android';
import { loadSettings, saveSettings } from './services/settings';
import { useLocation } from './hooks/useLocation';
import { useSearch } from './hooks/useSearch';
import { formatDistance } from './utils/format';

// Die Karte wird getrennt geladen, damit Suche und Liste sofort bereitstehen
const MapView = lazy(() => import('./map/MapView'));

/** Startpunkt der Suche mit der Bezeichnung für das Eingabefeld */
interface Start {
  position: LonLat;
  label: string;
}

/** Die ganze App */
export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [start, setStart] = useState<Start | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  const { officialOnly, waterTypes } = settings;
  const search = useSearch(start?.position ?? null, officialOnly, waterTypes);
  const device = useLocation((position) => setStart({ position, label: 'Mein Standort' }));

  // Geänderte Einstellungen speichern
  useEffect(() => saveSettings(settings), [settings]);

  // Bei einer neuen Suche die Einzelansicht schließen und alte Meldungen entfernen
  useEffect(() => {
    setSelectedId(null);
    device.clearError();
  }, [start, officialOnly, waterTypes]);

  // Zurück-Taste von Android: zuerst offene Ansichten schließen
  useBackButton(() => {
    if (showSettings) {
      setShowSettings(false);
      return true;
    }
    if (selectedId !== null) {
      setSelectedId(null);
      return true;
    }
    return false; // nichts offen, die App darf beendet werden
  });

  // useCallback: Die Karte soll nicht bei jeder Anzeige neue Funktionen erhalten
  const pickStartOnMap = useCallback((position: LonLat) => {
    setStart({ position, label: 'Punkt auf der Karte' });
  }, []);
  const handleMapFailure = useCallback(() => setMapFailed(true), []);

  /** Übernimmt einen Vorschlag der Ortssuche als Startpunkt */
  function pickStartFromPlace(place: Place) {
    setStart({ position: place.position, label: place.name });
  }

  const { result, loading } = search;
  const selected = result?.entries.find((entry) => entry.id === selectedId);
  const error = device.error ?? search.error;

  return (
    <div className={mapFailed ? 'app no-map' : 'app'}>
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
            position={start?.position ?? null}
            onSelect={pickStartFromPlace}
          />
          <button
            type="button"
            className="locate"
            aria-label="Meinen Standort verwenden"
            title="Meinen Standort verwenden"
            disabled={device.locating}
            onClick={device.locate}
          >
            <Icon name="locate" />
          </button>
        </div>

        {!mapFailed && (
          <div className="map-area">
            <ErrorBoundary onError={handleMapFailure}>
              <Suspense fallback={<p className="map-loading">Karte wird geladen …</p>}>
                <MapView
                  start={start?.position ?? null}
                  result={loading ? null : result}
                  showRoutes={settings.showRoutes}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onPickStart={pickStartOnMap}
                  onFail={handleMapFailure}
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
              {search.error && (
                <button type="button" onClick={search.retry}>
                  Erneut versuchen
                </button>
              )}
            </div>
          )}
          {loading && <p role="status">Einstiege werden gesucht und Fußwege berechnet …</p>}
          {!start && !error && <Welcome locating={device.locating} onLocate={device.locate} />}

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
          <Footer />
        </main>
      </div>
    </div>
  );
}

/** Begrüßung, solange noch kein Startpunkt gewählt ist */
function Welcome({ locating, onLocate }: { locating: boolean; onLocate: () => void }) {
  return (
    <div className="empty-state">
      <h2>Wo möchtest du schwimmen?</h2>
      <p>
        Gib einen Ort ein, tippe auf die Karte oder verwende deinen Standort. Gesucht wird im
        Umkreis von {formatDistance(SEARCH_RADIUS_M)}.
      </p>
      <button type="button" className="primary" disabled={locating} onClick={onLocate}>
        <Icon name="locate" />
        {locating ? 'Standort wird ermittelt …' : 'Meinen Standort verwenden'}
      </button>
    </div>
  );
}

/** Sicherheitshinweis und Quellenangaben */
function Footer() {
  return (
    <footer>
      <p>
        Alle Angaben sind Vorschläge. Bitte prüfe vor Ort, ob der Zugang erlaubt und das Schwimmen
        sicher ist.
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
  );
}
