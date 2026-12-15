/** Anbindung des Routingdienstes Valhalla */
import { z } from 'zod';
import { MATRIX_CHUNK_SIZE, SERVICE_TIMEOUT_MS, USER_AGENT } from '../config.js';
import { decodePolyline6 } from '../geo/polyline.js';
import type { LonLat } from '../shared/api.js';

/** Ergebnis je Ziel: Gehzeit oder "nicht erreichbar" */
export type MatrixCell =
  | { reachable: true; seconds: number; meters: number; end: LonLat | null }
  | { reachable: false };

export interface MatrixResult {
  /** undefined = für dieses Ziel konnte nichts berechnet werden */
  cells: (MatrixCell | undefined)[];
  failedRequests: number;
  totalRequests: number;
}

export interface WalkRoute {
  seconds: number;
  meters: number;
  coordinates: LonLat[];
}

export interface RoutingService {
  matrix(start: LonLat, targets: LonLat[]): Promise<MatrixResult>;
  route(start: LonLat, target: LonLat): Promise<WalkRoute>;
}

const matrixSchema = z.object({
  sources_to_targets: z.array(
    z.array(
      z.object({
        to_index: z.number(),
        time: z.number().nullish(), // Sekunden, null = kein Weg
        distance: z.number().nullish(), // Kilometer
      }),
    ),
  ),
  /** Tatsächliche Endpunkte auf dem Wegenetz */
  targets: z.array(z.object({ lat: z.number(), lon: z.number() }).nullable()).optional(),
});

const routeSchema = z.object({
  trip: z.object({
    summary: z.object({ time: z.number(), length: z.number() }),
    legs: z.array(z.object({ shape: z.string() })).min(1),
  }),
});

/** Valhalla-Fehler: keine Verbindung, kein Weg in der Nähe, kein Pfad gefunden */
const NO_PATH_CODES = [170, 171, 442];
class NoPathError extends Error {}

/** Fährstrecken sind kein Fußweg und werden daher so weit wie möglich gemieden */
const COSTING = { costing: 'pedestrian', costing_options: { pedestrian: { use_ferry: 0 } } };

const toLocation = ([lon, lat]: LonLat) => ({ lat, lon });

export class ValhallaClient implements RoutingService {
  constructor(private readonly baseUrl: string) {}

  /** Gehzeit und Weglänge vom Startpunkt zu allen Zielen */
  async matrix(start: LonLat, targets: LonLat[]): Promise<MatrixResult> {
    const cells: (MatrixCell | undefined)[] = new Array(targets.length).fill(undefined);
    const chunks: LonLat[][] = [];
    for (let i = 0; i < targets.length; i += MATRIX_CHUNK_SIZE) {
      chunks.push(targets.slice(i, i + MATRIX_CHUNK_SIZE));
    }

    // allSettled: Fällt eine Anfrage aus, bleiben die übrigen Ergebnisse nutzbar
    const results = await Promise.allSettled(chunks.map((chunk) => this.matrixChunk(start, chunk)));
    let failedRequests = 0;
    results.forEach((result, index) => {
      if (result.status === 'rejected') failedRequests++;
      else result.value.forEach((cell, k) => (cells[index * MATRIX_CHUNK_SIZE + k] = cell));
    });
    return { cells, failedRequests, totalRequests: chunks.length };
  }

  private async matrixChunk(start: LonLat, targets: LonLat[]): Promise<MatrixCell[]> {
    try {
      const data = matrixSchema.parse(
        await this.post('/sources_to_targets', {
          sources: [toLocation(start)],
          targets: targets.map(toLocation),
          ...COSTING,
        }),
      );
      const row = data.sources_to_targets[0] ?? [];
      if (row.length !== targets.length) throw new Error('Valhalla-Matrix ist unvollständig');
      const cells: MatrixCell[] = new Array(targets.length).fill({ reachable: false });
      for (const { to_index, time, distance } of row) {
        if (time == null || distance == null) continue;
        const end = data.targets?.[to_index];
        cells[to_index] = {
          reachable: true,
          seconds: time,
          meters: Math.round(distance * 1000),
          end: end ? [end.lon, end.lat] : null,
        };
      }
      return cells;
    } catch (error) {
      if (!(error instanceof NoPathError)) throw error;
      // Ein einzelnes unerreichbares Ziel lässt die ganze Anfrage scheitern.
      // Durch Halbieren wird es gefunden, ohne die anderen zu verlieren.
      if (targets.length === 1) return [{ reachable: false }];
      const middle = targets.length >> 1;
      const halves = await Promise.all([
        this.matrixChunk(start, targets.slice(0, middle)),
        this.matrixChunk(start, targets.slice(middle)),
      ]);
      return halves.flat();
    }
  }

  /** Genauer Wegverlauf zu einem Ziel */
  async route(start: LonLat, target: LonLat): Promise<WalkRoute> {
    const { trip } = routeSchema.parse(
      await this.post('/route', {
        locations: [toLocation(start), toLocation(target)],
        ...COSTING,
        units: 'kilometers',
        directions_type: 'none', // Abbiegehinweise werden nicht gebraucht
      }),
    );
    return {
      seconds: trip.summary.time,
      meters: Math.round(trip.summary.length * 1000),
      // Polyline6 wird hier in GeoJSON-Koordinaten umgewandelt
      coordinates: trip.legs.flatMap((leg) => decodePolyline6(leg.shape)),
    };
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const response = await fetch(new URL(path, this.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
    });
    if (response.ok) return response.json();
    const detail = (await response.json().catch(() => null)) as { error_code?: number } | null;
    if (NO_PATH_CODES.includes(detail?.error_code ?? -1)) throw new NoPathError(`${path}: kein Weg`);
    throw new Error(`Valhalla ${path}: HTTP ${response.status}`);
  }
}
