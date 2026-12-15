/** Zentrale Einstellungen des Backends */

/** Suchradius laut Konzept: 5 km Luftlinie */
export const SEARCH_RADIUS_M = 5000;

/** Region der Cloud Functions (Frankfurt) */
export const REGION = 'europe-west3';

/**
 * Ziele je Matrix-Anfrage an Valhalla. Bei mehr Zielen werden mehrere
 * Anfragen gestellt.
 */
export const MATRIX_CHUNK_SIZE = 50;

/** Zeitlimit für einen einzelnen Aufruf von Valhalla bzw. Photon */
export const SERVICE_TIMEOUT_MS = 10_000;

/** Grobe Grenzen von Österreich zur Prüfung von Koordinaten */
export const AUSTRIA = { south: 46.3, north: 49.1, west: 9.4, east: 17.2 };

export const AGES_URL = 'https://www.ages.at/typo3temp/badegewaesser_db.json';
export const AGES_PAGE = 'https://www.ages.at/umwelt/wasser/badegewaesser-monitoring';
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const OSM_PAGE = 'https://www.openstreetmap.org/copyright';
export const PHOTON_URL = 'https://photon.komoot.io/api/';

/** Allgemeine Kennung gegenüber den externen Diensten */
export const USER_AGENT = 'badestellen-finder/0.1';

/**
 * Pilotregionen für den OSM-Import als [Süd, West, Nord, Ost].
 * Weitere Regionen können hier ergänzt werden.
 */
export interface PilotRegion {
  id: string;
  name: string;
  bbox: [number, number, number, number];
}
export const PILOT_REGIONS: PilotRegion[] = [
  { id: 'attersee', name: 'Attersee', bbox: [47.79, 13.46, 47.96, 13.62] },
  { id: 'wien', name: 'Wien (Alte und Neue Donau)', bbox: [48.15, 16.34, 48.29, 16.53] },
];
