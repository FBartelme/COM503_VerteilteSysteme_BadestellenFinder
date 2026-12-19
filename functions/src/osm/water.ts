/** Gewässer einer Region: Wasserflächen, Flüsse und ihre Uferlinien */
import {
  closestOnSegment,
  distance,
  insideRings,
  intersection,
  pointBetween,
  ringArea,
  type Point,
  type Projection,
} from '../geo/geometry.js';
import { encodePolyline6 } from '../geo/polyline.js';
import { SegmentIndex } from '../geo/segmentIndex.js';
import type { LonLat, WaterType } from '../shared/api.js';
import type { OsmFeature } from './geojson.js';
import { isForbidden, type Tags } from './tags.js';

/** Umkreis, für den der Uferverlauf zu einem Einstieg gespeichert wird */
const SHORE_RADIUS_M = 150;
/** Angenommene Flussbreite, wenn OSM nur eine Linie ohne Breite enthält */
const DEFAULT_RIVER_WIDTH_M = 10;
/** Breiter sind Flüsse nicht, die in OSM nur als Linie erfasst sind */
const MAX_RIVER_WIDTH_M = 100;
/** Näher beieinander liegende Punkte gelten immer als am selben Ufer */
const MIN_GAP_FOR_WATER_M = 5;
/** Mindestgröße für Seen mit und ohne Namen in Quadratmetern */
const MIN_AREA_NAMED = 2_000;
const MIN_AREA_UNNAMED = 10_000;

/** Wasserflächen, die zum Schwimmen nicht infrage kommen */
const EXCLUDED_WATER = [
  'basin', 'wastewater', 'fountain', 'reflecting_pool', 'lock', 'fish_pass',
  'fishpond', 'moat', 'ditch', 'drain', 'stream', 'stream_pool', 'pool',
];
/** Wasserflächen, die zu einem Fluss gehören */
const RIVER_WATER = ['river', 'canal', 'rapids'];

export interface Water {
  name: string | null;
  type: WaterType;
  /** Fläche als Ringe. Bei Flüssen, die nur als Linie erfasst sind, leer. */
  rings: Point[][];
  /** Halbe Breite bei Flusslinien, bei Flächen 0 */
  halfWidth: number;
}

/** Stelle am Ufer */
export interface Shore {
  /** Uferpunkt, der dem gesuchten Ort am nächsten liegt */
  point: Point;
  /** Abstand des gesuchten Ortes zum Ufer in Metern */
  distance: number;
  water: Water;
}

/** Alle Gewässer einer Region mit Abfragen wie "Liegt dieser Punkt im Wasser?" */
export class WaterMap {
  /** Alle verwendeten Gewässer als GeoJSON, für die Ablage in Cloud Storage */
  readonly features: OsmFeature[] = [];
  private readonly areas: Water[] = [];
  /** Uferlinien der Flächen und Mittellinien der schmalen Flüsse */
  private readonly lines = new SegmentIndex<Water>();

  /** Sucht aus allen OSM-Objekten die Gewässer heraus */
  constructor(features: OsmFeature[], projection: Projection) {
    // Zuerst die Flächen: Die Flusslinien werden danach mit ihnen verglichen
    for (const feature of features) {
      const { properties: tags, geometry } = feature;
      if (tags.natural === 'water' && geometry.type === 'Polygon') {
        const rings = geometry.coordinates.map((ring) => projection.lineToPlane(ring));
        this.addArea(feature, rings);
      }
    }
    for (const feature of features) {
      const { properties: tags, geometry } = feature;
      if (tags.waterway === 'river' && geometry.type === 'LineString') {
        this.addRiver(feature, projection.lineToPlane(geometry.coordinates));
      }
    }
  }

  /** Nimmt einen See oder eine Flussfläche auf, wenn sie zum Schwimmen geeignet ist */
  private addArea(feature: OsmFeature, rings: Point[][]): void {
    const tags = feature.properties;
    if (!isSuitableArea(tags, rings)) return;

    const water: Water = {
      name: tags.name ?? null,
      type: areaWaterType(tags),
      rings,
      halfWidth: 0,
    };
    this.areas.push(water);
    this.features.push(feature);
    for (const ring of rings) this.lines.addLine(ring, water);
  }

  /** Nimmt einen Fluss auf, der in OSM als Linie erfasst ist */
  private addRiver(feature: OsmFeature, line: Point[]): void {
    const tags = feature.properties;
    const isInTunnel = (tags.tunnel ?? 'no') !== 'no';
    if (tags.intermittent === 'yes' || isInTunnel) return;

    const width = Number.parseFloat(tags.width ?? '') || DEFAULT_RIVER_WIDTH_M;
    const river: Water = {
      name: tags.name ?? null,
      type: 'fluss',
      rings: [],
      halfWidth: width / 2,
    };

    let isUsed = false;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const area = this.areaAt(pointBetween(a, b, 0.5));
      if (area) {
        // Wo der Fluss als Fläche erfasst ist oder durch einen See fließt,
        // gelten deren Ufer. Die Linie liefert dort nur den fehlenden Namen.
        if (area.type === 'fluss' && area.name === null) area.name = river.name;
      } else {
        this.lines.add(a, b, river);
        isUsed = true;
      }
    }
    if (isUsed) this.features.push(feature);
  }

  /** In welcher Wasserfläche liegt der Punkt? */
  private areaAt(p: Point): Water | null {
    return this.areas.find((water) => insideRings(p, water.rings)) ?? null;
  }

  /** Liegt der Punkt im Wasser? Schmale Flüsse zählen mit ihrer Breite. */
  isInWater(p: Point): boolean {
    for (const segment of this.lines.near(p, p, MAX_RIVER_WIDTH_M)) {
      const toMiddle = distance(p, closestOnSegment(p, segment.a, segment.b));
      if (toMiddle < segment.data.halfWidth) return true;
    }
    return this.areaAt(p) !== null;
  }

  /** Liegt Wasser zwischen den Punkten, sind sie also an verschiedenen Ufern? */
  isBetween(a: Point, b: Point): boolean {
    // Geprüft wird die Mitte der Verbindung, da beide Punkte selbst
    // unmittelbar am Ufer liegen können.
    return distance(a, b) > MIN_GAP_FOR_WATER_M && this.isInWater(pointBetween(a, b, 0.5));
  }

  /**
   * Nächstgelegenes Ufer im Umkreis. Mit "accept" lässt sich einschränken,
   * welche Gewässer infrage kommen.
   */
  nearestShore(
    p: Point,
    maxDistance: number,
    accept: (water: Water) => boolean = () => true,
  ): Shore | null {
    let best: Shore | null = null;
    for (const segment of this.lines.near(p, p, maxDistance + MAX_RIVER_WIDTH_M / 2)) {
      if (!accept(segment.data)) continue;
      const shore = shoreOfSegment(p, segment.a, segment.b, segment.data);
      if (shore.distance > maxDistance) continue;
      if (best === null || shore.distance < best.distance) best = shore;
    }
    return best;
  }

  /** Kreuzt die Verbindung zwischen den Punkten eine Uferlinie? */
  crosses(a: Point, b: Point): boolean {
    for (const segment of this.lines.near(a, b, 0)) {
      if (intersection(a, b, segment.a, segment.b)) return true;
    }
    return false;
  }

  /** Uferlinien im Umkreis eines Einstiegs als Polyline6 */
  shoreAround(p: Point, projection: Projection): string[] {
    const chains: LonLat[][] = [];
    for (const { a, b } of this.lines.within(p, SHORE_RADIUS_M)) {
      const start = projection.toLonLat(a);
      const end = projection.toLonLat(b);
      // Aufeinanderfolgende Strecken werden zu einer Linie zusammengefasst
      const chain = chains.find((line) => endsAt(line, start));
      if (chain) {
        chain.push(end);
      } else {
        chains.push([start, end]);
      }
    }
    return chains.map((line) => encodePolyline6(line));
  }
}

/** Eignet sich die Wasserfläche zum Schwimmen (Art, Zugang, Größe)? */
function isSuitableArea(tags: Tags, rings: Point[][]): boolean {
  if (EXCLUDED_WATER.includes(tags.water ?? '')) return false;
  if (isForbidden(tags.access)) return false;
  if (tags.intermittent === 'yes') return false; // zeitweise ausgetrocknet
  if (areaWaterType(tags) === 'fluss') return true;

  const largestRing = Math.max(...rings.map((ring) => ringArea(ring)));
  const minimum = tags.name ? MIN_AREA_NAMED : MIN_AREA_UNNAMED;
  return largestRing >= minimum;
}

/** Gehört die Wasserfläche zu einem Fluss oder zu einem See? */
function areaWaterType(tags: Tags): WaterType {
  return RIVER_WATER.includes(tags.water ?? '') ? 'fluss' : 'see';
}

/** Uferpunkt einer einzelnen Strecke, der dem Punkt p am nächsten liegt */
function shoreOfSegment(p: Point, a: Point, b: Point, water: Water): Shore {
  const onLine = closestOnSegment(p, a, b);
  const toLine = distance(p, onLine);
  // Bei Seen ist die Linie selbst das Ufer (halfWidth ist 0). Bei Flusslinien
  // liegt das Ufer um die halbe Breite neben der Mitte, und zwar auf der
  // Seite, auf der sich der Punkt p befindet.
  const share = toLine > 0 ? water.halfWidth / toLine : 0;
  return {
    point: pointBetween(onLine, p, share),
    distance: Math.abs(toLine - water.halfWidth),
    water,
  };
}

/** Endet die Linie genau an diesem Punkt? */
function endsAt(line: LonLat[], point: LonLat): boolean {
  const last = line[line.length - 1];
  return last[0] === point[0] && last[1] === point[1];
}
