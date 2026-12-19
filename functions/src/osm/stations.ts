/** Ergänzt AGES-Badestellen um Angaben aus OpenStreetMap */
import type { AgesRecord } from '../domain/types.js';
import type { Projection } from '../geo/geometry.js';
import type { DerivedEntry } from './derivedEntry.js';
import { namedAfterWater, sameWater } from './match.js';
import type { WaterMap } from './water.js';

/** Höchstabstand einer AGES-Koordinate zum Ufer in Metern */
const MAX_DISTANCE_TO_SHORE_M = 250;

/** Ergänzung zu einer AGES-Badestelle */
export interface StationSupplement {
  entry: DerivedEntry;
  agesId: string;
  /** Steht fest, welches Ufer gemeint ist? */
  bankKnown: boolean;
}

/**
 * Sucht das passende Gewässer und den Uferpunkt zu einer AGES-Badestelle.
 *
 * AGES-Koordinaten liegen häufig mitten im Wasser. Für den Fußweg wird dann der
 * nächste Uferpunkt verwendet. Welches Ufer gemeint ist, lässt sich in diesem
 * Fall nicht sagen, die Uferseite gilt bei der Suche deshalb als ungeprüft.
 */
export function supplementStation(
  station: AgesRecord,
  projection: Projection,
  waters: WaterMap,
): StationSupplement | null {
  const point = projection.toPlane([station.lon, station.lat]);

  // Zuerst zählt das Gewässer am Namensanfang, danach die weiteren Namensteile
  let shore = waters.nearestShore(point, MAX_DISTANCE_TO_SHORE_M, (water) =>
    sameWater(station.name, water.name),
  );
  if (!shore) {
    shore = waters.nearestShore(point, MAX_DISTANCE_TO_SHORE_M, (water) =>
      namedAfterWater(station.name, water.name),
    );
  }
  if (!shore) return null;

  const isInWater = waters.isInWater(point);
  return {
    agesId: station.agesId,
    bankKnown: !isInWater,
    entry: {
      id: `station-${station.agesId}`,
      kind: 'messstelle',
      name: station.name,
      position: isInWater ? shore.point : point,
      water: shore.water,
      access: 'unbekannt',
      accessNote: 'Amtliche Badestelle. Zugang in OpenStreetMap nicht angegeben.',
    },
  };
}
