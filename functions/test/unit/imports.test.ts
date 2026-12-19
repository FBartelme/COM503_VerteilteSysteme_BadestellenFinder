/**
 * Prüft die Importe vom Download bis zur Freigabe. Statt der Datenbank dient
 * ein einfacher Speicher, statt des Internets eine nachgebildete Antwort.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PILOT_REGIONS } from '../../src/config.js';
import type { Store, StoredEntry } from '../../src/data/store.js';
import type { DatasetMeta, SourceName } from '../../src/domain/types.js';
import { importAges, importOsm } from '../../src/imports/run.js';
import { fetchRegion, type TileCache } from '../../src/osm/overpass.js';

/** Speicher, der sich alles merkt, was ein Import schreibt */
class MemoryStore {
  files: string[] = [];
  published: { source: SourceName; entries: StoredEntry[]; meta: DatasetMeta }[] = [];
  previousCount = 0;
  tiles = new Map<string, string>();

  async sourceMeta() {
    return this.previousCount > 0 ? { count: this.previousCount } : null;
  }
  async allAges() {
    return [];
  }
  async saveFile(source: SourceName, _importId: string, name: string) {
    this.files.push(`${source}/${name}`);
  }
  async publish(source: SourceName, entries: StoredEntry[], meta: DatasetMeta) {
    this.published.push({ source, entries, meta });
  }
  osmTiles(): TileCache {
    return {
      load: async (name) => this.tiles.get(name) ?? null,
      save: async (name, text) => {
        this.tiles.set(name, text);
      },
    };
  }
}

/** Gibt den Testspeicher als echten Store aus */
function asStore(store: MemoryStore): Store {
  return store as unknown as Store;
}

const log = vi.fn();
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  log.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** AGES-Datei mit der gewünschten Anzahl an Badestellen */
function agesFile(count: number): string {
  const sites = [];
  for (let i = 0; i < count; i++) {
    sites.push({
      BADEGEWAESSERID: `AT${i}`,
      BADEGEWAESSERNAME: `Attersee, Platz ${i}`,
      LONGITUDE: '13.56',
      LATITUDE: '47.93',
    });
  }
  return JSON.stringify({ BUNDESLAENDER: [{ BUNDESLAND: 'OÖ', BADEGEWAESSER: sites }] });
}

/** Antwort von Overpass mit den angegebenen Objekten */
function overpassAnswer(timestamp: string, elements: object[] = [BEACH]): string {
  return JSON.stringify({ osm3s: { timestamp_osm_base: timestamp }, elements });
}
const BEACH = { type: 'node', id: 1, lat: 47.9, lon: 13.5, tags: { natural: 'beach' } };
/** See von etwa 700 mal 1100 Metern, dessen Westufer am Strand liegt */
const LAKE = {
  type: 'way',
  id: 2,
  tags: { natural: 'water', name: 'Testsee' },
  nodes: [1, 2, 3, 4, 1],
  geometry: [
    { lat: 47.895, lon: 13.5001 },
    { lat: 47.895, lon: 13.51 },
    { lat: 47.905, lon: 13.51 },
    { lat: 47.905, lon: 13.5001 },
    { lat: 47.895, lon: 13.5001 },
  ],
};

describe('importAges', () => {
  it('speichert Rohdaten und gibt die Badestellen frei', async () => {
    const headers = { 'Last-Modified': 'Thu, 20 Aug 2026 10:00:00 GMT' };
    fetchMock.mockResolvedValue(new Response(agesFile(3), { headers }));
    const store = new MemoryStore();
    await importAges(asStore(store), log);

    expect(store.files).toEqual(['ages/badegewaesser_db.json']);
    expect(store.published).toHaveLength(1);
    const { entries, meta } = store.published[0];
    expect(entries.map((entry) => entry.id)).toEqual(['AT0', 'AT1', 'AT2']);
    expect(meta).toMatchObject({ count: 3, sourceTime: '2026-08-20T10:00:00.000Z' });
  });

  it('behält den alten Stand, wenn mehr als die Hälfte der Badestellen fehlt', async () => {
    fetchMock.mockResolvedValue(new Response(agesFile(3)));
    const store = new MemoryStore();
    store.previousCount = 10;
    await expect(importAges(asStore(store), log)).rejects.toThrow('Import verworfen');
    expect(store.published).toEqual([]);
  });

  it('behält den alten Stand bei einem Fehler der AGES', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 503 }));
    const store = new MemoryStore();
    await expect(importAges(asStore(store), log)).rejects.toThrow('HTTP 503');
    expect(store.published).toEqual([]);
  });
});

describe('importOsm', () => {
  it('leitet Einstiege ab und gibt jeden nur einmal frei', async () => {
    const answer = overpassAnswer('2026-12-15T00:00:00Z', [BEACH, LAKE]);
    fetchMock.mockImplementation(async () => new Response(answer));
    const store = new MemoryStore();
    await importOsm(asStore(store), log);

    const { entries, meta } = store.published[0];
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'osm-node-1',
      data: { kind: 'badeort', name: 'Strand (Testsee)', waterType: 'see' },
    });
    expect(meta).toMatchObject({ count: 1, sourceTime: '2026-12-15T00:00:00Z' });
    expect(store.files).toEqual([
      'osm/gewaesser/attersee.geojson',
      'osm/gewaesser/wien.geojson',
    ]);
  });

  it('gibt nichts frei, wenn keine Einstiege gefunden werden', async () => {
    // Ein Strand ohne Gewässer ergibt keinen Einstieg
    const answer = overpassAnswer('2026-12-15T00:00:00Z', [BEACH]);
    fetchMock.mockImplementation(async () => new Response(answer));
    const store = new MemoryStore();
    await expect(importOsm(asStore(store), log)).rejects.toThrow('Import verworfen');
    expect(store.published).toEqual([]);
  });
});

describe('fetchRegion', () => {
  const region = PILOT_REGIONS[0]; // besteht aus vier Kacheln

  it('fasst Objekte aus mehreren Kacheln zusammen und nennt den ältesten Stand', async () => {
    let call = 0;
    fetchMock.mockImplementation(async () => {
      call++;
      return new Response(overpassAnswer(`2026-12-1${call}T00:00:00Z`));
    });
    const result = await fetchRegion(region, log, new MemoryStore().osmTiles());
    expect(call).toBe(4);
    expect(result.elements).toHaveLength(1);
    expect(result.timestamp).toBe('2026-12-11T00:00:00Z');
  });

  it('lädt nach einem Abbruch nur die fehlenden Kacheln', async () => {
    fetchMock.mockImplementation(async () => new Response(overpassAnswer('2026-12-15T00:00:00Z')));
    const store = new MemoryStore();
    await fetchRegion(region, log, store.osmTiles());
    const firstTile = [...store.tiles.keys()][0];
    store.tiles.delete(firstTile);

    fetchMock.mockClear();
    await fetchRegion(region, log, store.osmTiles());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('wiederholt die Abfrage, wenn der Server überlastet ist', async () => {
    vi.useFakeTimers(); // Die Wartezeit wird übersprungen
    let call = 0;
    fetchMock.mockImplementation(async () => {
      call++;
      if (call <= 2) return new Response('<html>busy</html>', { status: 504 });
      return new Response(overpassAnswer('2026-12-15T00:00:00Z'));
    });
    const promise = fetchRegion(region, log, new MemoryStore().osmTiles());
    await vi.runAllTimersAsync();
    expect((await promise).elements).toHaveLength(1);
    expect(call).toBe(6); // zwei Fehlversuche und vier Kacheln
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Neuer Versuch in 5 s'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Neuer Versuch in 10 s'));
  });

  it('gibt nach zehn Versuchen auf', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => new Response('', { status: 504 }));
    const promise = fetchRegion(region, log, new MemoryStore().osmTiles());
    const expectation = expect(promise).rejects.toThrow('nach 10 Versuchen');
    await vi.runAllTimersAsync();
    await expectation;
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });
});
