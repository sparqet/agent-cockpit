import { ArrowUp, ExternalLink, Mic, Square, SquareTerminal } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { rememberSent, sentTo, useDraft } from '../lib/hooks.ts';

interface Props {
  session: Session;
  /** Runs an action and shows its failure; resolves to whether it succeeded. */
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onExpand: () => void;
  autoFocus?: boolean;
  /** Shows the message leaving, where no conversation is there to show it. */
  bubble?: boolean;
  /** Called when a message leaves the box, then when it has arrived, or when it could not be sent. */
  onSending?: (text: string) => void;
  onSent?: (text: string) => void;
  onUnsent?: (text: string) => void;
}

/** How long a message that left stays in sight. */
const BUBBLE_SHOWN = 3200;

/** Where the user talks to an agent, by keyboard or with the agent's own dictation. */
export function Composer(props: Props) {
  const { session, attempt, onExpand, autoFocus, bubble, onSending, onSent, onUnsent } = props;
  const [text, setText] = useDraft(session.key);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<{ text: string; arrived: boolean }>();
  const box = useRef<HTMLTextAreaElement>(null);
  const { reach, terminal, replies } = session;
  const listening = terminal?.listening === true;

  const perform = async (action: () => Promise<{ key: string }>) => {
    setBusy(true);
    const succeeded = await attempt(action);
    setBusy(false);
    return succeeded;
  };
  useEffect(() => {
    if (!gone?.arrived) return;
    const timer = setTimeout(() => setGone(undefined), BUBBLE_SHOWN);
    return () => clearTimeout(timer);
  }, [gone]);
  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    // The message leaves the box at once; it comes back if it could not be sent.
    setText('');
    setGone({ text: message, arrived: false });
    onSending?.(message);
    if (await perform(() => api.send(session.key, message))) {
      rememberSent(session.key, message);
      setGone({ text: message, arrived: true });
      onSent?.(message);
    } else {
      setGone(undefined);
      setText(message);
      onUnsent?.(message);
    }
  };
  // Tab writes the first ready message, then the next one. After the last, it moves on as usual.
  const nextReply = text === '' ? replies[0] : replies[replies.indexOf(text) + 1 || replies.length];
  const takeReply = () => {
    if (!nextReply) return;
    setText(nextReply);
    box.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const accepts = event.key === 'Tab' ? !event.shiftKey : event.key === 'ArrowRight' && text === '';
    if (accepts && nextReply) {
      event.preventDefault();
      takeReply();
      return;
    }
    // Up and down go through what was sent before, as in a terminal, while nothing else is being written.
    const sent = sentTo(session.key);
    const at = text === '' ? sent.length : sent.indexOf(text);
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (step !== 0 && at !== -1 && at + step >= 0 && at + step <= sent.length && sent.length > 0) {
      event.preventDefault();
      setText(sent[at + step] ?? '');
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  };

  if (reach === 'none' || reach === 'terminal') {
    return (
      <div className="composer is-note">
        {reach === 'none' && !session.canOpen && <span>Dans une autre application</span>}
        {reach === 'terminal' && (
          <button className="soft" onClick={onExpand}>
            <SquareTerminal size={14} /> Répondre
          </button>
        )}
        {session.canOpen && (
          <button className="soft" onClick={() => void perform(() => api.act(session.key, 'open'))}>
            <ExternalLink size={14} /> Ouvrir
          </button>
        )}
      </div>
    );
  }
  const placeholder = listening ? 'Je t’écoute… appuie encore pour envoyer' : (replies[0] ?? 'Écrire…');
  return (
    <div className={`composer ${listening ? 'is-listening' : ''} ${replies[0] ? 'has-reply' : ''}`}>
      {bubble && gone && <p className={`sent ${gone.arrived ? 'has-arrived' : ''}`}>{gone.text}</p>}
      <textarea
        ref={box}
        rows={1}
        value={text}
        placeholder={placeholder}
        title={reach === 'desktop' ? 'Envoyé dans cette même session, dans Claude Desktop' : undefined}
        aria-label={`Message pour ${session.title}`}
        disabled={busy || listening}
        autoFocus={autoFocus}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {nextReply && !listening && !busy && (
        <button
          className="tab-key"
          title={text ? 'Autre réponse proposée' : 'Prendre cette réponse, puis Entrée pour l’envoyer'}
          onClick={takeReply}
        >
          Tab
        </button>
      )}
      {session.canInterrupt && (
        <button
          className="icon"
          title="Interrompre"
          onClick={() => void perform(() => api.act(session.key, 'interrupt'))}
        >
          <Square size={13} fill="currentColor" />
        </button>
      )}
      {session.canDictate && !text && (
        <button
          className={`icon mic ${listening ? 'on' : ''}`}
          title={listening ? 'Arrêter et envoyer' : 'Parler avec le vocal de Claude'}
          disabled={busy}
          onClick={() => void perform(() => api.act(session.key, 'dictate'))}
        >
          <Mic size={15} />
        </button>
      )}
      {reach === 'desktop' && !text && (
        <button
          className="icon mic"
          title="Parler : ouvre cette session dans Claude, où se trouve son micro"
          disabled={busy}
          onClick={() => void perform(() => api.act(session.key, 'open'))}
        >
          <Mic size={15} />
        </button>
      )}
      {text && (
        <button className="icon send" title="Envoyer" disabled={busy} onClick={() => void send()}>
          <ArrowUp size={15} />
        </button>
      )}
    </div>
  );
}
