/** Abruf der OSM-Daten über die Overpass API */
import { z } from 'zod';
import { OVERPASS_URL, type PilotRegion } from '../config.js';
import type { Log } from '../domain/types.js';
import { fetchExternal } from '../http.js';

const position = z.object({ lat: z.number(), lon: z.number() });
/** Overpass setzt null ein, wenn ein Punkt außerhalb des Ausschnitts liegt */
const geometry = z.array(position.nullable());

const elementSchema = z.object({
  type: z.enum(['node', 'way', 'relation']),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  /** Knoten-IDs eines Weges: zeigen, ob zwei Wege miteinander verbunden sind */
  nodes: z.array(z.number()).optional(),
  geometry: geometry.optional(),
  members: z
    .array(z.object({ type: z.string(), role: z.string(), geometry: geometry.optional() }))
    .optional(),
  tags: z.record(z.string(), z.string()).optional(),
});
export type OsmElement = z.infer<typeof elementSchema>;

const responseSchema = z.object({
  osm3s: z.object({ timestamp_osm_base: z.string() }),
  elements: z.array(elementSchema),
  /** Enthält bei vorzeitigem Abbruch (Zeit, Speicher) eine Fehlermeldung */
  remark: z.string().optional(),
});

export interface OverpassResult {
  /** Stand der OSM-Daten */
  timestamp: string;
  elements: OsmElement[];
}

/** Rechteckiger Ausschnitt: [Süd, West, Nord, Ost] in Grad */
type Bbox = [number, number, number, number];

/** Größte Höhe und Breite einer Kachel in Grad (etwa 10 mal 8 km) */
const MAX_TILE_HEIGHT = 0.09;
const MAX_TILE_WIDTH = 0.1;

/** So oft wird eine Abfrage versucht, bevor der Import abbricht */
const MAX_ATTEMPTS = 10;
/** Wartezeit nach dem ersten Fehlversuch in Sekunden, danach jeweils doppelt so lang */
const FIRST_WAIT_S = 5;
/** Längste Wartezeit zwischen zwei Versuchen in Sekunden */
const MAX_WAIT_S = 120;
/** Längste Wartezeit auf eine einzelne Antwort (5 Minuten) */
const REQUEST_TIMEOUT_MS = 300_000;

/** Umkreis um Gewässer, in dem Wege und Hindernisse geladen werden */
const AROUND_M = 60;

/**
 * Abfrage in Overpass QL. Zuerst werden die Gewässer gesammelt (.w), danach
 * Badeorte, Wege, Gebäude und Hindernisse in deren Nähe. "out geom" liefert
 * zu jedem Objekt gleich die Koordinaten mit.
 */
export function buildQuery(bbox: Bbox): string {
  return `[out:json][timeout:180][bbox:${bbox.join(',')}];
(
  way[natural=water];
  relation[natural=water];
  way[waterway=river];
)->.w;
.w out geom;
nwr[leisure~"^(bathing_place|swimming_area|beach_resort)$"];
out geom;
nwr[natural=beach];
out geom;
way[highway][highway!~"^(proposed|construction)$"](around.w:${AROUND_M});
out geom;
way[railway=rail](around.w:${AROUND_M});
out geom;
way[barrier](around.w:${AROUND_M});
out geom;
node[barrier~"gate|turnstile|stile|entrance|sally_port"](around.w:${AROUND_M});
out;
(
  way[building](around.w:${AROUND_M});
  relation[building](around.w:${AROUND_M});
);
out geom;`;
}

/** Teilt eine Region in Kacheln, da große Abfragen den Server überfordern */
export function splitIntoTiles([south, west, north, east]: Bbox): Bbox[] {
  const rows = Math.ceil((north - south) / MAX_TILE_HEIGHT);
  const columns = Math.ceil((east - west) / MAX_TILE_WIDTH);
  const height = (north - south) / rows;
  const width = (east - west) / columns;

  const tiles: Bbox[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      tiles.push([
        round5(south + row * height),
        round5(west + column * width),
        round5(south + (row + 1) * height),
        round5(west + (column + 1) * width),
      ]);
    }
  }
  return tiles;
}

/** Rundet auf fünf Nachkommastellen (etwa 1 m) */
function round5(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}

/** Prüft das Format der Antwort und erkennt unvollständige Ergebnisse */
export function parseOverpass(json: unknown): OverpassResult {
  const data = responseSchema.parse(json);
  if (data.remark) throw new Error(`Overpass-Antwort unvollständig: ${data.remark}`);
  return { timestamp: data.osm3s.timestamp_osm_base, elements: data.elements };
}

/**
 * Ablage der Rohdaten. Bereits geladene Kacheln werden wiederverwendet. Bricht
 * ein Import ab, muss der nächste Versuch nur die fehlenden Kacheln laden.
 */
export interface TileCache {
  /** Liefert null, wenn die Kachel fehlt oder zu alt ist */
  load(name: string): Promise<string | null>;
  save(name: string, text: string): Promise<void>;
}

/**
 * Lädt alle Kacheln einer Region nacheinander und entfernt Objekte, die in
 * mehreren Kacheln vorkommen.
 */
export async function fetchRegion(
  region: PilotRegion,
  log: Log,
  cache: TileCache,
): Promise<OverpassResult> {
  const elements = new Map<string, OsmElement>();
  const tiles = splitIntoTiles(region.bbox);
  let oldestTimestamp = '';

  for (let i = 0; i < tiles.length; i++) {
    log(`${region.name}: Kachel ${i + 1} von ${tiles.length}`);
    const tile = await loadTile(region.id, tiles[i], log, cache);
    // Die Map enthält jede Kennung nur einmal, doppelte Objekte fallen weg
    for (const element of tile.elements) {
      elements.set(`${element.type}/${element.id}`, element);
    }
    // Der älteste Stand aller Kacheln gilt für die ganze Region
    if (oldestTimestamp === '' || tile.timestamp < oldestTimestamp) {
      oldestTimestamp = tile.timestamp;
    }
  }
  return { timestamp: oldestTimestamp, elements: [...elements.values()] };
}

/** Holt eine Kachel aus der Ablage oder, falls sie dort fehlt, von Overpass */
async function loadTile(
  regionId: string,
  bbox: Bbox,
  log: Log,
  cache: TileCache,
): Promise<OverpassResult> {
  // Die Koordinaten im Namen verhindern Verwechslungen nach einer Änderung der Region
  const name = `${regionId}_${bbox.join('_')}.json`;
  const cached = await cache.load(name);
  if (cached !== null) return parseOverpass(JSON.parse(cached));

  const text = await fetchWithRetry(buildQuery(bbox), log);
  const result = parseOverpass(JSON.parse(text)); // erst prüfen, dann ablegen
  await cache.save(name, text);
  return result;
}

/**
 * Der öffentliche Server ist oft ausgelastet. Er bittet darum, Anfragen mit
 * wachsendem Abstand zu wiederholen: nach 5, 10, 20, 40 ... Sekunden.
 */
async function fetchWithRetry(query: string, log: Log): Promise<string> {
  let waitSeconds = FIRST_WAIT_S;
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await fetchOnce(query);
    } catch (error) {
      lastError = error;
    }
    if (attempt < MAX_ATTEMPTS) {
      log(`Overpass: ${lastError}. Neuer Versuch in ${waitSeconds} s`);
      await sleep(waitSeconds * 1000);
      waitSeconds = Math.min(MAX_WAIT_S, waitSeconds * 2);
    }
  }
  throw new Error(`Overpass nach ${MAX_ATTEMPTS} Versuchen nicht erreichbar: ${lastError}`);
}

/** Schickt eine Abfrage an Overpass und liefert die Antwort als Text */
async function fetchOnce(query: string): Promise<string> {
  const response = await fetchExternal(OVERPASS_URL, REQUEST_TIMEOUT_MS, {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
  });
  const text = await response.text();
  // Bei Überlastung kommt manchmal eine HTML-Seite statt der Daten
  const isJson = text.trimStart().startsWith('{');
  if (!response.ok || !isJson) throw new Error(`HTTP ${response.status}`);
  return text;
}

/** Wartet die angegebene Zeit in Millisekunden */
function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
