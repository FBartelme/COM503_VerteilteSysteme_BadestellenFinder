/**
 * Feste Werte, die App und Backend gleichermaßen brauchen. Sie stehen nur hier,
 * damit beide Seiten immer mit denselben Zahlen rechnen.
 */

/** Suchradius laut Konzept: 5 km Luftlinie */
export const SEARCH_RADIUS_M = 5000;

/** Grobe Grenzen von Österreich in Grad. Startpunkte außerhalb lehnt das Backend ab. */
export const AUSTRIA = { south: 46.3, north: 49.1, west: 9.4, east: 17.2 };
