/**
 * Polyline6: platzsparende Darstellung einer Linie als Text.
 *
 * Valhalla liefert Routen in diesem Format. Gespeichert wird immer nur der
 * Unterschied zum vorherigen Punkt, verteilt auf mehrere Buchstaben.
 * Die Reihenfolge ist (Breitengrad, Längengrad), in GeoJSON ist es umgekehrt.
 * Beschreibung: https://valhalla.github.io/valhalla/decoding/
 */
import type { LonLat } from '../shared/api.js';

/** Die "6" im Namen: Koordinaten haben sechs Nachkommastellen */
const PRECISION = 1_000_000;

/** Um diesen Wert sind alle Zeichen verschoben, damit sie druckbar sind */
const CHARACTER_OFFSET = 63;

/** Jedes Zeichen enthält 5 Bit, also Werte von 0 bis 31 */
const VALUES_PER_CHARACTER = 32;

/** Wandelt den Text in eine Liste von Koordinaten um */
export function decodePolyline6(encoded: string): LonLat[] {
  const numbers = decodeNumbers(encoded);
  if (numbers.length % 2 !== 0) throw new Error('Polyline6 ist unvollständig');

  const coordinates: LonLat[] = [];
  let lat = 0;
  let lon = 0;
  for (let i = 0; i < numbers.length; i += 2) {
    // Unterschied zum vorherigen Punkt dazurechnen
    lat += numbers[i];
    lon += numbers[i + 1];
    coordinates.push([lon / PRECISION, lat / PRECISION]);
  }
  return coordinates;
}

/** Liest alle ganzen Zahlen aus dem Text */
function decodeNumbers(encoded: string): number[] {
  const numbers: number[] = [];
  let value = 0;
  let factor = 1;

  for (let i = 0; i < encoded.length; i++) {
    const code = encoded.charCodeAt(i) - CHARACTER_OFFSET;
    // Ab 32 gehört auch das nächste Zeichen noch zur selben Zahl
    const hasMore = code >= VALUES_PER_CHARACTER;
    value += (code % VALUES_PER_CHARACTER) * factor;
    factor *= VALUES_PER_CHARACTER;
    if (hasMore) continue;

    // Gerade Werte stehen für positive, ungerade für negative Zahlen
    if (value % 2 === 0) {
      numbers.push(value / 2);
    } else {
      numbers.push(-(value + 1) / 2);
    }
    value = 0;
    factor = 1;
  }

  if (factor !== 1) throw new Error('Polyline6 ist unvollständig');
  return numbers;
}

/** Wandelt eine Liste von Koordinaten in den platzsparenden Text um */
export function encodePolyline6(coordinates: LonLat[]): string {
  let output = '';
  let previousLat = 0;
  let previousLon = 0;
  for (const [lon, lat] of coordinates) {
    const latNumber = Math.round(lat * PRECISION);
    const lonNumber = Math.round(lon * PRECISION);
    output += encodeNumber(latNumber - previousLat);
    output += encodeNumber(lonNumber - previousLon);
    previousLat = latNumber;
    previousLon = lonNumber;
  }
  return output;
}

/** Schreibt eine ganze Zahl als ein oder mehrere Zeichen */
function encodeNumber(number: number): string {
  // Positive Zahlen werden zu geraden, negative zu ungeraden Werten
  let value = number >= 0 ? number * 2 : -number * 2 - 1;
  let output = '';
  while (value >= VALUES_PER_CHARACTER) {
    const part = value % VALUES_PER_CHARACTER;
    output += String.fromCharCode(VALUES_PER_CHARACTER + part + CHARACTER_OFFSET);
    value = Math.floor(value / VALUES_PER_CHARACTER);
  }
  return output + String.fromCharCode(value + CHARACTER_OFFSET);
}
