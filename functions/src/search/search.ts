/**
 * Ablauf einer Suche:
 * 1. Kandidaten im Umkreis laden, filtern und zusammenführen
 * 2. Gehzeiten zu allen Kandidaten berechnen
 * 3. Rangfolge bilden, sofern alle Gehzeiten vorliegen
 * 4. genaue Routen zu den zwei schnellsten Einstiegen abrufen
 */
import { distanceBetween } from 'geofire-common';
import { z } from 'zod';
import { AGES_PAGE, AUSTRIA, OSM_PAGE, PILOT_REGIONS, SEARCH_RADIUS_M } from '../config.js';
import type { AgesRecord, DatasetMeta, OsmRecord } from '../domain/types.js';
import type {
  LonLat,
  ResultEntry,
  RouteFeature,
  SearchRequest,
  SearchResponse,
  SourceInfo,
} from '../shared/api.js';
import { checkBank } from './bank.js';
import type { RoutingService } from './valhalla.js';

/** Prüfung der Eingaben aus der App */
export const searchRequestSchema: z.ZodType<SearchRequest> = z.object({
  lat: z.number().min(AUSTRIA.south).max(AUSTRIA.north),
  lon: z.number().min(AUSTRIA.west).max(AUSTRIA.east),
  officialOnly: z.boolean(),
  waterTypes: z.array(z.enum(['see', 'fluss', 'meer'])).max(3),
});

/** Datenzugriff. Als Schnittstelle, damit Tests ohne Datenbank auskommen. */
export interface EntryRepository {
  meta(): Promise<{ ages: DatasetMeta | null; osm: DatasetMeta | null }>;
  agesNear(center: LonLat, radiusM: number, meta: DatasetMeta): Promise<AgesRecord[]>;
  agesByIds(ids: string[], meta: DatasetMeta): Promise<AgesRecord[]>;
  osmNear(center: LonLat, radiusM: number, meta: DatasetMeta): Promise<OsmRecord[]>;
}

/** Ergebniseintrag samt Uferverlauf, der nur intern gebraucht wird */
interface Candidate {
  entry: ResultEntry;
  shore: string[];
}

export async function search(
  request: SearchRequest,
  repository: EntryRepository,
  routing: RoutingService,
): Promise<SearchResponse> {
  const start: LonLat = [request.lon, request.lat];
  const candidates = await loadCandidates(request, start, repository);

  const response: SearchResponse = {
    start,
    radiusM: SEARCH_RADIUS_M,
    routing: 'vollstaendig',
    entries: candidates.map((c) => c.entry),
    routes: { type: 'FeatureCollection', features: [] },
    osmCovered: PILOT_REGIONS.some(
      ({ bbox: [south, west, north, east] }) =>
        request.lat >= south && request.lat <= north && request.lon >= west && request.lon <= east,
    ),
  };
  if (candidates.length === 0) return response;

  response.routing = await addWalks(start, candidates, routing);

  if (response.routing === 'vollstaendig') {
    response.routes.features = await rankBestTwo(start, candidates, routing);
    response.entries.sort(byWalkingTime);
  } else {
    // Ohne vollständige Gehzeiten gibt es keine endgültige Reihenfolge,
    // angezeigt wird neutral nach Luftlinie.
    response.entries.sort((a, b) => a.distanceM - b.distanceM);
  }
  return response;
}

/** Schritt 1: Einträge laden, AGES und OSM verbinden, Filter anwenden */
async function loadCandidates(
  request: SearchRequest,
  start: LonLat,
  repository: EntryRepository,
): Promise<Candidate[]> {
  const meta = await repository.meta();
  const [agesNear, osmNear] = await Promise.all([
    meta.ages ? repository.agesNear(start, SEARCH_RADIUS_M, meta.ages) : [],
    meta.osm ? repository.osmNear(start, SEARCH_RADIUS_M, meta.osm) : [],
  ]);

  // Über die ID zusammenführen. Ein Einstieg kann knapp innerhalb des
  // Umkreises liegen, während seine AGES-Koordinate knapp außerhalb liegt.
  const ages = new Map(agesNear.map((record) => [record.agesId, record]));
  const missing = osmNear.flatMap((r) => (r.agesId && !ages.has(r.agesId) ? [r.agesId] : []));
  if (meta.ages && missing.length > 0) {
    for (const record of await repository.agesByIds(missing, meta.ages)) {
      ages.set(record.agesId, record);
    }
  }

  // Map: Doppelte Treffer werden über ihre ID entfernt
  const byId = new Map<string, Candidate>();
  const usedAges = new Set<string>();
  const add = (osm: OsmRecord | null, official: AgesRecord | null): void => {
    const candidate = toCandidate(osm, official, start, meta);
    byId.set(candidate.entry.id, candidate);
  };
  for (const record of osmNear) {
    const official = record.agesId ? (ages.get(record.agesId) ?? null) : null;
    // Eine Messstelle ergänzt nur eine AGES-Badestelle und ist kein eigener Einstieg
    if (record.kind === 'messstelle' && !official) continue;
    if (official) usedAges.add(official.agesId);
    add(record, official);
  }
  for (const record of agesNear) if (!usedAges.has(record.agesId)) add(null, record);

  return [...byId.values()].filter(
    ({ entry }) =>
      entry.distanceM <= SEARCH_RADIUS_M &&
      request.waterTypes.includes(entry.waterType) &&
      (!request.officialOnly || entry.kind === 'offiziell'),
  );
}

function toCandidate(
  osm: OsmRecord | null,
  official: AgesRecord | null,
  start: LonLat,
  meta: { ages: DatasetMeta | null; osm: DatasetMeta | null },
): Candidate {
  const base = (osm ?? official)!;
  const sources: SourceInfo[] = [];
  if (official && meta.ages) sources.push(sourceInfo('AGES', AGES_PAGE, meta.ages));
  if (osm && meta.osm) sources.push(sourceInfo('OpenStreetMap', OSM_PAGE, meta.osm));

  return {
    shore: osm?.shore ?? [],
    entry: {
      id: official ? `ages-${official.agesId}` : osm!.id,
      name: official?.name ?? base.name,
      kind: official ? 'offiziell' : osm!.kind === 'badeort' ? 'badeort' : 'zugang',
      waterType: base.waterType,
      waterName: osm?.waterName ?? official?.name.split(',')[0] ?? null,
      position: [base.lon, base.lat],
      access: osm?.access ?? 'unbekannt',
      accessNote: osm?.accessNote ?? 'Amtliche Badestelle. Angaben zum Zugang liegen nicht vor.',
      closure: official?.closure ?? null,
      ratings: official && official.ratings.length > 0 ? official.ratings : null,
      measurements: official?.measurements ?? [],
      sources,
      distanceM: Math.round(distanceBetween([start[1], start[0]], [base.lat, base.lon]) * 1000),
      walkStatus: 'nicht_berechnet',
      walk: null,
      bankCheck: 'ungeprueft',
      rank: null,
    },
  };
}

function sourceInfo(name: SourceInfo['name'], url: string, meta: DatasetMeta): SourceInfo {
  return { name, url, sourceTime: meta.sourceTime, importedAt: meta.importedAt };
}

/** Schritt 2: Gehzeiten zu allen Kandidaten eintragen */
async function addWalks(
  start: LonLat,
  candidates: Candidate[],
  routing: RoutingService,
): Promise<SearchResponse['routing']> {
  const matrix = await routing.matrix(
    start,
    candidates.map((c) => c.entry.position),
  );
  candidates.forEach(({ entry, shore }, index) => {
    const cell = matrix.cells[index];
    if (!cell) return; // bleibt "nicht_berechnet"
    if (!cell.reachable) {
      entry.walkStatus = 'nicht_erreichbar';
      return;
    }
    entry.bankCheck = checkBank(cell.end, entry.position, shore);
    if (entry.bankCheck === 'falsch') {
      entry.walkStatus = 'falsches_ufer';
      return;
    }
    entry.walkStatus = 'ok';
    entry.walk = { seconds: cell.seconds, meters: cell.meters };
  });
  if (matrix.failedRequests === 0) return 'vollstaendig';
  return matrix.failedRequests === matrix.totalRequests ? 'ausgefallen' : 'teilweise';
}

/**
 * Schritte 3 und 4: Die zwei schnellsten Einstiege ohne bekannte Sperre
 * erhalten Rang und Route. Endet die genaue Route doch am falschen Ufer,
 * rückt der nächste Einstieg nach.
 */
async function rankBestTwo(
  start: LonLat,
  candidates: Candidate[],
  routing: RoutingService,
): Promise<RouteFeature[]> {
  const queue = candidates
    .filter(({ entry }) => entry.walk && !entry.closure && entry.access !== 'gesperrt')
    .sort((a, b) => byWalkingTime(a.entry, b.entry));

  const features: RouteFeature[] = [];
  let rank: 1 | 2 = 1;
  while (queue.length > 0) {
    const { entry, shore } = queue.shift()!;
    const route = await routing.route(start, entry.position).catch(() => null);
    if (route) {
      const check = checkBank(route.coordinates.at(-1) ?? null, entry.position, shore);
      if (check === 'falsch') {
        entry.bankCheck = 'falsch';
        entry.walkStatus = 'falsches_ufer';
        entry.walk = null;
        continue;
      }
      features.push({
        type: 'Feature',
        properties: { entryId: entry.id, rank, seconds: route.seconds, meters: route.meters },
        geometry: { type: 'LineString', coordinates: route.coordinates },
      });
    }
    // Ohne Route bleibt der Rang gültig, weil alle Gehzeiten vorliegen
    entry.rank = rank;
    if (rank === 2) break;
    rank = 2;
  }
  return features;
}

/** Nach Gehzeit, bei Gleichstand nach Weglänge. Ohne Gehzeit ans Ende. */
function byWalkingTime(a: ResultEntry, b: ResultEntry): number {
  if (a.walk && b.walk) return a.walk.seconds - b.walk.seconds || a.walk.meters - b.walk.meters;
  if (a.walk || b.walk) return a.walk ? -1 : 1;
  return a.distanceM - b.distanceM;
}
