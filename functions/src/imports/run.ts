/** Ablauf der Datenimporte. Wird von den Cloud Functions und lokal genutzt. */
import { parseAges } from '../ages/parse.js';
import { AGES_URL, PILOT_REGIONS, USER_AGENT } from '../config.js';
import type { SourceName, Store } from '../data/store.js';
import type { DatasetMeta, OsmRecord } from '../domain/types.js';
import { deriveEntries } from '../osm/derive.js';
import { fetchRegion } from '../osm/overpass.js';

/** Funktion, die Meldungen ausgibt, z. B. console.log */
type Log = (message: string) => void;

/** So lange dürfen Kacheln eines abgebrochenen Imports weiterverwendet werden */
const TILE_MAX_AGE_HOURS = 24;

/** AGES: Datei laden, prüfen und als neuen Datenstand freigeben */
export async function importAges(store: Store, log: Log): Promise<DatasetMeta> {
  const importedAt = new Date().toISOString();
  const importId = createImportId('ages', importedAt);

  // 1. Datei laden und die Rohdaten aufbewahren
  const { text, sourceTime } = await downloadAges(importedAt);
  await store.saveFile('ages', importId, 'badegewaesser_db.json', text);

  // 2. Inhalt prüfen und umwandeln
  const { records, warnings } = parseAges(JSON.parse(text));
  await assertPlausible(store, 'ages', records.length);
  for (const warning of warnings) log(`AGES: ${warning}`);

  // 3. Als neuen Datenstand freigeben
  const meta: DatasetMeta = { importId, sourceTime, importedAt, count: records.length, warnings };
  const entries = records.map((record) => ({ id: record.agesId, data: record }));
  await store.publish('ages', entries, meta);
  log(`AGES: ${records.length} Badestellen übernommen, ${warnings.length} Hinweise`);
  return meta;
}

/** Lädt die AGES-Datei und stellt fest, wann sie zuletzt geändert wurde */
async function downloadAges(importedAt: string): Promise<{ text: string; sourceTime: string }> {
  const response = await fetch(AGES_URL, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`AGES: HTTP ${response.status}`);
  const text = await response.text();

  const lastModified = response.headers.get('last-modified');
  const sourceTime = lastModified ? new Date(lastModified).toISOString() : importedAt;
  return { text, sourceTime };
}

/** OSM: Pilotregionen laden, Einstiege ableiten und freigeben */
export async function importOsm(store: Store, log: Log): Promise<DatasetMeta> {
  const importedAt = new Date().toISOString();
  const importId = createImportId('osm', importedAt);
  const stations = await store.allAges();
  if (stations.length === 0) log('OSM: keine AGES-Daten vorhanden, Zuordnung entfällt');

  const tiles = store.osmTiles(TILE_MAX_AGE_HOURS);
  const recordsById = new Map<string, OsmRecord>(); // jede ID nur einmal
  let sourceTime = '';

  for (const region of PILOT_REGIONS) {
    const { elements, timestamp } = await fetchRegion(region, log, tiles);
    const { records, waters } = deriveEntries(elements, stations);
    await store.saveFile('osm', importId, `gewaesser/${region.id}.geojson`, JSON.stringify(waters));
    for (const record of records) recordsById.set(record.id, record);
    // Der älteste Stand aller Regionen gilt für den ganzen Import
    if (sourceTime === '' || timestamp < sourceTime) sourceTime = timestamp;
    log(`OSM: ${region.name}: ${records.length} Einträge abgeleitet`);
  }

  const records = [...recordsById.values()];
  await assertPlausible(store, 'osm', records.length);
  const meta: DatasetMeta = {
    importId,
    sourceTime,
    importedAt,
    count: records.length,
    warnings: [],
  };
  const entries = records.map((record) => ({ id: record.id, data: record }));
  await store.publish('osm', entries, meta);
  log(`OSM: ${records.length} Einträge übernommen`);
  return meta;
}

/** Erzeugt die Kennung eines Imports, z. B. "ages-2026-12-15T18-30-00" */
function createImportId(source: SourceName, time: string): string {
  return `${source}-${time.slice(0, 19).replaceAll(':', '-')}`;
}

/**
 * Schutz vor unvollständigen Lieferungen: Ist der neue Datenstand leer oder
 * nicht einmal halb so groß wie der bisherige, bleibt der alte gültig.
 */
async function assertPlausible(store: Store, source: SourceName, count: number): Promise<void> {
  const currentMeta = await store.sourceMeta(source);
  const previous = currentMeta ? currentMeta.count : 0;
  if (count === 0 || count < previous / 2) {
    throw new Error(`${source}: nur ${count} Einträge (bisher ${previous}), Import verworfen`);
  }
}
