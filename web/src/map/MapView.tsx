/**
 * Karte mit MapLibre GL JS. Die Hintergrundkarte kommt von OpenFreeMap,
 * Einstiege und Fußwege liegen als eigene Ebenen darüber (siehe mapLayers.ts).
 */
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre rechnet in einem Hintergrundprozess. Vite liefert dessen Adresse.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import type { LonLat, SearchResponse } from '@shared/api';
import { AUSTRIA, SEARCH_RADIUS_M } from '@shared/constants';
import { toEntryFeatures, toRouteFeatures, toStartFeatures, visiblePoints } from './mapData';
import { CLICKABLE_LAYERS, addLayers } from './mapLayers';

setWorkerUrl(new URL(workerUrl, location.href).href);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/** Ausschnitt beim Start: ganz Österreich, als [Südwest, Nordost] */
const AUSTRIA_BOUNDS: [LonLat, LonLat] = [
  [AUSTRIA.west, AUSTRIA.south],
  [AUSTRIA.east, AUSTRIA.north],
];

/** Spielraum um Finger oder Mauszeiger beim Antippen, in Bildpunkten */
const TAP_TOLERANCE = 8;

interface Props {
  start: LonLat | null;
  result: SearchResponse | null;
  showRoutes: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPickStart: (position: LonLat) => void;
  /** Die Hintergrundkarte ist nicht verfügbar */
  onFail: () => void;
}

/** Zeigt die Karte und hält sie mit den Suchergebnissen aktuell */
export default function MapView(props: Props) {
  const { start, result, showRoutes, selectedId } = props;
  const container = useRef<HTMLDivElement>(null);
  /** Die Karte, sobald sie vollständig geladen ist */
  const [map, setMap] = useState<MapLibreMap | null>(null);

  // Die Ereignisse der Karte werden nur einmal angemeldet. Über diese
  // Referenz rufen sie trotzdem immer die aktuellen Funktionen auf.
  const currentProps = useRef(props);
  currentProps.current = props;

  // Karte einmalig anlegen und beim Verlassen wieder entfernen
  useEffect(() => {
    let newMap: MapLibreMap;
    try {
      newMap = createMap(container.current!);
    } catch {
      currentProps.current.onFail(); // z. B. ein Gerät ohne 3D-Grafik
      return;
    }

    let isReady = false;
    newMap.on('load', async () => {
      await addLayers(newMap);
      isReady = true;
      setMap(newMap);
    });
    newMap.on('error', () => {
      // Einzelne fehlende Kacheln sind unkritisch, eine fehlende Grundkarte nicht
      if (!isReady && !newMap.isStyleLoaded()) currentProps.current.onFail();
    });
    newMap.on('click', (event) => {
      const entryId = isReady ? findEntryAt(newMap, event) : null;
      if (entryId !== null) {
        currentProps.current.onSelect(entryId);
      } else {
        currentProps.current.onPickStart([event.lngLat.lng, event.lngLat.lat]);
      }
    });
    return () => {
      setMap(null);
      newMap.remove();
    };
  }, []);

  // Startpunkt und Suchradius zeichnen
  useEffect(() => {
    const radius = result?.radiusM ?? SEARCH_RADIUS_M;
    showData(map, 'start', toStartFeatures(start, radius));
  }, [map, start, result]);

  // Einstiege zeichnen
  useEffect(() => {
    showData(map, 'entries', toEntryFeatures(result?.entries ?? [], selectedId));
  }, [map, result, selectedId]);

  // Fußwege zeichnen oder ausblenden
  useEffect(() => {
    showData(map, 'routes', toRouteFeatures(showRoutes ? result : null));
  }, [map, result, showRoutes]);

  // Ausschnitt an das Ergebnis anpassen
  useEffect(() => {
    if (!map || !start) return;
    const bounds = new LngLatBounds();
    for (const point of visiblePoints(start, result)) bounds.extend(point);
    map.fitBounds(bounds, { padding: 60, maxZoom: 16 });
  }, [map, start, result]);

  // Ausgewählten Einstieg in den sichtbaren Bereich holen
  useEffect(() => {
    const entry = result?.entries.find((candidate) => candidate.id === selectedId);
    if (!map || !entry) return;
    const isVisible = map.getBounds().contains(entry.position);
    if (!isVisible) map.easeTo({ center: entry.position });
  }, [map, result, selectedId]);

  return (
    <div
      ref={container}
      className="map"
      role="region"
      aria-label="Karte. Ein Klick wählt den Startpunkt. Alle Ergebnisse stehen auch in der Liste."
    />
  );
}

/** Erstellt die Karte mit Schaltflächen, Maßstab und Quellenangabe */
function createMap(container: HTMLElement): MapLibreMap {
  const map = new MapLibreMap({
    container,
    style: STYLE_URL,
    bounds: AUSTRIA_BOUNDS,
    attributionControl: false, // wird unten mit eigener Ergänzung hinzugefügt
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new ScaleControl(), 'top-left');
  // Quelle und Lizenz von OpenStreetMap liefert OpenFreeMap selbst mit
  map.addControl(
    new AttributionControl({ compact: true, customAttribution: 'Badestellen: AGES' }),
    'bottom-left',
  );
  // Über einem Einstieg wird der Mauszeiger zur Hand
  for (const layer of CLICKABLE_LAYERS) {
    map.on('mouseenter', layer, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', layer, () => {
      map.getCanvas().style.cursor = '';
    });
  }
  return map;
}

/** ID des angetippten Einstiegs. null bedeutet: Dort ist keiner. */
function findEntryAt(map: MapLibreMap, event: MapMouseEvent): string | null {
  const { x, y } = event.point;
  const features = map.queryRenderedFeatures(
    [
      [x - TAP_TOLERANCE, y - TAP_TOLERANCE],
      [x + TAP_TOLERANCE, y + TAP_TOLERANCE],
    ],
    { layers: CLICKABLE_LAYERS },
  );
  if (features.length === 0) return null;
  return String(features[0].properties.id);
}

/** Ersetzt die Daten einer Quelle, die Karte zeichnet sich danach selbst neu */
function showData(map: MapLibreMap | null, source: string, data: GeoJSON.FeatureCollection): void {
  map?.getSource<GeoJSONSource>(source)?.setData(data);
}
