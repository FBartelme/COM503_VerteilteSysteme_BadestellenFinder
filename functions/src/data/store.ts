/**
 * Zugriff auf Cloud Firestore (Datenbank) und Cloud Storage (Dateien).
 *
 * Jeder Import schreibt einen vollständigen neuen Datenstand:
 *   snapshots/{importId}/entries/{id}   Einträge dieses Imports
 *   meta/{ages|osm}                     Verweis auf den gültigen Datenstand
 * Erst wenn alle Einträge gespeichert sind, wird der Verweis umgestellt.
 * Scheitert ein Import vorher, gilt automatisch der bisherige Stand weiter.
 */
import { getFirestore, type CollectionReference, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { distanceBetween, geohashQueryBounds } from 'geofire-common';
import type { AgesRecord, DatasetMeta, OsmRecord } from '../domain/types.js';
import type { TileCache } from '../osm/overpass.js';
import type { Datasets, EntryRepository } from '../search/candidates.js';
import type { LonLat } from '../shared/api.js';

export type SourceName = 'ages' | 'osm';

/** Eintrag mit der ID, unter der er gespeichert wird */
export interface StoredEntry {
  id: string;
  data: AgesRecord | OsmRecord;
}

/** So viele Datenstände je Quelle bleiben erhalten (aktueller und voriger) */
const KEEP_SNAPSHOTS = 2;

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

export class Store implements EntryRepository {
  private readonly db: Firestore = getFirestore();

  // --- Lesen -------------------------------------------------------------------

  /** Liefert die gültigen Datenstände beider Quellen */
  async meta(): Promise<Datasets> {
    const ages = await this.sourceMeta('ages');
    const osm = await this.sourceMeta('osm');
    return { ages, osm };
  }

  /** Liefert den gültigen Datenstand einer Quelle, vor dem ersten Import null */
  async sourceMeta(source: SourceName): Promise<DatasetMeta | null> {
    const document = await this.db.collection('meta').doc(source).get();
    if (!document.exists) return null;
    return document.data() as DatasetMeta;
  }

  /** Liefert die AGES-Badestellen im Umkreis */
  async agesNear(center: LonLat, radiusM: number, meta: DatasetMeta): Promise<AgesRecord[]> {
    return this.findNear<AgesRecord>(center, radiusM, meta);
  }

  /** Liefert die OSM-Einstiege im Umkreis */
  async osmNear(center: LonLat, radiusM: number, meta: DatasetMeta): Promise<OsmRecord[]> {
    return this.findNear<OsmRecord>(center, radiusM, meta);
  }

  /** Liefert einzelne AGES-Badestellen über ihre ID. Unbekannte IDs werden ausgelassen. */
  async agesByIds(ids: string[], meta: DatasetMeta): Promise<AgesRecord[]> {
    const entries = this.entriesOf(meta.importId);
    const references = ids.map((id) => entries.doc(id));
    const documents = await this.db.getAll(...references);
    const existing = documents.filter((document) => document.exists);
    return existing.map((document) => document.data() as AgesRecord);
  }

  /** Liefert alle AGES-Badestellen des gültigen Datenstands */
  async allAges(): Promise<AgesRecord[]> {
    const meta = await this.sourceMeta('ages');
    if (!meta) return [];
    const result = await this.entriesOf(meta.importId).get();
    return result.docs.map((document) => document.data() as AgesRecord);
  }

  /**
   * Umkreissuche. Firestore kann nicht nach Entfernung suchen. Deshalb hat jeder
   * Eintrag einen Geohash: einen Text, der für nahe Orte gleich beginnt. Damit
   * wird grob gesucht und danach die genaue Entfernung geprüft.
   */
  private async findNear<T extends { lat: number; lon: number }>(
    center: LonLat,
    radiusM: number,
    meta: DatasetMeta,
  ): Promise<T[]> {
    const [lon, lat] = center;
    const entries = this.entriesOf(meta.importId);

    // Mehrere Geohash-Bereiche decken zusammen den Kreis ab
    const bounds = geohashQueryBounds([lat, lon], radiusM);
    const queries = bounds.map(([from, to]) =>
      entries.orderBy('geohash').startAt(from).endAt(to).get(),
    );
    const results = await Promise.all(queries);

    // Bereiche können sich überschneiden. Die Map enthält jede ID nur einmal.
    const found = new Map<string, T>();
    for (const result of results) {
      for (const document of result.docs) {
        const entry = document.data() as T;
        const kilometers = distanceBetween([lat, lon], [entry.lat, entry.lon]);
        if (kilometers * 1000 <= radiusM) found.set(document.id, entry);
      }
    }
    return [...found.values()];
  }

  /** Ablageort aller Einträge eines Imports */
  private entriesOf(importId: string): CollectionReference {
    return this.db.collection('snapshots').doc(importId).collection('entries');
  }

  // --- Schreiben ---------------------------------------------------------------

  /** Speichert einen neuen Datenstand und schaltet ihn erst am Ende frei */
  async publish(source: SourceName, entries: StoredEntry[], meta: DatasetMeta): Promise<void> {
    // 1. Den neuen Datenstand anlegen
    const snapshot = this.db.collection('snapshots').doc(meta.importId);
    await snapshot.set({ source, importedAt: meta.importedAt });

    // 2. Alle Einträge schreiben. Der BulkWriter bündelt viele Schreibvorgänge.
    const writer = this.db.bulkWriter();
    const target = this.entriesOf(meta.importId);
    const writes = entries.map((entry) => writer.set(target.doc(entry.id), entry.data));
    // Auf alles gemeinsam warten, sonst bliebe ein einzelner Fehler unbemerkt
    await Promise.all([...writes, writer.close()]);

    // 3. Erst jetzt den Verweis umstellen
    await this.db.collection('meta').doc(source).set(meta);
    await this.removeOldSnapshots(source, meta.importId);
  }

  /** Löscht alte Datenstände einer Quelle, der vorige bleibt als Reserve */
  private async removeOldSnapshots(source: SourceName, activeId: string): Promise<void> {
    const all = await this.db.collection('snapshots').where('source', '==', source).get();
    const previous = all.docs.filter((document) => document.id !== activeId);
    // Neueste zuerst
    previous.sort((a, b) => {
      return String(b.get('importedAt')).localeCompare(String(a.get('importedAt')));
    });
    const outdated = previous.slice(KEEP_SNAPSHOTS - 1);
    for (const document of outdated) {
      await this.db.recursiveDelete(document.ref);
      await getStorage().bucket().deleteFiles({ prefix: `${source}/${document.id}/` });
    }
  }

  /** Legt Rohdaten oder Geometrien eines Imports in Cloud Storage ab */
  async saveFile(source: SourceName, importId: string, name: string, text: string): Promise<void> {
    await writeJsonFile(`${source}/${importId}/${name}`, text);
  }

  /** Ablage der OSM-Rohdaten. Kacheln über maxAgeHours gelten als veraltet. */
  osmTiles(maxAgeHours: number): TileCache {
    return {
      /** Liest eine Kachel, sofern sie vorhanden und aktuell ist */
      async load(name: string): Promise<string | null> {
        const file = getStorage().bucket().file(`osm/rohdaten/${name}`);
        const [exists] = await file.exists();
        if (!exists) return null;

        const [metadata] = await file.getMetadata();
        const savedAt = new Date(metadata.updated ?? 0).getTime();
        const ageHours = (Date.now() - savedAt) / MILLISECONDS_PER_HOUR;
        if (ageHours > maxAgeHours) return null;

        const [content] = await file.download();
        return content.toString('utf8');
      },
      /** Speichert eine Kachel */
      async save(name: string, text: string): Promise<void> {
        await writeJsonFile(`osm/rohdaten/${name}`, text);
      },
    };
  }
}

/** Schreibt einen JSON-Text als Datei in Cloud Storage */
async function writeJsonFile(path: string, text: string): Promise<void> {
  const file = getStorage().bucket().file(path);
  await file.save(text, { contentType: 'application/json', resumable: false });
}
