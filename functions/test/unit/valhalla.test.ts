/**
 * Prüft die Anbindung von Valhalla gegen einen kleinen Testserver, der echte
 * HTTP-Anfragen annimmt und sich wie Valhalla verhält.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { encodePolyline6 } from '../../src/geo/polyline.js';
import { ValhallaClient } from '../../src/search/valhalla.js';
import type { LonLat } from '../../src/shared/api.js';

const START: LonLat = [13.5, 47.9];

interface Location {
  lat: number;
  lon: number;
}
interface Answer {
  status: number;
  body: unknown;
}

let server: Server | undefined;
afterEach(() => server?.close());

/** Startet den Testserver. "answer" bestimmt die Antwort auf jede Anfrage. */
async function startServer(answer: (path: string, body: any) => Answer): Promise<ValhallaClient> {
  server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const { status, body } = answer(request.url ?? '', JSON.parse(text));
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return new ValhallaClient(`http://127.0.0.1:${port}`);
}

/** Erfolgreiche Matrix: Die Gehzeit ergibt sich aus dem Breitengrad des Ziels */
function matrixAnswer(targets: Location[]): Answer {
  const row = targets.map((target, index) => ({
    to_index: index,
    time: Math.round(target.lat * 100),
    distance: 1.5,
  }));
  return { status: 200, body: { sources_to_targets: [row], targets } };
}

/** Erzeugt beliebig viele Ziele mit verschiedenen Breitengraden */
function createTargets(count: number): LonLat[] {
  const targets: LonLat[] = [];
  for (let i = 0; i < count; i++) targets.push([13.5, i / 100]);
  return targets;
}

describe('Gehzeiten (Matrix)', () => {
  it('verteilt viele Ziele auf mehrere Anfragen und behält die Reihenfolge', async () => {
    const groupSizes: number[] = [];
    const client = await startServer((_path, body) => {
      groupSizes.push(body.targets.length);
      return matrixAnswer(body.targets);
    });
    const result = await client.matrix(START, createTargets(120));

    expect(groupSizes.sort()).toEqual([20, 50, 50]);
    expect(result).toMatchObject({ failedRequests: 0, totalRequests: 3 });
    const seconds = result.cells.map((cell) => (cell?.reachable ? cell.seconds : null));
    expect(seconds).toEqual(createTargets(120).map((_target, index) => index));
  });

  it('fragt nach Fußwegen, meidet Fähren und rechnet Kilometer in Meter um', async () => {
    let sent: any;
    const client = await startServer((path, body) => {
      sent = { path, ...body };
      return matrixAnswer(body.targets);
    });
    const { cells } = await client.matrix(START, [[13.6, 47.8]]);
    expect(sent).toMatchObject({
      path: '/sources_to_targets',
      costing: 'pedestrian',
      costing_options: { pedestrian: { use_ferry: 0 } },
      sources: [{ lat: 47.9, lon: 13.5 }],
    });
    expect(cells[0]).toEqual({ reachable: true, seconds: 4780, meters: 1500, end: [13.6, 47.8] });
  });

  it('findet ein unerreichbares Ziel, ohne die anderen zu verlieren', async () => {
    // Valhalla lehnt die ganze Anfrage ab, sobald ein Ziel keinen Weg in der Nähe hat
    const client = await startServer((_path, body) => {
      const hasBadTarget = body.targets.some((target: Location) => target.lat === 0.03);
      if (hasBadTarget) return { status: 400, body: { error_code: 171 } };
      return matrixAnswer(body.targets);
    });
    const result = await client.matrix(START, createTargets(6));
    const reachable = result.cells.map((cell) => cell?.reachable);
    expect(reachable).toEqual([true, true, true, false, true, true]);
    expect(result.failedRequests).toBe(0);
  });

  it('erkennt Ziele ohne Gehzeit als nicht erreichbar', async () => {
    const client = await startServer(() => ({
      status: 200,
      body: { sources_to_targets: [[{ to_index: 0, time: null, distance: null }]] },
    }));
    const { cells } = await client.matrix(START, createTargets(1));
    expect(cells).toEqual([{ reachable: false }]);
  });

  it('behält bei einem Teilausfall die übrigen Gehzeiten', async () => {
    const client = await startServer((_path, body) => {
      const isSecondGroup = body.targets[0].lat === 0.5;
      if (isSecondGroup) return { status: 500, body: {} };
      return matrixAnswer(body.targets);
    });
    const result = await client.matrix(START, createTargets(60));
    expect(result).toMatchObject({ failedRequests: 1, totalRequests: 2 });
    expect(result.cells).toHaveLength(60);
    expect(result.cells[49]).toMatchObject({ reachable: true });
    expect(result.cells[50]).toBeUndefined();
  });

  it('meldet einen Ausfall, wenn der Dienst gar nicht läuft', async () => {
    const client = new ValhallaClient('http://127.0.0.1:1');
    const result = await client.matrix(START, createTargets(2));
    expect(result).toEqual({ cells: [undefined, undefined], failedRequests: 1, totalRequests: 1 });
  });
});

describe('Route', () => {
  it('liefert den Wegverlauf in GeoJSON-Reihenfolge', async () => {
    const line: LonLat[] = [START, [13.51, 47.91]];
    const client = await startServer(() => {
      const summary = { time: 600, length: 0.8 };
      return { status: 200, body: { trip: { summary, legs: [{ shape: encodePolyline6(line) }] } } };
    });
    const route = await client.route(START, [13.51, 47.91]);
    expect(route).toEqual({ seconds: 600, meters: 800, coordinates: line });
  });

  it('meldet einen Fehler, wenn kein Weg gefunden wird', async () => {
    const client = await startServer(() => ({ status: 400, body: { error_code: 442 } }));
    await expect(client.route(START, START)).rejects.toThrow('kein Weg');
  });
});
