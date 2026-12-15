/**
 * Prüft, ob ein Fußweg am richtigen Ufer endet.
 *
 * Valhalla verschiebt jedes Ziel auf den nächsten Weg. Liegt dieser auf der
 * anderen Seite eines Flusses, schneidet die Verbindung zwischen Wegende und
 * Einstieg die gespeicherte Uferlinie.
 */
import { Projection, distance, intersection } from '../geo/geometry.js';
import { decodePolyline6 } from '../geo/polyline.js';
import type { BankCheck, LonLat } from '../shared/api.js';

/** Weiter entfernt gilt der Einstieg über diesen Weg als nicht erreicht */
const MAX_GAP_M = 150;

/** Der Einstieg liegt oft direkt auf der Uferlinie, daher etwas Spielraum */
const TOLERANCE_M = 1.5;

export function checkBank(end: LonLat | null, entry: LonLat, shore: string[]): BankCheck {
  // Kein Uferverlauf gespeichert: außerhalb der Pilotregionen oder bei
  // AGES-Koordinaten im Wasser, die keinem Ufer zugeordnet werden können
  if (!end || shore.length === 0) return 'ungeprueft';

  const projection = new Projection(entry);
  const from = projection.toPlane(end);
  const to = projection.toPlane(entry);
  const gap = distance(from, to);
  if (gap <= TOLERANCE_M) return 'ok';
  if (gap > MAX_GAP_M) return 'falsch';

  const ratio = (gap - TOLERANCE_M) / gap;
  const shortened = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
  for (const encoded of shore) {
    const line = decodePolyline6(encoded).map((c) => projection.toPlane(c));
    for (let i = 1; i < line.length; i++) {
      if (intersection(from, shortened, line[i - 1]!, line[i]!)) return 'falsch';
    }
  }
  return 'ok';
}
