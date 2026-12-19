/** Führt die Suche aus, sobald sich Startpunkt oder Filter ändern */
import { useEffect, useState } from 'react';
import type { LonLat, SearchResponse, WaterType } from '@shared/api';
import { searchEntries } from '../services/api';

/** Zustand der Suche für die Anzeige */
interface SearchState {
  result: SearchResponse | null;
  loading: boolean;
  error: string | null;
  /** Wiederholt die letzte Suche nach einem Fehler */
  retry: () => void;
}

/** Startet bei jeder Änderung eine neue Suche und liefert deren Zustand */
export function useSearch(
  start: LonLat | null,
  officialOnly: boolean,
  waterTypes: WaterType[],
): SearchState {
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Zähler: Wird er erhöht, läuft die Suche erneut */
  const [attempt, setAttempt] = useState(0);

  // Läuft bei jeder Änderung der Werte, die am Ende in eckigen Klammern stehen
  useEffect(() => {
    if (!start) return;
    const [lon, lat] = start;
    // Damit lässt sich die Suche abbrechen, wenn eine neuere sie ersetzt
    const controller = new AbortController();

    /** Schickt die Suche ab und übernimmt das Ergebnis oder den Fehler */
    async function runSearch() {
      setLoading(true);
      setError(null);
      try {
        const request = { lon, lat, officialOnly, waterTypes };
        const response = await searchEntries(request, controller.signal);
        if (controller.signal.aborted) return;
        setResult(response);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setResult(null);
        setError((cause as Error).message);
      }
      setLoading(false);
    }

    runSearch();
    return () => controller.abort();
  }, [start, officialOnly, waterTypes, attempt]);

  return { result, loading, error, retry: () => setAttempt(attempt + 1) };
}
