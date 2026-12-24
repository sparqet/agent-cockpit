import { ChevronDown, Pencil } from 'lucide-react';
import { useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import type { Feature, Status } from '../../shared/types.ts';
import type { Card } from '../lib/wall.ts';
import { StatusIcon } from './status.tsx';
import { Wall } from './wall.tsx';
import { t } from '../../shared/texts/index.ts';

/** Muted, and away from the colours that mean a state: blue, amber, red and green. */
const COLORS = ['#9b7fe0', '#d9739f', '#3fa9a0', '#b98252', '#8f9f3c', '#7c8fa8'];

interface Props {
  feature: Feature;
  cards: Card[];
  folded: boolean;
  onFold: () => void;
  onRename: (name: string) => void;
  /** Called with the key of a session dropped here. */
  onDrop: (key: string) => void;
  children: ReactNode;
}

/** Reacts to a window dragged over it. */
export function useDrop(onDrop: (key: string) => void) {
  const [over, setOver] = useState(false);
  const accept = (event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setOver(true);
  };
  return {
    over,
    handlers: {
      onDragEnter: accept,
      onDragOver: accept,
      onDragLeave: (event: DragEvent) => {
        const inside =
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
        if (!inside) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        const key = event.dataTransfer.getData('text/plain');
        if (key) onDrop(key);
      },
    },
  };
}

/** The sessions that work on the same thing, side by side under its name. */
export function FeatureBox({ feature, cards, folded, onFold, onRename, onDrop, children }: Props) {
  const [renaming, setRenaming] = useState(false);
  const { over, handlers } = useDrop(onDrop);
  const color = COLORS[feature.color % COLORS.length];
  // As wide as what its windows span, so that small features share a row.
  const wide = cards.reduce((sum, { session }) => sum + (session.size?.columns ?? 1), 0);
  const count = (status: Status) => cards.filter((card) => card.status === status).length;
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim() && name.trim() !== feature.name) onRename(name);
  };
  return (
    <section
      className={`feature ${over ? 'is-over' : ''}`}
      style={{ '--feature': color, '--windows': folded ? 1 : wide } as CSSProperties}
      aria-label={feature.name}
      {...handlers}
    >
      <header>
        <button
          className="icon"
          title={folded ? t.feature.unfold : t.feature.fold}
          aria-expanded={!folded}
          onClick={onFold}
        >
          <ChevronDown size={15} />
        </button>
        {renaming ? (
          <input
            autoFocus
            defaultValue={feature.name}
            maxLength={40}
            aria-label={t.feature.name}
            onFocus={(event) => event.target.select()}
            onBlur={(event) => rename(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') rename(event.currentTarget.value);
              if (event.key === 'Escape') setRenaming(false);
            }}
          />
        ) : (
          <h2>
            <button title={t.common.rename} onClick={() => setRenaming(true)}>
              {feature.name} <Pencil size={12} />
            </button>
          </h2>
        )}
        {(['attention', 'error', 'working'] as const).map(
          (status) =>
            count(status) > 0 && (
              <span key={status} className={`count is-${status}`}>
                <StatusIcon status={status} /> {count(status)}
              </span>
            ),
        )}
      </header>
      {!folded && <Wall>{children}</Wall>}
    </section>
  );
}
