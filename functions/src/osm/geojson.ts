/** Wandelt OSM-Objekte in GeoJSON um und setzt mehrteilige Flächen zusammen */
import type { LonLat } from '../shared/api.js';
import type { OsmElement } from './overpass.js';

export type OsmGeometry =
  | { type: 'Point'; coordinates: LonLat }
  | { type: 'LineString'; coordinates: LonLat[] }
  /** Alle Ringe (außen und innen) in einer Liste, siehe insideRings() */
  | { type: 'Polygon'; coordinates: LonLat[][] };

export interface OsmFeature {
  type: 'Feature';
  id: string; // z. B. "way/123"
  properties: Record<string, string>;
  geometry: OsmGeometry;
}

/** Schlüssel, bei denen eine geschlossene Linie eine Fläche beschreibt */
const AREA_KEYS = ['natural', 'building', 'leisure'];

export function toFeature(element: OsmElement): OsmFeature | null {
  const geometry = toGeometry(element);
  if (!geometry) return null;
  return {
    type: 'Feature',
    id: `${element.type}/${element.id}`,
    properties: element.tags ?? {},
    geometry,
  };
}

function toGeometry(element: OsmElement): OsmGeometry | null {
  if (element.type === 'node') {
    if (element.lat === undefined || element.lon === undefined) return null;
    return { type: 'Point', coordinates: [element.lon, element.lat] };
  }
  if (element.type === 'way') {
    const line = toLine(element.geometry);
    if (line.length < 2) return null;
    const isArea = isClosed(line) && AREA_KEYS.some((key) => element.tags?.[key]);
    return isArea
      ? { type: 'Polygon', coordinates: [line] }
      : { type: 'LineString', coordinates: line };
  }
  const parts = (element.members ?? [])
    .filter((member) => member.type === 'way')
    .map((member) => toLine(member.geometry))
    .filter((line) => line.length >= 2);
  const rings = assembleRings(parts);
  return rings.length > 0 ? { type: 'Polygon', coordinates: rings } : null;
}

function toLine(geometry: OsmElement['geometry']): LonLat[] {
  return (geometry ?? []).filter((p) => p !== null).map((p): LonLat => [p.lon, p.lat]);
}

function key(point: LonLat): string {
  return `${point[0]},${point[1]}`;
}

function isClosed(line: LonLat[]): boolean {
  return line.length >= 4 && key(line[0]!) === key(line.at(-1)!);
}

/**
 * Große Gewässer bestehen in OSM aus vielen Uferstücken. Diese werden an
 * gemeinsamen Endpunkten verbunden, bis geschlossene Ringe entstehen.
 * Stücke, die sich nicht schließen lassen, werden verworfen.
 */
export function assembleRings(parts: LonLat[][]): LonLat[][] {
  const rings: LonLat[][] = [];
  const open = parts.filter((part) => {
    if (!isClosed(part)) return true;
    rings.push(part);
    return false;
  });

  while (open.length > 0) {
    let ring = open.pop()!;
    while (!isClosed(ring)) {
      const end = key(ring.at(-1)!);
      const index = open.findIndex((part) => key(part[0]!) === end || key(part.at(-1)!) === end);
      if (index === -1) break;
      const [part] = open.splice(index, 1);
      // Gegebenenfalls umdrehen, damit Ende und Anfang zusammenpassen
      const next = key(part![0]!) === end ? part! : [...part!].reverse();
      ring = [...ring, ...next.slice(1)];
    }
    if (isClosed(ring)) rings.push(ring);
  }
  return rings;
}
