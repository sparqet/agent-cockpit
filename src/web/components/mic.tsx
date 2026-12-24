import { LoaderCircle, Mic } from 'lucide-react';
import type { KeyboardEvent, RefObject } from 'react';
import { heard, listen, quiet, useDictation } from '../lib/dictation.ts';
import { t } from '../../shared/texts/index.ts';

interface Options {
  /** The session Claude's dictation is started for. */
  sessionKey: string;
  /** What the words are for, when it is not the message box of that session. */
  owner?: string;
  box: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onText: (text: string) => void;
  attempt: (action: () => Promise<undefined>) => Promise<boolean>;
}

/** Claude's own dictation for a text box. The words go after what it holds, and wait there: nothing is sent. */
export function useVoice({ sessionKey, owner = sessionKey, box, text, onText, attempt }: Options) {
  const phase = useDictation(owner);
  const listening = phase === 'listening';
  const waiting = phase === 'starting' || phase === 'writing';
  const toggle = async () => {
    if (!listening) {
      // The box keeps the keyboard: Escape there forgets what is being said.
      box.current?.focus();
      return void attempt(async () => void (await listen(sessionKey, owner)));
    }
    const said = await heard().catch(() => '');
    if (said) onText(text.trim() ? `${text.trimEnd()} ${said}` : said);
    box.current?.focus();
  };
  /** Its keys: Alt+M turns the microphone on and off, Escape forgets. Tells whether the key was one of them. */
  const onKey = (event: KeyboardEvent): boolean => {
    if (event.altKey && event.code === 'KeyM' && phase !== 'elsewhere' && !waiting) {
      event.preventDefault();
      void toggle();
      return true;
    }
    if (event.key !== 'Escape' || !phase || phase === 'elsewhere') return false;
    event.stopPropagation();
    quiet();
    return true;
  };
  const placeholder =
    phase === 'starting'
      ? t.composer.micStarting
      : listening
        ? t.composer.listening
        : phase === 'writing'
          ? t.composer.transcribing
          : undefined;
  return { phase, listening, waiting, toggle, onKey, placeholder };
}

export function MicButton({ voice }: { voice: ReturnType<typeof useVoice> }) {
  const { phase, listening, waiting, toggle } = voice;
  const title = listening
    ? t.composer.micStop
    : phase === 'elsewhere'
      ? t.composer.micElsewhere
      : t.composer.dictate;
  return (
    <button
      type="button"
      className={`icon mic ${listening ? 'on' : ''} ${waiting ? 'is-waiting' : ''}`}
      title={title}
      disabled={waiting || phase === 'elsewhere'}
      onClick={() => void toggle()}
    >
      {waiting ? <LoaderCircle size={15} /> : <Mic size={15} />}
    </button>
  );
}
