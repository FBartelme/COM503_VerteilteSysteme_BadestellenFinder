/** Auswertung der OSM-Attribute */
import { describe, expect, it } from 'vitest';
import { describeAccess, isOpenGate, isWalkable, obstacleKind } from '../../src/osm/tags.js';

describe('describeAccess', () => {
  it('unterscheidet frei, eingeschränkt, gesperrt und unbekannt', () => {
    expect(describeAccess({ access: 'yes' }).access).toBe('frei');
    expect(describeAccess({ access: 'customers' }).access).toBe('eingeschraenkt');
    expect(describeAccess({ access: 'permit' }).access).toBe('eingeschraenkt');
    expect(describeAccess({ access: 'private' }).access).toBe('gesperrt');
    expect(describeAccess({}).access).toBe('unbekannt');
  });
  it('gibt der Angabe für Fußgänger den Vorrang', () => {
    expect(describeAccess({ access: 'private', foot: 'yes' }).access).toBe('frei');
    expect(describeAccess({ access: 'yes', foot: 'no' }).access).toBe('gesperrt');
  });
  it('weist auf Eintrittsgeld hin', () => {
    expect(describeAccess({ access: 'yes', fee: 'yes' }).accessNote).toContain('kostenpflichtig');
    expect(describeAccess({ access: 'yes', fee: 'no' }).accessNote).not.toContain('kostenpflichtig');
  });
});

describe('isWalkable', () => {
  it('erlaubt Fußwege und kleine Straßen', () => {
    expect(isWalkable({ highway: 'footway' })).toBe(true);
    expect(isWalkable({ highway: 'residential' })).toBe(true);
  });
  it('verbietet Autobahnen, Brücken, Tunnel und Privatwege', () => {
    expect(isWalkable({ highway: 'motorway' })).toBe(false);
    expect(isWalkable({ highway: 'path', bridge: 'yes' })).toBe(false);
    expect(isWalkable({ highway: 'path', tunnel: 'yes' })).toBe(false);
    expect(isWalkable({ highway: 'path', access: 'private' })).toBe(false);
    expect(isWalkable({ highway: 'service', service: 'driveway' })).toBe(false);
  });
  it('erlaubt Radwege nur, wenn sie für Fußgänger freigegeben sind', () => {
    expect(isWalkable({ highway: 'cycleway' })).toBe(false);
    expect(isWalkable({ highway: 'cycleway', foot: 'designated' })).toBe(true);
  });
});

describe('Hindernisse', () => {
  it('unterscheidet feste Hindernisse und Zäune', () => {
    expect(obstacleKind({ building: 'house' })).toBe('fest');
    expect(obstacleKind({ railway: 'rail' })).toBe('fest');
    expect(obstacleKind({ highway: 'trunk_link' })).toBe('fest');
    expect(obstacleKind({ barrier: 'fence' })).toBe('zaun');
    expect(obstacleKind({ highway: 'path' })).toBeNull();
  });
  it('ignoriert Gleise auf Brücken und in Tunneln', () => {
    expect(obstacleKind({ railway: 'rail', bridge: 'yes' })).toBeNull();
    expect(obstacleKind({ railway: 'rail', tunnel: 'yes' })).toBeNull();
  });
  it('erkennt offene und verschlossene Tore', () => {
    expect(isOpenGate({ barrier: 'gate' })).toBe(true);
    expect(isOpenGate({ barrier: 'gate', locked: 'yes' })).toBe(false);
    expect(isOpenGate({ barrier: 'gate', access: 'private' })).toBe(false);
  });
});
