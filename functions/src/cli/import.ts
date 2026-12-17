/**
 * Startet die Datenimporte von Hand, da die Emulatoren zeitgesteuerte
 * Funktionen nicht selbst auslösen.
 * Aufruf: npm run import -- [ages|osm|all]
 */
import { initializeApp } from 'firebase-admin/app';

// Dieses Skript schreibt ausschließlich in die lokalen Emulatoren
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= '127.0.0.1:9199';

const projectId = 'demo-badestellen-finder';
initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` });

// Erst nach dem Setzen der Umgebungsvariablen laden
const { Store } = await import('../data/store.js');
const { importAges, importOsm } = await import('../imports/run.js');

const target = process.argv[2] ?? 'all';
if (!['ages', 'osm', 'all'].includes(target)) {
  console.error('Aufruf: npm run import -- [ages|osm|all]');
  process.exit(1);
}

const store = new Store();

/** Gibt eine Meldung mit der aktuellen Uhrzeit aus */
function log(message: string): void {
  const time = new Date().toLocaleTimeString('de-AT');
  console.log(`${time} ${message}`);
}

// AGES zuerst, weil der OSM-Import die Badestellen für die Zuordnung braucht
if (target !== 'osm') await importAges(store, log);
if (target !== 'ages') await importOsm(store, log);
