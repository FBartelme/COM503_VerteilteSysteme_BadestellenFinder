/** Übernimmt Badeorte und Strände, die in OpenStreetMap eingetragen sind */
import { distance, type Point, type Projection } from '../geo/geometry.js';
import type { LonLat } from '../shared/api.js';
import type { DerivedEntry } from './derivedEntry.js';
import type { OsmFeature, OsmGeometry } from './geojson.js';
import { describeAccess, type Tags } from './tags.js';
import type { Shore, WaterMap } from './water.js';

/** Höchstabstand eines Badeortes zum Gewässer in Metern */
const MAX_DISTANCE_TO_SHORE_M = 100;

/**
 * So nah müssen zwei Einträge liegen, damit sie als derselbe Badeort gelten.
 * Tragen beide denselben Namen, genügt ein größerer Abstand. Tragen sie
 * verschiedene Namen, sind es meist wirklich zwei Badeorte.
 */
const SAME_PLACE_SAME_NAME_M = 250;
const SAME_PLACE_OTHER_NAME_M = 15;
const SAME_PLACE_UNNAMED_M = 60;

/** Badeort mit den Angaben, die zum Aussortieren doppelter Einträge nötig sind */
interface BathingPlace extends DerivedEntry {
  /** Vorrang bei mehrfach erfassten Badeorten: kleinere Zahl gewinnt */
  priority: number;
  /** Name laut OSM, sonst null */
  osmName: string | null;
}

/** Stelle, zu der der Fußweg führen soll, mit dem zugehörigen Ufer */
interface EntryPoint {
  position: Point;
  shore: Shore;
}

/** Liefert alle kartierten Badeorte am Wasser, jeden nur einmal */
export function findBathingPlaces(
  features: OsmFeature[],
  projection: Projection,
  waters: WaterMap,
): DerivedEntry[] {
  const places: BathingPlace[] = [];
  for (const feature of features) {
    const place = toBathingPlace(feature, projection, waters);
    if (place) places.push(place);
  }
  return removeDuplicates(places, waters);
}

/** Vorrang nach Art des Eintrags. null bedeutet: kein Badeort. */
function bathingPriority(tags: Tags): number | null {
  if (tags.leisure === 'bathing_place') return 0;
  if (tags.leisure === 'beach_resort') return 1;
  if (tags.leisure === 'swimming_area') return 2;
  if (tags.natural === 'beach') return 3;
  return null;
}

/** Wandelt ein OSM-Objekt in einen Badeort um, sofern es einer ist */
function toBathingPlace(
  feature: OsmFeature,
  projection: Projection,
  waters: WaterMap,
): BathingPlace | null {
  const tags = feature.properties;
  const priority = bathingPriority(tags);
  if (priority === null) return null;

  const outline = projection.lineToPlane(allPositions(feature.geometry));
  const entryPoint = findEntryPoint(outline, waters);
  if (!entryPoint) return null; // z. B. ein Beachvolleyballplatz ohne Gewässer

  const { access, accessNote } = describeAccess(tags);
  const { water } = entryPoint.shore;
  return {
    id: `osm-${feature.id.replace('/', '-')}`,
    kind: 'badeort',
    name: tags.name ?? defaultName(tags, water.name),
    osmName: tags.name ?? null,
    position: entryPoint.position,
    water,
    priority,
    access,
    accessNote,
  };
}

/** Alle Punkte eines Objekts in einer einfachen Liste */
function allPositions(geometry: OsmGeometry): LonLat[] {
  if (geometry.type === 'Point') return [geometry.coordinates];
  if (geometry.type === 'LineString') return geometry.coordinates;
  return geometry.coordinates.flat();
}

/**
 * Wählt den Punkt des Umrisses, der dem Ufer am nächsten liegt. Punkte an
 * Land haben Vorrang, weil der Fußweg dorthin berechnet wird.
 */
function findEntryPoint(outline: Point[], waters: WaterMap): EntryPoint | null {
  let bestOnLand: EntryPoint | null = null;
  let bestInWater: EntryPoint | null = null;

  for (const point of outline) {
    const shore = waters.nearestShore(point, MAX_DISTANCE_TO_SHORE_M);
    if (!shore) continue;

    if (waters.isInWater(point)) {
      if (bestInWater === null || shore.distance < bestInWater.shore.distance) {
        bestInWater = { position: shore.point, shore }; // ans Ufer verlegen
      }
    } else {
      if (bestOnLand === null || shore.distance < bestOnLand.shore.distance) {
        bestOnLand = { position: point, shore };
      }
    }
  }
  return bestOnLand ?? bestInWater;
}

/** Bezeichnung für Badeorte ohne Namen, z. B. "Strand (Attersee)" */
function defaultName(tags: Tags, waterName: string | null): string {
  const type = tags.natural === 'beach' ? 'Strand' : 'Badeplatz';
  return waterName ? `${type} (${waterName})` : type;
}

/**
 * Derselbe Badeort ist in OSM oft mehrfach erfasst, z. B. als Strand und als
 * Badeplatz. Behalten wird jeweils der Eintrag mit dem höheren Vorrang.
 */
function removeDuplicates(places: BathingPlace[], waters: WaterMap): BathingPlace[] {
  const sorted = [...places].sort(compareImportance);
  const kept: BathingPlace[] = [];
  for (const place of sorted) {
    const isKnown = kept.some((other) => isSamePlace(place, other, waters));
    if (!isKnown) kept.push(place);
  }
  return kept;
}

/** Sortierung: zuerst nach Vorrang, dann benannte vor unbenannten Orten */
function compareImportance(a: BathingPlace, b: BathingPlace): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.osmName && !b.osmName) return -1;
  if (!a.osmName && b.osmName) return 1;
  return 0;
}

/** Beschreiben beide Einträge denselben Badeort? */
function isSamePlace(a: BathingPlace, b: BathingPlace, waters: WaterMap): boolean {
  let limit = SAME_PLACE_UNNAMED_M;
  if (a.osmName !== null && b.osmName !== null) {
    limit = a.osmName === b.osmName ? SAME_PLACE_SAME_NAME_M : SAME_PLACE_OTHER_NAME_M;
  }
  if (distance(a.position, b.position) > limit) return false;
  return !waters.isBetween(a.position, b.position);
}
