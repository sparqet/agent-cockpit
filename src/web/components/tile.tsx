import { Bot, Maximize2, Pin, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { ago } from '../lib/wall.ts';
import { Composer } from './composer.tsx';
import { Feed } from './feed.tsx';
import { Progress } from './progress.tsx';
import { StatusBadge } from './status.tsx';

interface Props {
  session: Session;
  agentName: string;
  now: number;
  /** Set for a moment after the user acted on this window, or opened it. */
  fresh: boolean;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onExpand: () => void;
}

/** One small window: what an agent is doing, how far it got, and a way to talk to it. */
export function Tile({ session, agentName, now, fresh, attempt, onExpand }: Props) {
  const helpers = session.subAgents.filter((agent) => agent.status === 'running').length;
  const needsUser = session.status === 'attention' || session.status === 'error';
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (fresh) box.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [fresh]);
  return (
    <article ref={box} className={`tile is-${session.status} ${fresh ? 'is-fresh' : ''}`}>
      <header>
        <StatusBadge status={session.status} />
        <span className="where">
          {agentName} · {session.project}
        </span>
        <time>{ago(session.lastAt, now)}</time>
        <div className="tile-tools">
          <button
            className={`icon ${session.pinned ? 'on' : ''}`}
            title={session.pinned ? 'Détacher' : 'Épingler'}
            onClick={() => void api.mark(session.key, { pinned: !session.pinned })}
          >
            <Pin size={13} />
          </button>
          <button
            className="icon"
            title="Masquer jusqu’à ce qu’il y ait du nouveau"
            onClick={() => void api.mark(session.key, { hidden: true })}
          >
            <X size={14} />
          </button>
        </div>
        <button className="icon" title="Agrandir" onClick={onExpand}>
          <Maximize2 size={13} />
        </button>
      </header>
      <h2 onDoubleClick={onExpand} title={session.title}>
        {session.title}
      </h2>
      <Progress tasks={session.tasks} />
      {needsUser && session.reason && <p className="reason">{session.reason}</p>}
      <Feed session={session} />
      {helpers > 0 && (
        <p className="helpers">
          <Bot size={13} /> {helpers} sous-agent{helpers > 1 ? 's' : ''} au travail
        </p>
      )}
      <Composer session={session} attempt={attempt} onExpand={onExpand} />
    </article>
  );
}
