/**
 * Datentypen der Schnittstelle zwischen Web-App und Backend.
 * Beide Seiten verwenden dieselbe Datei, damit Anfrage und Antwort
 * immer zusammenpassen.
 */

/** Koordinate in GeoJSON-Reihenfolge: [Längengrad, Breitengrad] (RFC 7946) */
export type LonLat = [number, number];

export type WaterType = 'see' | 'fluss' | 'meer';

/**
 * Art des Einstiegs:
 * - offiziell: Eintrag der amtlichen AGES-Liste
 * - badeort:   in OpenStreetMap kartierter Badeort oder Strand (nicht amtlich)
 * - zugang:    aus Wegen und Ufern abgeleiteter, möglicher Einstieg
 */
export type EntryKind = 'offiziell' | 'badeort' | 'zugang';

/** Zugangsstatus nach den OSM-Attributen access und foot */
export type AccessStatus = 'frei' | 'eingeschraenkt' | 'gesperrt' | 'unbekannt';

export interface SearchRequest {
  lat: number;
  lon: number;
  /** true: nur amtliche Badestellen, false: alle erfassten Gewässerzugänge */
  officialOnly: boolean;
  waterTypes: WaterType[];
}

/** Eine einzelne Messung der AGES */
export interface Measurement {
  /** Tag der Probenahme (JJJJ-MM-TT) */
  date: string;
  temperatureC: number | null;
  visibilityM: number | null;
  /** Bereits mit Einheit formatiert, z. B. "< 15 KBE/100ml" */
  enterococci: string | null;
  eColi: string | null;
}

/** Jahresbewertung der AGES */
export interface YearRating {
  year: number;
  code: string;
  label: string;
}

/** Herkunft und Datenstand. Die Zeitpunkte bleiben bewusst getrennt. */
export interface SourceInfo {
  name: 'AGES' | 'OpenStreetMap';
  url: string;
  /** Stand der Daten beim Anbieter (ISO 8601) */
  sourceTime: string;
  /** Zeitpunkt des Imports in diese App (ISO 8601) */
  importedAt: string;
}

/** Ergebnis der Prüfung, ob der Fußweg am richtigen Ufer endet */
export type BankCheck = 'ok' | 'falsch' | 'ungeprueft';

export type WalkStatus =
  | 'ok' // Gehzeit liegt vor
  | 'nicht_erreichbar' // Valhalla kennt keinen Fußweg dorthin
  | 'falsches_ufer' // Weg endet auf der anderen Seite des Gewässers
  | 'nicht_berechnet'; // Routingdienst (teilweise) ausgefallen

export interface ResultEntry {
  id: string;
  name: string;
  kind: EntryKind;
  waterType: WaterType;
  waterName: string | null;
  position: LonLat;
  access: AccessStatus;
  accessNote: string;
  /** Bekannte amtliche Sperre, sonst null */
  closure: { reason: string | null } | null;
  /** null = Wasserqualität unbekannt */
  ratings: YearRating[] | null;
  measurements: Measurement[];
  sources: SourceInfo[];
  /** Entfernung in Luftlinie */
  distanceM: number;
  walkStatus: WalkStatus;
  walk: { seconds: number; meters: number } | null;
  bankCheck: BankCheck;
  /** 1 oder 2 für die beiden am schnellsten erreichbaren Einstiege */
  rank: 1 | 2 | null;
}

/** Fußweg zu einem der beiden besten Ziele als GeoJSON-Feature */
export interface RouteFeature {
  type: 'Feature';
  properties: { entryId: string; rank: 1 | 2; seconds: number; meters: number };
  geometry: { type: 'LineString'; coordinates: LonLat[] };
}

/**
 * Wie vollständig die Gehzeiten einer Suche sind:
 * - vollstaendig: alle Gehzeiten berechnet, Reihenfolge ist endgültig
 * - teilweise:    nur ein Teil berechnet, daher keine Rangfolge
 * - ausgefallen:  Valhalla nicht erreichbar, Sortierung nach Luftlinie
 */
export type RoutingStatus = 'vollstaendig' | 'teilweise' | 'ausgefallen';

export interface SearchResponse {
  start: LonLat;
  radiusM: number;
  routing: RoutingStatus;
  entries: ResultEntry[];
  routes: { type: 'FeatureCollection'; features: RouteFeature[] };
  /** Liegt der Startpunkt in einem Gebiet mit importierten OSM-Daten? */
  osmCovered: boolean;
}

/** Vorschlag der Ortssuche */
export interface Place {
  name: string;
  detail: string;
  position: LonLat;
}

export interface ApiError {
  error: string;
}
