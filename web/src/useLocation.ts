/** Fragt den Standort des Geräts ab, aber nur auf ausdrücklichen Wunsch */
import { useState } from 'react';
import type { LonLat } from '@shared/api';

/** Nach dieser Zeit wird die Abfrage abgebrochen (15 Sekunden) */
const TIMEOUT_MS = 15_000;

/**
 * Liefert eine Funktion, die den Standort ermittelt und an onFound übergibt.
 * Der Standort wird nicht gespeichert.
 */
export function useLocation(onFound: (position: LonLat) => void) {
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Wird aufgerufen, sobald das Gerät seinen Standort kennt */
  function handleSuccess({ coords }: GeolocationPosition) {
    setLocating(false);
    onFound([coords.longitude, coords.latitude]);
  }

  /** Wird aufgerufen, wenn der Standort verweigert wurde oder nicht zu ermitteln ist */
  function handleFailure(cause: GeolocationPositionError) {
    setLocating(false);
    if (cause.code === 1) {
      // 1 = PERMISSION_DENIED
      setError('Der Standort ist nicht freigegeben. Du kannst stattdessen einen Ort eingeben.');
    } else {
      setError('Der Standort konnte nicht ermittelt werden. Bitte gib einen Ort ein.');
    }
  }

  /** Startet die Abfrage */
  function locate() {
    if (!navigator.geolocation) {
      setError('Dieses Gerät unterstützt keine Standortabfrage.');
      return;
    }
    setError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(handleSuccess, handleFailure, {
      enableHighAccuracy: true,
      timeout: TIMEOUT_MS,
    });
  }

  return { locating, error, locate, clearError: () => setError(null) };
}
