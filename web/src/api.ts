/** Aufrufe des eigenen Backends */
import { CapacitorHttp } from '@capacitor/core';
import type { ApiError, Place, SearchRequest, SearchResponse } from '@shared/api';
import { isAndroidApp } from './android';
import { getServerUrl } from './server';

/** So lange wartet die Android-App, bis sich der Server überhaupt meldet (8 Sekunden) */
const CONNECT_TIMEOUT_MS = 8_000;
/** So lange wartet sie danach auf die fertige Antwort (60 Sekunden) */
const READ_TIMEOUT_MS = 60_000;

/** Antwort des Backends, noch ungeprüft */
interface RawResponse {
  status: number;
  /** Inhalt der Antwort oder null, wenn er kein JSON ist */
  body: unknown;
}

/** Sucht Einstiege im Umkreis des Startpunkts */
export async function searchEntries(
  request: SearchRequest,
  signal: AbortSignal,
): Promise<SearchResponse> {
  const response = await send('POST', '/api/search', request, signal);
  return readBody<SearchResponse>(response);
}

/** Liefert Ortsvorschläge zur Eingabe */
export async function suggestPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const path = `/api/places?q=${encodeURIComponent(query)}`;
  const response = await send('GET', path, null, signal);
  return readBody<Place[]>(response);
}

/**
 * Prüft, ob unter der Adresse das Backend antwortet. Auf eine leere Ortssuche
 * reagiert es mit Status 400 und einer Fehlermeldung.
 */
export async function isServerReachable(serverUrl: string): Promise<boolean> {
  try {
    const response = await sendTo(`${serverUrl}/api/places`, 'GET', null);
    const error = (response.body as ApiError | null)?.error;
    return response.status === 400 && typeof error === 'string';
  } catch {
    return false;
  }
}

/** Schickt eine Anfrage an das Backend und übersetzt Verbindungsfehler */
async function send(
  method: 'GET' | 'POST',
  path: string,
  data: unknown,
  signal: AbortSignal,
): Promise<RawResponse> {
  try {
    return await sendTo(getServerUrl() + path, method, data, signal);
  } catch (error) {
    if (signal.aborted) throw error; // Abgebrochen, weil eine neuere Anfrage läuft
    if (isAndroidApp()) {
      throw new Error('Keine Verbindung zum Server. Bitte prüfe die Adresse in den Einstellungen.');
    }
    throw new Error('Keine Verbindung zum Server.');
  }
}

/** Schickt eine Anfrage auf dem Weg, der zur Umgebung passt */
async function sendTo(
  url: string,
  method: 'GET' | 'POST',
  data: unknown,
  signal?: AbortSignal,
): Promise<RawResponse> {
  if (isAndroidApp()) return sendWithAndroid(url, method, data);
  return sendWithBrowser(url, method, data, signal);
}

/** Anfrage über die normale Schnittstelle des Browsers */
async function sendWithBrowser(
  url: string,
  method: 'GET' | 'POST',
  data: unknown,
  signal?: AbortSignal,
): Promise<RawResponse> {
  const options: RequestInit = { method, signal };
  if (data !== null) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(data);
  }
  const response = await fetch(url, options);
  const text = await response.text();
  return { status: response.status, body: parseJson(text) };
}

/**
 * Anfrage über Android selbst. Die eingebettete Webseite dürfte keine fremde
 * Adresse ohne HTTPS aufrufen, der eigene Rechner im WLAN hat aber kein HTTPS.
 */
async function sendWithAndroid(
  url: string,
  method: 'GET' | 'POST',
  data: unknown,
): Promise<RawResponse> {
  const response = await CapacitorHttp.request({
    url,
    method,
    headers: data === null ? {} : { 'Content-Type': 'application/json' },
    data: data ?? undefined,
    connectTimeout: CONNECT_TIMEOUT_MS,
    readTimeout: READ_TIMEOUT_MS,
  });
  // Je nach Antwort liefert Android einen Text oder schon das fertige Objekt
  const body = typeof response.data === 'string' ? parseJson(response.data) : response.data;
  return { status: response.status, body };
}

/** Wandelt JSON-Text um. Bei ungültigem Text ist das Ergebnis null. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Liefert den Inhalt einer erfolgreichen Antwort, sonst die Fehlermeldung des Backends */
function readBody<T>({ status, body }: RawResponse): T {
  if (status === 200 && body !== null) return body as T;
  const message = (body as ApiError | null)?.error;
  throw new Error(message ?? 'Der Server antwortet nicht wie erwartet.');
}
