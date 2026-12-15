/** Aufrufe des eigenen Backends */
import type { ApiError, Place, SearchRequest, SearchResponse } from '@shared/api';

export async function searchEntries(
  request: SearchRequest,
  signal: AbortSignal,
): Promise<SearchResponse> {
  return call('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
}

export async function suggestPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  return call(`/api/places?q=${encodeURIComponent(query)}`, { signal });
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error; // Abgebrochen, weil eine neuere Anfrage läuft
    throw new Error('Keine Verbindung zum Server.');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    throw new Error((body as ApiError | null)?.error ?? 'Der Server antwortet nicht wie erwartet.');
  }
  return body as T;
}
