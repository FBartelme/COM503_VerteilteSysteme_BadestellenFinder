/** Zentrale Einstellungen des Backends */

// Werte, die auch die App braucht, stehen in shared/constants.ts
export { AUSTRIA, SEARCH_RADIUS_M } from './shared/constants.js';

/** Region der Cloud Functions (Frankfurt) */
export const REGION = 'europe-west3';

/**
 * Ziele je Matrix-Anfrage an Valhalla. Bei mehr Zielen werden mehrere
 * Anfragen gestellt.
 */
export const MATRIX_CHUNK_SIZE = 50;

/** Zeitlimit für einen einzelnen Aufruf von Valhalla bzw. Photon */
export const SERVICE_TIMEOUT_MS = 10_000;

/** Datei der AGES mit allen Badestellen und Messwerten */
export const AGES_URL = 'https://www.ages.at/typo3temp/badegewaesser_db.json';
/** Seite der AGES, auf die die App als Quelle verweist */
export const AGES_PAGE = 'https://www.ages.at/umwelt/wasser/badegewaesser-monitoring';
/** Öffentlicher Server für Abfragen der OSM-Daten */
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
/** Lizenzseite von OpenStreetMap, auf die die App als Quelle verweist */
export const OSM_PAGE = 'https://www.openstreetmap.org/copyright';
/** Ortssuche auf Basis von OpenStreetMap */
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
