/** Ergebnisliste. Sie funktioniert auch dann, wenn die Karte ausfällt. */
import { useEffect, useState } from 'react';
import type { ResultEntry, SearchResponse } from '@shared/api';
import {
  KIND_LABELS,
  formatDate,
  formatDistance,
  formatDuration,
  formatTemperature,
  latestTemperature,
  walkStatusText,
} from './format';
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

export function EntryList({ result, officialOnly, showTemperature, onSelect, onShowAll }: Props) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  useEffect(() => setLimit(PAGE_SIZE), [result]);

  const best = result.entries.filter((entry) => entry.rank !== null);
  const others = result.entries.filter((entry) => entry.rank === null);
  const items = (entries: ResultEntry[]) => (
    <ul className="entries">
      {entries.map((entry) => (
        <EntryItem
          key={entry.id}
          entry={entry}
          showTemperature={showTemperature}
          onSelect={() => onSelect(entry.id)}
        />
      ))}
    </ul>
  );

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

      {result.entries.length === 0 && (
        <div className="empty-state">
          <p>Im Umkreis von 5 km wurde kein passender Einstieg gefunden.</p>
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
          {items(best)}
        </>
      )}
      {others.length > 0 && (
        <>
          <h2>
            {best.length > 0 ? 'Weitere Einstiege' : 'Mögliche Einstiege'}{' '}
            <span className="count">{others.length}</span>
          </h2>
          {items(others.slice(0, limit))}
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

interface ItemProps {
  entry: ResultEntry;
  showTemperature: boolean;
  onSelect: () => void;
}

function EntryItem({ entry, showTemperature, onSelect }: ItemProps) {
  const temperature = showTemperature ? latestTemperature(entry) : null;
  return (
    <li>
      <button type="button" className={`entry ${entry.kind}`} onClick={onSelect}>
        <span className="badge">
          <Icon name={entry.kind === 'zugang' ? 'drop' : 'swimmer'} />
        </span>
        <span className="entry-text">
          <strong>{entry.name}</strong>
          <small>{KIND_LABELS[entry.kind]}</small>
          {entry.closure && <small className="closed">Gesperrt</small>}
          {!entry.closure && entry.access === 'gesperrt' && (
            <small className="closed">Nicht öffentlich zugänglich</small>
          )}
        </span>
        <span className="entry-values">
          {entry.walk ? (
            <span>
              <Icon name="walk" />
              {formatDistance(entry.walk.meters)} · {formatDuration(entry.walk.seconds)}
            </span>
          ) : (
            <span className="muted">
              {walkStatusText(entry)}
              <br />
              {formatDistance(entry.distanceM)} Luftlinie
            </span>
          )}
          {temperature && (
            <span>
              <Icon name="temperature" />
              {formatTemperature(temperature.value)}
              <small>{formatDate(temperature.date)}</small>
            </span>
          )}
        </span>
        <Icon name="next" />
      </button>
    </li>
  );
}
