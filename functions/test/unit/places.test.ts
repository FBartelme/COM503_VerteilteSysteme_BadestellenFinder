/** Ortssuche mit nachgebildeten Antworten von Photon */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findPlaces, placeQuerySchema, toPlaces } from '../../src/search/places.js';

/** Treffer im Format von Photon */
function feature(properties: object) {
  return {
    geometry: { coordinates: [13.5, 47.8] },
    properties: { countrycode: 'AT', state: 'Oberösterreich', ...properties },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('toPlaces', () => {
  it('behält nur Orte in Österreich und entfernt doppelte', () => {
    const features = [
      feature({ name: 'Unterach' }),
      feature({ name: 'Unterach' }),
      feature({ name: 'Unterach', countrycode: 'DE' }),
    ];
    expect(toPlaces({ features })).toEqual([
      { name: 'Unterach', detail: 'Oberösterreich', position: [13.5, 47.8] },
    ]);
  });
  it('nennt Städte und Gemeinden zuerst', () => {
    const features = [
      feature({ name: 'Seewalchen (Ausfahrt)', type: 'street' }),
      feature({ name: 'Seewalchen am Attersee', type: 'city' }),
    ];
    const names = toPlaces({ features }).map((place) => place.name);
    expect(names).toEqual(['Seewalchen am Attersee', 'Seewalchen (Ausfahrt)']);
  });
  it('verwendet bei Treffern ohne Namen die Adresse', () => {
    const address = { street: 'Seestraße', housenumber: '5', postcode: '4863', city: 'Seewalchen' };
    expect(toPlaces({ features: [feature(address)] })[0]).toMatchObject({
      name: 'Seestraße 5',
      detail: '4863 Seewalchen, Oberösterreich',
    });
  });
  it('liefert höchstens sechs Vorschläge', () => {
    const features = [];
    for (let i = 0; i < 10; i++) features.push(feature({ name: `Ort ${i}` }));
    expect(toPlaces({ features })).toHaveLength(6);
  });
});

describe('findPlaces', () => {
  it('sucht nur im Rechteck um Österreich', async () => {
    const fetchMock = vi.fn(async (_url: URL) => Response.json({ features: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await findPlaces('Wörthersee & Co');
    const url = fetchMock.mock.calls[0][0];
    expect(url.searchParams.get('q')).toBe('Wörthersee & Co');
    expect(url.searchParams.get('bbox')).toBe('9.4,46.3,17.2,49.1');
  });
  it('meldet einen Ausfall von Photon', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    await expect(findPlaces('Wien')).rejects.toThrow('HTTP 500');
  });
});

describe('Eingabe', () => {
  it('muss zwischen 2 und 100 Zeichen lang sein', () => {
    expect(placeQuerySchema.parse('  Wien ')).toBe('Wien');
    expect(placeQuerySchema.safeParse('a').success).toBe(false);
    expect(placeQuerySchema.safeParse(' a ').success).toBe(false);
    expect(placeQuerySchema.safeParse('a'.repeat(101)).success).toBe(false);
    expect(placeQuerySchema.safeParse(undefined).success).toBe(false);
  });
});
