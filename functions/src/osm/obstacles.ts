/** Hindernisse zwischen Weg und Ufer: Gebäude, Zäune, Bahngleise, Schnellstraßen */
import { distance, intersection, type Point, type Projection } from '../geo/geometry.js';
import { SegmentIndex } from '../geo/segmentIndex.js';
import type { OsmFeature } from './geojson.js';
import { isOpenGate, obstacleKind } from './tags.js';

/** Abstand, in dem ein Tor als Durchgang durch einen Zaun gilt */
const GATE_WIDTH_M = 4;

/** Alle Hindernisse einer Region */
export class ObstacleMap {
  private readonly lines = new SegmentIndex<'fest' | 'zaun'>();
  private readonly openGates: Point[] = [];

  /** Sucht aus allen OSM-Objekten die Hindernisse und offenen Tore heraus */
  constructor(features: OsmFeature[], projection: Projection) {
    for (const { properties: tags, geometry } of features) {
      if (geometry.type === 'Point') {
        if (tags.barrier && isOpenGate(tags)) {
          this.openGates.push(projection.toPlane(geometry.coordinates));
        }
        continue;
      }

      const kind = obstacleKind(tags);
      if (kind === null) continue;
      if (geometry.type === 'LineString') {
        this.lines.addLine(projection.lineToPlane(geometry.coordinates), kind);
      } else {
        for (const ring of geometry.coordinates) {
          this.lines.addLine(projection.lineToPlane(ring), kind);
        }
      }
    }
  }

  /** Versperrt ein Hindernis die direkte Verbindung zwischen den Punkten? */
  blocks(a: Point, b: Point): boolean {
    for (const segment of this.lines.near(a, b, 0)) {
      const crossing = intersection(a, b, segment.a, segment.b);
      if (!crossing) continue;
      const canPassGate = segment.data === 'zaun' && this.hasOpenGateAt(crossing);
      if (!canPassGate) return true;
    }
    return false;
  }

  /** Gibt es an dieser Stelle ein offenes Tor? */
  private hasOpenGateAt(p: Point): boolean {
    return this.openGates.some((gate) => distance(gate, p) <= GATE_WIDTH_M);
  }
}
