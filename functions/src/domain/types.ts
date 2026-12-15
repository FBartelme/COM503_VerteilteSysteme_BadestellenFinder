/** Datensätze, wie sie in Cloud Firestore gespeichert werden */
import type {
  AccessStatus,
  LonLat,
  Measurement,
  WaterType,
  YearRating,
} from '../shared/api.js';

/** Amtliche Badestelle aus dem AGES-Datensatz */
export interface AgesRecord {
  /** Badegewässer-ID der AGES, z. B. "AT3120000400030010" */
  agesId: string;
  name: string;
  municipality: string;
  lat: number;
  lon: number;
  geohash: string;
  waterType: WaterType;
  closure: { reason: string | null } | null;
  ratings: YearRating[];
  /** Neueste Messung zuerst */
  measurements: Measurement[];
}

/** Einstieg aus OpenStreetMap */
export interface OsmRecord {
  id: string;
  /**
   * badeort:   kartierter Badeort oder Strand
   * zugang:    aus Wegen und Ufern abgeleitet
   * messstelle: kein eigener Einstieg, sondern nur die Ergänzung einer
   *            AGES-Badestelle um Gewässertyp, Uferpunkt und Uferverlauf
   */
  kind: 'badeort' | 'zugang' | 'messstelle';
  name: string;
  waterType: WaterType;
  waterName: string | null;
  lat: number;
  lon: number;
  geohash: string;
  access: AccessStatus;
  accessNote: string;
  /** Zugeordnete AGES-Badestelle, nur bei eindeutiger Übereinstimmung */
  agesId: string | null;
  /**
   * Uferlinien der nächsten Umgebung als Polyline6. Damit prüft die Suche,
   * ob eine Route am richtigen Ufer endet. (Firestore erlaubt keine
   * verschachtelten Listen, daher die Darstellung als Zeichenfolge.)
   */
  shore: string[];
}

/** Verweis auf den gerade gültigen Datenstand einer Quelle */
export interface DatasetMeta {
  importId: string;
  /** Stand der Daten beim Anbieter */
  sourceTime: string;
  /** Zeitpunkt des Imports */
  importedAt: string;
  count: number;
  /** Hinweise aus der Prüfung, z. B. abgelehnte Einträge */
  warnings: string[];
}

export type { LonLat };
