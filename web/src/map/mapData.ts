/** Umwandlung der Suchergebnisse in GeoJSON für die Karte */
import type { LonLat, ResultEntry, SearchResponse } from '@shared/api';
import { SEARCH_RADIUS_M } from '@shared/constants';
import { formatDistance } from '../utils/format';

/** Länge eines Breitengrads in Metern */
const METERS_PER_DEGREE = 111_320;

/** Ecken des Vielecks, mit dem der Kreis gezeichnet wird */
const CIRCLE_CORNERS = 72;

/** Wandelt die Einstiege in Punkte mit allen Angaben für ihre Darstellung um */
export function toEntryFeatures(
  entries: ResultEntry[],
  selectedId: string | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const features = entries.map((entry) => toEntryFeature(entry, entry.id === selectedId));
  return { type: 'FeatureCollection', features };
}

/** Wandelt einen einzelnen Einstieg um */
function toEntryFeature(entry: ResultEntry, selected: boolean): GeoJSON.Feature<GeoJSON.Point> {
  const isReachable = entry.walkStatus === 'ok' || entry.walkStatus === 'nicht_berechnet';
  return {
    type: 'Feature',
    properties: {
      id: entry.id,
      name: entry.name,
      icon: chooseIcon(entry),
      best: entry.rank !== null,
      reachable: isReachable,
      selected,
      // Amtliche Badestellen liegen über den anderen
      order: entry.kind === 'offiziell' ? 2 : 1,
    },
    geometry: { type: 'Point', coordinates: entry.position },
  };
}

/** Wählt das Kartensymbol nach Art und Sperre */
function chooseIcon(entry: ResultEntry): string {
  if (entry.kind === 'zugang') return 'punkt';
  if (entry.closure || entry.access === 'gesperrt') return 'pin-gesperrt';
  if (entry.kind === 'offiziell') return 'pin-offiziell';
  return 'pin-badeort';
}

/** Ergänzt die Fußwege um ihre Beschriftung, z. B. "350 m" */
export function toRouteFeatures(result: SearchResponse | null): GeoJSON.FeatureCollection {
  const routes = result?.routes.features ?? [];
  const features = routes.map((route) => ({
    ...route,
    properties: { ...route.properties, label: formatDistance(route.properties.meters) },
  }));
  return { type: 'FeatureCollection', features };
}

/** Startpunkt mit einem Kreis für den Suchradius */
export function toStartFeatures(start: LonLat | null, radiusM: number): GeoJSON.FeatureCollection {
  if (start === null) return { type: 'FeatureCollection', features: [] };
  const point: GeoJSON.Feature = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Point', coordinates: start },
  };
  return { type: 'FeatureCollection', features: [point, circle(start, radiusM)] };
}

/** Kreis als Vieleck, um den Suchradius in echten Metern zu zeigen */
export function circle(center: LonLat, radiusM: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const ring = circlePoints(center, radiusM);
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

/** Punkte auf dem Kreis. Der letzte Punkt ist gleich dem ersten. */
export function circlePoints([lon, lat]: LonLat, radiusM: number): LonLat[] {
  const radiusLat = radiusM / METERS_PER_DEGREE;
  // Längengrade liegen zu den Polen hin enger beisammen
  const radiusLon = radiusLat / Math.cos((lat * Math.PI) / 180);

  const points: LonLat[] = [];
  for (let i = 0; i < CIRCLE_CORNERS; i++) {
    const angle = (i / CIRCLE_CORNERS) * 2 * Math.PI;
    points.push([lon + radiusLon * Math.cos(angle), lat + radiusLat * Math.sin(angle)]);
  }
  points.push(points[0]);
  return points;
}

/** Alle Punkte, die auf der Karte sichtbar sein sollen */
export function visiblePoints(start: LonLat, result: SearchResponse | null): LonLat[] {
  const points: LonLat[] = [start];
  if (result === null || result.routes.features.length === 0) {
    // Ohne Fußwege den ganzen Umkreis zeigen
    points.push(...circlePoints(start, result?.radiusM ?? SEARCH_RADIUS_M));
  }
  if (result === null) return points;

  for (const entry of result.entries) {
    if (entry.rank !== null) points.push(entry.position);
  }
  for (const route of result.routes.features) {
    points.push(...route.geometry.coordinates);
  }
  return points;
}
