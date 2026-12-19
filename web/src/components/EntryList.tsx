/** Ergebnisliste. Sie funktioniert auch dann, wenn die Karte ausfällt. */
import { useEffect, useState } from 'react';
import type { ResultEntry, SearchResponse } from '@shared/api';
import { SEARCH_RADIUS_M } from '@shared/constants';
import {
  KIND_LABELS,
  formatDate,
  formatDistance,
  formatDuration,
  formatTemperature,
  latestTemperature,
  walkStatusText,
} from '../utils/format';
import { Icon } from './Icons';

/** So viele weitere Einträge erscheinen auf einmal */
const PAGE_SIZE = 20;

interface Props {
  result: SearchResponse;
  officialOnly: boolean;
  showTemperature: boolean;
  onSelect: (id: string) => void;
  onShowAll: () => void;
}

/** Liste mit den zwei schnellsten Einstiegen oben und allen weiteren darunter */
export function EntryList({ result, officialOnly, showTemperature, onSelect, onShowAll }: Props) {
  /** So viele weitere Einstiege sind gerade sichtbar */
  const [limit, setLimit] = useState(PAGE_SIZE);

  // Nach einer neuen Suche wieder mit der ersten Seite beginnen
  useEffect(() => setLimit(PAGE_SIZE), [result]);

  const best = result.entries.filter((entry) => entry.rank !== null);
  const others = result.entries.filter((entry) => entry.rank === null);
  const visibleOthers = others.slice(0, limit);

  return (
    <>
      <Notices result={result} officialOnly={officialOnly} />

      {result.entries.length === 0 && (
        <div className="empty-state">
          <p>
            Im Umkreis von {formatDistance(SEARCH_RADIUS_M)} wurde kein passender Einstieg gefunden.
          </p>
          {officialOnly && (
            <button type="button" className="primary" onClick={onShowAll}>
              Alle Gewässer anzeigen
            </button>
          )}
        </div>
      )}

      {best.length > 0 && (
        <>
          <h2>
            <Icon name="swimmer" /> Am schnellsten erreichbar
          </h2>
          <Entries entries={best} showTemperature={showTemperature} onSelect={onSelect} />
        </>
      )}

      {others.length > 0 && (
        <>
          <h2>
            {best.length > 0 ? 'Weitere Einstiege' : 'Mögliche Einstiege'}{' '}
            <span className="count">{others.length}</span>
          </h2>
          <Entries entries={visibleOthers} showTemperature={showTemperature} onSelect={onSelect} />
          {others.length > limit && (
            <button type="button" className="more" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Weitere anzeigen
            </button>
          )}
        </>
      )}
    </>
  );
}

/** Hinweise, wenn Gehzeiten fehlen oder das Gebiet nicht vollständig erfasst ist */
function Notices({ result, officialOnly }: { result: SearchResponse; officialOnly: boolean }) {
  return (
    <>
      {result.routing === 'ausgefallen' && (
        <p className="notice" role="status">
          Der Routingdienst ist nicht erreichbar. Die Einstiege sind nach Luftlinie sortiert, ohne
          Fußwege.
        </p>
      )}
      {result.routing === 'teilweise' && (
        <p className="notice" role="status">
          Es konnten nicht alle Gehzeiten berechnet werden. Eine Reihenfolge nach Gehzeit ist daher
          nicht möglich, sortiert ist nach Luftlinie.
        </p>
      )}
      {!officialOnly && !result.osmCovered && (
        <p className="notice">
          Für dieses Gebiet sind noch keine OpenStreetMap-Einstiege erfasst (bisher Attersee und
          Wien). Angezeigt werden nur offizielle Badestellen.
        </p>
      )}
    </>
  );
}

interface EntriesProps {
  entries: ResultEntry[];
  showTemperature: boolean;
  onSelect: (id: string) => void;
}

/** Stellt mehrere Einstiege untereinander dar */
function Entries({ entries, showTemperature, onSelect }: EntriesProps) {
  return (
    <ul className="entries">
      {entries.map((entry) => (
        <li key={entry.id}>
          <button type="button" className={`entry ${entry.kind}`} onClick={() => onSelect(entry.id)}>
            <span className="badge">
              <Icon name={entry.kind === 'zugang' ? 'drop' : 'swimmer'} />
            </span>
            <EntryText entry={entry} />
            <span className="entry-values">
              <WalkValue entry={entry} />
              {showTemperature && <TemperatureValue entry={entry} />}
            </span>
            <Icon name="next" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Name und Art des Einstiegs, bei Bedarf mit einem Hinweis auf eine Sperre */
function EntryText({ entry }: { entry: ResultEntry }) {
  let warning: string | null = null;
  if (entry.closure) {
    warning = 'Gesperrt';
  } else if (entry.access === 'gesperrt') {
    warning = 'Nicht öffentlich zugänglich';
  }
  return (
    <span className="entry-text">
      <strong>{entry.name}</strong>
      <small>{KIND_LABELS[entry.kind]}</small>
      {warning && <small className="closed">{warning}</small>}
    </span>
  );
}

/** Länge und Dauer des Fußwegs, ersatzweise die Luftlinie */
function WalkValue({ entry }: { entry: ResultEntry }) {
  if (entry.walk) {
    return (
      <span>
        <Icon name="walk" />
        {formatDistance(entry.walk.meters)} · {formatDuration(entry.walk.seconds)}
      </span>
    );
  }
  return (
    <span className="muted">
      {walkStatusText(entry)}
      <br />
      {formatDistance(entry.distanceM)} Luftlinie
    </span>
  );
}

/** Zuletzt gemessene Wassertemperatur mit Datum */
function TemperatureValue({ entry }: { entry: ResultEntry }) {
  const temperature = latestTemperature(entry);
  if (!temperature) return null;
  return (
    <span>
      <Icon name="temperature" />
      {formatTemperature(temperature.value)}
      <small>{formatDate(temperature.date)}</small>
    </span>
  );
}
