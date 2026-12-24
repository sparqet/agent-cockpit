import { Maximize2, Pin, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { ago, type Card } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Composer } from './composer.tsx';
import { Progress } from './progress.tsx';
import { StatusIcon } from './status.tsx';
import { Threads } from './threads.tsx';

const SCREEN_LINES = 4;
const MAX_THREADS = 3;

interface Props {
  card: Card;
  nameOf: (agent: string) => string;
  now: number;
  /** Set for a moment after the user acted on this window, or opened it. */
  fresh: boolean;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onExpand: (key: string) => void;
}

/** The one thing to read: the step under way, or what the agent says. */
function Gist({ session }: { session: Session }) {
  const { status, terminal, headline, doing } = session;
  const step = session.tasks.find((task) => task.status === 'in_progress')?.title;
  if (terminal?.screen && !headline) {
    const lines = terminal.screen.filter((line) => line.trim() !== '').slice(-SCREEN_LINES);
    return <pre className="screen">{lines.join('\n') || 'Démarrage…'}</pre>;
  }
  if (status !== 'working')
    return <p className="gist">{headline ?? session.mission ?? 'Clique pour lire la conversation'}</p>;
  const main = step ?? headline ?? session.mission;
  return (
    <>
      <p className="gist">{main ?? 'Au travail'}</p>
      {doing && doing !== main && <p className="doing">{doing}</p>}
    </>
  );
}

/** One small window: who works, on what, how far it got, and a way to answer. */
export function Tile({ card, nameOf, now, fresh, attempt, onExpand }: Props) {
  const { session, threads, status } = card;
  const expand = () => onExpand(session.key);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (fresh) box.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [fresh]);
  return (
    <article ref={box} className={`tile is-${status} ${fresh ? 'is-fresh' : ''}`}>
      <header>
        <AgentLogo id={session.agent} name={nameOf(session.agent)} />
        <h2 title={session.title}>{session.title}</h2>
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
          <button className="icon" title="Agrandir" onClick={expand}>
            <Maximize2 size={13} />
          </button>
        </div>
        <StatusIcon status={status} />
      </header>
      <div className="tile-body" onClick={expand}>
        <p className="where">
          {session.project} · {ago(session.lastAt, now)}
        </p>
        <Progress tasks={session.tasks} />
        <Gist session={session} />
      </div>
      <Threads threads={threads.slice(0, MAX_THREADS)} nameOf={nameOf} onOpen={onExpand} />
      <Composer session={session} attempt={attempt} onExpand={expand} />
    </article>
  );
}
