/** Entfernungen auf der Erdkugel */
import { distanceBetween } from 'geofire-common';
import type { LonLat } from '../shared/api.js';

/**
 * Entfernung in Luftlinie in Metern. Anders als geometry.ts rechnet diese
 * Funktion mit der Erdkrümmung und eignet sich daher auch für weite Strecken.
 */
export function metersBetween(from: LonLat, to: LonLat): number {
  // geofire-common erwartet [Breitengrad, Längengrad] und liefert Kilometer
  const kilometers = distanceBetween([from[1], from[0]], [to[1], to[0]]);
  return kilometers * 1000;
}
