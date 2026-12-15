import { describe, expect, it } from 'vitest';
import { insideRings, intersection } from '../src/geo/geometry.js';
import { decodePolyline6, encodePolyline6 } from '../src/geo/polyline.js';
import { assembleRings } from '../src/osm/geojson.js';
import type { LonLat } from '../src/shared/api.js';

describe('Polyline6', () => {
  it('liefert GeoJSON-Reihenfolge und ist umkehrbar', () => {
    const line: LonLat[] = [[13.5, 47.8], [13.500123, 47.799877], [-1.25, -2.5]];
    expect(decodePolyline6(encodePolyline6(line))).toEqual(line);
  });
  it('erkennt abgeschnittene Daten', () => {
    expect(() => decodePolyline6('_')).toThrow();
  });
});

describe('Geometrie', () => {
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const island = [{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }];
  it('zählt Inseln nicht zur Wasserfläche', () => {
    expect(insideRings({ x: 2, y: 2 }, [square, island])).toBe(true);
    expect(insideRings({ x: 5, y: 5 }, [square, island])).toBe(false);
  });
  it('findet Schnittpunkte', () => {
    expect(intersection({ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toEqual({ x: 1, y: 1 });
    expect(intersection({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeNull();
  });
});

describe('assembleRings', () => {
  it('verbindet Uferstücke auch bei umgekehrter Richtung und verwirft offene', () => {
    const rings = assembleRings([
      [[0, 0], [1, 0], [1, 1]],
      [[0, 0], [0, 1], [1, 1]],
      [[5, 5], [6, 6]],
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
    expect(rings[0]![0]).toEqual(rings[0]!.at(-1));
  });
});
