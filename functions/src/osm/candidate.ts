import type { OsmRecord } from '../domain/types.js';
import type { Point } from '../geo/geometry.js';
import type { AccessStatus } from '../shared/api.js';
import type { Water } from './water.js';

/** Gefundener Einstieg, bevor er in einen Datensatz für die Datenbank umgewandelt wird */
export interface Candidate {
  id: string;
  kind: OsmRecord['kind'];
  name: string;
  /** Ort auf der ebenen Karte in Metern */
  position: Point;
  water: Water;
  access: AccessStatus;
  accessNote: string;
}
