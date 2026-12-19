/** Gemeinsamer Zwischenstand der OSM-Auswertung (siehe derive.ts) */
import type { OsmRecord } from '../domain/types.js';
import type { Point } from '../geo/geometry.js';
import type { AccessStatus } from '../shared/api.js';
import type { Water } from './water.js';

/**
 * Aus OSM abgeleiteter Einstieg, bevor er in einen Datensatz für die Datenbank
 * umgewandelt wird. Er rechnet noch auf der ebenen Karte in Metern.
 */
export interface DerivedEntry {
  id: string;
  kind: OsmRecord['kind'];
  name: string;
  /** Ort auf der ebenen Karte in Metern */
  position: Point;
  water: Water;
  access: AccessStatus;
  accessNote: string;
}
