/**
 * Karte mit MapLibre GL JS. Die Hintergrundkarte kommt von OpenFreeMap,
 * Einstiege und Fußwege liegen als eigene GeoJSON-Ebenen darüber.
 */
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Vite bündelt den Worker von MapLibre und liefert dessen Adresse
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import type { LonLat, SearchResponse } from '@shared/api';
import { formatDistance } from './format';
import { circle, toEntryFeatures } from './mapData';

setWorkerUrl(new URL(workerUrl, location.href).href);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const AUSTRIA_BOUNDS: [LonLat, LonLat] = [[9.4, 46.3], [17.2, 49.1]];
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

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

export default function MapView(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  // Die Ereignisse der Karte werden nur einmal angemeldet und greifen über
  // diese Referenz immer auf die aktuellen Funktionen zu.
  const handlers = useRef(props);
  handlers.current = props;

  // Karte einmalig anlegen
  useEffect(() => {
    let instance: MapLibreMap;
    try {
      instance = new MapLibreMap({
        container: container.current!,
        style: STYLE_URL,
        bounds: AUSTRIA_BOUNDS,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch {
      handlers.current.onFail(); // z. B. Browser ohne WebGL
      return;
    }
    instance.touchZoomRotate.disableRotation();
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    instance.addControl(new ScaleControl(), 'top-left');
    // Quelle und Lizenz von OpenStreetMap liefert OpenFreeMap selbst mit
    instance.addControl(
      new AttributionControl({ compact: true, customAttribution: 'Badestellen: AGES' }),
      'bottom-left',
    );

    let ready = false;
    instance.on('load', async () => {
      await addLayers(instance);
      ready = true;
      setMap(instance);
    });
    instance.on('error', () => {
      // Einzelne fehlende Kacheln sind unkritisch, ein fehlender Stil nicht
      if (!ready && !instance.isStyleLoaded()) handlers.current.onFail();
    });
    instance.on('click', (event) => {
      // Etwas Spielraum um den Finger bzw. Mauszeiger
      const { x, y } = event.point;
      const hit = ready
        ? instance.queryRenderedFeatures([[x - 8, y - 8], [x + 8, y + 8]], {
            layers: ['entries-best', 'entries', 'entries-dots'],
          })[0]
        : undefined;
      if (hit) handlers.current.onSelect(String(hit.properties.id));
      else handlers.current.onPickStart([event.lngLat.lng, event.lngLat.lat]);
    });
    for (const layer of ['entries', 'entries-best', 'entries-dots']) {
      instance.on('mouseenter', layer, () => (instance.getCanvas().style.cursor = 'pointer'));
      instance.on('mouseleave', layer, () => (instance.getCanvas().style.cursor = ''));
    }
    return () => {
      setMap(null);
      instance.remove();
    };
  }, []);

  const { start, result, showRoutes, selectedId } = props;

  // Startpunkt und Suchradius
  useEffect(() => {
    if (!map) return;
    setData(
      map,
      'start',
      start
        ? {
            type: 'FeatureCollection',
            features: [
              { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: start } },
              circle(start, result?.radiusM ?? 5000),
            ],
          }
        : EMPTY,
    );
  }, [map, start, result]);

  // Einstiege und Fußwege
  useEffect(() => {
    if (!map) return;
    setData(map, 'entries', toEntryFeatures(result?.entries ?? [], selectedId));
    setData(map, 'routes', {
      type: 'FeatureCollection',
      features: (showRoutes ? (result?.routes.features ?? []) : []).map((route) => ({
        ...route,
        properties: { ...route.properties, label: formatDistance(route.properties.meters) },
      })),
    });
  }, [map, result, showRoutes, selectedId]);

  // Ausschnitt an das Ergebnis anpassen: Startpunkt und die besten Ziele
  useEffect(() => {
    if (!map || !start) return;
    const bounds = new LngLatBounds(start, start);
    result?.entries.filter((e) => e.rank !== null).forEach((e) => bounds.extend(e.position));
    result?.routes.features.forEach((route) =>
      route.geometry.coordinates.forEach((c) => bounds.extend(c)),
    );
    // Ohne Rangfolge den ganzen Umkreis zeigen
    if (!result || result.routes.features.length === 0) {
      circle(start, 5000).geometry.coordinates[0]!.forEach((c) => bounds.extend(c as LonLat));
    }
    map.fitBounds(bounds, { padding: 60, maxZoom: 16 });
  }, [map, start, result]);

  // Ausgewählten Einstieg in den sichtbaren Bereich holen
  useEffect(() => {
    const entry = result?.entries.find((e) => e.id === selectedId);
    if (map && entry && !map.getBounds().contains(entry.position)) {
      map.easeTo({ center: entry.position });
    }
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

function setData(map: MapLibreMap, source: string, data: GeoJSON.FeatureCollection): void {
  map.getSource<GeoJSONSource>(source)?.setData(data);
}

/** Quellen, Markersymbole und Ebenen anlegen */
async function addLayers(map: MapLibreMap): Promise<void> {
  for (const source of ['start', 'routes', 'entries']) {
    map.addSource(source, { type: 'geojson', data: EMPTY });
  }
  await Promise.all([
    addPin(map, 'pin-offiziell', '#0b7f7c'),
    addPin(map, 'pin-badeort', '#2a6fc9'),
    addPin(map, 'pin-gesperrt', '#8a94a3'),
  ]);

  map.addLayer({
    id: 'radius',
    type: 'line',
    source: 'start',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'line-color': '#12305a', 'line-opacity': 0.35, 'line-width': 1.5 },
  });
  map.addLayer({
    id: 'routes-casing',
    type: 'line',
    source: 'routes',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.85 },
  });
  map.addLayer({
    id: 'routes',
    type: 'line',
    source: 'routes',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#1763e5', 'line-width': 4, 'line-dasharray': [0.1, 1.8] },
  });
  map.addLayer({
    id: 'routes-label',
    type: 'symbol',
    source: 'routes',
    layout: {
      'symbol-placement': 'line-center',
      'text-field': ['get', 'label'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 14,
      'text-rotation-alignment': 'viewport',
      'text-offset': [0, -1],
    },
    paint: { 'text-color': '#12305a', 'text-halo-color': '#ffffff', 'text-halo-width': 2.5 },
  });
  map.addLayer({
    id: 'start-halo',
    type: 'circle',
    source: 'start',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 18, 'circle-color': '#1763e5', 'circle-opacity': 0.2 },
  });
  map.addLayer({
    id: 'start',
    type: 'circle',
    source: 'start',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 7,
      'circle-color': '#1763e5',
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 3,
    },
  });
  // Hervorhebung des ausgewählten Einstiegs
  map.addLayer({
    id: 'selected',
    type: 'circle',
    source: 'entries',
    filter: ['get', 'selected'],
    paint: {
      'circle-radius': 13,
      'circle-color': '#f2a413',
      'circle-opacity': 0.45,
      'circle-stroke-color': '#b87400',
      'circle-stroke-width': 2,
    },
  });
  // Abgeleitete Einstiege als kleine Punkte, alle anderen als Pin
  map.addLayer({
    id: 'entries-dots',
    type: 'circle',
    source: 'entries',
    filter: ['==', ['get', 'icon'], 'punkt'],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 7],
      'circle-color': '#ffffff',
      'circle-stroke-color': ['case', ['get', 'reachable'], '#2a6fc9', '#8a94a3'],
      'circle-stroke-width': 2.5,
    },
  });
  map.addLayer({
    id: 'entries',
    type: 'symbol',
    source: 'entries',
    filter: ['all', ['!', ['get', 'best']], ['!=', ['get', 'icon'], 'punkt']],
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-anchor': 'bottom',
      'icon-size': 0.8,
      'icon-allow-overlap': true,
      'symbol-sort-key': ['get', 'order'],
    },
  });
  map.addLayer({
    id: 'entries-best',
    type: 'symbol',
    source: 'entries',
    filter: ['get', 'best'],
    layout: {
      // Abgeleitete Einstiege haben kein Bild, ihr Punkt liegt in "entries-dots"
      'icon-image': ['case', ['==', ['get', 'icon'], 'punkt'], '', ['get', 'icon']],
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 13,
      'text-anchor': 'left',
      'text-offset': [1.5, -1.6],
      'text-justify': 'left',
      'text-optional': true,
    },
    paint: { 'text-color': '#12305a', 'text-halo-color': '#ffffff', 'text-halo-width': 2.5 },
  });
}

/** Zeichnet eine Markierung mit Schwimmsymbol als Kartenbild */
async function addPin(map: MapLibreMap, name: string, color: string): Promise<void> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="88" viewBox="0 0 36 44">
    <path d="M18 43s15-14 15-26A15 15 0 0 0 3 17c0 12 15 26 15 26z" fill="${color}" stroke="#fff" stroke-width="2"/>
    <g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="23" cy="12" r="1.800" fill="#fff" stroke="none"/><path d="M11 17l6-5 4 5"/>
      <path d="M9 21c3-2.500 6-2.500 9 0s6 2.500 9 0"/></g></svg>`;
  const image = new Image(72, 88);
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  map.addImage(name, image, { pixelRatio: 2 });
}
