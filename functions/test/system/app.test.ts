/**
 * Prüft die laufende App von außen, so wie sie das Handy verwendet: mit echten
 * Daten, echten Fußwegen und der echten Ortssuche.
 * Aufruf: npm run test:system (vorher die App mit scripts\start.ps1 starten)
 */
import { describe, expect, it } from 'vitest';
import type { Place, SearchRequest, SearchResponse } from '../../src/shared/api.js';

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5000';

const SEEWALCHEN: SearchRequest = {
  lat: 47.9537, lon: 13.5845, officialOnly: true, waterTypes: ['see', 'fluss'],
};
const VIENNA: SearchRequest = {
  lat: 48.2327, lon: 16.4166, officialOnly: false, waterTypes: ['see', 'fluss'],
};

/** Schickt eine Suche an die laufende App */
async function search(request: unknown): Promise<Response> {
  return fetch(`${APP_URL}/api/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
}

describe('Suche mit echten Daten', () => {
  it('findet amtliche Badestellen am Attersee mit Fußweg', async () => {
    const response = await search(SEEWALCHEN);
    expect(response.status).toBe(200);
    const result = (await response.json()) as SearchResponse;

    expect(result.routing).toBe('vollstaendig');
    expect(result.entries.length).toBeGreaterThanOrEqual(2);
    expect(result.entries.every((entry) => entry.kind === 'offiziell')).toBe(true);
    expect(result.entries.slice(0, 2).map((entry) => entry.rank)).toEqual([1, 2]);
    expect(result.routes.features).toHaveLength(2);
    expect(result.entries[0].ratings?.length).toBeGreaterThan(0);
  });

  it('sortiert Einstiege in Wien nach Gehzeit und hält den Umkreis ein', async () => {
    const result = (await (await search(VIENNA)).json()) as SearchResponse;
    expect(result.entries.length).toBeGreaterThan(100);
    expect(result.entries.every((entry) => entry.distanceM <= 5000)).toBe(true);

    const times: number[] = [];
    for (const entry of result.entries) if (entry.walk) times.push(entry.walk.seconds);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const ids = new Set(result.entries.map((entry) => entry.id));
    expect(ids.size).toBe(result.entries.length); // keine doppelten Einträge
  });

  it('beginnt jede Route nahe am Startpunkt', async () => {
    const result = (await (await search(SEEWALCHEN)).json()) as SearchResponse;
    for (const route of result.routes.features) {
      const [lon, lat] = route.geometry.coordinates[0];
      expect(Math.abs(lon - SEEWALCHEN.lon)).toBeLessThan(0.005);
      expect(Math.abs(lat - SEEWALCHEN.lat)).toBeLessThan(0.005);
    }
  });
});

describe('Schnittstelle', () => {
  it('lehnt Orte außerhalb Österreichs und unvollständige Anfragen ab', async () => {
    expect((await search({ ...SEEWALCHEN, lat: 52.5 })).status).toBe(400);
    expect((await search({})).status).toBe(400);
  });
  it('erlaubt nur die vorgesehene Methode', async () => {
    const response = await fetch(`${APP_URL}/api/search`);
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });
  it('verbietet das Zwischenspeichern von Standortdaten', async () => {
    expect((await search(SEEWALCHEN)).headers.get('cache-control')).toContain('no-store');
  });
  it('schlägt Orte vor', async () => {
    const response = await fetch(`${APP_URL}/api/places?q=Seewalchen`);
    const places = (await response.json()) as Place[];
    expect(places[0].name).toContain('Seewalchen');
  });
  it('liefert die Web-App aus', async () => {
    const html = await (await fetch(APP_URL)).text();
    expect(html).toContain('<title>Badestellen-Finder</title>');
  });
});
