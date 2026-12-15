import { describe, expect, it } from 'vitest';
import type { AgesRecord, DatasetMeta, OsmRecord } from '../src/domain/types.js';
import { encodePolyline6 } from '../src/geo/polyline.js';
import { toPlaces } from '../src/search/places.js';
import { search, searchRequestSchema, type EntryRepository } from '../src/search/search.js';
import type { MatrixCell, RoutingService } from '../src/search/valhalla.js';
import type { LonLat, SearchRequest } from '../src/shared/api.js';

const START: LonLat = [13.5, 47.9];
const meta: DatasetMeta = {
  importId: 'x', sourceTime: '2026-12-14T00:00:00Z', importedAt: '2026-12-15T00:00:00Z',
  count: 1, warnings: [],
};
const ages = (agesId: string, overrides: Partial<AgesRecord> = {}): AgesRecord => ({
  agesId, name: `Attersee, ${agesId}`, municipality: '', lat: 47.905, lon: 13.5, geohash: '',
  waterType: 'see', closure: null, ratings: [], measurements: [], ...overrides,
});
const osm = (id: string, overrides: Partial<OsmRecord> = {}): OsmRecord => ({
  id, kind: 'zugang', name: id, waterType: 'see', waterName: 'Attersee', lat: 47.905, lon: 13.5,
  geohash: '', access: 'unbekannt', accessNote: '', agesId: null, shore: [], ...overrides,
});

function repository(agesRecords: AgesRecord[], osmRecords: OsmRecord[]): EntryRepository {
  return {
    meta: async () => ({ ages: meta, osm: meta }),
    agesNear: async () => agesRecords,
    agesByIds: async (ids) => agesRecords.filter((r) => ids.includes(r.agesId)),
    osmNear: async () => osmRecords,
  };
}

/** Routingdienst mit festgelegten Gehzeiten je Kandidat (Reihenfolge der Ladung) */
function routing(times: (number | null | undefined)[], failedRequests = 0): RoutingService {
  return {
    matrix: async (_start, targets) => ({
      cells: targets.map((target, i): MatrixCell | undefined => {
        const seconds = times[i];
        if (seconds === undefined) return undefined;
        return seconds === null
          ? { reachable: false }
          : { reachable: true, seconds, meters: seconds, end: target };
      }),
      failedRequests,
      totalRequests: 2,
    }),
    route: async (start, target) => ({ seconds: 1, meters: 1, coordinates: [start, target] }),
  };
}
const request: SearchRequest = {
  lon: START[0], lat: START[1], officialOnly: false, waterTypes: ['see', 'fluss'],
};

describe('search', () => {
  it('bestimmt die zwei schnellsten Einstiege und liefert deren Routen', async () => {
    const r = await search(request, repository([], [osm('a'), osm('b'), osm('c')]), routing([300, 100, 200]));
    expect(r.entries.map((e) => [e.id, e.rank])).toEqual([['b', 1], ['c', 2], ['a', null]]);
    expect(r.routes.features.map((f) => f.properties.entryId)).toEqual(['b', 'c']);
  });

  it('zeigt gesperrte Einstiege an, empfiehlt sie aber nicht', async () => {
    const closed = ages('AT1', { closure: { reason: 'Keime' } });
    const r = await search(
      request,
      repository([closed], [osm('privat', { access: 'gesperrt' }), osm('frei')]),
      routing([10, 500, 20]),
    );
    expect(r.entries).toHaveLength(3);
    expect(r.entries.filter((e) => e.rank).map((e) => e.id)).toEqual(['frei']);
  });

  it('bildet bei teilweise berechneten Gehzeiten keine Reihenfolge', async () => {
    const r = await search(request, repository([], [osm('a'), osm('b')]), routing([100, undefined], 1));
    expect(r.routing).toBe('teilweise');
    expect(r.entries.every((e) => e.rank === null)).toBe(true);
    expect(r.routes.features).toEqual([]);
  });

  it('liefert die Einstiege auch ohne Routingdienst', async () => {
    const r = await search(request, repository([], [osm('a')]), routing([undefined], 2));
    expect(r.routing).toBe('ausgefallen');
    expect(r.entries[0]).toMatchObject({ id: 'a', walkStatus: 'nicht_berechnet', walk: null });
  });

  it('sortiert nicht erreichbare Einstiege ans Ende', async () => {
    const r = await search(request, repository([], [osm('a'), osm('b')]), routing([null, 50]));
    expect(r.routing).toBe('vollstaendig');
    expect(r.entries.map((e) => e.walkStatus)).toEqual(['ok', 'nicht_erreichbar']);
  });

  it('verbindet AGES und OSM über die ID zu einem Eintrag', async () => {
    const r = await search(
      { ...request, officialOnly: true },
      repository([ages('AT1')], [osm('platz', { kind: 'badeort', agesId: 'AT1' }), osm('weg')]),
      routing([100]),
    );
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ kind: 'offiziell', name: 'Attersee, AT1' });
    expect(r.entries[0]!.sources.map((s) => s.name)).toEqual(['AGES', 'OpenStreetMap']);
  });

  it('filtert nach Gewässertyp und Entfernung', async () => {
    const r = await search(
      { ...request, waterTypes: ['fluss'] },
      repository([], [osm('see'), osm('fluss', { waterType: 'fluss' }), osm('fern', { waterType: 'fluss', lat: 47.95 })]),
      routing([100]),
    );
    expect(r.entries.map((e) => e.id)).toEqual(['fluss']);
  });

  it('schließt Wege aus, die am falschen Ufer enden', async () => {
    // Uferlinie knapp südlich des Einstiegs, der Weg endet noch weiter südlich
    const shore = [encodePolyline6([[13.49, 47.9048], [13.51, 47.9048]])];
    const service = routing([100]);
    service.matrix = async () => ({
      cells: [{ reachable: true, seconds: 100, meters: 100, end: [13.5, 47.9045] }],
      failedRequests: 0,
      totalRequests: 1,
    });
    const r = await search(request, repository([], [osm('a', { shore })]), service);
    expect(r.entries[0]).toMatchObject({ walkStatus: 'falsches_ufer', walk: null, rank: null });
  });
});

describe('Eingabeprüfung', () => {
  it('lässt nur gültige Anfragen in Österreich zu', () => {
    expect(searchRequestSchema.safeParse(request).success).toBe(true);
    expect(searchRequestSchema.safeParse({ ...request, lat: 52.5 }).success).toBe(false);
    expect(searchRequestSchema.safeParse({ ...request, waterTypes: ['pool'] }).success).toBe(false);
    expect(searchRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe('toPlaces', () => {
  it('behält nur Orte in Österreich und entfernt doppelte', () => {
    const feature = (name: string, countrycode: string) => ({
      geometry: { coordinates: [13.5, 47.8] },
      properties: { name, countrycode, state: 'Oberösterreich' },
    });
    const features = [feature('Unterach', 'AT'), feature('Unterach', 'AT'), feature('Unterach', 'DE')];
    expect(toPlaces({ features })).toEqual([
      { name: 'Unterach', detail: 'Oberösterreich', position: [13.5, 47.8] },
    ]);
  });
});
