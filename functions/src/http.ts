/** Aufrufe externer Dienste (AGES, Overpass, Photon, Valhalla) */
import { USER_AGENT } from './config.js';

/**
 * Ruft einen externen Dienst auf. Jede Anfrage nennt die allgemeine Kennung
 * der App und bricht nach timeoutMs Millisekunden ab, damit ein hängender
 * Dienst die Suche oder den Import nicht endlos aufhält.
 */
export function fetchExternal(
  url: string | URL,
  timeoutMs: number,
  options: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: BodyInit } = {},
): Promise<Response> {
  return fetch(url, {
    method: options.method ?? 'GET',
    headers: { 'User-Agent': USER_AGENT, ...options.headers },
    body: options.body,
    signal: AbortSignal.timeout(timeoutMs),
  });
}
