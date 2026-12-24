import { Check, Clock3, Columns2, FolderPlus, Pin, Undo2 } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import type { Side } from '../lib/moving.ts';
import { isNew, useSeen } from '../lib/seen.ts';
import { exactTime, gistOf, sameCard, type Card } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { useDrag } from './drag.ts';
import { StatusIcon } from './status.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  card: Card;
  nameOf: (agent: string) => string;
  /** How long ago something happened there. */
  when: string;
  /** Set for a moment after the user acted on this session. */
  fresh: boolean;
  /** Whether the keyboard is on this line. */
  cursor: boolean;
  /** When it comes back, for one that is put off. */
  comesBack?: string;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onExpand: (key: string, from?: DOMRect) => void;
  onBeside: (key: string) => void;
  onFile: (session: Session) => void;
  onSettle: (session: Session) => void;
  onLater: (session: Session) => void;
  onDrag: (session?: Session) => void;
  onDropped: (key: string, on: Session, side: Side) => void;
}

/** A session in one line, for a wall that holds many: its state, its name, and what it awaits from the user. */
function RowView(props: Props) {
  const { card, nameOf, when, fresh, cursor, comesBack, attempt, onExpand, onBeside, onFile } = props;
  const { onSettle, onLater, onDrag, onDropped } = props;
  const { session, status } = card;
  const box = useRef<HTMLElement>(null);
  const { drop, lifted, target, handle } = useDrag({ session, box, along: 'y', onDrag, onDropped });
  useSeen();
  const gist = gistOf(card);
  const said = comesBack ?? gist.text;
  useEffect(() => {
    if (fresh) box.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [fresh]);
  return (
    <article
      ref={box}
      data-key={session.key}
      data-together={t.tile.together}
      className={[
        `tile is-row is-${status}`,
        fresh ? 'is-fresh' : '',
        cursor ? 'is-cursor' : '',
        drop ? `drop-${drop}` : '',
        lifted ? 'is-lifted' : '',
      ].join(' ')}
      draggable
      onClick={() => onExpand(session.key, box.current?.getBoundingClientRect())}
      {...handle}
      {...target}
    >
      <StatusIcon status={status} cloud={session.reach === 'cloud'} />
      <AgentLogo
        id={session.agent}
        name={nameOf(session.agent)}
        size={15}
        thinking={status === 'working' || session.sent !== undefined}
      />
      {/* Its room is kept, so that names and texts line up from a line to the next. */}
      {isNew(session) ? <i className="new-dot" title={t.news.mark} /> : <i className="no-dot" />}
      <h2 title={session.title}>{session.title}</h2>
      <p title={said}>
        <span className="mark" aria-hidden>
          {comesBack ? '🕘' : gist.mark}
        </span>
        {said}
      </p>
      <small>{session.project}</small>
      {session.lastAt > 0 && <time title={t.tile.lastActivity(exactTime(session.lastAt))}>{when}</time>}
      <div className="tile-tools" onClick={(event) => event.stopPropagation()}>
        <button className="icon" title={t.desk.open} onClick={() => onBeside(session.key)}>
          <Columns2 size={13} />
        </button>
        <button className="icon" title={t.tile.putInFeature} onClick={() => onFile(session)}>
          <FolderPlus size={13} />
        </button>
        <button
          className={`icon ${session.pinned ? 'on' : ''}`}
          title={session.pinned ? t.tile.unpin : t.tile.pin}
          onClick={() => void attempt(() => api.mark(session.key, { pinned: !session.pinned }))}
        >
          <Pin size={13} />
        </button>
        <button
          className={`icon ${session.later ? 'on' : ''}`}
          title={session.later ? t.later.takeBack : t.later.putOff}
          onClick={() => onLater(session)}
        >
          <Clock3 size={13} />
        </button>
        <button
          className="icon"
          title={session.settled ? t.tile.putBack : t.tile.putAway}
          onClick={() => onSettle(session)}
        >
          {session.settled ? <Undo2 size={13} /> : <Check size={14} />}
        </button>
      </div>
    </article>
  );
}

/** Drawn again only when something it shows changes: the wall holds many lines. */
export const SessionRow = memo(
  RowView,
  (before, after) =>
    sameCard(before.card, after.card) &&
    before.when === after.when &&
    before.comesBack === after.comesBack &&
    before.fresh === after.fresh &&
    before.cursor === after.cursor &&
    before.nameOf === after.nameOf,
);
