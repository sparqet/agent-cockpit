import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Columns2,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Minimize2,
  PanelLeft,
  Pencil,
  Power,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { prefersStill, useFocusBack, useStored } from '../lib/hooks.ts';
import { digitOf, isTyping } from '../lib/keys.ts';
import { useOutgoing } from '../lib/outgoing.ts';
import { useView } from '../lib/view.ts';
import { isNew, markSeen, useSeen } from '../lib/seen.ts';
import { useLeaving } from '../lib/leaving.ts';
import { countAgents, latestAgents } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { CardView, isStale, useCardRequest } from './card.tsx';
import { Rail, type RailGroup } from './rail.tsx';
import { hasAnswers, Question, type Picking } from './choices.tsx';
import { Composer } from './composer.tsx';
import { ConfirmButton } from './confirm-button.tsx';
import { Conversation } from './conversation.tsx';
import { TaskList } from './progress.tsx';
import { SessionTitle } from './session-title.tsx';
import { StatusIcon } from './status.tsx';
import { Threads } from './threads.tsx';
import { Terminal } from './terminal.tsx';
import { t } from '../../shared/texts/index.ts';

/** Time left to see one's answer leave, before the next session that awaits comes. */
const BEFORE_NEXT = 900;
/** A digit pressed this soon was meant for the session before: the user has not read this one yet. */
const UNREAD = 500;
const GROW: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
const SHRINK: KeyframeAnimationOptions = { duration: 190, easing: 'ease-in', fill: 'forwards' };

interface Props {
  session: Session;
  /** The sessions under it: those it opened, and those of other agents it gives work to. */
  threads: Session[];
  /** The session that opened it, when one did. */
  opener?: Session;
  nameOf: (agent: string) => string;
  /** Whether Claude has been asked to write the card of each session. */
  withCard: boolean;
  /** Where its small window is: it grows from there. */
  origin?: DOMRect;
  /** Comes without moving: the user went from one enlarged session to another. */
  instant: boolean;
  /** The wall as a list, to go to another session. */
  rail: RailGroup[];
  /** While taking stock: its rank among the sessions that await the user. */
  review?: { rank: number; total: number };
  /** How many other sessions await the user. */
  others: number;
  onNext: () => void;
  /** While taking stock: gives a prepared answer, which leaves a moment later, and goes on. */
  onAnswer: (message: string) => void;
  onOpen: (key: string) => void;
  /** Shows another session in its place. */
  onSwitch: (key: string) => void;
  /** Opens it side by side with others, or with the one given. */
  onBeside: (key?: string) => void;
  /** Whether something is open over it: the keyboard is not for it then. */
  covered: boolean;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  /** Puts the session with the finished ones, or back with the others. */
  onSettle: (session: Session) => void;
  /** Asks when to come back to the session, or takes back one that is put off. */
  onLater: (session: Session) => void;
  onClose: () => void;
}

/** What moves an element over a place on screen. */
function over(element: Element, place: DOMRect): string {
  const own = element.getBoundingClientRect();
  const scale = `scale(${place.width / own.width}, ${place.height / own.height})`;
  return `translate(${place.left - own.left}px, ${place.top - own.top}px) ${scale}`;
}

/** Which windows write in this conversation: the user may have it open in Claude too. */
function Whereabouts({ session, attempt }: Pick<Props, 'session' | 'attempt'>) {
  if (session.reach === 'desktop') {
    return <p className="hint">{t.focus.sameAsDesktop}</p>;
  }
  if (session.agent !== 'claude' || session.reach !== 'direct') return null;
  if (session.terminal?.shared) {
    return <p className="hint">{t.focus.shared}</p>;
  }
  return (
    <p className="hint">
      {t.focus.share}
      <button
        className="link"
        title={t.focus.shareWhy}
        onClick={() => void attempt(() => api.act(session.key, 'share'))}
      >
        {t.focus.shareLink}
      </button>
    </p>
  );
}

/** A window, enlarged: its card first, then the conversation. */
export function Focus(props: Props) {
  const { session, threads, opener, nameOf, withCard, origin, instant, rail, review, others } = props;
  const opened = threads.filter(({ agent }) => agent === session.agent);
  const given = threads.filter(({ agent }) => agent !== session.agent);
  const { onNext, onAnswer, onOpen, onSwitch, onBeside, covered, attempt, onSettle, onLater, onClose } =
    props;
  // Until when it was seen before this visit: what came after is marked, as long as it stays open.
  const seenUntil = useSeen();
  const [visited] = useState(() => (isNew(session) ? seenUntil(session.key) : undefined));
  useEffect(() => markSeen(session), [session]);
  const inCloud = session.reach === 'cloud';
  useFocusBack();
  const [listed, setListed] = useStored('rail', true);
  const agentName = nameOf(session.agent);
  const departing = useLeaving(session.key);
  const { terminal, tasks, subAgents, pullRequests } = session;
  const { view, canSwitch, setView } = useView(session);
  const { outgoing, sending: shown, unsent } = useOutgoing();
  const [leaving, setLeaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const request = useCardRequest(session, withCard, attempt);
  // Inside a session the conversation says it all: its summary is for the wall, one click away here.
  // While taking stock it is what the user came to read. Each case has its own choice.
  const [reviewing] = useState(review !== undefined);
  const [unfolded, setUnfolded] = useStored(reviewing ? 'review-summary' : 'summary', reviewing);
  const hasKeys = review !== undefined && view === 'conversation' && hasAnswers(session);
  const picking: Picking | undefined = review && { onPick: onAnswer, numbered: hasKeys };
  const summed = Boolean(session.topic);
  const stale = isStale(session, request);
  const working = session.status === 'working' ? { doing: session.doing, sent: session.sent } : undefined;

  useLayoutEffect(() => {
    if (prefersStill() || instant) return;
    const element = panel.current;
    // From its small window when there is one; from the side when it follows another.
    const from = origin && element ? over(element, origin) : 'translateX(28px)';
    element?.animate(
      [
        { transform: from, opacity: origin ? 0.5 : 0 },
        { transform: 'none', opacity: 1 },
      ],
      GROW,
    );
  }, [origin, instant]);

  /** Goes back into its small window, when that one is on the wall. */
  const leave = useCallback(() => {
    const element = panel.current;
    const tile = document.querySelector(`[data-key="${CSS.escape(session.key)}"]`);
    if (!element || !tile || prefersStill()) return onClose();
    setLeaving(true);
    const back = [
      { transform: 'none', opacity: 1 },
      { transform: over(element, tile.getBoundingClientRect()), opacity: 0 },
    ];
    element.animate(back, SHRINK).onfinish = onClose;
  }, [onClose, session.key]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // In the terminal, Escape belongs to the agent.
      const inTerminal = event.target instanceof Element && event.target.closest('.agent-terminal');
      if (event.key === 'Escape' && !inTerminal && !covered) leave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, leave]);

  // Taking stock by keyboard: a digit answers, an arrow skips, and anything else is the start of a message.
  const [since] = useState(() => Date.now());
  useEffect(() => {
    if (!review || covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.repeat) return;
      const composer = panel.current?.querySelector('main .composer');
      if (event.altKey) {
        if (event.code !== 'KeyM') return;
        composer?.querySelector<HTMLElement>('.mic')?.click();
      } else if (event.key === 'ArrowRight') {
        onNext();
      } else {
        const picked = hasKeys ? session.choices[(digitOf(event) ?? 0) - 1] : undefined;
        // A space on a button presses it.
        if (!picked) {
          if (event.key.length === 1 && event.key !== ' ') composer?.querySelector('textarea')?.focus();
          return;
        }
        if (Date.now() - since > UNREAD) onAnswer(picked.message);
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, hasKeys, onAnswer, onNext, review, session.choices, since]);

  // The next one comes on its own once the user answered, unless they have already gone on.
  const following = useRef<ReturnType<typeof setTimeout>>(undefined);
  const goOn = useRef(onNext);
  useEffect(() => {
    goOn.current = onNext;
  });
  useEffect(() => () => clearTimeout(following.current), []);
  const followed = () => {
    if (review) following.current = setTimeout(() => goOn.current(), BEFORE_NEXT);
  };
  const sending = (text: string) => {
    shown(text);
    followed();
  };
  const failed = (text: string) => {
    clearTimeout(following.current);
    unsent(text);
  };

  return (
    <div
      className={`backdrop ${leaving ? 'is-leaving' : ''}`}
      onMouseDown={(event) => event.target === event.currentTarget && leave()}
    >
      <section
        ref={panel}
        className={`focus is-${session.status}`}
        role="dialog"
        aria-modal
        aria-label={session.title}
      >
        <header>
          <button
            className={`icon ${listed ? 'on' : ''}`}
            title={listed ? t.focus.hideList : t.focus.showList}
            onClick={() => setListed(!listed)}
          >
            <PanelLeft size={15} />
          </button>
          <AgentLogo
            id={session.agent}
            name={agentName}
            size={20}
            thinking={session.status === 'working' || departing}
          />
          <StatusIcon status={session.status} cloud={inCloud} />
          <SessionTitle
            session={session}
            as="h1"
            renaming={renaming}
            onRename={() => setRenaming(true)}
            onDone={() => setRenaming(false)}
            attempt={attempt}
          />
          {!renaming && (
            <button className="icon" title={t.common.rename} onClick={() => setRenaming(true)}>
              <Pencil size={14} />
            </button>
          )}
          {canSwitch && (
            <nav className="switch">
              {(['conversation', 'terminal'] as const).map((name) => (
                <button key={name} className={view === name ? 'on' : ''} onClick={() => setView(name)}>
                  {t.focus[name]}
                </button>
              ))}
            </nav>
          )}
          {session.canOpen && (
            <button className="soft" onClick={() => void attempt(() => api.act(session.key, 'open'))}>
              <ExternalLink size={14} /> {t.focus.openInClaude}
            </button>
          )}
          {terminal && (
            <ConfirmButton
              confirm={t.focus.stopConfirm}
              title={t.focus.stopWhy}
              onConfirm={() => void attempt(() => api.act(session.key, 'stop'))}
            >
              <Power size={14} /> {t.focus.stop}
            </ConfirmButton>
          )}
          <button
            className={`icon ${session.later ? 'on' : ''}`}
            title={session.later ? t.later.takeBack : t.later.putOff}
            onClick={() => onLater(session)}
          >
            <Clock3 size={15} />
          </button>
          <button
            className="soft"
            onClick={() => {
              onSettle(session);
              if (review && session.status !== 'working') onNext();
              else onClose();
            }}
          >
            {session.settled ? <Undo2 size={14} /> : <Check size={14} />}
            {session.settled ? t.focus.reopen : t.focus.finished}
          </button>
          {review && (
            <span className="review-rank">{t.focus.rank(t.common.of(review.rank, review.total))}</span>
          )}
          {(review || others > 0) && (
            <button className={review ? 'primary' : 'soft'} title={t.focus.nextWhy} onClick={onNext}>
              {review ? (others > 0 ? t.focus.next : t.focus.end) : t.focus.nextForYou(others)}
              <ArrowRight size={14} />
            </button>
          )}
          <button className="icon" title={t.desk.open} onClick={() => onBeside()}>
            <Columns2 size={15} />
          </button>
          <button className="icon" title={t.focus.reduce} onClick={leave}>
            <Minimize2 size={16} />
          </button>
        </header>
        <div className="focus-body">
          {listed && (
            <Rail
              groups={rail}
              current={[session.key]}
              nameOf={nameOf}
              onOpen={(key) => key !== session.key && onSwitch(key)}
              onBeside={onBeside}
            />
          )}
          <main>
            {view === 'terminal' && terminal ? (
              <Terminal key={terminal.id} id={terminal.id} />
            ) : (
              <>
                {(summed || request.can || request.pending) && (
                  <div className={`summary-bar ${stale ? 'is-stale' : ''}`}>
                    <div className="column">
                      <button
                        className="summary-fold"
                        aria-expanded={unfolded && summed}
                        disabled={!summed}
                        title={unfolded ? t.focus.foldSummary : t.focus.seeSummary}
                        onClick={() => setUnfolded(!unfolded)}
                      >
                        <ChevronRight size={13} /> {t.common.summary}
                      </button>
                      <span className="summary-note">
                        {request.pending ? t.focus.writing : stale ? t.focus.stale : !summed && t.focus.none}
                      </span>
                      {/* Claude writes it again with each answer: asking is for one that fell behind. */}
                      {request.can && (stale || !summed) && (
                        <button
                          className="soft summary-refresh"
                          title={t.common.sendsMessage}
                          onClick={request.ask}
                        >
                          <RefreshCw size={12} /> {summed ? t.focus.refreshSummary : t.common.askSummary}
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {unfolded && summed && (
                  <div className="focus-card">
                    <div className="column">
                      <CardView
                        session={session}
                        request={request}
                        attempt={attempt}
                        full
                        onSent={sending}
                        picking={picking}
                      />
                    </div>
                  </div>
                )}
                <Conversation
                  key={session.key}
                  sessionKey={session.key}
                  outgoing={outgoing}
                  agent={{ id: session.agent, name: agentName }}
                  working={working}
                  visited={visited}
                  copied={inCloud}
                />
                <div className="column">
                  {!(unfolded && summed) && (session.ask || hasAnswers(session)) && (
                    <div className="focus-answers">
                      <Question session={session} attempt={attempt} onSent={sending} {...picking} />
                    </div>
                  )}
                  <Composer
                    session={session}
                    attempt={attempt}
                    onExpand={() => setView('terminal')}
                    onSending={sending}
                    onUnsent={failed}
                    onQueued={followed}
                    autoFocus={!hasKeys}
                  />
                  {review && (
                    <p className="hint review-keys">{hasKeys ? t.focus.answerKeys : t.focus.skipKey}</p>
                  )}
                  <Whereabouts session={session} attempt={attempt} />
                </div>
              </>
            )}
          </main>
          <aside>
            {tasks.length > 0 && (
              <div>
                <h3>{t.focus.steps}</h3>
                <TaskList tasks={tasks} />
              </div>
            )}
            {opener && (
              <div>
                <h3>{t.focus.openedBy}</h3>
                <Threads threads={[opener]} nameOf={nameOf} onOpen={onOpen} />
              </div>
            )}
            {opened.length > 0 && (
              <div>
                <h3>{t.focus.subSessions}</h3>
                <Threads threads={opened} nameOf={nameOf} onOpen={onOpen} />
              </div>
            )}
            {given.length > 0 && (
              <div>
                <h3>{t.focus.givesWorkTo}</h3>
                <Threads threads={given} nameOf={nameOf} onOpen={onOpen} />
              </div>
            )}
            {subAgents.length > 0 && (
              <div>
                <h3>{t.focus.subAgents}</h3>
                <p>{countAgents(subAgents)}</p>
                <TaskList
                  tasks={latestAgents(subAgents).map(({ title, status }) => ({
                    title,
                    status: status === 'running' ? 'in_progress' : 'completed',
                  }))}
                />
              </div>
            )}
            {pullRequests.length > 0 && (
              <div>
                <h3>{t.focus.pullRequests}</h3>
                {pullRequests.map((pr) => (
                  <a key={pr.url} href={pr.url} target="_blank" rel="noreferrer">
                    <GitPullRequest size={13} /> {pr.repo.split('/').at(-1)} {t.common.pullRequest(pr.number)}
                  </a>
                ))}
              </div>
            )}
            <div>
              <h3>{t.focus.context}</h3>
              <p>
                {agentName}
                {session.model && ` · ${session.model}`}
              </p>
              <p>{session.project}</p>
              {inCloud && (
                <p>
                  {t.cloud.mark}. {t.cloud.copy}
                </p>
              )}
              {session.branch && (
                <p>
                  <GitBranch size={13} /> {session.branch}
                </p>
              )}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
