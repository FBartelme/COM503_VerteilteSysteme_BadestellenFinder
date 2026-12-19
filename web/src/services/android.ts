/**
 * Besonderheiten der Android-App. Capacitor verpackt die Web-App in eine
 * Android-App. Im normalen Browser haben diese Funktionen keine Wirkung.
 */
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef } from 'react';

/** Läuft die Oberfläche gerade in der Android-App (und nicht im Browser)? */
export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Reagiert auf die Zurück-Taste von Android. onBack schließt eine offene Ansicht
 * und liefert dann true. Bei false war nichts offen, und die App wird verlassen.
 */
export function useBackButton(onBack: () => boolean): void {
  // Die Taste wird nur einmal angemeldet. Über die Referenz ruft sie trotzdem
  // immer die aktuelle Funktion auf.
  const currentHandler = useRef(onBack);
  currentHandler.current = onBack;

  // Taste beim Start der App an- und beim Beenden wieder abmelden
  useEffect(() => {
    if (!isAndroidApp()) return;
    const listener = NativeApp.addListener('backButton', () => {
      const wasHandled = currentHandler.current();
      if (!wasHandled) NativeApp.exitApp();
    });
    return () => {
      listener.then((handle) => handle.remove());
    };
  }, []);
}
