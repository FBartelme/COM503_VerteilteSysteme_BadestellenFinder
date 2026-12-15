/**
 * Verbindet OSM-Badeorte mit AGES-Badestellen. Verglichen werden Lage, Name
 * und Gewässer. Nur wenn genau ein Paar zusammenpasst, wird die AGES-ID
 * übernommen. In allen anderen Fällen bleibt der Einstieg ohne AGES-Daten.
 */
import { distanceBetween } from 'geofire-common';
import type { AgesRecord, OsmRecord } from '../domain/types.js';

/** Höchstabstand zwischen AGES-Koordinate und OSM-Badeort */
const MAX_DISTANCE_M = 400;

/** Allgemeine Wörter, die nichts über den konkreten Ort aussagen */
const GENERIC = new Set([
  'strandbad', 'freibad', 'seebad', 'badeplatz', 'badeanlage', 'freibadeanlage',
  'freibadeplatz', 'badestrand', 'strand', 'badesee', 'badeteich', 'baden',
  'naturbadplatz', 'seezugang', 'oeffentlicher', 'oeffentliches', 'hoehe',
  'stromauf', 'stromab', 'oberhalb', 'unterhalb', 'nord', 'sued', 'west', 'ost',
]);

export function matchStations(places: OsmRecord[], stations: AgesRecord[]): void {
  const pairs = places.flatMap((place) =>
    stations.filter((station) => fits(place, station)).map((station) => ({ place, station })),
  );
  for (const { place, station } of pairs) {
    const unique =
      pairs.filter((p) => p.place === place).length === 1 &&
      pairs.filter((p) => p.station === station).length === 1;
    if (unique) place.agesId = station.agesId;
  }
}

function fits(place: OsmRecord, station: AgesRecord): boolean {
  const meters = distanceBetween([place.lat, place.lon], [station.lat, station.lon]) * 1000;
  return (
    meters <= MAX_DISTANCE_M &&
    sameWater(station.name, place.waterName) &&
    sharesPlaceName(place, station)
  );
}

/**
 * AGES-Namen beginnen mit dem Gewässer, z. B. "Attersee, Litzlberg".
 * "Hallstättersee" und "Hallstätter See" gelten dabei als gleich.
 */
export function sameWater(stationName: string, waterName: string | null): boolean {
  if (!waterName) return false;
  const station = compact(stationName.split(',')[0]!);
  const water = compact(waterName);
  return water.length >= 4 && (station.includes(water) || water.includes(station));
}

/**
 * Manchmal steht das genaue Gewässer erst im zweiten Namensteil, z. B.
 * "Alte Donau, Kaiserwasser". Hier muss der Name exakt übereinstimmen.
 */
export function namedAfterWater(stationName: string, waterName: string | null): boolean {
  if (!waterName) return false;
  return stationName.split(',').slice(1).some((part) => compact(part) === compact(waterName));
}

/** Mindestens ein aussagekräftiges Wort muss in beiden Namen vorkommen */
function sharesPlaceName(place: OsmRecord, station: AgesRecord): boolean {
  const water = compact(station.name.split(',')[0]!);
  const words = (text: string) =>
    normalize(text)
      .split(' ')
      .filter((word) => word.length >= 4 && !GENERIC.has(word) && !water.includes(word));
  const stationWords = new Set(words(station.name.split(',').slice(1).join(' ')));
  return words(place.name).some((word) => stationWords.has(word));
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function compact(text: string): string {
  return normalize(text).replaceAll(' ', '');
}
