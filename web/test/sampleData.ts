/** Beispieldaten für die Tests der Oberfläche */
import type { ResultEntry, SearchResponse } from '@shared/api';

/** Erzeugt einen Einstieg. Mit "changes" lassen sich einzelne Angaben ändern. */
export function createEntry(changes: Partial<ResultEntry> = {}): ResultEntry {
  return {
    id: 'a',
    name: 'Badeplatz',
    kind: 'offiziell',
    waterType: 'see',
    waterName: 'Attersee',
    position: [13.56, 47.93],
    access: 'unbekannt',
    accessNote: 'Angaben zum Zugang liegen nicht vor.',
    closure: null,
    ratings: null,
    measurements: [],
    sources: [
      {
        name: 'AGES',
        url: 'https://www.ages.at',
        sourceTime: '2026-12-14T12:00:00Z',
        importedAt: '2026-12-15T12:00:00Z',
      },
    ],
    distanceM: 500,
    walkStatus: 'ok',
    walk: { seconds: 600, meters: 750 },
    bankCheck: 'ok',
    rank: null,
    ...changes,
  };
}

/** Erzeugt eine vollständige Antwort des Backends mit den angegebenen Einstiegen */
export function createResponse(entries: ResultEntry[]): SearchResponse {
  return {
    start: [13.58, 47.95],
    radiusM: 5000,
    routing: 'vollstaendig',
    entries,
    routes: { type: 'FeatureCollection', features: [] },
    osmCovered: true,
  };
}
