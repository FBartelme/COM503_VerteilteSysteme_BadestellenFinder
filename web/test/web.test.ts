import { describe, expect, it } from 'vitest';
import { formatDate, formatDistance, formatDuration, isOutdated } from '../src/format';
import { circle } from '../src/mapData';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';

describe('Formatierung', () => {
  it('zeigt Entfernung und Gehzeit lesbar an', () => {
    expect(formatDistance(354)).toBe('350 m');
    expect(formatDistance(1240)).toBe('1,2 km');
    expect(formatDuration(20)).toBe('1 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(5400)).toBe('1 h 30 min');
  });
  it('erkennt veraltete Messwerte', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(isOutdated('2026-08-20', now)).toBe(true);
    expect(isOutdated('2026-12-01', now)).toBe(false);
    expect(formatDate('2026-08-20')).toBe('20.08.2026');
  });
});

describe('Einstellungen', () => {
  it('ersetzt fehlende oder unbrauchbare Werte', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('kaputt')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"officialOnly":false,"waterTypes":["fluss","pool"]}')).toEqual({
      ...DEFAULT_SETTINGS,
      officialOnly: false,
      waterTypes: ['fluss'],
    });
  });
});

describe('Suchradius', () => {
  it('ergibt einen geschlossenen Ring', () => {
    const ring = circle([13.5, 47.8], 5000).geometry.coordinates[0]!;
    expect(ring[0]).toEqual(ring.at(-1));
  });
});
