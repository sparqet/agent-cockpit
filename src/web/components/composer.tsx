import { ArrowUp, ExternalLink, Mic, Square, SquareTerminal } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface Props {
  session: Session;
  /** Runs an action and shows its failure; resolves to whether it succeeded. */
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onExpand: () => void;
  autoFocus?: boolean;
}

/** Where the user talks to an agent, by keyboard or with the agent's own dictation. */
export function Composer({ session, attempt, onExpand, autoFocus }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const { reach, terminal, replies } = session;
  const listening = terminal?.listening === true;

  const perform = async (action: () => Promise<{ key: string }>) => {
    setBusy(true);
    const succeeded = await attempt(action);
    setBusy(false);
    return succeeded;
  };
  const send = async () => {
    if (text.trim() && !busy && (await perform(() => api.send(session.key, text)))) setText('');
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
    <div className={`composer ${listening ? 'is-listening' : ''}`}>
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
