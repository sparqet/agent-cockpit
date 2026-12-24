import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useLeaving } from '../lib/leaving.ts';
import { SendButton } from './send-button.tsx';
import { t } from '../../shared/texts/index.ts';

/** How an answer is chosen where it does not leave at once. */
export interface Picking {
  /** Takes the chosen message in place of sending it. */
  onPick?: (message: string) => void;
  /** Whether a digit chooses each answer: it is shown on its button. */
  numbered?: boolean;
}

interface Props extends Picking {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  /** Called with the message once it has left. */
  onSent?: (message: string) => void;
}

/** Whether the answers an agent prepared can be sent from here. */
export function hasAnswers({ choices, reach }: Session): boolean {
  return choices.length > 0 && reach !== 'none' && reach !== 'terminal';
}

/** The answers the agent prepared, each sent with one click. */
export function Answers({ session, attempt, onPick, numbered, onSent }: Props) {
  const [busy, setBusy] = useState(false);
  if (!hasAnswers(session)) return null;
  const send = async (message: string) => {
    if (onPick) return onPick(message);
    setBusy(true);
    if (await attempt(() => api.send(session.key, message))) onSent?.(message);
    setBusy(false);
  };
  return (
    <div className="answers" onClick={(event) => event.stopPropagation()}>
      {session.choices.map(({ label, message }, index) => (
        <SendButton
          key={label}
          title={message === label ? t.composer.sendThis : message}
          disabled={busy}
          onSend={() => void send(message)}
        >
          {numbered && <kbd>{index + 1}</kbd>}
          {label}
        </SendButton>
      ))}
    </div>
  );
}

/** What the agent asks, with its answers: for a discussion, which leaves out the card where the question is. */
export function Question(props: Props) {
  const { key, ask, sent, status } = props.session;
  const departing = useLeaving(key);
  const asks = ask && status !== 'working' && sent === undefined && !departing;
  return (
    <>
      {asks && <p className="question">👉 {ask}</p>}
      <Answers {...props} />
    </>
  );
}
