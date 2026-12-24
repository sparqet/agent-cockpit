import { ArrowUp, ExternalLink, Mic, Square, SquareTerminal } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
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
  const { reach, terminal } = session;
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
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  };

  if (reach === 'none' || reach === 'terminal') {
    return (
      <div className="composer is-note">
        <span>
          {reach === 'terminal' ? 'Se pilote dans son terminal' : 'Ouverte dans une autre application'}
        </span>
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
  const placeholder = listening
    ? 'Claude t’écoute… appuie encore pour envoyer'
    : reach === 'copy'
      ? 'Continuer ici, dans une copie…'
      : 'Demander quelque chose…';
  return (
    <div className={`composer ${listening ? 'is-listening' : ''}`}>
      <textarea
        rows={1}
        value={text}
        placeholder={placeholder}
        aria-label={`Message pour ${session.title}`}
        disabled={busy || listening}
        autoFocus={autoFocus}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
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
      {text && (
        <button className="icon send" title="Envoyer" disabled={busy} onClick={() => void send()}>
          <ArrowUp size={15} />
        </button>
      )}
    </div>
  );
}
