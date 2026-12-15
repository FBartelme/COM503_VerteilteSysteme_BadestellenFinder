/** Ablauf der Datenimporte. Wird von den Cloud Functions und lokal genutzt. */
import { parseAges } from '../ages/parse.js';
import { AGES_URL, PILOT_REGIONS, USER_AGENT } from '../config.js';
import type { SourceName, Store } from '../data/store.js';
import type { DatasetMeta, OsmRecord } from '../domain/types.js';
import { deriveEntries } from '../osm/derive.js';
import { fetchRegion } from '../osm/overpass.js';

type Log = (message: string) => void;

/** So lange dürfen Kacheln eines abgebrochenen Imports weiterverwendet werden */
const TILE_MAX_AGE_HOURS = 24;

/** AGES: Datei laden, prüfen und als neuen Datenstand freigeben */
export async function importAges(store: Store, log: Log): Promise<DatasetMeta> {
  const importedAt = new Date().toISOString();
  const importId = createImportId('ages', importedAt);

  const response = await fetch(AGES_URL, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`AGES: HTTP ${response.status}`);
  const text = await response.text();
  // Stand der Quelle: Zeitpunkt, zu dem die AGES die Datei zuletzt geändert hat
  const modified = response.headers.get('last-modified');
  const sourceTime = modified ? new Date(modified).toISOString() : importedAt;

  await store.saveFile('ages', importId, 'badegewaesser_db.json', text);
  const { records, warnings } = parseAges(JSON.parse(text));
  await assertPlausible(store, 'ages', records.length);
  warnings.forEach((warning) => log(`AGES: ${warning}`));

  const meta = { importId, sourceTime, importedAt, count: records.length, warnings };
  await store.publish(
    'ages',
    records.map((data) => ({ id: data.agesId, data })),
    meta,
  );
  log(`AGES: ${records.length} Badestellen übernommen, ${warnings.length} Hinweise`);
  return meta;
}

/** OSM: Pilotregionen laden, Einstiege ableiten und freigeben */
export async function importOsm(store: Store, log: Log): Promise<DatasetMeta> {
  const importedAt = new Date().toISOString();
  const importId = createImportId('osm', importedAt);
  const stations = await store.allAges();
  if (stations.length === 0) log('OSM: keine AGES-Daten vorhanden, Zuordnung entfällt');

  const tiles = store.osmTiles(TILE_MAX_AGE_HOURS);
  const entries = new Map<string, OsmRecord>();
  let sourceTime = '';
  for (const region of PILOT_REGIONS) {
    const { elements, timestamp } = await fetchRegion(region, log, tiles);
    const { records, waters } = deriveEntries(elements, stations);
    await store.saveFile('osm', importId, `gewaesser/${region.id}.geojson`, JSON.stringify(waters));
    for (const record of records) entries.set(record.id, record);
    if (!sourceTime || timestamp < sourceTime) sourceTime = timestamp;
    log(`OSM: ${region.name}: ${records.length} Einträge abgeleitet`);
  }
  await assertPlausible(store, 'osm', entries.size);

  const meta = { importId, sourceTime, importedAt, count: entries.size, warnings: [] };
  await store.publish(
    'osm',
    [...entries].map(([id, data]) => ({ id, data })),
    meta,
  );
  log(`OSM: ${entries.size} Einträge übernommen`);
  return meta;
}

/** z. B. "ages-2026-12-15T18-30-00" */
function createImportId(source: SourceName, time: string): string {
  return `${source}-${time.slice(0, 19).replaceAll(':', '-')}`;
}

/**
 * Schutz vor unvollständigen Lieferungen: Ist der neue Datenstand leer oder
 * nicht einmal halb so groß wie der bisherige, bleibt der alte gültig.
 */
async function assertPlausible(store: Store, source: SourceName, count: number): Promise<void> {
  const previous = (await store.sourceMeta(source))?.count ?? 0;
  if (count === 0 || count < previous / 2) {
    throw new Error(`${source}: nur ${count} Einträge (bisher ${previous}), Import verworfen`);
  }
}
