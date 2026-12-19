// @vitest-environment jsdom
/**
 * Bedient die ganze App wie ein Nutzer: tippen, klicken, Ergebnisse lesen.
 * Das Backend ist nachgebildet, die Karte wird durch einen Platzhalter ersetzt,
 * weil die Testumgebung keine Grafik darstellen kann.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchRequest, SearchResponse } from '@shared/api';
import { App } from '../src/App';
import { createEntry, createResponse } from './sampleData';

vi.mock('../src/map/MapView', () => ({
  default: () => <div>Karte</div>,
}));

/** Alle Suchanfragen, die die App geschickt hat */
let searches: SearchRequest[];
/** Antwort des nachgebildeten Backends auf die nächste Suche */
let answer: () => Response;

/** Nachgebildetes Backend */
async function fakeBackend(url: string, options?: RequestInit): Promise<Response> {
  if (url.startsWith('/api/places')) {
    return Response.json([
      { name: 'Seewalchen', detail: 'Oberösterreich', position: [13.58, 47.95] },
      { name: 'Seewinkel', detail: 'Burgenland', position: [16.8, 47.8] },
    ]);
  }
  searches.push(JSON.parse(String(options?.body)));
  return answer();
}

/** Legt fest, was das Backend auf Suchanfragen antwortet */
function answerWith(response: SearchResponse) {
  answer = () => Response.json(response);
}

beforeEach(() => {
  searches = [];
  localStorage.clear();
  vi.stubGlobal('fetch', fakeBackend);
  answerWith(createResponse([]));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'geolocation');
});

/** Öffnet die App und wählt "Seewalchen" als Startpunkt */
async function searchForSeewalchen() {
  const user = userEvent.setup();
  render(<App />);
  await user.type(screen.getByRole('combobox'), 'Seew');
  await user.click(await screen.findByText('Seewalchen'));
  return user;
}

/** Ersetzt die Standortabfrage des Geräts */
function stubGeolocation(getCurrentPosition: Geolocation['getCurrentPosition']) {
  const geolocation = { getCurrentPosition };
  Object.defineProperty(navigator, 'geolocation', { value: geolocation, configurable: true });
}

describe('Suche', () => {
  it('führt vom eingegebenen Ort zu den zwei schnellsten Badestellen', async () => {
    answerWith(
      createResponse([
        createEntry({ id: 'a', name: 'Litzlberg', rank: 1 }),
        createEntry({ id: 'b', name: 'Strandbad', rank: 2 }),
        createEntry({ id: 'c', name: 'Kammer' }),
      ]),
    );
    await searchForSeewalchen();

    expect(await screen.findByText('Am schnellsten erreichbar')).toBeTruthy();
    const [bestList, otherList] = screen.getAllByRole('list');
    expect(within(bestList).getAllByRole('listitem')).toHaveLength(2);
    expect(within(bestList).getByText('Litzlberg')).toBeTruthy();
    expect(within(otherList).getByText('Kammer')).toBeTruthy();
    expect(searches).toEqual([
      { lat: 47.95, lon: 13.58, officialOnly: true, waterTypes: ['see', 'fluss'] },
    ]);
  });

  it('lässt sich mit der Tastatur bedienen', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByRole('combobox'), 'Seew');
    await screen.findByText('Seewinkel');
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(searches[0]).toMatchObject({ lon: 16.8, lat: 47.8 }));
  });

  it('zeigt einen Fehler und sucht auf Wunsch erneut', async () => {
    answer = () => Response.json({ error: 'Die Suche ist derzeit nicht möglich.' }, { status: 500 });
    const user = await searchForSeewalchen();
    expect(await screen.findByText('Die Suche ist derzeit nicht möglich.')).toBeTruthy();

    answerWith(createResponse([createEntry({ name: 'Litzlberg' })]));
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Litzlberg')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erklärt, wenn der Server nicht erreichbar ist', async () => {
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    await searchForSeewalchen();
    expect(await screen.findByText('Keine Verbindung zum Server.')).toBeTruthy();
  });

  it('bietet ohne Treffer die Suche in allen Gewässern an', async () => {
    const user = await searchForSeewalchen();
    await user.click(await screen.findByRole('button', { name: 'Alle Gewässer anzeigen' }));
    await waitFor(() => expect(searches).toHaveLength(2));
    expect(searches[1].officialOnly).toBe(false);
  });

  it('weist auf einen Ausfall des Routingdienstes hin', async () => {
    const entry = createEntry({ walk: null, walkStatus: 'nicht_berechnet', distanceM: 800 });
    answerWith({ ...createResponse([entry]), routing: 'ausgefallen' });
    await searchForSeewalchen();
    expect(await screen.findByText(/Routingdienst ist nicht erreichbar/)).toBeTruthy();
    expect(screen.getByText(/800 m Luftlinie/)).toBeTruthy();
    expect(screen.queryByText('Am schnellsten erreichbar')).toBeNull();
  });

  it('zeigt lange Listen schrittweise', async () => {
    const entries = [];
    for (let i = 0; i < 25; i++) entries.push(createEntry({ id: `e${i}`, name: `Platz ${i}` }));
    answerWith(createResponse(entries));
    const user = await searchForSeewalchen();
    expect(await screen.findAllByRole('listitem')).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: 'Weitere anzeigen' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(25);
  });
});

describe('Standort', () => {
  it('verwendet den Standort des Geräts', async () => {
    stubGeolocation((onSuccess) => {
      onSuccess({ coords: { longitude: 16.4, latitude: 48.2 } } as GeolocationPosition);
    });
    render(<App />);
    await userEvent.click(screen.getAllByRole('button', { name: /Meinen Standort/ })[0]);
    await waitFor(() => expect(searches[0]).toMatchObject({ lon: 16.4, lat: 48.2 }));
  });

  it('ersetzt angefangene Eingaben im Suchfeld auch beim zweiten Mal', async () => {
    stubGeolocation((onSuccess) => {
      onSuccess({ coords: { longitude: 16.4, latitude: 48.2 } } as GeolocationPosition);
    });
    render(<App />);
    const input = screen.getByRole('combobox') as HTMLInputElement;
    await userEvent.click(screen.getAllByRole('button', { name: /Meinen Standort/ })[0]);
    expect(input.value).toBe('Mein Standort');

    await userEvent.clear(input);
    await userEvent.type(input, 'Wie');
    await userEvent.click(screen.getAllByRole('button', { name: /Meinen Standort/ })[0]);
    expect(input.value).toBe('Mein Standort');
  });

  it('erklärt, was bei verweigertem Standort zu tun ist', async () => {
    stubGeolocation((_onSuccess, onFailure) => {
      onFailure!({ code: 1 } as GeolocationPositionError);
    });
    render(<App />);
    await userEvent.click(screen.getAllByRole('button', { name: /Meinen Standort/ })[0]);
    expect(await screen.findByText(/Standort ist nicht freigegeben/)).toBeTruthy();
    expect(searches).toEqual([]);
  });
});

describe('Einzelansicht', () => {
  it('zeigt Sperre, Wasserqualität, Temperatur und Datenquelle', async () => {
    const entry = createEntry({
      name: 'Attersee, Litzlberg',
      closure: { reason: 'Blaualgen' },
      ratings: [
        { year: 2025, code: 'A', label: 'ausgezeichnet' },
        { year: 2024, code: 'B', label: 'gut' },
      ],
      measurements: [
        {
          date: '2026-08-20',
          temperatureC: 22.4,
          visibilityM: null,
          enterococci: '< 15 KBE/100ml',
          eColi: null,
        },
      ],
    });
    answerWith(createResponse([entry]));
    const user = await searchForSeewalchen();
    expect(await screen.findByText('Gesperrt')).toBeTruthy(); // schon in der Liste
    await user.click(screen.getByText('Attersee, Litzlberg'));

    expect(screen.getByRole('alert').textContent).toContain('Blaualgen');
    expect(screen.getByText('ausgezeichnet')).toBeTruthy();
    expect(screen.getByText(/2024 gut/)).toBeTruthy();
    expect(screen.getByText(/22,4 °C, gemessen am 20.08.2026/)).toBeTruthy();
    expect(screen.getByText('< 15 KBE/100ml')).toBeTruthy();
    expect(screen.getByText(/Stand 14.12.2026, importiert am 15.12.2026/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Zur Liste' }));
    expect(screen.queryByText('Wasserqualität')).toBeNull();
  });

  it('nennt fehlende Angaben "unbekannt" und "keine Daten"', async () => {
    answerWith(createResponse([createEntry({ name: 'Steg', kind: 'zugang' })]));
    const user = await searchForSeewalchen();
    await user.click(await screen.findByText('Steg'));
    expect(screen.getByText('unbekannt')).toBeTruthy();
    expect(screen.getByText('keine Daten')).toBeTruthy();
  });
});

describe('Einstellungen', () => {
  it('ändern die Suche und bleiben gespeichert', async () => {
    const user = await searchForSeewalchen();
    await waitFor(() => expect(searches).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
    await user.click(screen.getByRole('radio', { name: /Alle Gewässer/ }));
    await user.click(screen.getByRole('checkbox', { name: /Fluss/ }));
    await waitFor(() => expect(searches).toHaveLength(3));
    expect(searches[2]).toMatchObject({ officialOnly: false, waterTypes: ['see'] });

    // App schließen und neu öffnen
    cleanup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
    const allWater = screen.getByRole('radio', { name: /Alle Gewässer/ }) as HTMLInputElement;
    expect(allWater.checked).toBe(true);
  });

  it('blenden die Temperatur aus', async () => {
    localStorage.setItem('badestellen-finder.settings', '{"showTemperature":false}');
    const measurement = {
      date: '2026-08-20', temperatureC: 22.4, visibilityM: null, enterococci: null, eColi: null,
    };
    answerWith(createResponse([createEntry({ name: 'Litzlberg', measurements: [measurement] })]));
    await searchForSeewalchen();
    await screen.findByText('Litzlberg');
    expect(screen.queryByText('22,4 °C')).toBeNull();
  });

  it('zeigen die Server-Adresse nur in der Android-App', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    expect(screen.queryByText('Server')).toBeNull();
  });
});
