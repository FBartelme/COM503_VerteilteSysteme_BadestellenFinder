/**
 * Leitet aus OSM-Daten Einstiegsstellen ab. Die einzelnen Schritte stehen in
 * eigenen Dateien:
 *
 * 1. water.ts      Gewässer und ihre Uferlinien bestimmen
 * 2. obstacles.ts  Hindernisse sammeln (Gebäude, Zäune, Bahngleise)
 * 3. bathing.ts    kartierte Badeorte und Strände übernehmen
 * 4. accesses.ts   Wege suchen, die ans Ufer führen
 * 5. match.ts      Badeorte mit AGES-Badestellen verbinden
 * 6. stations.ts   übrige AGES-Badestellen um Gewässer und Uferpunkt ergänzen
 */
import { geohashForLocation } from 'geofire-common';
import type { AgesRecord, OsmRecord } from '../domain/types.js';
import { Projection } from '../geo/geometry.js';
import type { LonLat } from '../shared/api.js';
import { findAccesses } from './accesses.js';
import { findBathingPlaces } from './bathing.js';
import type { Candidate } from './candidate.js';
import { toFeature, type OsmFeature } from './geojson.js';
import { matchStations } from './match.js';
import { ObstacleMap } from './obstacles.js';
import type { OsmElement } from './overpass.js';
import { supplementStation } from './stations.js';
import { WaterMap } from './water.js';

export interface DeriveResult {
  records: OsmRecord[];
  /** Gewässerflächen und Flusslinien als GeoJSON für Cloud Storage */
  waters: { type: 'FeatureCollection'; features: OsmFeature[] };
}

/** Führt alle Schritte für eine Region aus */
export function deriveEntries(elements: OsmElement[], stations: AgesRecord[]): DeriveResult {
  const features = toFeatures(elements);
  if (features.length === 0) {
    return { records: [], waters: { type: 'FeatureCollection', features: [] } };
  }

  const projection = new Projection(centerOf(features));
  const waters = new WaterMap(features, projection);
  const obstacles = new ObstacleMap(features, projection);

  const bathingPlaces = findBathingPlaces(features, projection, waters);
  const area = { projection, waters, obstacles };
  const accesses = findAccesses(features, elements, area, bathingPlaces);

  const placeRecords = bathingPlaces.map((place) => toRecord(place, projection, waters));
  const accessRecords = accesses.map((access) => toRecord(access, projection, waters));
  matchStations(placeRecords, stations);
  const stationRecords = supplementStations(placeRecords, stations, projection, waters);

  return {
    records: [...placeRecords, ...accessRecords, ...stationRecords],
    waters: { type: 'FeatureCollection', features: waters.features },
  };
}

/** Wandelt alle OSM-Objekte in GeoJSON um und lässt unbrauchbare weg */
function toFeatures(elements: OsmElement[]): OsmFeature[] {
  const features: OsmFeature[] = [];
  for (const element of elements) {
    const feature = toFeature(element);
    if (feature) features.push(feature);
  }
  return features;
}

/** Wandelt einen gefundenen Einstieg in einen Datensatz für die Datenbank um */
function toRecord(candidate: Candidate, projection: Projection, waters: WaterMap): OsmRecord {
  const [lon, lat] = projection.toLonLat(candidate.position);
  return {
    id: candidate.id,
    kind: candidate.kind,
    name: candidate.name,
    waterType: candidate.water.type,
    waterName: candidate.water.name,
    lat,
    lon,
    geohash: geohashForLocation([lat, lon]),
    access: candidate.access,
    accessNote: candidate.accessNote,
    agesId: null,
    shore: waters.shoreAround(candidate.position, projection),
  };
}

/** Ergänzt alle AGES-Badestellen, die noch keinem Badeort zugeordnet sind */
function supplementStations(
  placeRecords: OsmRecord[],
  stations: AgesRecord[],
  projection: Projection,
  waters: WaterMap,
): OsmRecord[] {
  const records: OsmRecord[] = [];
  for (const station of stations) {
    const isMatched = placeRecords.some((place) => place.agesId === station.agesId);
    if (isMatched) continue;
    const supplement = supplementStation(station, projection, waters);
    if (!supplement) continue;

    const record = toRecord(supplement.candidate, projection, waters);
    record.agesId = supplement.agesId;
    // Ohne Uferverlauf gilt die Uferseite bei der Suche als ungeprüft
    if (!supplement.bankKnown) record.shore = [];
    records.push(record);
  }
  return records;
}

/**
 * Mitte der Region als Bezugspunkt für die ebene Karte. Der Median ist
 * unempfindlich gegen weit entfernte Teile langer Flüsse.
 */
function centerOf(features: OsmFeature[]): LonLat {
  const lons: number[] = [];
  const lats: number[] = [];
  for (const feature of features) {
    const [lon, lat] = firstPosition(feature);
    lons.push(lon);
    lats.push(lat);
  }
  return [median(lons), median(lats)];
}

/** Erster Punkt eines Objekts */
function firstPosition({ geometry }: OsmFeature): LonLat {
  if (geometry.type === 'Point') return geometry.coordinates;
  if (geometry.type === 'LineString') return geometry.coordinates[0];
  return geometry.coordinates[0][0];
}

/** Mittlerer Wert der sortierten Liste */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
