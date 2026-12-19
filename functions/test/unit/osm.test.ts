/**
 * Testgebiet in Metern: Ein 200 m breiter Fluss fließt von Süd nach Nord
 * (x von 0 bis 200). Westlich und östlich davon liegen Wege.
 */
import { describe, expect, it } from 'vitest';
import { Projection } from '../../src/geo/geometry.js';
import type { AgesRecord } from '../../src/domain/types.js';
import { deriveEntries } from '../../src/osm/derive.js';
import { namedAfterWater, sameWater } from '../../src/osm/match.js';
import { parseOverpass, splitIntoTiles, type OsmElement } from '../../src/osm/overpass.js';

const projection = new Projection([16.4, 48.2]);
const at = (x: number, y: number) => {
  const [lon, lat] = projection.toLonLat({ x, y });
  return { lat, lon };
};
let nextNode = 1;
function way(id: number, tags: Record<string, string>, points: [number, number][]): OsmElement {
  return {
    type: 'way',
    id,
    tags,
    nodes: points.map(() => nextNode++),
    geometry: points.map(([x, y]) => at(x, y)),
  };
}
const river = way(1, { natural: 'water', water: 'river', name: 'Neue Donau' }, [
  [0, -1000], [200, -1000], [200, 1000], [0, 1000], [0, -1000],
]);
const westPath = way(2, { highway: 'path' }, [[-100, 0], [-5, 0]]);
const eastPath = way(3, { highway: 'path' }, [[300, 0], [205, 0]]);
const fence = (id: number, x: number) => way(id, { barrier: 'fence' }, [[x, -30], [x, 30]]);

const station = (name: string, x: number, y: number): AgesRecord => ({
  ...at(x, y), agesId: 'AT1', name, municipality: 'Wien', geohash: '', waterType: 'see',
  closure: null, ratings: [], measurements: [],
});
const derive = (elements: OsmElement[], stations: AgesRecord[] = []) =>
  deriveEntries(elements, stations).records;

describe('Abgeleitete Einstiege', () => {
  it('berücksichtigt beide Uferseiten', () => {
    const records = derive([river, westPath, eastPath]);
    expect(records).toHaveLength(2);
    expect(records.every((r) => r.kind === 'zugang' && r.waterType === 'fluss')).toBe(true);
  });

  it('verwirft Wege, zwischen denen und dem Ufer ein Zaun oder Gebäude liegt', () => {
    expect(derive([river, westPath, fence(4, -2)])).toHaveLength(0);
    const house = way(5, { building: 'yes' }, [[-4, -9], [-1, -9], [-1, 9], [-4, 9], [-4, -9]]);
    expect(derive([river, westPath, house])).toHaveLength(0);
  });

  it('lässt ein offenes Tor im Zaun als Durchgang gelten, ein privates nicht', () => {
    const gate = (tags: object): OsmElement => ({
      type: 'node', id: 99, ...at(-2, 0), tags: { barrier: 'gate', ...tags },
    });
    expect(derive([river, westPath, fence(4, -2), gate({})])).toHaveLength(1);
    expect(derive([river, westPath, fence(4, -2), gate({ access: 'private' })])).toHaveLength(0);
  });

  it('erkennt einen Weg, der nahe am Ufer vorbeiführt', () => {
    // Beide Enden sind mit anderen Wegen verbunden, es gibt also kein Wegende am Ufer
    const passing = way(20, { highway: 'path' }, [[-100, -50], [-6, 0], [-100, 50]]);
    const first = way(21, { highway: 'path' }, [[-100, -50], [-200, -50]]);
    const last = way(22, { highway: 'path' }, [[-100, 50], [-200, 50]]);
    first.nodes![0] = passing.nodes![0];
    last.nodes![0] = passing.nodes![2];
    const records = derive([river, passing, first, last]);
    expect(records.map((record) => record.id)).toEqual(['osm-way-20-ufer']);
    expect(records[0].accessNote).toContain('führt ans Ufer');
  });

  it('hält Abstand zwischen Einstiegen am selben Ufer', () => {
    const near = way(23, { highway: 'path' }, [[-100, 100], [-8, 100]]); // 100 m entfernt
    const far = way(24, { highway: 'path' }, [[-100, 300], [-8, 300]]); // 300 m entfernt
    const ids = derive([river, westPath, near, far]).map((record) => record.id);
    expect(ids).toHaveLength(2);
    expect(ids.some((id) => id.startsWith('osm-way-23'))).toBe(false);
  });

  it('lässt ungeeignete und winzige Gewässer aus', () => {
    const basin = { ...river, tags: { natural: 'water', water: 'basin' } };
    const pond = way(25, { natural: 'water' }, [[0, -20], [40, -20], [40, 20], [0, 20], [0, -20]]);
    expect(derive([basin, westPath])).toHaveLength(0);
    expect(derive([pond, westPath])).toHaveLength(0);
  });

  it('berücksichtigt Flüsse, die nur als Linie erfasst sind', () => {
    const line = way(26, { waterway: 'river', name: 'Ager', width: '20' }, [[0, -500], [0, 500]]);
    const path = way(27, { highway: 'path' }, [[-100, 0], [-15, 0]]); // 5 m vor dem Ufer
    const records = derive([line, path]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ waterType: 'fluss', waterName: 'Ager' });
  });

  it('kommt mit leeren Daten zurecht', () => {
    expect(derive([])).toEqual([]);
  });

  it('ignoriert private Wege, Brücken und zu weit entfernte Wege', () => {
    const points: [number, number][] = [[-100, 0], [-5, 0]];
    expect(derive([river, way(6, { highway: 'path', access: 'private' }, points)])).toHaveLength(0);
    expect(derive([river, way(7, { highway: 'path', bridge: 'yes' }, points)])).toHaveLength(0);
    expect(derive([river, way(8, { highway: 'path' }, [[-100, 0], [-40, 0]])])).toHaveLength(0);
  });
});

describe('Badeorte und AGES-Zuordnung', () => {
  const beach = (id: number, name: string, y: number) =>
    way(id, { leisure: 'bathing_place', name }, [[-20, y], [-3, y], [-3, y + 10], [-20, y]]);

  it('übernimmt die AGES-ID nur bei eindeutiger Übereinstimmung', () => {
    const ages = station('Neue Donau, Reichsbrücke', 20, 0);
    const [single] = derive([river, beach(10, 'Badeplatz Reichsbrücke', 0)], [ages]);
    expect(single!.agesId).toBe('AT1');

    const two = [beach(10, 'Badeplatz Reichsbrücke', 0), beach(11, 'Strand Reichsbrücke', 100)];
    const records = derive([river, ...two], [ages]);
    expect(records.filter((r) => r.kind === 'badeort').map((r) => r.agesId)).toEqual([null, null]);
    // Die amtliche Badestelle bleibt als eigener Eintrag erhalten
    expect(records.find((r) => r.kind === 'messstelle')?.agesId).toBe('AT1');
  });

  it('verlegt AGES-Koordinaten im Wasser ans Ufer', () => {
    const [record] = derive([river], [station('Neue Donau, Wehr 2', 30, 0)]);
    // Welches Ufer gemeint ist, bleibt offen: kein Uferverlauf für die Prüfung
    expect(record).toMatchObject({ kind: 'messstelle', waterType: 'fluss', shore: [] });
    expect(record!.lon).toBeCloseTo(at(0, 0).lon, 5);
  });

  it('ordnet kein anderes Gewässer zu', () => {
    expect(derive([river], [station('Alte Donau, Strandbad', -20, 0)])).toHaveLength(0);
    expect(sameWater('Hallstättersee, Obertraun', 'Hallstätter See')).toBe(true);
    expect(sameWater('Alte Donau, Strandbad', 'Neue Donau')).toBe(false);
    expect(namedAfterWater('Alte Donau, Kaiserwasser', 'Kaiserwasser')).toBe(true);
  });

  it('fasst mehrfach erfasste Badeorte zusammen', () => {
    const sand = way(12, { natural: 'beach' }, [[-20, 2], [-4, 2], [-4, 8], [-20, 2]]);
    expect(derive([river, beach(10, 'Badeplatz', 0), sand])).toHaveLength(1);
  });
});

describe('Overpass', () => {
  it('lehnt abgebrochene Antworten ab', () => {
    const body = { osm3s: { timestamp_osm_base: '2026-12-15T00:00:00Z' }, elements: [] };
    expect(parseOverpass(body).elements).toEqual([]);
    expect(() => parseOverpass({ ...body, remark: 'runtime error: timed out' })).toThrow();
  });
  it('teilt Regionen lückenlos in Kacheln', () => {
    const tiles = splitIntoTiles([48.15, 16.34, 48.29, 16.53]);
    expect(tiles).toHaveLength(4);
    expect(tiles[0]!.slice(0, 2)).toEqual([48.15, 16.34]);
    expect(tiles[3]!.slice(2)).toEqual([48.29, 16.53]);
  });
});
