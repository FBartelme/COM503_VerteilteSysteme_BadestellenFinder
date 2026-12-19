/** Begrenzung der Anfragen pro Absender */
import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../../src/rateLimit.js';

describe('RateLimiter', () => {
  it('erlaubt Anfragen bis zur Grenze und lehnt danach ab', () => {
    const limiter = new RateLimiter(3, 60_000);
    expect(limiter.allow('a', 0)).toBe(true);
    expect(limiter.allow('a', 1)).toBe(true);
    expect(limiter.allow('a', 2)).toBe(true);
    expect(limiter.allow('a', 3)).toBe(false);
  });

  it('zählt jeden Absender getrennt', () => {
    const limiter = new RateLimiter(1, 60_000);
    expect(limiter.allow('a', 0)).toBe(true);
    expect(limiter.allow('b', 0)).toBe(true);
    expect(limiter.allow('a', 1)).toBe(false);
  });

  it('beginnt im nächsten Zeitfenster von vorn', () => {
    const limiter = new RateLimiter(1, 60_000);
    expect(limiter.allow('a', 0)).toBe(true);
    expect(limiter.allow('a', 59_999)).toBe(false);
    expect(limiter.allow('a', 60_000)).toBe(true);
  });

  it('nennt die Wartezeit bis zum nächsten Zeitfenster in ganzen Sekunden', () => {
    const limiter = new RateLimiter(1, 60_000);
    limiter.allow('a', 0);
    expect(limiter.secondsUntilReset('a', 10_500)).toBe(50);
    expect(limiter.secondsUntilReset('a', 70_000)).toBe(0);
    expect(limiter.secondsUntilReset('unbekannt', 0)).toBe(0);
  });

  it('räumt abgelaufene Zähler auf und zählt danach richtig weiter', () => {
    const limiter = new RateLimiter(1, 1000);
    for (let i = 0; i < 1500; i += 1) limiter.allow(`absender-${i}`, 0);
    // Alle Zähler sind abgelaufen und werden bei dieser Anfrage gelöscht
    expect(limiter.allow('absender-0', 5000)).toBe(true);
    expect(limiter.allow('absender-0', 5001)).toBe(false);
  });
});
