/**
 * Polyline6: platzsparende Darstellung eines Linienverlaufs als Zeichenfolge
 * mit sechs Dezimalstellen. Valhalla liefert Routen in diesem Format, die
 * Reihenfolge darin ist (Breitengrad, Längengrad). GeoJSON braucht es umgekehrt.
 */
import type { LonLat } from '../shared/api.js';

const PRECISION = 1e6;

export function decodePolyline6(encoded: string): LonLat[] {
  const coordinates: LonLat[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  // Liest den nächsten Wert: je Zeichen 5 Bit, das sechste Bit zeigt an,
  // ob noch weitere Zeichen zum selben Wert gehören.
  const next = (): number => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= encoded.length) throw new Error('Polyline6 ist unvollständig');
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    // Das niedrigste Bit enthält das Vorzeichen
    return result & 1 ? ~(result >> 1) : result >> 1;
  };

  while (index < encoded.length) {
    // Gespeichert ist jeweils nur der Unterschied zum vorherigen Punkt
    lat += next();
    lon += next();
    coordinates.push([lon / PRECISION, lat / PRECISION]);
  }
  return coordinates;
}

export function encodePolyline6(coordinates: LonLat[]): string {
  let output = '';
  let previousLat = 0;
  let previousLon = 0;

  const append = (delta: number): void => {
    let value = delta < 0 ? ~(delta << 1) : delta << 1;
    while (value >= 0x20) {
      output += String.fromCharCode((0x20 | (value & 0x1f)) + 63);
      value >>= 5;
    }
    output += String.fromCharCode(value + 63);
  };

  for (const [lon, lat] of coordinates) {
    const latInt = Math.round(lat * PRECISION);
    const lonInt = Math.round(lon * PRECISION);
    append(latInt - previousLat);
    append(lonInt - previousLon);
    previousLat = latInt;
    previousLon = lonInt;
  }
  return output;
}
