/** Anbindung des Routingdienstes Valhalla */
import { z } from 'zod';
import { MATRIX_CHUNK_SIZE, SERVICE_TIMEOUT_MS, USER_AGENT } from '../config.js';
import { decodePolyline6 } from '../geo/polyline.js';
import type { LonLat } from '../shared/api.js';

/** Ergebnis für ein Ziel: Gehzeit oder "nicht erreichbar" */
export type MatrixCell =
  | { reachable: true; seconds: number; meters: number; end: LonLat | null }
  | { reachable: false };

export interface MatrixResult {
  /** Je Ziel ein Ergebnis. undefined = konnte nicht berechnet werden. */
  cells: (MatrixCell | undefined)[];
  failedRequests: number;
  totalRequests: number;
}

export interface WalkRoute {
  seconds: number;
  meters: number;
  coordinates: LonLat[];
}

/** Routingdienst. Als Schnittstelle, damit Tests ohne Valhalla auskommen. */
export interface RoutingService {
  /** Gehzeit und Weglänge vom Startpunkt zu allen Zielen */
  matrix(start: LonLat, targets: LonLat[]): Promise<MatrixResult>;
  /** Genauer Wegverlauf zu einem Ziel */
  route(start: LonLat, target: LonLat): Promise<WalkRoute>;
}

/** Aufbau der Antwort auf eine Matrix-Anfrage */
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

/** Aufbau der Antwort auf eine Routen-Anfrage */
const routeSchema = z.object({
  trip: z.object({
    summary: z.object({ time: z.number(), length: z.number() }),
    legs: z.array(z.object({ shape: z.string() })).min(1),
  }),
});

/** Valhalla-Fehler: keine Verbindung, kein Weg in der Nähe, kein Pfad gefunden */
const NO_PATH_CODES = [170, 171, 442];

/** Eigener Fehlertyp: Valhalla arbeitet, aber es gibt keinen Weg zum Ziel */
class NoPathError extends Error {}

/** Gesucht werden Fußwege. Fähren werden so weit wie möglich gemieden. */
const WALKING = {
  costing: 'pedestrian',
  costing_options: { pedestrian: { use_ferry: 0 } },
};

export class ValhallaClient implements RoutingService {
  private readonly baseUrl: string;

  /** Merkt sich die Adresse des Dienstes, z. B. "http://127.0.0.1:8002" */
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  /**
   * Gehzeiten zu allen Zielen. Viele Ziele werden auf mehrere Anfragen
   * verteilt. Fällt eine davon aus, bleiben die übrigen Ergebnisse nutzbar.
   */
  async matrix(start: LonLat, targets: LonLat[]): Promise<MatrixResult> {
    const groups = splitIntoGroups(targets, MATRIX_CHUNK_SIZE);
    const requests = groups.map((group) => this.matrixOfGroup(start, group));
    const results = await Promise.allSettled(requests); // wartet auf alle, auch bei Fehlern

    const cells: (MatrixCell | undefined)[] = [];
    let failedRequests = 0;
    for (let i = 0; i < groups.length; i++) {
      const result = results[i];
      if (result.status === 'fulfilled') {
        cells.push(...result.value);
      } else {
        failedRequests++;
        for (let k = 0; k < groups[i].length; k++) cells.push(undefined);
      }
    }
    return { cells, failedRequests, totalRequests: groups.length };
  }

  /**
   * Gehzeiten für eine Gruppe. Ein einzelnes unerreichbares Ziel lässt bei
   * Valhalla die ganze Anfrage scheitern. Die Gruppe wird dann so lange
   * halbiert, bis dieses Ziel allein übrig bleibt.
   */
  private async matrixOfGroup(start: LonLat, targets: LonLat[]): Promise<MatrixCell[]> {
    try {
      return await this.requestMatrix(start, targets);
    } catch (error) {
      if (!(error instanceof NoPathError)) throw error;
    }
    if (targets.length === 1) return [{ reachable: false }];

    const middle = Math.floor(targets.length / 2);
    const [firstHalf, secondHalf] = await Promise.all([
      this.matrixOfGroup(start, targets.slice(0, middle)),
      this.matrixOfGroup(start, targets.slice(middle)),
    ]);
    return [...firstHalf, ...secondHalf];
  }

  /** Schickt eine einzelne Matrix-Anfrage und wertet die Antwort aus */
  private async requestMatrix(start: LonLat, targets: LonLat[]): Promise<MatrixCell[]> {
    const response = await this.post('/sources_to_targets', {
      sources: [toLocation(start)],
      targets: targets.map(toLocation),
      ...WALKING,
    });
    const data = matrixSchema.parse(response);
    const row = data.sources_to_targets[0] ?? []; // nur ein Startpunkt, also nur eine Zeile
    if (row.length !== targets.length) throw new Error('Valhalla-Matrix ist unvollständig');

    const cells: MatrixCell[] = targets.map(() => ({ reachable: false }));
    for (const { to_index, time, distance } of row) {
      const hasPath = typeof time === 'number' && typeof distance === 'number';
      if (!hasPath) continue;
      const end = data.targets?.[to_index];
      cells[to_index] = {
        reachable: true,
        seconds: time,
        meters: Math.round(distance * 1000),
        end: end ? [end.lon, end.lat] : null,
      };
    }
    return cells;
  }

  /** Genauer Wegverlauf zu einem Ziel */
  async route(start: LonLat, target: LonLat): Promise<WalkRoute> {
    const response = await this.post('/route', {
      locations: [toLocation(start), toLocation(target)],
      ...WALKING,
      units: 'kilometers',
      directions_type: 'none', // Abbiegehinweise werden nicht gebraucht
    });
    const { trip } = routeSchema.parse(response);

    const coordinates: LonLat[] = [];
    for (const leg of trip.legs) {
      // Polyline6 wird hier in GeoJSON-Koordinaten umgewandelt
      coordinates.push(...decodePolyline6(leg.shape));
    }
    return {
      seconds: trip.summary.time,
      meters: Math.round(trip.summary.length * 1000),
      coordinates,
    };
  }

  /** Schickt eine Anfrage an Valhalla und liefert die Antwort als Objekt */
  private async post(path: string, body: unknown): Promise<unknown> {
    const response = await fetch(new URL(path, this.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
    });
    if (response.ok) return response.json();

    const errorCode = await readErrorCode(response);
    if (errorCode !== null && NO_PATH_CODES.includes(errorCode)) {
      throw new NoPathError(`${path}: kein Weg`);
    }
    throw new Error(`Valhalla ${path}: HTTP ${response.status}`);
  }
}

/** Liest die Fehlernummer aus einer Antwort, sofern eine enthalten ist */
async function readErrorCode(response: Response): Promise<number | null> {
  try {
    const body = (await response.json()) as { error_code?: number } | null;
    return body?.error_code ?? null;
  } catch {
    return null; // Die Antwort ist kein JSON
  }
}

/** Wandelt [Längengrad, Breitengrad] in das Format von Valhalla um */
function toLocation(position: LonLat): { lat: number; lon: number } {
  return { lat: position[1], lon: position[0] };
}

/** Teilt eine Liste in Gruppen mit höchstens "size" Elementen */
function splitIntoGroups<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    groups.push(items.slice(i, i + size));
  }
  return groups;
}
