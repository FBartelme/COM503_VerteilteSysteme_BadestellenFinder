/**
 * Zugriff auf Cloud Firestore und Cloud Storage.
 *
 * Jeder Import schreibt einen vollständigen neuen Datenstand:
 *   snapshots/{importId}/entries/{id}   Einträge dieses Imports
 *   meta/{ages|osm}                     Verweis auf den gültigen Datenstand
 * Erst wenn alle Einträge gespeichert sind, wird der Verweis umgestellt.
 * Scheitert ein Import vorher, gilt automatisch der bisherige Stand weiter.
 */
import { getFirestore, type Firestore, type Query } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { distanceBetween, geohashQueryBounds } from 'geofire-common';
import type { AgesRecord, DatasetMeta, OsmRecord } from '../domain/types.js';
import type { TileCache } from '../osm/overpass.js';
import type { EntryRepository } from '../search/search.js';
import type { LonLat } from '../shared/api.js';

export type SourceName = 'ages' | 'osm';

/** So viele Datenstände je Quelle bleiben erhalten (aktueller und voriger) */
const KEEP_SNAPSHOTS = 2;

export class Store implements EntryRepository {
  private readonly db: Firestore = getFirestore();

  // --- Lesen -----------------------------------------------------------------

  async meta() {
    const [ages, osm] = await Promise.all([this.sourceMeta('ages'), this.sourceMeta('osm')]);
    return { ages, osm };
  }

  async sourceMeta(source: SourceName): Promise<DatasetMeta | null> {
    const document = await this.db.collection('meta').doc(source).get();
    return (document.data() as DatasetMeta | undefined) ?? null;
  }

  agesNear(center: LonLat, radiusM: number, meta: DatasetMeta) {
    return this.near<AgesRecord>(center, radiusM, meta);
  }

  osmNear(center: LonLat, radiusM: number, meta: DatasetMeta) {
    return this.near<OsmRecord>(center, radiusM, meta);
  }

  async agesByIds(ids: string[], meta: DatasetMeta): Promise<AgesRecord[]> {
    const entries = this.entries(meta.importId);
    const documents = await this.db.getAll(...ids.map((id) => entries.doc(id)));
    return documents.filter((d) => d.exists).map((d) => d.data() as AgesRecord);
  }

  async allAges(): Promise<AgesRecord[]> {
    const meta = await this.sourceMeta('ages');
    if (!meta) return [];
    const result = await this.entries(meta.importId).get();
    return result.docs.map((d) => d.data() as AgesRecord);
  }

  /**
   * Umkreissuche: Der Kreis wird durch mehrere Geohash-Bereiche angenähert,
   * danach wird die genaue Entfernung geprüft.
   */
  private async near<T extends { lat: number; lon: number }>(
    [lon, lat]: LonLat,
    radiusM: number,
    meta: DatasetMeta,
  ): Promise<T[]> {
    const queries = geohashQueryBounds([lat, lon], radiusM).map(
      ([from, to]): Query =>
        this.entries(meta.importId).orderBy('geohash').startAt(from).endAt(to),
    );
    const results = await Promise.all(queries.map((query) => query.get()));
    // Die Bereiche können sich überschneiden, daher nach ID zusammenfassen
    const unique = new Map(results.flatMap((r) => r.docs).map((d) => [d.id, d.data() as T]));
    return [...unique.values()].filter(
      (entry) => distanceBetween([lat, lon], [entry.lat, entry.lon]) * 1000 <= radiusM,
    );
  }

  private entries(importId: string) {
    return this.db.collection('snapshots').doc(importId).collection('entries');
  }

  // --- Schreiben -----------------------------------------------------------------

  /** Speichert einen neuen Datenstand und schaltet ihn erst am Ende frei */
  async publish(
    source: SourceName,
    entries: { id: string; data: AgesRecord | OsmRecord }[],
    meta: DatasetMeta,
  ): Promise<void> {
    await this.db
      .collection('snapshots')
      .doc(meta.importId)
      .set({ source, importedAt: meta.importedAt });

    const writer = this.db.bulkWriter();
    const writes = entries.map(({ id, data }) =>
      writer.set(this.entries(meta.importId).doc(id), data),
    );
    // Gemeinsam abwarten, sonst bliebe ein einzelner Schreibfehler unbemerkt
    await Promise.all([...writes, writer.close()]);

    await this.db.collection('meta').doc(source).set(meta);
    await this.removeOldSnapshots(source, meta.importId);
  }

  private async removeOldSnapshots(source: SourceName, activeId: string): Promise<void> {
    const all = await this.db.collection('snapshots').where('source', '==', source).get();
    const old = all.docs
      .filter((d) => d.id !== activeId)
      .sort((a, b) => String(b.get('importedAt')).localeCompare(String(a.get('importedAt'))))
      .slice(KEEP_SNAPSHOTS - 1);
    for (const document of old) {
      await this.db.recursiveDelete(document.ref);
      await getStorage().bucket().deleteFiles({ prefix: `${source}/${document.id}/` });
    }
  }

  /** Ablage der OSM-Rohdaten, siehe TileCache */
  osmTiles(maxAgeHours: number): TileCache {
    const file = (name: string) => getStorage().bucket().file(`osm/rohdaten/${name}`);
    return {
      load: async (name) => {
        const [exists] = await file(name).exists();
        if (!exists) return null;
        const [metadata] = await file(name).getMetadata();
        const age = Date.now() - new Date(metadata.updated ?? 0).getTime();
        if (age > maxAgeHours * 3_600_000) return null;
        const [content] = await file(name).download();
        return content.toString('utf8');
      },
      save: async (name, text) => {
        await file(name).save(text, { contentType: 'application/json', resumable: false });
      },
    };
  }

  /** Legt Rohdaten oder Geometrien eines Imports in Cloud Storage ab */
  async saveFile(source: SourceName, importId: string, name: string, text: string): Promise<void> {
    await getStorage()
      .bucket()
      .file(`${source}/${importId}/${name}`)
      .save(text, { contentType: 'application/json', resumable: false });
  }
}
