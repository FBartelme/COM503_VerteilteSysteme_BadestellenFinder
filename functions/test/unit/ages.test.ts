import { describe, expect, it } from 'vitest';
import { parseAges, toIsoDate } from '../../src/ages/parse.js';

/** Eintrag im Format der AGES-Datei */
function site(overrides: object = {}) {
  return {
    BADEGEWAESSERID: 'AT1',
    BADEGEWAESSERNAME: 'Attersee, Litzlberg',
    GEMEINDE: 'Seewalchen am Attersee',
    LONGITUDE: '13.564299',
    LATITUDE: '47.937301',
    TGESPERRT: '0',
    SPERRGRUND: '',
    ENTEROKOKKEN_EINHEIT: 'KBE/100ml',
    E_COLI_EINHEIT: 'KBE/100ml',
    QUALITAET_2026: '',
    QUALITAET_2024: 'B',
    QUALITAET_2025: 'A',
    MESSWERTE: [
      { D: '08.07.2026', O_E: '<N', E: 15, O_EC: null, E_C: 30, W: 22.4, S: 5, A: 1 },
      { D: '20.08.2026', O_E: null, E: 21, O_EC: '<N', E_C: 15, W: null, S: null, A: 1 },
    ],
    ...overrides,
  };
}
const file = (...sites: unknown[]) => ({
  BUNDESLAENDER: [{ BUNDESLAND: 'Oberösterreich', BADEGEWAESSER: sites }],
});

describe('parseAges', () => {
  it('wandelt Textkoordinaten in Zahlen um und sortiert Messungen und Bewertungen', () => {
    const { records, warnings } = parseAges(file(site()));
    expect(warnings).toEqual([]);
    expect(records[0]).toMatchObject({ lat: 47.937301, lon: 13.564299, closure: null });
    expect(records[0]!.ratings.map((r) => [r.year, r.label])).toEqual([
      [2025, 'ausgezeichnet'],
      [2024, 'gut'],
    ]);
    expect(records[0]!.measurements.map((m) => m.date)).toEqual(['2026-08-20', '2026-07-08']);
  });

  it('kennzeichnet fehlende Werte als null und Werte unter der Nachweisgrenze mit <', () => {
    const [latest, older] = parseAges(file(site())).records[0]!.measurements;
    expect(latest).toMatchObject({ temperatureC: null, visibilityM: null });
    expect(older).toMatchObject({ enterococci: '< 15 KBE/100ml', eColi: '30 KBE/100ml' });
  });

  it('übernimmt Sperren samt Grund', () => {
    const { records } = parseAges(file(site({ TGESPERRT: '1', SPERRGRUND: 'Blaualgen' })));
    expect(records[0]!.closure).toEqual({ reason: 'Blaualgen' });
  });

  it('lehnt unbrauchbare und doppelte Einträge ab, ohne den Import abzubrechen', () => {
    const { records, warnings } = parseAges(
      file(
        site(),
        site(),
        site({ BADEGEWAESSERID: 'AT2', LATITUDE: '0', LONGITUDE: '0' }),
        site({ BADEGEWAESSERID: 'AT3', LATITUDE: 'abc' }),
        null,
      ),
    );
    expect(records).toHaveLength(1);
    expect(warnings).toHaveLength(4);
  });

  it('bricht bei unbekanntem Dateiaufbau ab', () => {
    expect(() => parseAges({ FALSCH: [] })).toThrow();
  });
});

describe('toIsoDate', () => {
  it('prüft das Datum', () => {
    expect(toIsoDate('1.6.2026')).toBe('2026-06-01');
    expect(toIsoDate('31.02.2026')).toBeNull();
    expect(toIsoDate('2026-06-01')).toBeNull();
  });
});
