/**
 * Sucht mögliche Einstiege, die nicht als Badeort eingetragen sind:
 * Wege, die in Ufernähe enden oder nahe am Ufer vorbeiführen.
 */
import { distance, pointBetween, type Point, type Projection } from '../geo/geometry.js';
import type { DerivedEntry } from './derivedEntry.js';
import type { OsmFeature } from './geojson.js';
import type { ObstacleMap } from './obstacles.js';
import type { OsmElement } from './overpass.js';
import { describeAccess, isOpenGate, isWalkable } from './tags.js';
import type { Shore, WaterMap } from './water.js';

/** So nah muss ein Wegende am Ufer liegen (Meter) */
const DEAD_END_TO_SHORE_M = 25;
/** So nah muss ein vorbeiführender Weg dem Ufer kommen */
const PATH_TO_SHORE_M = 10;
/** In diesen Abständen wird ein Weg auf seine Nähe zum Ufer geprüft */
const SAMPLE_STEP_M = 3;
/** Mindestabstand zwischen zwei abgeleiteten Einstiegen am selben Ufer */
const SPACING_M = 150;
/** Näher an einem Badeort wird kein zusätzlicher Einstieg erzeugt */
const SPACING_TO_BATHING_M = 80;
/**
 * Geprüft wird die Verbindung nur bis kurz vor das Ufer (98 % der Strecke),
 * sonst würde die Uferlinie selbst als Kreuzung zählen.
 */
const SHARE_BEFORE_SHORE = 0.98;

/** Alles, was zur Prüfung eines Weges gebraucht wird */
export interface SearchArea {
  projection: Projection;
  waters: WaterMap;
  obstacles: ObstacleMap;
}

/** Möglicher Einstieg mit Angaben für die Auswahl der besten */
interface FoundAccess extends DerivedEntry {
  distanceToShore: number;
  isDeadEnd: boolean;
}

/** Sucht alle möglichen Einstiege und lässt zu nahe Nachbarn weg */
export function findAccesses(
  features: OsmFeature[],
  elements: OsmElement[],
  area: SearchArea,
  bathingPlaces: DerivedEntry[],
): DerivedEntry[] {
  const ways = collectWays(elements);
  const nodeUsage = countNodeUsage(ways);
  const closedGates = findClosedGates(elements);

  const found: FoundAccess[] = [];
  for (const feature of features) {
    const way = ways.get(feature.id);
    if (!way || !way.nodes) continue;
    if (feature.geometry.type !== 'LineString') continue;
    if (!isWalkable(feature.properties)) continue;
    // Ein Weg mit gesperrtem Tor führt möglicherweise nicht bis zum Ufer
    if (way.nodes.some((node) => closedGates.has(node))) continue;

    const line = area.projection.lineToPlane(feature.geometry.coordinates);
    const deadEnds = findDeadEnds(way, way.nodes, line, nodeUsage, area);
    if (deadEnds.length > 0) {
      found.push(...deadEnds);
    } else {
      const closest = findClosestSpot(way, line, area);
      if (closest) found.push(closest);
    }
  }
  return selectWithSpacing(found, bathingPlaces, area.waters);
}

/** Alle Wege und Straßen, auffindbar über ihre Kennung, z. B. "way/123" */
function collectWays(elements: OsmElement[]): Map<string, OsmElement> {
  const ways = new Map<string, OsmElement>();
  for (const element of elements) {
    if (element.type === 'way' && element.tags?.highway) {
      ways.set(`way/${element.id}`, element);
    }
  }
  return ways;
}

/** Zählt, wie viele Wegstücke sich an jedem Knoten treffen */
function countNodeUsage(ways: Map<string, OsmElement>): Map<number, number> {
  const usage = new Map<number, number>();
  for (const way of ways.values()) {
    for (const node of way.nodes ?? []) {
      usage.set(node, (usage.get(node) ?? 0) + 1);
    }
  }
  return usage;
}

/** Knoten mit einem verschlossenen oder privaten Tor */
function findClosedGates(elements: OsmElement[]): Set<number> {
  const closedGates = new Set<number>();
  for (const element of elements) {
    if (element.type !== 'node' || !element.tags?.barrier) continue;
    if (!isOpenGate(element.tags)) closedGates.add(element.id);
  }
  return closedGates;
}

/** Enden des Weges, die keinen Anschluss haben und in Ufernähe liegen */
function findDeadEnds(
  way: OsmElement,
  nodes: number[],
  line: Point[],
  nodeUsage: Map<number, number>,
  area: SearchArea,
): FoundAccess[] {
  const ends = [
    { node: nodes[0], position: line[0] },
    { node: nodes[nodes.length - 1], position: line[line.length - 1] },
  ];
  const result: FoundAccess[] = [];
  for (const { node, position } of ends) {
    const isDeadEnd = nodeUsage.get(node) === 1;
    if (!isDeadEnd) continue;
    const shore = reachableShore(position, DEAD_END_TO_SHORE_M, area);
    if (shore) result.push(toAccess(way, `ende-${node}`, position, shore, true));
  }
  return result;
}

/** Stelle des Weges, die dem Ufer am nächsten kommt */
function findClosestSpot(way: OsmElement, line: Point[], area: SearchArea): FoundAccess | null {
  let bestPosition: Point | null = null;
  let bestShore: Shore | null = null;
  for (const position of pointsAlong(line, SAMPLE_STEP_M)) {
    const shore = reachableShore(position, PATH_TO_SHORE_M, area);
    if (!shore) continue;
    if (bestShore === null || shore.distance < bestShore.distance) {
      bestPosition = position;
      bestShore = shore;
    }
  }
  if (bestPosition === null || bestShore === null) return null;
  return toAccess(way, 'ufer', bestPosition, bestShore, false);
}

/** Erstellt den Eintrag für einen gefundenen Einstieg */
function toAccess(
  way: OsmElement,
  idSuffix: string,
  position: Point,
  shore: Shore,
  isDeadEnd: boolean,
): FoundAccess {
  const { water } = shore;
  const waterName = water.name ?? (water.type === 'fluss' ? 'Fluss' : 'See');
  const reason = isDeadEnd ? 'Ein Weg endet am Ufer.' : 'Ein Weg führt ans Ufer.';
  return {
    id: `osm-way-${way.id}-${idSuffix}`,
    kind: 'zugang',
    name: `Möglicher Einstieg (${waterName})`,
    position,
    water,
    access: describeAccess(way.tags ?? {}).access,
    accessNote: `${reason} Ob man dort ins Wasser darf, ist nicht bekannt.`,
    distanceToShore: shore.distance,
    isDeadEnd,
  };
}

/** Nächstes Ufer, das vom Punkt aus ohne Hindernis erreichbar ist */
function reachableShore(p: Point, maxDistance: number, area: SearchArea): Shore | null {
  const shore = area.waters.nearestShore(p, maxDistance);
  if (!shore) return null;
  if (area.waters.isInWater(p)) return null;

  const justBeforeShore = pointBetween(p, shore.point, SHARE_BEFORE_SHORE);
  if (area.waters.crosses(p, justBeforeShore)) return null;
  if (area.obstacles.blocks(p, shore.point)) return null;
  return shore;
}

/** Punkte entlang einer Linie mit höchstens "step" Metern Abstand */
function pointsAlong(line: Point[], step: number): Point[] {
  const points: Point[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const parts = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let part = 1; part <= parts; part++) {
      points.push(pointBetween(a, b, part / parts));
    }
  }
  return points;
}

/** Behält die besten Einstiege und lässt zu nahe Nachbarn am selben Ufer weg */
function selectWithSpacing(
  found: FoundAccess[],
  bathingPlaces: DerivedEntry[],
  waters: WaterMap,
): DerivedEntry[] {
  const sorted = [...found].sort(compareQuality);
  const kept: FoundAccess[] = [];
  for (const access of sorted) {
    const isNearBathing = bathingPlaces.some((place) =>
      isTooClose(access, place, SPACING_TO_BATHING_M, waters),
    );
    const isNearOther = kept.some((other) => isTooClose(access, other, SPACING_M, waters));
    if (!isNearBathing && !isNearOther) kept.push(access);
  }
  return kept;
}

/** Sortierung: Wegenden zuerst, weil sie eher zum Wasser führen. Dann nach Abstand. */
function compareQuality(a: FoundAccess, b: FoundAccess): number {
  if (a.isDeadEnd && !b.isDeadEnd) return -1;
  if (!a.isDeadEnd && b.isDeadEnd) return 1;
  return a.distanceToShore - b.distanceToShore;
}

/** Liegen beide Einstiege nah beieinander und am selben Ufer? */
function isTooClose(a: DerivedEntry, b: DerivedEntry, limit: number, waters: WaterMap): boolean {
  if (distance(a.position, b.position) >= limit) return false;
  return !waters.isBetween(a.position, b.position);
}
