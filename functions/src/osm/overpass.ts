/** Abruf der OSM-Daten über die Overpass API */
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { OVERPASS_URL, USER_AGENT, type PilotRegion } from '../config.js';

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

type Bbox = [number, number, number, number];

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
  const rows = Math.ceil((north - south) / 0.09);
  const columns = Math.ceil((east - west) / 0.1);
  const height = (north - south) / rows;
  const width = (east - west) / columns;
  const r = (value: number) => Math.round(value * 1e5) / 1e5;
  const tiles: Bbox[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      tiles.push([
        r(south + row * height),
        r(west + column * width),
        r(south + (row + 1) * height),
        r(west + (column + 1) * width),
      ]);
    }
  }
  return tiles;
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
  log: (message: string) => void,
  cache: TileCache,
): Promise<OverpassResult> {
  const elements = new Map<string, OsmElement>();
  const tiles = splitIntoTiles(region.bbox);
  let timestamp = '';

  for (const [index, tile] of tiles.entries()) {
    log(`${region.name}: Kachel ${index + 1} von ${tiles.length}`);
    // Die Koordinaten im Namen verhindern Verwechslungen nach einer Änderung der Region
    const name = `${region.id}_${tile.join('_')}.json`;
    const cached = await cache.load(name);
    const text = cached ?? (await fetchWithRetry(buildQuery(tile), log));
    const result = parseOverpass(JSON.parse(text));
    if (!cached) await cache.save(name, text);
    for (const element of result.elements) elements.set(`${element.type}/${element.id}`, element);
    // Der älteste Stand aller Kacheln gilt für die ganze Region
    if (!timestamp || result.timestamp < timestamp) timestamp = result.timestamp;
  }
  return { timestamp, elements: [...elements.values()] };
}

/**
 * Der öffentliche Server ist oft ausgelastet. Er bittet darum, Anfragen mit
 * wachsendem Abstand zu wiederholen.
 */
async function fetchWithRetry(query: string, log: (message: string) => void): Promise<string> {
  const attempts = 10;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(300_000),
      });
      const text = await response.text();
      if (response.ok && text.trimStart().startsWith('{')) return text;
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (attempt === attempts) {
        throw new Error(`Overpass nach ${attempts} Versuchen nicht erreichbar: ${error}`);
      }
      const seconds = Math.min(120, 5 * 2 ** (attempt - 1));
      log(`Overpass: ${error}. Neuer Versuch in ${seconds} s`);
      await sleep(seconds * 1000);
    }
  }
}
