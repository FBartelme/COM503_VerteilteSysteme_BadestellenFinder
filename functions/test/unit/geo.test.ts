/** Geometrie, Polyline6, Uferprüfung und das Verbinden von Uferstücken */
import { describe, expect, it } from 'vitest';
import {
  Projection,
  closestOnSegment,
  distance,
  insideRings,
  intersection,
  ringArea,
  type Point,
} from '../../src/geo/geometry.js';
import { decodePolyline6, encodePolyline6 } from '../../src/geo/polyline.js';
import { SegmentIndex } from '../../src/geo/segmentIndex.js';
import { assembleRings } from '../../src/osm/geojson.js';
import { checkBank } from '../../src/search/bank.js';
import type { LonLat } from '../../src/shared/api.js';

describe('Polyline6', () => {
  it('liest ein bekanntes Beispiel richtig', () => {
    // Beispiel aus der Beschreibung von Google, dort mit 5 statt 6 Nachkommastellen
    expect(decodePolyline6('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      [-12.02, 3.85],
      [-12.095, 4.07],
      [-12.6453, 4.3252],
    ]);
  });
  it('ist umkehrbar, auch bei negativen Koordinaten', () => {
    const line: LonLat[] = [[13.5, 47.8], [13.500123, 47.799877], [-1.25, -2.5]];
    expect(decodePolyline6(encodePolyline6(line))).toEqual(line);
  });
  it('erkennt abgeschnittene Daten', () => {
    const text = encodePolyline6([[13.5, 47.8]]);
    expect(() => decodePolyline6('_')).toThrow('unvollständig');
    expect(() => decodePolyline6(text.slice(0, -1))).toThrow('unvollständig');
  });
  it('liefert für leeren Text keine Punkte', () => {
    expect(decodePolyline6('')).toEqual([]);
  });
});

describe('Projection', () => {
  it('rechnet in Meter und wieder zurück', () => {
    const projection = new Projection([13.5, 47.8]);
    const position: LonLat = [13.512345, 47.812345];
    expect(projection.toLonLat(projection.toPlane(position))).toEqual(position);
  });
  it('liefert realistische Entfernungen', () => {
    // Ein Längengrad ist auf 60 Grad Breite halb so lang wie ein Breitengrad
    const projection = new Projection([0, 60]);
    expect(projection.toPlane([0, 61]).y).toBeCloseTo(111_320);
    expect(projection.toPlane([1, 60]).x).toBeCloseTo(111_320 / 2);
  });
});

describe('Geometrie', () => {
  const square: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const island: Point[] = [{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }];

  it('berechnet Abstand und Flächeninhalt', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(ringArea(square)).toBe(100);
  });
  it('zählt Inseln nicht zur Wasserfläche', () => {
    expect(insideRings({ x: 2, y: 2 }, [square, island])).toBe(true);
    expect(insideRings({ x: 5, y: 5 }, [square, island])).toBe(false);
    expect(insideRings({ x: 20, y: 5 }, [square, island])).toBe(false);
  });
  it('findet Schnittpunkte', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 2, y: 2 };
    expect(intersection(a, b, { x: 0, y: 2 }, { x: 2, y: 0 })).toEqual({ x: 1, y: 1 });
    expect(intersection(a, b, { x: 0, y: 1 }, { x: 2, y: 3 })).toBeNull(); // parallel
    expect(intersection(a, b, { x: 5, y: 0 }, { x: 6, y: 9 })).toBeNull(); // zu weit weg
  });
  it('findet die nächste Stelle einer Strecke, auch an deren Enden', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 0 };
    expect(closestOnSegment({ x: 4, y: 3 }, a, b)).toEqual({ x: 4, y: 0 });
    expect(closestOnSegment({ x: -5, y: 3 }, a, b)).toEqual(a);
    expect(closestOnSegment({ x: 15, y: 3 }, a, b)).toEqual(b);
  });
});

describe('SegmentIndex', () => {
  it('findet Strecken über die Grenzen der Quadrate hinweg', () => {
    const index = new SegmentIndex<string>();
    index.addLine([{ x: 0, y: 0 }, { x: 500, y: 0 }], 'lang');
    index.addLine([{ x: 900, y: 900 }, { x: 910, y: 900 }], 'fern');
    const found = index.within({ x: 260, y: 20 }, 30);
    expect(found.map((segment) => segment.data)).toEqual(['lang']);
    expect(index.within({ x: 260, y: 40 }, 30)).toEqual([]); // 40 m entfernt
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
    expect(rings[0][0]).toEqual(rings[0].at(-1));
  });
});

describe('Prüfung der Uferseite', () => {
  // Ein Fluss fließt von West nach Ost, der Einstieg liegt am Südufer.
  // 0.0001 Breitengrade sind etwa 11 Meter.
  const entry: LonLat = [16.4, 48.2];
  const shores = [
    encodePolyline6([[16.39, 48.2], [16.41, 48.2]]),
    encodePolyline6([[16.39, 48.2005], [16.41, 48.2005]]),
  ];

  it('akzeptiert einen Weg, der auf derselben Seite oder genau am Einstieg endet', () => {
    expect(checkBank([16.4, 48.1998], entry, shores)).toBe('ok');
    expect(checkBank(entry, entry, shores)).toBe('ok');
  });
  it('erkennt einen Weg, der am anderen Ufer endet', () => {
    expect(checkBank([16.4, 48.2006], entry, shores)).toBe('falsch');
  });
  it('lehnt einen Weg ab, der mehr als 150 m entfernt endet', () => {
    expect(checkBank([16.4, 48.198], entry, shores)).toBe('falsch');
  });
  it('lässt die Frage offen, wenn Angaben fehlen', () => {
    expect(checkBank([16.4, 48.2006], entry, [])).toBe('ungeprueft');
    expect(checkBank(null, entry, shores)).toBe('ungeprueft');
  });
});
