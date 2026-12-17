/**
 * Ebenen der Karte. Jede Ebene zeichnet Daten aus einer Quelle ("source").
 * Was später hinzugefügt wird, liegt auf der Karte weiter oben.
 */
import type { Map as MapLibreMap } from 'maplibre-gl';

/** Ebenen, deren Einträge man antippen kann */
export const CLICKABLE_LAYERS = ['entries-best', 'entries', 'entries-dots'];

/** Legt Quellen, Markierungen und alle Ebenen an */
export async function addLayers(map: MapLibreMap): Promise<void> {
  for (const source of ['start', 'routes', 'entries']) {
    map.addSource(source, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  await addPin(map, 'pin-offiziell', '#0b7f7c');
  await addPin(map, 'pin-badeort', '#2a6fc9');
  await addPin(map, 'pin-gesperrt', '#8a94a3');

  addRadiusLayer(map);
  addRouteLayers(map);
  addStartLayers(map);
  addSelectionLayer(map);
  addEntryLayers(map);
}

/** Kreis um den Startpunkt */
function addRadiusLayer(map: MapLibreMap): void {
  map.addLayer({
    id: 'radius',
    type: 'line',
    source: 'start',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'line-color': '#12305a', 'line-opacity': 0.35, 'line-width': 1.5 },
  });
}

/** Fußwege mit weißem Rand und Beschriftung */
function addRouteLayers(map: MapLibreMap): void {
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
}

/** Blauer Punkt für den Startpunkt */
function addStartLayers(map: MapLibreMap): void {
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
}

/** Hervorhebung des ausgewählten Einstiegs */
function addSelectionLayer(map: MapLibreMap): void {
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
}

/** Einstiege: abgeleitete als kleine Punkte, alle anderen als Pin */
function addEntryLayers(map: MapLibreMap): void {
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
