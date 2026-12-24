import { Check, FolderPlus, Maximize2, Pencil, Pin, RefreshCw, Undo2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { sameCard, type Card } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { CardView, useCardRequest } from './card.tsx';
import { Composer } from './composer.tsx';
import { SessionTitle } from './session-title.tsx';
import { StatusIcon } from './status.tsx';
import { Threads } from './threads.tsx';

const SCREEN_LINES = 4;
const MAX_THREADS = 3;

interface Props {
  card: Card;
  nameOf: (agent: string) => string;
  /** How long ago something happened there. */
  when: string;
  /** Set for a moment after the user acted on this window, or opened it. */
  fresh: boolean;
  /** Whether Claude has been asked to write the card of each session. */
  withCard: boolean;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  /** Enlarges a window; given where it is, it grows from there. */
  onExpand: (key: string, from?: DOMRect) => void;
  /** Asks which feature this session belongs to. */
  onFile: (session: Session) => void;
  /** Tells that this window is being dragged, then that it no longer is. */
  onDrag: (session?: Session) => void;
}

/** One small window: who works, on what, how far it got, and a way to answer. */
function TileView({ card, nameOf, when, fresh, withCard, attempt, onExpand, onFile, onDrag }: Props) {
  const { session, threads, status } = card;
  const pr = session.pullRequests.at(-1);
  const box = useRef<HTMLElement>(null);
  const request = useCardRequest(session, withCard, attempt);
  const [renaming, setRenaming] = useState(false);
  const expand = () => onExpand(session.key, box.current?.getBoundingClientRect());
  // Agents without a readable history show their screen.
  const screen = session.headline ? undefined : session.terminal?.screen;
  useEffect(() => {
    if (fresh) box.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [fresh]);
  return (
    <article ref={box} data-key={session.key} className={`tile is-${status} ${fresh ? 'is-fresh' : ''}`}>
      <header
        draggable={!renaming}
        onDragStart={(event) => {
          event.dataTransfer.setData('text/plain', session.key);
          event.dataTransfer.effectAllowed = 'move';
          if (box.current) event.dataTransfer.setDragImage(box.current, 20, 16);
          onDrag(session);
        }}
        onDragEnd={() => onDrag(undefined)}
      >
        <AgentLogo id={session.agent} name={nameOf(session.agent)} />
        <SessionTitle
          session={session}
          as="h2"
          renaming={renaming}
          onDone={() => setRenaming(false)}
          attempt={attempt}
        />
        <div className="tile-tools">
          {request.can && session.topic && (
            <button
              className="icon"
              title="Demander une fiche à jour. Compte comme un message."
              onClick={request.ask}
            >
              <RefreshCw size={13} />
            </button>
          )}
          <button className="icon" title="Renommer" onClick={() => setRenaming(true)}>
            <Pencil size={13} />
          </button>
          <button className="icon" title="Ranger dans une feature" onClick={() => onFile(session)}>
            <FolderPlus size={13} />
          </button>
          <button
            className={`icon ${session.pinned ? 'on' : ''}`}
            title={session.pinned ? 'Détacher' : 'Épingler'}
            onClick={() => void api.mark(session.key, { pinned: !session.pinned })}
          >
            <Pin size={13} />
          </button>
          <button
            className="icon"
            title={session.settled ? 'Remettre avec les autres' : 'Terminée : la ranger'}
            onClick={() => void api.mark(session.key, { settled: !session.settled })}
          >
            {session.settled ? <Undo2 size={13} /> : <Check size={14} />}
          </button>
          <button className="icon" title="Agrandir" onClick={expand}>
            <Maximize2 size={13} />
          </button>
        </div>
        <StatusIcon status={status} />
      </header>
      <div className="tile-body" onClick={expand}>
        <p className="where">
          {session.project} · {when}
          {pr && ` · PR n° ${pr.number}`}
        </p>
        {screen ? (
          <pre className="screen">
            {screen
              .filter((line) => line.trim() !== '')
              .slice(-SCREEN_LINES)
              .join('\n') || 'Démarrage…'}
          </pre>
        ) : (
          <CardView session={session} request={request} attempt={attempt} />
        )}
      </div>
      <Threads threads={threads.slice(0, MAX_THREADS)} nameOf={nameOf} onOpen={onExpand} />
      <Composer session={session} attempt={attempt} onExpand={expand} bubble />
    </article>
  );
}

/** Drawn again only when something it shows changes: the wall holds many windows. */
export const Tile = memo(
  TileView,
  (before, after) =>
    sameCard(before.card, after.card) &&
    before.when === after.when &&
    before.fresh === after.fresh &&
    before.withCard === after.withCard &&
    before.nameOf === after.nameOf,
);
