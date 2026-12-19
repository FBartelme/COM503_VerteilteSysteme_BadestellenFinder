/**
 * Prüft Datenbank und Dateiablage gegen die echten Firebase-Emulatoren.
 * Aufruf: npm run test:emulator (die App darf dabei nicht laufen)
 */
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { geohashForLocation } from 'geofire-common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Store } from '../../src/data/store.js';
import type { AgesRecord, DatasetMeta } from '../../src/domain/types.js';
import type { LonLat } from '../../src/shared/api.js';

const PROJECT = 'demo-test';
const CENTER: LonLat = [13.5, 47.9];

let app: App;
let store: Store;

beforeAll(() => {
  app = initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` });
  store = new Store();
});
afterAll(() => deleteApp(app));

beforeEach(async () => {
  // Vor jedem Test mit einer leeren Datenbank beginnen
  await getFirestore().recursiveDelete(getFirestore().collection('snapshots'));
  await getFirestore().recursiveDelete(getFirestore().collection('meta'));
});

/** Badestelle im angegebenen Abstand nördlich der Mitte */
function station(agesId: string, metersNorth: number): AgesRecord {
  const lat = CENTER[1] + metersNorth / 111_320;
  const lon = CENTER[0];
  return {
    agesId, name: agesId, municipality: '', lat, lon, geohash: geohashForLocation([lat, lon]),
    waterType: 'see', closure: null, ratings: [], measurements: [],
  };
}

/** Angaben zu einem Import. Die Nummer bestimmt Kennung und Zeitpunkt. */
function importMeta(number: number): DatasetMeta {
  const importedAt = `2026-12-0${number}T00:00:00Z`;
  return { importId: `ages-${number}`, sourceTime: importedAt, importedAt, count: 1, warnings: [] };
}

/** Speichert die Badestellen als neuen Datenstand */
async function publish(number: number, records: AgesRecord[]): Promise<DatasetMeta> {
  const meta = importMeta(number);
  const entries = records.map((record) => ({ id: record.agesId, data: record }));
  await store.publish('ages', entries, meta);
  return meta;
}

describe('Umkreissuche', () => {
  it('findet genau die Einträge innerhalb des Radius', async () => {
    const meta = await publish(1, [
      station('mitte', 0), station('nah', 4900), station('fern', 5100), station('weit', 50_000),
    ]);
    const found = await store.agesNear(CENTER, 5000, meta);
    expect(found.map((record) => record.agesId).sort()).toEqual(['mitte', 'nah']);
  });
});

describe('Datenstände', () => {
  it('liefert vor dem ersten Import nichts', async () => {
    expect(await store.meta()).toEqual({ ages: null, osm: null });
    expect(await store.allAges()).toEqual([]);
  });

  it('stellt nach einem Import auf den neuen Stand um', async () => {
    await publish(1, [station('alt', 0)]);
    await publish(2, [station('neu', 0)]);
    expect((await store.sourceMeta('ages'))?.importId).toBe('ages-2');
    expect((await store.allAges()).map((record) => record.agesId)).toEqual(['neu']);
  });

  it('behält den alten Stand, wenn ein Import mittendrin scheitert', async () => {
    await publish(1, [station('alt', 0)]);
    // undefined lässt sich in Firestore nicht speichern und löst einen Fehler aus
    const broken = { ...station('kaputt', 0), name: undefined } as unknown as AgesRecord;
    await expect(publish(2, [station('neu', 0), broken])).rejects.toThrow();
    expect((await store.allAges()).map((record) => record.agesId)).toEqual(['alt']);
  });

  it('hebt nur den aktuellen und den vorigen Stand auf', async () => {
    for (const number of [1, 2, 3]) await publish(number, [station('a', 0)]);
    const snapshots = await getFirestore().collection('snapshots').get();
    expect(snapshots.docs.map((document) => document.id).sort()).toEqual(['ages-2', 'ages-3']);
    const oldEntries = await getFirestore().collection('snapshots/ages-1/entries').get();
    expect(oldEntries.empty).toBe(true);
  });

  it('liefert Badestellen über ihre ID und ignoriert unbekannte', async () => {
    const meta = await publish(1, [station('a', 0), station('b', 0)]);
    const found = await store.agesByIds(['b', 'gibt-es-nicht'], meta);
    expect(found.map((record) => record.agesId)).toEqual(['b']);
  });
});

describe('Dateiablage', () => {
  it('gibt gespeicherte Kacheln zurück, bis sie veraltet sind', async () => {
    const name = `kachel-${Date.now()}.json`;
    expect(await store.osmTiles(24).load(name)).toBeNull();
    await store.osmTiles(24).save(name, '{"a":"ö"}');
    expect(await store.osmTiles(24).load(name)).toBe('{"a":"ö"}');
    expect(await store.osmTiles(-1).load(name)).toBeNull(); // Höchstalter überschritten
  });
});

describe('Zugriffsregeln', () => {
  it('verbieten den direkten Zugriff auf die Datenbank', async () => {
    await publish(1, [station('a', 0)]);
    const host = process.env.FIRESTORE_EMULATOR_HOST;
    const documents = `http://${host}/v1/projects/${PROJECT}/databases/(default)/documents`;
    const read = await fetch(`${documents}/meta/ages`);
    expect(read.status).toBe(403);
    const write = await fetch(`${documents}/meta/ages`, { method: 'PATCH', body: '{"fields":{}}' });
    expect(write.status).toBe(403);
  });

  it('verbieten den direkten Zugriff auf Dateien', async () => {
    await store.saveFile('ages', 'ages-1', 'daten.json', '{}');
    const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
    const file = encodeURIComponent('ages/ages-1/daten.json');
    const url = `http://${host}/v0/b/${getStorage().bucket().name}/o/${file}?alt=media`;
    expect((await fetch(url)).status).toBe(403);
  });
});
