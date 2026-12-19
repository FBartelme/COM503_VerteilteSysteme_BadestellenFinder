// @vitest-environment jsdom
/** Besonderheiten der Android-App: Server-Adresse und Anfragen über Android */
import { CapacitorHttp } from '@capacitor/core';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isServerReachable, searchEntries, suggestPlaces } from '../src/services/api';
import { getServerUrl, normalizeServerUrl, saveServerUrl } from '../src/services/server';
import { AboutSection, ServerSettings, SettingsView } from '../src/components/SettingsView';
import { DEFAULT_SETTINGS } from '../src/services/settings';
import { createResponse } from './sampleData';

// Den Tests vorspielen, dass sie in der Android-App laufen
vi.mock('../src/services/android', () => ({ isAndroidApp: () => true }));
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { request: vi.fn() } }));
const request = vi.mocked(CapacitorHttp.request);

/** Antwort, wie Android sie liefert */
function androidResponse(status: number, data: unknown) {
  return { status, data, headers: {}, url: '' };
}

beforeEach(() => {
  localStorage.clear();
  request.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs(); // Werte aus vi.stubEnv zurücksetzen
});

describe('normalizeServerUrl', () => {
  it('ergänzt Protokoll und Port für den eigenen Rechner', () => {
    expect(normalizeServerUrl('192.168.0.10')).toBe('http://192.168.0.10:5000');
    expect(normalizeServerUrl(' 192.168.0.10:8000/ ')).toBe('http://192.168.0.10:8000');
  });
  it('lässt vollständige Adressen unverändert', () => {
    expect(normalizeServerUrl('https://projekt.web.app/')).toBe('https://projekt.web.app');
  });
  it('lehnt unbrauchbare Eingaben ab', () => {
    expect(normalizeServerUrl('')).toBeNull();
    expect(normalizeServerUrl('http://')).toBeNull();
    expect(normalizeServerUrl('kein server')).toBeNull();
  });
});

describe('Anfragen der Android-App', () => {
  const search = { lat: 47.9, lon: 13.5, officialOnly: true, waterTypes: [] };

  it('gehen an die gespeicherte Adresse', async () => {
    saveServerUrl('http://192.168.0.10:5000');
    const answer = createResponse([]);
    request.mockResolvedValue(androidResponse(200, answer));
    expect(await searchEntries(search, new AbortController().signal)).toEqual(answer);
    expect(request.mock.calls[0][0]).toMatchObject({
      url: 'http://192.168.0.10:5000/api/search',
      method: 'POST',
      data: search,
    });
  });

  it('warten nur kurz auf die Verbindung, aber länger auf das Ergebnis', async () => {
    request.mockResolvedValue(androidResponse(200, createResponse([])));
    await searchEntries(search, new AbortController().signal);
    const { connectTimeout, readTimeout } = request.mock.calls[0][0];
    expect(connectTimeout).toBeLessThanOrEqual(10_000);
    expect(readTimeout).toBeGreaterThanOrEqual(30_000);
  });

  it('verstehen auch Antworten, die als Text ankommen', async () => {
    request.mockResolvedValue(androidResponse(200, '[]'));
    expect(await suggestPlaces('Wien', new AbortController().signal)).toEqual([]);
  });

  it('verweisen bei fehlender Verbindung auf die Einstellungen', async () => {
    request.mockRejectedValue(new Error('timeout'));
    const promise = searchEntries(search, new AbortController().signal);
    await expect(promise).rejects.toThrow('Adresse in den Einstellungen');
  });

  it('erkennen, ob wirklich das Backend antwortet', async () => {
    request.mockResolvedValue(androidResponse(400, { error: 'Bitte zwischen 2 und 100 Zeichen' }));
    expect(await isServerReachable('http://a')).toBe(true);
    request.mockResolvedValue(androidResponse(200, '<html>Router</html>'));
    expect(await isServerReachable('http://a')).toBe(false);
    request.mockRejectedValue(new Error('timeout'));
    expect(await isServerReachable('http://a')).toBe(false);
  });
});

describe('Eingabe der Server-Adresse', () => {
  it('speichert die Adresse und meldet die Verbindung', async () => {
    request.mockResolvedValue(androidResponse(400, { error: 'zu kurz' }));
    render(<ServerSettings />);
    await userEvent.type(screen.getByRole('textbox'), '192.168.0.10');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und testen' }));
    expect(await screen.findByText(/Verbunden/)).toBeTruthy();
    expect(getServerUrl()).toBe('http://192.168.0.10:5000');
  });

  it('speichert keine ungültige Adresse', async () => {
    render(<ServerSettings />);
    await userEvent.type(screen.getByRole('textbox'), 'kein server');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und testen' }));
    expect(await screen.findByText(/keine gültige Adresse/)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });
});

describe('Version für den Play Store', () => {
  it('blendet die Server-Adresse aus und nutzt nur die eingebaute Adresse', () => {
    vi.stubEnv('VITE_STORE_BUILD', 'true');
    saveServerUrl('http://192.168.0.10:5000');
    render(<SettingsView settings={DEFAULT_SETTINGS} onChange={() => {}} />);
    expect(screen.queryByText('Speichern und testen')).toBeNull();
    // In den Tests ist keine Adresse eingebaut, die gespeicherte gilt trotzdem nicht
    expect(getServerUrl()).toBe('');
  });

  it('zeigt die Server-Adresse in der Version für das WLAN', () => {
    render(<SettingsView settings={DEFAULT_SETTINGS} onChange={() => {}} />);
    expect(screen.getByText('Speichern und testen')).toBeTruthy();
  });
});

describe('Über die App', () => {
  it('verlinkt die Datenschutzerklärung auf dem Server', () => {
    saveServerUrl('http://192.168.0.10:5000');
    render(<AboutSection />);
    const link = screen.getByRole('link', { name: 'Datenschutzerklärung' });
    expect(link.getAttribute('href')).toBe('http://192.168.0.10:5000/datenschutz.html');
  });

  it('zeigt den Link für Rückmeldungen nur, wenn eine https-Adresse eingebaut ist', () => {
    render(<AboutSection />);
    expect(screen.queryByRole('link', { name: 'Rückmeldung geben' })).toBeNull();
    cleanup();

    vi.stubEnv('VITE_FEEDBACK_URL', 'https://forms.example.org/badestellen');
    render(<AboutSection />);
    const link = screen.getByRole('link', { name: 'Rückmeldung geben' });
    expect(link.getAttribute('href')).toBe('https://forms.example.org/badestellen');
  });
});
