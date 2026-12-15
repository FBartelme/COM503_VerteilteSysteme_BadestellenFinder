/** Eingabefeld für Orte mit Vorschlägen während der Eingabe */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import type { Place } from '@shared/api';
import { suggestPlaces } from './api';
import { Icon } from './Icons';

interface Props {
  /** Bezeichnung des aktuellen Startpunkts */
  label: string;
  onSelect: (place: Place) => void;
}

export function PlaceSearch({ label, onSelect }: Props) {
  const [text, setText] = useState(label);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  /** Nur nach einer Eingabe suchen, nicht wenn der Text von außen gesetzt wird */
  const [typed, setTyped] = useState(false);
  const listId = useId();

  // Wird der Startpunkt anderswo gewählt (Karte, Standort), den Text anpassen
  useEffect(() => {
    setText(label);
    setTyped(false);
    setPlaces(null);
    setError(null);
  }, [label]);

  useEffect(() => {
    const query = text.trim();
    if (!typed || query.length < 2) {
      setPlaces(null);
      return;
    }
    const controller = new AbortController();
    // Kurz warten, damit nicht jeder Tastendruck eine Anfrage auslöst
    const timer = setTimeout(async () => {
      try {
        const result = await suggestPlaces(query, controller.signal);
        setPlaces(result);
        setActive(0);
        setError(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setPlaces(null);
        setError((cause as Error).message);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, typed]);

  function choose(place: Place) {
    setText(place.name);
    setTyped(false);
    setPlaces(null);
    onSelect(place);
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape') setPlaces(null);
    if (!places?.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((active + step + places.length) % places.length);
    }
    if (event.key === 'Enter') choose(places[active]!);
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
        aria-activedescendant={open && places.length ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Standort oder Zielort suchen"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setTyped(true);
        }}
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
              aria-selected={index === active}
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
