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

/** Bei diesen Attributen beschreibt eine geschlossene Linie eine Fläche */
const AREA_KEYS = ['natural', 'building', 'leisure'];

/** Wandelt ein OSM-Objekt um. Ohne brauchbare Koordinaten ist das Ergebnis null. */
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

/** Wählt je nach Objektart die passende Umwandlung */
function toGeometry(element: OsmElement): OsmGeometry | null {
  if (element.type === 'node') return nodeToPoint(element);
  if (element.type === 'way') return wayToLineOrArea(element);
  return relationToArea(element);
}

/** Ein Knoten (node) ist ein einzelner Punkt */
function nodeToPoint(node: OsmElement): OsmGeometry | null {
  if (node.lat === undefined || node.lon === undefined) return null;
  return { type: 'Point', coordinates: [node.lon, node.lat] };
}

/** Ein Weg (way) ist eine Linie oder, wenn er geschlossen ist, eine Fläche */
function wayToLineOrArea(way: OsmElement): OsmGeometry | null {
  const line = toLine(way.geometry);
  if (line.length < 2) return null;

  const tags = way.tags ?? {};
  const describesArea = AREA_KEYS.some((key) => tags[key] !== undefined && tags[key] !== '');
  if (isClosed(line) && describesArea) {
    return { type: 'Polygon', coordinates: [line] };
  }
  return { type: 'LineString', coordinates: line };
}

/** Eine Relation fasst mehrere Wege zu einer Fläche zusammen, z. B. einen großen See */
function relationToArea(relation: OsmElement): OsmGeometry | null {
  const parts: LonLat[][] = [];
  for (const member of relation.members ?? []) {
    if (member.type !== 'way') continue;
    const line = toLine(member.geometry);
    if (line.length >= 2) parts.push(line);
  }
  const rings = assembleRings(parts);
  if (rings.length === 0) return null;
  return { type: 'Polygon', coordinates: rings };
}

/** Wandelt die Punkte eines OSM-Objekts in GeoJSON-Koordinaten um */
function toLine(geometry: OsmElement['geometry']): LonLat[] {
  const line: LonLat[] = [];
  for (const point of geometry ?? []) {
    if (point !== null) line.push([point.lon, point.lat]);
  }
  return line;
}

/** Haben beide Punkte genau dieselben Koordinaten? */
function samePoint(a: LonLat, b: LonLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** Letzter Punkt einer Linie */
function lastPoint(line: LonLat[]): LonLat {
  return line[line.length - 1];
}

/** Endet die Linie dort, wo sie begonnen hat? */
function isClosed(line: LonLat[]): boolean {
  return line.length >= 4 && samePoint(line[0], lastPoint(line));
}

/**
 * Große Gewässer bestehen in OSM aus vielen Uferstücken. Diese werden wie
 * Puzzleteile an gemeinsamen Endpunkten verbunden, bis geschlossene Ringe
 * entstehen. Stücke, die sich nicht schließen lassen, werden verworfen.
 */
export function assembleRings(parts: LonLat[][]): LonLat[][] {
  const rings: LonLat[][] = [];
  const openParts: LonLat[][] = [];
  for (const part of parts) {
    if (isClosed(part)) {
      rings.push(part);
    } else {
      openParts.push(part);
    }
  }

  while (openParts.length > 0) {
    let ring = openParts.pop() as LonLat[];
    while (!isClosed(ring)) {
      const next = takeConnectedPart(openParts, lastPoint(ring));
      if (!next) break; // Kein passendes Stück mehr vorhanden
      ring = [...ring, ...next.slice(1)]; // Der erste Punkt ist schon enthalten
    }
    if (isClosed(ring)) rings.push(ring);
  }
  return rings;
}

/**
 * Sucht ein Stück, das am angegebenen Punkt beginnt oder endet, und nimmt es
 * aus der Liste. Das Ergebnis beginnt immer am angegebenen Punkt.
 */
function takeConnectedPart(openParts: LonLat[][], point: LonLat): LonLat[] | null {
  for (let i = 0; i < openParts.length; i++) {
    const part = openParts[i];
    if (samePoint(part[0], point)) {
      openParts.splice(i, 1);
      return part;
    }
    if (samePoint(lastPoint(part), point)) {
      openParts.splice(i, 1);
      return [...part].reverse();
    }
  }
  return null;
}
