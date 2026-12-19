/** Hilfsfunktionen: Formatierung, Einstellungen und Kartendaten */
import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDistance,
  formatDuration,
  formatTemperature,
  isOutdated,
  latestTemperature,
  walkStatusText,
} from '../src/utils/format';
import { circlePoints, toEntryFeatures, toStartFeatures, visiblePoints } from '../src/map/mapData';
import { DEFAULT_SETTINGS, parseSettings } from '../src/services/settings';
import { safeHttpsUrl } from '../src/utils/links';
import { createEntry, createResponse } from './sampleData';

describe('Formatierung', () => {
  it('zeigt Entfernungen lesbar an', () => {
    expect(formatDistance(354)).toBe('350 m');
    expect(formatDistance(996)).toBe('1 km');
    expect(formatDistance(1240)).toBe('1,2 km');
  });
  it('zeigt Gehzeiten lesbar an', () => {
    expect(formatDuration(20)).toBe('1 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(5400)).toBe('1 h 30 min');
  });
  it('zeigt Temperatur und Datum in österreichischer Schreibweise', () => {
    expect(formatTemperature(22)).toBe('22,0 °C');
    expect(formatDate('2026-08-20')).toBe('20.08.2026');
  });
  it('erkennt veraltete Messwerte', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(isOutdated('2026-08-20', now)).toBe(true);
    expect(isOutdated('2026-12-01', now)).toBe(false);
  });
  it('überspringt Messungen ohne Temperatur', () => {
    const empty = { temperatureC: null, visibilityM: null, enterococci: null, eColi: null };
    const measurements = [
      { ...empty, date: '2026-08-20' },
      { ...empty, date: '2026-07-20', temperatureC: 21 },
    ];
    expect(latestTemperature(createEntry({ measurements }))).toEqual({
      value: 21,
      date: '2026-07-20',
    });
    expect(latestTemperature(createEntry())).toBeNull();
  });
  it('begründet fehlende Gehzeiten', () => {
    expect(walkStatusText(createEntry({ walkStatus: 'ok' }))).toBeNull();
    expect(walkStatusText(createEntry({ walkStatus: 'falsches_ufer' }))).toContain('Ufer');
  });
});

describe('Gespeicherte Einstellungen', () => {
  it('ersetzt fehlende oder unbrauchbare Werte', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('kaputt')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('5')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"officialOnly":false,"waterTypes":["fluss","pool"]}')).toEqual({
      ...DEFAULT_SETTINGS,
      officialOnly: false,
      waterTypes: ['fluss'],
    });
  });
});

describe('Kartendaten', () => {
  it('wählt das Symbol nach Art und Sperre', () => {
    const entries = [
      createEntry({ id: '1' }),
      createEntry({ id: '2', closure: { reason: null } }),
      createEntry({ id: '3', kind: 'badeort' }),
      createEntry({ id: '4', kind: 'zugang' }),
    ];
    const { features } = toEntryFeatures(entries, '3');
    const icons = features.map((feature) => feature.properties?.icon);
    expect(icons).toEqual(['pin-offiziell', 'pin-gesperrt', 'pin-badeort', 'punkt']);
    expect(features[2].properties?.selected).toBe(true);
  });
  it('zeichnet den Suchradius als geschlossenen Ring', () => {
    const ring = circlePoints([13.5, 47.8], 5000);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(toStartFeatures([13.5, 47.8], 5000).features).toHaveLength(2);
    expect(toStartFeatures(null, 5000).features).toEqual([]);
  });
  it('zeigt mit Fußwegen die Ziele und sonst den ganzen Umkreis', () => {
    const start: [number, number] = [13.58, 47.95];
    const result = createResponse([createEntry({ rank: 1 }), createEntry({ id: 'b' })]);
    result.routes.features.push({
      type: 'Feature',
      properties: { entryId: 'a', rank: 1, seconds: 600, meters: 750 },
      geometry: { type: 'LineString', coordinates: [start, [13.56, 47.93]] },
    });
    expect(visiblePoints(start, result)).toHaveLength(4); // Start, Ziel und zwei Wegpunkte
    expect(visiblePoints(start, null).length).toBeGreaterThan(50);
  });
});

describe('Links', () => {
  it('lässt nur https-Adressen zu', () => {
    expect(safeHttpsUrl('https://www.ages.at/badegewaesser')).toBe('https://www.ages.at/badegewaesser');
    expect(safeHttpsUrl('http://www.ages.at')).toBeNull();
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpsUrl('keine adresse')).toBeNull();
    expect(safeHttpsUrl('')).toBeNull();
    expect(safeHttpsUrl(undefined)).toBeNull();
  });
});
