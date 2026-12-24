import { RefreshCw } from 'lucide-react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { ASK_CARD } from '../../shared/requests.ts';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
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

/** Asking a Claude session to write its card again: one message, sent on the user's click. */
export function useCardRequest(session: Session, withCard: boolean, attempt: Attempt): CardRequest {
  const [onItsWay, setOnItsWay] = useState(false);
  useEffect(() => {
    if (!onItsWay) return;
    const timer = setTimeout(() => setOnItsWay(false), ON_ITS_WAY);
    return () => clearTimeout(timer);
  }, [onItsWay]);
  const pending = onItsWay || session.briefing === true;
  const idle = session.status !== 'working' && !pending;
  return {
    can: withCard && session.agent === 'claude' && idle && WRITABLE.includes(session.reach),
    pending,
    ask: () => {
      setOnItsWay(true);
      void attempt(() => api.send(session.key, ASK_CARD)).then((sent) => sent || setOnItsWay(false));
    },
  };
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
  const { status, title, mission, topic, headline, waiting, doing, tasks, ask, carded } = session;
  const asked = session.request ?? mission;
  const state = headline === ask ? undefined : headline;
  const working = status === 'working';
  // A declared step says more than the action under way.
  const elsewhere = waiting ?? (tasks.length === 0 ? doing : undefined);
  const resting = working ? 'Au travail' : full ? undefined : 'Clique pour lire la conversation';
  const answers = hasAnswers(session);
  // The summary comes with an answer: after one that brought none, it tells an earlier state.
  const stale = request.can && Boolean(topic) && !carded;
  const refresh = (event: MouseEvent) => {
    event.stopPropagation();
    request.ask();
  };
  return (
    <div className={`card ${full ? 'is-full' : ''}`}>
      {stale && (
        <p className="stale">
          Ce résumé date d’avant la dernière réponse.
          <button className="link" title="Lui envoie un message. Compte comme un message." onClick={refresh}>
            Actualiser
          </button>
        </p>
      )}
      {full && request.can && topic && !stale && (
        <button
          className="icon refresh"
          title="Actualiser le résumé. Compte comme un message."
          onClick={refresh}
        >
          <RefreshCw size={13} />
        </button>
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
          Claude écrit le résumé…
        </Line>
      ) : (
        (state ?? (ask ? undefined : resting)) && <Line mark={carded ? '✅' : ''}>{state ?? resting}</Line>
      )}
      {elsewhere && elsewhere !== ask && <Line mark="⏳">{elsewhere}</Line>}
      {(ask || answers) && !request.pending && (
        <div className="todo">
          {ask && <Line mark="👉">{ask}</Line>}
          <Answers session={session} attempt={attempt} onSent={onSent} />
        </div>
      )}
      {working && <Progress tasks={tasks} />}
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
