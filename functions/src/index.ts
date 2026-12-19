/** Einstiegspunkt der Cloud Functions */
import { initializeApp } from 'firebase-admin/app';
import { logger } from 'firebase-functions';
import { onRequest, type Request } from 'firebase-functions/https';
import { setGlobalOptions } from 'firebase-functions/options';
import { defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/scheduler';
import { REGION } from './config.js';
import { Store } from './data/store.js';
import { importAges, importOsm } from './imports/run.js';
import { RateLimiter } from './rateLimit.js';
import { findPlaces, placeQuerySchema } from './search/places.js';
import { search as runSearch, searchRequestSchema } from './search/search.js';
import { ValhallaClient } from './search/valhalla.js';
import type { ApiError, Place, SearchResponse } from './shared/api.js';

initializeApp();
// Die Obergrenze schützt vor unerwartet hohen Kosten
setGlobalOptions({ region: REGION, maxInstances: 10 });

/** Adresse des eigenen Valhalla-Dienstes, siehe functions/.env.* */
const valhallaUrl = defineString('VALHALLA_URL');

type Response = Parameters<Parameters<typeof onRequest>[0]>[1];

/** Höchstens 30 Suchen pro Minute und Absender. Ein Mensch braucht weit weniger. */
const searchLimiter = new RateLimiter(30, 60_000);
/** Die Ortssuche fragt beim Tippen öfter, daher höchstens 60 Anfragen pro Minute */
const placesLimiter = new RateLimiter(60, 60_000);

/** Antwortet mit einer Fehlermeldung, die die App anzeigen kann */
function fail(response: Response, status: number, error: string): void {
  const body: ApiError = { error };
  response.status(status).json(body);
}

/** Lässt nur die vorgesehene HTTP-Methode zu. Bei false ist die Antwort schon gesendet. */
function allowMethod(request: Request, response: Response, method: 'GET' | 'POST'): boolean {
  // Standortdaten dürfen in keinem Zwischenspeicher landen
  response.set('Cache-Control', 'no-store');
  if (request.method === method) return true;
  response.set('Allow', method);
  fail(response, 405, `Nur ${method} ist erlaubt.`);
  return false;
}

/**
 * Zählt die Anfrage und lehnt sie ab, wenn der Absender zu viele gestellt hat.
 * Absender ist die IP-Adresse. Sie wird nur im Arbeitsspeicher gezählt und
 * nach einer Minute verworfen. Bei false ist die Antwort schon gesendet.
 */
function allowRate(request: Request, response: Response, limiter: RateLimiter): boolean {
  const sender = request.ip ?? 'unbekannt';
  if (limiter.allow(sender)) return true;
  response.set('Retry-After', String(limiter.secondsUntilReset(sender)));
  fail(response, 429, 'Zu viele Anfragen. Bitte kurz warten und erneut versuchen.');
  return false;
}

/**
 * POST /api/search: Einstiege im Umkreis mit Gehzeiten und zwei Routen.
 * Standort und Filter werden weder gespeichert noch protokolliert.
 */
export const search = onRequest(
  { memory: '512MiB', timeoutSeconds: 60 },
  async (request, response) => {
    if (!allowMethod(request, response, 'POST')) return;
    if (!allowRate(request, response, searchLimiter)) return;
    const input = searchRequestSchema.safeParse(request.body);
    if (!input.success) {
      fail(response, 400, 'Ungültige Anfrage. Der Startpunkt muss in Österreich liegen.');
      return;
    }
    try {
      const routing = new ValhallaClient(valhallaUrl.value());
      const result: SearchResponse = await runSearch(input.data, new Store(), routing);
      response.json(result);
    } catch (error) {
      logger.error('Suche fehlgeschlagen', error);
      fail(response, 500, 'Die Suche ist derzeit nicht möglich.');
    }
  },
);

/** GET /api/places?q=...: Vorschläge für die Ortseingabe */
export const places = onRequest(async (request, response) => {
  if (!allowMethod(request, response, 'GET')) return;
  if (!allowRate(request, response, placesLimiter)) return;
  const query = placeQuerySchema.safeParse(request.query.q);
  if (!query.success) {
    fail(response, 400, 'Bitte zwischen 2 und 100 Zeichen eingeben.');
    return;
  }
  try {
    const result: Place[] = await findPlaces(query.data);
    response.json(result);
  } catch (error) {
    logger.error('Ortssuche fehlgeschlagen', error);
    fail(response, 502, 'Die Ortssuche ist derzeit nicht erreichbar.');
  }
});

/** AGES-Daten: in der Badesaison (Mai bis September) täglich um 5 Uhr */
export const importAgesDaily = onSchedule(
  {
    schedule: '0 5 * 5-9 *',
    timeZone: 'Europe/Vienna',
    timeoutSeconds: 300,
    memory: '512MiB',
    retryCount: 3,
  },
  async () => {
    await importAges(new Store(), (message) => logger.info(message));
  },
);

/**
 * OSM-Daten: einmal pro Woche, montags um 3 Uhr. Scheitert der Abruf, weil der
 * öffentliche Server ausgelastet ist, wird er bis zu dreimal fortgesetzt.
 */
export const importOsmWeekly = onSchedule(
  {
    schedule: '0 3 * * 1',
    timeZone: 'Europe/Vienna',
    timeoutSeconds: 1800,
    memory: '2GiB',
    retryCount: 3,
    minBackoffSeconds: 1800,
  },
  async () => {
    await importOsm(new Store(), (message) => logger.info(message));
  },
);
