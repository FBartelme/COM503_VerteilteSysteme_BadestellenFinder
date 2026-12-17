/**
 * Erster Schritt der Suche: Einträge im Umkreis laden, AGES und OSM
 * zusammenführen und die Filter der App anwenden.
 */
import { distanceBetween } from 'geofire-common';
import { AGES_PAGE, OSM_PAGE, SEARCH_RADIUS_M } from '../config.js';
import type { AgesRecord, DatasetMeta, OsmRecord } from '../domain/types.js';
import type { LonLat, ResultEntry, SearchRequest, SourceInfo } from '../shared/api.js';

/** Datenstände beider Quellen. null bedeutet: noch nichts importiert. */
export interface Datasets {
  ages: DatasetMeta | null;
  osm: DatasetMeta | null;
}

/** Datenzugriff. Als Schnittstelle, damit Tests ohne Datenbank auskommen. */
export interface EntryRepository {
  /** Liefert die gültigen Datenstände */
  meta(): Promise<Datasets>;
  /** Liefert die AGES-Badestellen im Umkreis */
  agesNear(center: LonLat, radiusM: number, meta: DatasetMeta): Promise<AgesRecord[]>;
  /** Liefert einzelne AGES-Badestellen über ihre ID */
  agesByIds(ids: string[], meta: DatasetMeta): Promise<AgesRecord[]>;
  /** Liefert die OSM-Einstiege im Umkreis */
  osmNear(center: LonLat, radiusM: number, meta: DatasetMeta): Promise<OsmRecord[]>;
}

/** Ergebniseintrag samt Uferverlauf, der nur im Backend gebraucht wird */
export interface Candidate {
  entry: ResultEntry;
  shore: string[];
}

/** Lädt alle Einträge im Umkreis, die zu den Filtern passen */
export async function loadCandidates(
  request: SearchRequest,
  start: LonLat,
  repository: EntryRepository,
): Promise<Candidate[]> {
  const datasets = await repository.meta();
  const agesNear = datasets.ages
    ? await repository.agesNear(start, SEARCH_RADIUS_M, datasets.ages)
    : [];
  const osmNear = datasets.osm
    ? await repository.osmNear(start, SEARCH_RADIUS_M, datasets.osm)
    : [];
  const agesById = await collectAges(agesNear, osmNear, datasets.ages, repository);

  // Die Map enthält jede ID nur einmal, doppelte Treffer fallen dadurch weg
  const candidates = new Map<string, Candidate>();
  const usedAgesIds = new Set<string>();

  // Zuerst die OSM-Einstiege, wenn möglich zusammen mit ihren AGES-Daten
  for (const osmRecord of osmNear) {
    const agesRecord = findAges(osmRecord, agesById);
    if (agesRecord) {
      usedAgesIds.add(agesRecord.agesId);
      const candidate = createOfficialCandidate(agesRecord, osmRecord, start, datasets);
      candidates.set(candidate.entry.id, candidate);
    } else if (osmRecord.kind !== 'messstelle') {
      // Eine Messstelle ergänzt nur eine AGES-Badestelle und ist kein eigener Einstieg
      const candidate = createOsmCandidate(osmRecord, start, datasets);
      candidates.set(candidate.entry.id, candidate);
    }
  }

  // Danach alle AGES-Badestellen, zu denen es keine OSM-Angaben gibt
  for (const agesRecord of agesNear) {
    if (usedAgesIds.has(agesRecord.agesId)) continue;
    const candidate = createOfficialCandidate(agesRecord, null, start, datasets);
    candidates.set(candidate.entry.id, candidate);
  }

  return [...candidates.values()].filter(({ entry }) => matchesFilters(entry, request));
}

/**
 * Macht alle benötigten AGES-Badestellen über ihre ID auffindbar. Ein Einstieg
 * kann knapp innerhalb des Umkreises liegen, seine AGES-Koordinate aber knapp
 * außerhalb. Solche Badestellen werden einzeln nachgeladen.
 */
async function collectAges(
  agesNear: AgesRecord[],
  osmNear: OsmRecord[],
  agesMeta: DatasetMeta | null,
  repository: EntryRepository,
): Promise<Map<string, AgesRecord>> {
  const agesById = new Map<string, AgesRecord>();
  for (const record of agesNear) agesById.set(record.agesId, record);

  const missingIds: string[] = [];
  for (const { agesId } of osmNear) {
    if (agesId !== null && !agesById.has(agesId)) missingIds.push(agesId);
  }
  if (agesMeta !== null && missingIds.length > 0) {
    const missing = await repository.agesByIds(missingIds, agesMeta);
    for (const record of missing) agesById.set(record.agesId, record);
  }
  return agesById;
}

/** Sucht die AGES-Daten, die zu einem OSM-Einstieg gehören */
function findAges(osmRecord: OsmRecord, agesById: Map<string, AgesRecord>): AgesRecord | null {
  if (osmRecord.agesId === null) return null;
  return agesById.get(osmRecord.agesId) ?? null;
}

/** Passt der Eintrag zu Umkreis, Gewässertyp und Art der Badestelle? */
function matchesFilters(entry: ResultEntry, request: SearchRequest): boolean {
  if (entry.distanceM > SEARCH_RADIUS_M) return false;
  if (!request.waterTypes.includes(entry.waterType)) return false;
  if (request.officialOnly && entry.kind !== 'offiziell') return false;
  return true;
}

/**
 * Amtliche Badestelle. Sind OSM-Angaben vorhanden, liefern sie den genauen
 * Uferpunkt, den Gewässertyp und den Zugangsstatus.
 */
function createOfficialCandidate(
  ages: AgesRecord,
  osm: OsmRecord | null,
  start: LonLat,
  datasets: Datasets,
): Candidate {
  const position: LonLat = osm ? [osm.lon, osm.lat] : [ages.lon, ages.lat];
  const waterFromName = ages.name.split(',')[0]; // "Attersee, Litzlberg" → "Attersee"
  return {
    shore: osm ? osm.shore : [],
    entry: {
      id: `ages-${ages.agesId}`,
      name: ages.name,
      kind: 'offiziell',
      waterType: osm ? osm.waterType : ages.waterType,
      waterName: osm?.waterName ?? waterFromName,
      position,
      access: osm ? osm.access : 'unbekannt',
      accessNote: osm
        ? osm.accessNote
        : 'Amtliche Badestelle. Angaben zum Zugang liegen nicht vor.',
      closure: ages.closure,
      ratings: ages.ratings.length > 0 ? ages.ratings : null,
      measurements: ages.measurements,
      sources: listSources(true, osm !== null, datasets),
      distanceM: straightDistance(start, position),
      ...NO_WALK,
    },
  };
}

/** Einstieg, zu dem es nur Angaben aus OpenStreetMap gibt */
function createOsmCandidate(osm: OsmRecord, start: LonLat, datasets: Datasets): Candidate {
  const position: LonLat = [osm.lon, osm.lat];
  return {
    shore: osm.shore,
    entry: {
      id: osm.id,
      name: osm.name,
      kind: osm.kind === 'badeort' ? 'badeort' : 'zugang',
      waterType: osm.waterType,
      waterName: osm.waterName,
      position,
      access: osm.access,
      accessNote: osm.accessNote,
      closure: null,
      ratings: null,
      measurements: [],
      sources: listSources(false, true, datasets),
      distanceM: straightDistance(start, position),
      ...NO_WALK,
    },
  };
}

/** Anfangswerte zum Fußweg, bevor Valhalla gefragt wurde */
const NO_WALK = {
  walkStatus: 'nicht_berechnet',
  walk: null,
  bankCheck: 'ungeprueft',
  rank: null,
} as const;

/** Nennt die Quellen eines Eintrags mit ihrem Datenstand */
function listSources(usesAges: boolean, usesOsm: boolean, datasets: Datasets): SourceInfo[] {
  const sources: SourceInfo[] = [];
  if (usesAges && datasets.ages) {
    const { sourceTime, importedAt } = datasets.ages;
    sources.push({ name: 'AGES', url: AGES_PAGE, sourceTime, importedAt });
  }
  if (usesOsm && datasets.osm) {
    const { sourceTime, importedAt } = datasets.osm;
    sources.push({ name: 'OpenStreetMap', url: OSM_PAGE, sourceTime, importedAt });
  }
  return sources;
}

/** Entfernung in Luftlinie in ganzen Metern */
function straightDistance(from: LonLat, to: LonLat): number {
  // geofire-common erwartet [Breitengrad, Längengrad] und liefert Kilometer
  const kilometers = distanceBetween([from[1], from[0]], [to[1], to[0]]);
  return Math.round(kilometers * 1000);
}
