import { RefreshCw } from 'lucide-react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { cardRequest } from '../../shared/requests.ts';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useLeaving } from '../lib/leaving.ts';
import { countAgents } from '../lib/wall.ts';
import { Answers, hasAnswers } from './choices.tsx';
import { Progress } from './progress.tsx';

type Attempt = (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;

/** How long a request is shown as on its way, before the session itself tells that it writes. */
const ON_ITS_WAY = 12_000;
const WRITABLE = ['desktop', 'direct', 'resume'];

export interface CardRequest {
  /** Whether the user can ask for a card now. */
  can: boolean;
  /** Whether one was asked for and is being written. */
  pending: boolean;
  ask: () => void;
}

/** Asking a session to write its summary again: one message, sent on the user's click. */
export function useCardRequest(session: Session, withCard: boolean, attempt: Attempt): CardRequest {
  const [onItsWay, setOnItsWay] = useState(false);
  useEffect(() => {
    if (!onItsWay) return;
    const timer = setTimeout(() => setOnItsWay(false), ON_ITS_WAY);
    return () => clearTimeout(timer);
  }, [onItsWay]);
  const pending = onItsWay || session.briefing === true;
  const idle = session.status !== 'working' && !pending;
  // Claude writes summaries once its setting is on; an agent reached through its service is told how in the request.
  const able =
    session.agent === 'claude' ? withCard && WRITABLE.includes(session.reach) : session.reach === 'remote';
  return {
    can: able && idle,
    pending,
    ask: () => {
      setOnItsWay(true);
      void attempt(() => api.send(session.key, cardRequest(session.agent))).then(
        (sent) => sent || setOnItsWay(false),
      );
    },
  };
}

/** The summary comes with an answer: after one that brought none, it tells an earlier state. */
export function isStale(session: Session, request: CardRequest): boolean {
  return request.can && Boolean(session.topic) && !session.carded;
}

function Line({ mark, quiet, children }: { mark: string; quiet?: boolean; children: ReactNode }) {
  return (
    <p className={`line ${quiet ? 'is-quiet' : ''}`}>
      <span className="mark" aria-hidden>
        {mark}
      </span>
      <span>{children}</span>
    </p>
  );
}

interface Props {
  session: Session;
  request: CardRequest;
  attempt: Attempt;
  /** Whole texts, for the enlarged window. */
  full?: boolean;
  onSent?: (message: string) => void;
}

/**
 * What to know of a session without reading it, with the marks the agent itself uses: its subject, where it
 * stands, what is awaited, and what the user has to do.
 */
export function CardView({ session, request, attempt, full, onSent }: Props) {
  const { status, title, mission, topic, headline, waiting, doing, tasks, subAgents, ask, carded, sent } =
    session;
  const asked = session.request ?? mission;
  // From the key press to the agent's start, what the window said belongs to the turn before.
  const departing = useLeaving(session.key);
  const awaited = departing || sent !== undefined;
  const state = headline === ask ? undefined : headline;
  const working = status === 'working';
  // A declared step says more than the action under way.
  const elsewhere = waiting ?? (tasks.length === 0 ? doing : undefined);
  const resting = working ? 'Au travail' : full ? undefined : 'Clique pour lire la conversation';
  const answers = hasAnswers(session);
  const stale = isStale(session, request);
  const refresh = (event: MouseEvent) => {
    event.stopPropagation();
    request.ask();
  };
  return (
    <div className={`card ${full ? 'is-full' : ''}`}>
      {stale && !full && (
        <p className="stale">
          Ce résumé date d’avant la dernière réponse.
          <button className="link" title="Lui envoie un message. Compte comme un message." onClick={refresh}>
            Actualiser
          </button>
        </p>
      )}
      {topic ? (
        <Line mark="📍">{topic}</Line>
      ) : (
        asked &&
        asked !== title && (
          <Line mark="💬" quiet>
            <b>Ta demande :</b> {asked}
          </Line>
        )
      )}
      {request.pending ? (
        <Line mark="✍️" quiet>
          Le résumé s’écrit…
        </Line>
      ) : (
        !awaited &&
        (state ?? (ask ? undefined : resting)) && <Line mark={carded ? '✅' : ''}>{state ?? resting}</Line>
      )}
      {awaited && (
        <Line mark="✉️" quiet>
          {departing ? 'Envoi du message…' : 'Message envoyé. Il se met en route…'}
        </Line>
      )}
      {elsewhere && elsewhere !== ask && <Line mark="⏳">{elsewhere}</Line>}
      {(ask || answers) && !request.pending && !awaited && (
        <div className="todo">
          {ask && <Line mark="👉">{ask}</Line>}
          <Answers session={session} attempt={attempt} onSent={onSent} />
        </div>
      )}
      {working && <Progress tasks={tasks} />}
      {working && tasks.length === 0 && subAgents.some(({ status }) => status === 'running') && (
        <Line mark="" quiet>
          {countAgents(subAgents)}
        </Line>
      )}
      {request.can && !topic && !answers && (
        <button
          className="soft ask-card"
          title="Lui envoie un message pour qu’il résume où il en est. Compte comme un message."
          onClick={refresh}
        >
          <RefreshCw size={12} /> Demander le résumé
        </button>
      )}
    </div>
  );
}
