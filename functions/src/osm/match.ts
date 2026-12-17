/**
 * Verbindet OSM-Badeorte mit AGES-Badestellen. Verglichen werden Lage, Name
 * und Gewässer. Nur wenn genau ein Paar zusammenpasst, wird die AGES-ID
 * übernommen. In allen anderen Fällen bleibt der Einstieg ohne AGES-Daten.
 */
import { distanceBetween } from 'geofire-common';
import type { AgesRecord, OsmRecord } from '../domain/types.js';

/** Höchstabstand zwischen AGES-Koordinate und OSM-Badeort in Metern */
const MAX_DISTANCE_M = 400;

/** Kürzere Wörter wie "am" oder "bad" sagen zu wenig aus */
const MIN_WORD_LENGTH = 4;

/** Allgemeine Wörter, die nichts über den konkreten Ort aussagen */
const GENERIC_WORDS = new Set([
  'strandbad', 'freibad', 'seebad', 'badeplatz', 'badeanlage', 'freibadeanlage',
  'freibadeplatz', 'badestrand', 'strand', 'badesee', 'badeteich', 'baden',
  'naturbadplatz', 'seezugang', 'oeffentlicher', 'oeffentliches', 'hoehe',
  'stromauf', 'stromab', 'oberhalb', 'unterhalb', 'nord', 'sued', 'west', 'ost',
]);

/** Trägt bei allen Badeorten mit eindeutigem Gegenstück die AGES-ID ein */
export function matchStations(places: OsmRecord[], stations: AgesRecord[]): void {
  for (const place of places) {
    const matchingStations = stations.filter((station) => belongTogether(place, station));
    if (matchingStations.length !== 1) continue;

    // Auch umgekehrt darf nur dieser eine Badeort zur Badestelle passen
    const station = matchingStations[0];
    const matchingPlaces = places.filter((other) => belongTogether(other, station));
    if (matchingPlaces.length === 1) place.agesId = station.agesId;
  }
}

/** Passen Lage, Gewässer und Ortsname zusammen? */
function belongTogether(place: OsmRecord, station: AgesRecord): boolean {
  const kilometers = distanceBetween([place.lat, place.lon], [station.lat, station.lon]);
  if (kilometers * 1000 > MAX_DISTANCE_M) return false;
  if (!sameWater(station.name, place.waterName)) return false;
  return sharesPlaceName(place, station);
}

/**
 * Nennen beide Namen dasselbe Gewässer? AGES-Namen beginnen mit dem Gewässer,
 * z. B. "Attersee, Litzlberg". "Hallstättersee" und "Hallstätter See" gelten
 * dabei als gleich.
 */
export function sameWater(stationName: string, waterName: string | null): boolean {
  if (!waterName) return false;
  const station = withoutSpaces(splitStationName(stationName).water);
  const water = withoutSpaces(waterName);
  if (water.length < MIN_WORD_LENGTH) return false;
  return station.includes(water) || water.includes(station);
}

/**
 * Manchmal steht das genaue Gewässer erst im zweiten Namensteil, z. B.
 * "Alte Donau, Kaiserwasser". Hier muss der Name exakt übereinstimmen.
 */
export function namedAfterWater(stationName: string, waterName: string | null): boolean {
  if (!waterName) return false;
  const { places } = splitStationName(stationName);
  return places.some((place) => withoutSpaces(place) === withoutSpaces(waterName));
}

/** Teilt "Attersee, Litzlberg" in das Gewässer und die Ortsangaben dahinter */
function splitStationName(stationName: string): { water: string; places: string[] } {
  const parts = stationName.split(',');
  return { water: parts[0], places: parts.slice(1) };
}

/** Kommt mindestens ein aussagekräftiges Wort in beiden Namen vor? */
function sharesPlaceName(place: OsmRecord, station: AgesRecord): boolean {
  const { water, places } = splitStationName(station.name);
  const waterName = withoutSpaces(water);
  const stationWords = meaningfulWords(places.join(' '), waterName);
  const placeWords = meaningfulWords(place.name, waterName);
  return placeWords.some((word) => stationWords.includes(word));
}

/** Zerlegt einen Namen in Wörter und lässt allgemeine Begriffe und das Gewässer weg */
function meaningfulWords(text: string, waterName: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((word) => word.length >= MIN_WORD_LENGTH)
    .filter((word) => !GENERIC_WORDS.has(word))
    .filter((word) => !waterName.includes(word));
}

/** Vereinheitlicht die Schreibweise: "Weißenbach/Süd" wird zu "weissenbach sued" */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .replace(/[^a-z0-9]+/g, ' ') // alle anderen Zeichen werden zu Leerzeichen
    .trim();
}

/** Vereinheitlicht die Schreibweise und entfernt zusätzlich alle Leerzeichen */
function withoutSpaces(text: string): string {
  return normalize(text).replaceAll(' ', '');
}
