import { Check, Clock3, Columns2, Maximize2, PanelLeft, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { MAX_PANES } from '../lib/desk.ts';
import { useFocusBack, useStored } from '../lib/hooks.ts';
import { digitOf } from '../lib/keys.ts';
import { useLeaving } from '../lib/leaving.ts';
import { useOutgoing } from '../lib/outgoing.ts';
import { isNew, markSeen, useSeen } from '../lib/seen.ts';
import { useView } from '../lib/view.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Question } from './choices.tsx';
import { Composer } from './composer.tsx';
import { Conversation } from './conversation.tsx';
import { Rail, type RailGroup } from './rail.tsx';
import { StatusIcon } from './status.tsx';
import { Terminal } from './terminal.tsx';
import { t } from '../../shared/texts/index.ts';

type Attempt = (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;

interface Shared {
  nameOf: (agent: string) => string;
  /** Runs an action of the session with this key, which stays on screen if the action gives it another one. */
  attemptIn: (key: string) => Attempt;
  onEnlarge: (key: string) => void;
  onRemove: (key: string) => void;
  onSettle: (session: Session) => void;
  onLater: (session: Session) => void;
}

interface PaneProps extends Shared {
  session: Session;
  /** Its number, which Alt and that digit go to. */
  rank: number;
  inUse: boolean;
  onUse: () => void;
}

/** One of the discussions side by side: what is said there, its ready answers, and its message box. */
function Pane({ session, rank, inUse, onUse, nameOf, attemptIn, ...on }: PaneProps) {
  const { key, status, terminal } = session;
  const agentName = nameOf(session.agent);
  const attempt = attemptIn(key);
  const departing = useLeaving(key);
  const seenUntil = useSeen();
  const [visited] = useState(() => (isNew(session) ? seenUntil(key) : undefined));
  useEffect(() => markSeen(session), [session]);
  const { view, canSwitch, setView } = useView(session);
  const { outgoing, sending, unsent } = useOutgoing();
  return (
    <section
      className={`pane is-${status} ${inUse ? 'is-used' : ''}`}
      data-pane={key}
      aria-label={session.title}
      onFocusCapture={onUse}
      onPointerDownCapture={onUse}
    >
      <header>
        <kbd title={t.desk.goTo(rank)}>{rank}</kbd>
        <AgentLogo
          id={session.agent}
          name={agentName}
          size={17}
          thinking={status === 'working' || departing}
        />
        <StatusIcon status={status} cloud={session.reach === 'cloud'} />
        <h2 title={session.title}>{session.title}</h2>
        {canSwitch && (
          <button className="link" onClick={() => setView(view === 'terminal' ? 'conversation' : 'terminal')}>
            {view === 'terminal' ? t.focus.conversation : t.focus.terminal}
          </button>
        )}
        <button
          className={`icon ${session.later ? 'on' : ''}`}
          title={session.later ? t.later.takeBack : t.later.putOff}
          onClick={() => on.onLater(session)}
        >
          <Clock3 size={14} />
        </button>
        <button
          className="icon"
          title={session.settled ? t.tile.putBack : t.tile.putAway}
          onClick={() => on.onSettle(session)}
        >
          {session.settled ? <Undo2 size={14} /> : <Check size={15} />}
        </button>
        <button className="icon" title={t.desk.alone} onClick={() => on.onEnlarge(key)}>
          <Maximize2 size={14} />
        </button>
        <button className="icon" title={t.desk.remove} onClick={() => on.onRemove(key)}>
          <X size={15} />
        </button>
      </header>
      {view === 'terminal' && terminal ? (
        <Terminal key={terminal.id} id={terminal.id} />
      ) : (
        <>
          <Conversation
            sessionKey={key}
            outgoing={outgoing}
            agent={{ id: session.agent, name: agentName }}
            working={status === 'working' ? { doing: session.doing, sent: session.sent } : undefined}
            visited={visited}
            copied={session.reach === 'cloud'}
          />
          <Question session={session} attempt={attempt} onSent={sending} />
          <Composer
            session={session}
            attempt={attempt}
            onExpand={() => setView('terminal')}
            onSending={sending}
            onUnsent={unsent}
            autoFocus={inUse}
          />
        </>
      )}
    </section>
  );
}

interface Props extends Shared {
  /** The sessions side by side, in the order they came. */
  sessions: Session[];
  /** The wall as a list, to choose from. */
  rail: RailGroup[];
  /** The one the user is on: a session added when all places are taken goes there. */
  inUse?: string;
  onUse: (key: string) => void;
  onAdd: (key: string) => void;
  /** Whether something is open over it: the keyboard is not for it then. */
  covered: boolean;
  onClose: () => void;
}

/** Puts the keyboard in the message box of one of the discussions. */
const enter = (key: string) =>
  document
    .querySelector<HTMLElement>(`[data-pane="${CSS.escape(key)}"] :is(textarea, .agent-terminal)`)
    ?.focus();

/** Up to four discussions on one screen, each with its message box. */
export function Desk({ sessions, rail, inUse, onUse, onAdd, covered, onClose, ...shared }: Props) {
  useFocusBack();
  const [listed, setListed] = useStored('desk-rail', true);
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      const inTerminal = event.target instanceof Element && event.target.closest('.agent-terminal');
      if (event.key === 'Escape' && !inTerminal) return onClose();
      const target = event.altKey ? sessions[(digitOf(event) ?? 0) - 1] : undefined;
      if (!target) return;
      event.preventDefault();
      enter(target.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose, sessions]);
  const add = (key: string) => {
    onAdd(key);
    enter(key);
  };
  return (
    <div className="backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="desk" role="dialog" aria-modal aria-label={t.desk.title}>
        <header>
          <button
            className={`icon ${listed ? 'on' : ''}`}
            title={listed ? t.focus.hideList : t.focus.showList}
            onClick={() => setListed(!listed)}
          >
            <PanelLeft size={15} />
          </button>
          <Columns2 size={15} />
          <h1>{t.desk.title}</h1>
          <span className="desk-hint">{sessions.length > 1 && t.desk.hint(sessions.length, MAX_PANES)}</span>
          <button className="icon" title={t.dialog.closeKey} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="focus-body">
          {listed && (
            <Rail
              groups={rail}
              current={sessions.map(({ key }) => key)}
              nameOf={shared.nameOf}
              onOpen={add}
            />
          )}
          <div className={`panes has-${Math.max(sessions.length, 2)}`}>
            {sessions.map((session, index) => (
              <Pane
                key={session.key}
                session={session}
                rank={index + 1}
                inUse={session.key === inUse}
                onUse={() => session.key !== inUse && onUse(session.key)}
                {...shared}
              />
            ))}
            {sessions.length < 2 && <p className="pane is-empty">{t.desk.choose}</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
