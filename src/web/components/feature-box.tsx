import { ChevronDown, Columns2, Eye, FolderMinus, Pencil, Plus, Send } from 'lucide-react';
import { useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import type { Feature, Status } from '../../shared/types.ts';
import { isNew, useSeen } from '../lib/seen.ts';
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
  /** Whether it is alone on the wall, and how many sessions await the user out of sight then. */
  alone: boolean;
  elsewhere: number;
  onAlone: () => void;
  /** Starts an agent in it. */
  onAdd: () => void;
  /** Writes to several of its agents. */
  onWrite: () => void;
  /** Opens its sessions side by side. */
  onBeside: () => void;
  /** Takes the feature away; its sessions stay. */
  onUndo: () => void;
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
export function FeatureBox(props: Props) {
  const { feature, cards, folded, onFold, onRename, alone, elsewhere, onAlone, onAdd, onWrite } = props;
  const { onBeside, onUndo, onDrop, children } = props;
  useSeen();
  const [renaming, setRenaming] = useState(false);
  const { over, handlers } = useDrop(onDrop);
  const color = COLORS[feature.color % COLORS.length];
  // As wide as what its windows span, so that small features share a row.
  const wide = cards.reduce((sum, { session }) => sum + (session.size?.columns ?? 1), 0);
  const news = cards.filter(({ session }) => isNew(session)).length;
  const count = (status: Status) => cards.filter((card) => card.status === status).length;
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim() && name.trim() !== feature.name) onRename(name);
  };
  return (
    <section
      className={`feature ${over ? 'is-over' : ''} ${alone ? 'is-alone' : ''}`}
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
        {news > 0 && (
          <span className="count is-new" title={t.news.count(news)}>
            <i className="new-dot" /> {news}
          </span>
        )}
        <div className="feature-tools">
          {alone && (
            <button className="soft" onClick={onAlone}>
              {t.feature.all}
              {elsewhere > 0 && ` · ${t.feature.elsewhere(elsewhere)}`}
            </button>
          )}
          {cards.length > 1 && (
            <button className="icon" title={t.group.write} onClick={onWrite}>
              <Send size={14} />
            </button>
          )}
          {!alone && (
            <button className="icon" title={t.feature.only} onClick={onAlone}>
              <Eye size={15} />
            </button>
          )}
          {cards.length > 1 && (
            <button className="icon" title={t.desk.feature} onClick={onBeside}>
              <Columns2 size={15} />
            </button>
          )}
          <button className="icon" title={t.feature.undo} onClick={onUndo}>
            <FolderMinus size={15} />
          </button>
          <button className="icon" title={t.feature.add} onClick={onAdd}>
            <Plus size={16} />
          </button>
        </div>
      </header>
      {!folded && <Wall>{children}</Wall>}
    </section>
  );
}
