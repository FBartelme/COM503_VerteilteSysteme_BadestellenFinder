/**
 * Ablauf einer Suche:
 * 1. Kandidaten im Umkreis laden und filtern (candidates.ts)
 * 2. Gehzeiten zu allen Kandidaten berechnen (valhalla.ts)
 * 3. Rangfolge bilden, sofern alle Gehzeiten vorliegen
 * 4. genaue Routen zu den zwei schnellsten Einstiegen abrufen
 */
import { z } from 'zod';
import { AUSTRIA, PILOT_REGIONS, SEARCH_RADIUS_M } from '../config.js';
import type {
  LonLat,
  ResultEntry,
  RouteFeature,
  SearchRequest,
  SearchResponse,
} from '../shared/api.js';
import { checkBank } from './bank.js';
import { loadCandidates, type Candidate, type EntryRepository } from './candidates.js';
import type { MatrixCell, RoutingService, WalkRoute } from './valhalla.js';

/** Prüfung der Eingaben aus der App */
export const searchRequestSchema: z.ZodType<SearchRequest> = z.object({
  lat: z.number().min(AUSTRIA.south).max(AUSTRIA.north),
  lon: z.number().min(AUSTRIA.west).max(AUSTRIA.east),
  officialOnly: z.boolean(),
  waterTypes: z.array(z.enum(['see', 'fluss', 'meer'])).max(3),
});

/** Führt eine vollständige Suche durch */
export async function search(
  request: SearchRequest,
  repository: EntryRepository,
  routing: RoutingService,
): Promise<SearchResponse> {
  const start: LonLat = [request.lon, request.lat];
  const candidates = await loadCandidates(request, start, repository);

  let routingStatus: SearchResponse['routing'] = 'vollstaendig';
  let routes: RouteFeature[] = [];
  if (candidates.length > 0) {
    routingStatus = await addWalkingTimes(start, candidates, routing);
  }

  const entries = candidates.map((candidate) => candidate.entry);
  if (routingStatus === 'vollstaendig') {
    routes = await rankBestTwo(start, candidates, routing);
    entries.sort(compareByWalkingTime);
  } else {
    // Ohne vollständige Gehzeiten gibt es keine verlässliche Rangfolge.
    // Sortiert wird deshalb neutral nach Luftlinie.
    entries.sort((a, b) => a.distanceM - b.distanceM);
  }

  return {
    start,
    radiusM: SEARCH_RADIUS_M,
    routing: routingStatus,
    entries,
    routes: { type: 'FeatureCollection', features: routes },
    osmCovered: isInPilotRegion(request.lat, request.lon),
  };
}

/** Liegt der Startpunkt in einem Gebiet mit importierten OSM-Daten? */
function isInPilotRegion(lat: number, lon: number): boolean {
  for (const region of PILOT_REGIONS) {
    const [south, west, north, east] = region.bbox;
    if (lat >= south && lat <= north && lon >= west && lon <= east) return true;
  }
  return false;
}

/**
 * Trägt bei allen Kandidaten die Gehzeit ein. Das Ergebnis sagt, ob alle,
 * einige oder keine Gehzeiten berechnet werden konnten.
 */
async function addWalkingTimes(
  start: LonLat,
  candidates: Candidate[],
  routing: RoutingService,
): Promise<SearchResponse['routing']> {
  const targets = candidates.map((candidate) => candidate.entry.position);
  const matrix = await routing.matrix(start, targets);

  for (let i = 0; i < candidates.length; i++) {
    const cell = matrix.cells[i];
    // Ohne Ergebnis bleibt der Status "nicht_berechnet"
    if (cell) addWalkingTime(candidates[i], cell);
  }

  if (matrix.failedRequests === 0) return 'vollstaendig';
  if (matrix.failedRequests === matrix.totalRequests) return 'ausgefallen';
  return 'teilweise';
}

/** Überträgt das Ergebnis von Valhalla auf einen einzelnen Einstieg */
function addWalkingTime({ entry, shore }: Candidate, cell: MatrixCell): void {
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
}

/**
 * Vergibt die Ränge 1 und 2 an die schnellsten Einstiege ohne bekannte Sperre
 * und holt deren genaue Routen. Endet eine Route doch am falschen Ufer, rückt
 * der nächste Einstieg nach.
 */
async function rankBestTwo(
  start: LonLat,
  candidates: Candidate[],
  routing: RoutingService,
): Promise<RouteFeature[]> {
  const recommended = candidates
    .filter((candidate) => canBeRecommended(candidate.entry))
    .sort((a, b) => compareByWalkingTime(a.entry, b.entry));

  const features: RouteFeature[] = [];
  let nextRank: 1 | 2 = 1;
  for (const { entry, shore } of recommended) {
    const route = await loadRoute(start, entry.position, routing);
    if (route && endsAtWrongBank(route, entry, shore)) {
      entry.bankCheck = 'falsch';
      entry.walkStatus = 'falsches_ufer';
      entry.walk = null;
      continue;
    }
    // Auch ohne Route bleibt der Rang gültig, weil alle Gehzeiten vorliegen
    entry.rank = nextRank;
    if (route) features.push(toRouteFeature(route, entry.id, nextRank));
    if (nextRank === 2) break;
    nextRank = 2;
  }
  return features;
}

/** Empfohlen werden nur erreichbare Einstiege ohne bekannte Sperre */
function canBeRecommended(entry: ResultEntry): boolean {
  return entry.walk !== null && entry.closure === null && entry.access !== 'gesperrt';
}

/** Holt die genaue Route. Scheitert die Abfrage, ist das Ergebnis null. */
async function loadRoute(
  start: LonLat,
  target: LonLat,
  routing: RoutingService,
): Promise<WalkRoute | null> {
  try {
    return await routing.route(start, target);
  } catch {
    return null;
  }
}

/** Endet die Route auf der anderen Seite des Gewässers? */
function endsAtWrongBank(route: WalkRoute, entry: ResultEntry, shore: string[]): boolean {
  const end = route.coordinates.at(-1) ?? null;
  return checkBank(end, entry.position, shore) === 'falsch';
}

/** Wandelt eine Route in GeoJSON um, damit die Karte sie zeichnen kann */
function toRouteFeature(route: WalkRoute, entryId: string, rank: 1 | 2): RouteFeature {
  return {
    type: 'Feature',
    properties: { entryId, rank, seconds: route.seconds, meters: route.meters },
    geometry: { type: 'LineString', coordinates: route.coordinates },
  };
}

/**
 * Sortierung nach Gehzeit, bei Gleichstand nach Weglänge. Einträge ohne
 * Gehzeit stehen am Ende, untereinander nach Luftlinie sortiert.
 */
function compareByWalkingTime(a: ResultEntry, b: ResultEntry): number {
  if (a.walk !== null && b.walk !== null) {
    if (a.walk.seconds !== b.walk.seconds) return a.walk.seconds - b.walk.seconds;
    return a.walk.meters - b.walk.meters;
  }
  if (a.walk !== null) return -1;
  if (b.walk !== null) return 1;
  return a.distanceM - b.distanceM;
}
