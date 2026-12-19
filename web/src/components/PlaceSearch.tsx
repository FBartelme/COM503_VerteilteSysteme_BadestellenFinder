/** Eingabefeld für Orte mit Vorschlägen während der Eingabe */
import { useEffect, useId, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { LonLat, Place } from '@shared/api';
import { suggestPlaces } from '../services/api';
import { Icon } from './Icons';

/** So lange wird nach dem letzten Tastendruck gewartet, bevor gesucht wird */
const TYPING_PAUSE_MS = 300;
/** Kürzere Eingaben lösen keine Suche aus */
const MIN_LENGTH = 2;

interface Props {
  /** Bezeichnung des aktuellen Startpunkts */
  label: string;
  /** Koordinaten des aktuellen Startpunkts, null solange keiner gewählt ist */
  position: LonLat | null;
  onSelect: (place: Place) => void;
}

/** Eingabefeld, das mit der Maus, dem Finger und der Tastatur bedienbar ist */
export function PlaceSearch({ label, position, onSelect }: Props) {
  const [text, setText] = useState(label);
  /** Gefundene Vorschläge. null bedeutet: Die Liste ist geschlossen. */
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Nummer des Vorschlags, der mit den Pfeiltasten gewählt ist */
  const [activeIndex, setActiveIndex] = useState(0);
  /** Nur nach einer Eingabe suchen, nicht wenn der Text von außen gesetzt wird */
  const [typed, setTyped] = useState(false);
  const listId = useId();

  // Wird der Startpunkt anderswo gewählt (Karte, Standort), den Text anpassen.
  // Auch auf die Position achten: Der neue Punkt kann dieselbe Bezeichnung haben.
  useEffect(() => {
    setText(label);
    setTyped(false);
    setPlaces(null);
    setError(null);
  }, [label, position]);

  // Vorschläge laden, sobald die Eingabe kurz pausiert
  useEffect(() => {
    const query = text.trim();
    if (!typed || query.length < MIN_LENGTH) {
      setPlaces(null);
      return;
    }
    const controller = new AbortController();

    /** Holt die Vorschläge zur aktuellen Eingabe */
    async function loadPlaces() {
      try {
        const found = await suggestPlaces(query, controller.signal);
        if (controller.signal.aborted) return; // Es wurde schon weitergetippt
        setPlaces(found);
        setActiveIndex(0);
        setError(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setPlaces(null);
        setError((cause as Error).message);
      }
    }

    const timer = setTimeout(loadPlaces, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, typed]);

  /** Übernimmt jede Änderung im Eingabefeld */
  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    setText(event.target.value);
    setTyped(true);
  }

  /** Übernimmt einen Vorschlag als Startpunkt und schließt die Liste */
  function choose(place: Place) {
    setText(place.name);
    setTyped(false);
    setPlaces(null);
    onSelect(place);
  }

  /** Bedienung mit Pfeiltasten, Eingabetaste und Escape */
  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      setPlaces(null);
      return;
    }
    if (places === null || places.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault(); // sonst springt der Cursor im Text
      const isLast = activeIndex === places.length - 1;
      setActiveIndex(isLast ? 0 : activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const isFirst = activeIndex === 0;
      setActiveIndex(isFirst ? places.length - 1 : activeIndex - 1);
    } else if (event.key === 'Enter') {
      choose(places[activeIndex]);
    }
  }

  const open = places !== null;
  return (
    <div className="place-search">
      <Icon name="search" />
      <input
        type="text"
        role="combobox"
        aria-label="Startort suchen"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && places.length > 0 ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off"
        placeholder="Standort oder Zielort suchen"
        value={text}
        onChange={handleInput}
        onFocus={(event) => event.target.select()}
        onBlur={() => setPlaces(null)}
        onKeyDown={handleKey}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Vorschläge">
          {places.map((place, index) => (
            <li
              key={`${place.name}${place.detail}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              // mousedown statt click: sonst schließt blur die Liste vorher
              onMouseDown={(event) => {
                event.preventDefault();
                choose(place);
              }}
            >
              <strong>{place.name}</strong>
              <span>{place.detail}</span>
            </li>
          ))}
          {places.length === 0 && <li className="empty">Kein Ort in Österreich gefunden</li>}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
