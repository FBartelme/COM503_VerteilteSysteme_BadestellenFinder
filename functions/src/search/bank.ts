/**
 * Prüft, ob ein Fußweg am richtigen Ufer endet.
 *
 * Valhalla verschiebt jedes Ziel auf den nächsten Weg. Liegt dieser auf der
 * anderen Seite eines Flusses, kreuzt die Verbindung zwischen Wegende und
 * Einstieg die gespeicherte Uferlinie.
 */
import {
  Projection,
  distance,
  intersection,
  pointBetween,
  type Point,
} from '../geo/geometry.js';
import { decodePolyline6 } from '../geo/polyline.js';
import type { BankCheck, LonLat } from '../shared/api.js';

/** Weiter entfernt gilt der Einstieg über diesen Weg als nicht erreicht */
const MAX_GAP_M = 150;

/** Der Einstieg liegt oft direkt auf der Uferlinie, daher etwas Spielraum */
const TOLERANCE_M = 1.5;

/** Vergleicht das Ende des Fußwegs mit dem Einstieg und dem Uferverlauf */
export function checkBank(pathEnd: LonLat | null, entry: LonLat, shore: string[]): BankCheck {
  // Kein Uferverlauf gespeichert: außerhalb der Pilotregionen oder bei
  // AGES-Koordinaten im Wasser, die keinem Ufer zugeordnet werden können
  if (pathEnd === null || shore.length === 0) return 'ungeprueft';

  const projection = new Projection(entry);
  const from = projection.toPlane(pathEnd);
  const to = projection.toPlane(entry);
  const gap = distance(from, to);
  if (gap <= TOLERANCE_M) return 'ok';
  if (gap > MAX_GAP_M) return 'falsch';

  // Kurz vor dem Einstieg enden, weil er selbst auf der Uferlinie liegen kann
  const justBeforeEntry = pointBetween(from, to, (gap - TOLERANCE_M) / gap);
  for (const encodedLine of shore) {
    const line = projection.lineToPlane(decodePolyline6(encodedLine));
    if (crossesLine(from, justBeforeEntry, line)) return 'falsch';
  }
  return 'ok';
}

/** Kreuzt die Strecke a–b irgendeinen Teil der Linie? */
function crossesLine(a: Point, b: Point, line: Point[]): boolean {
  for (let i = 1; i < line.length; i++) {
    if (intersection(a, b, line[i - 1], line[i])) return true;
  }
  return false;
}
