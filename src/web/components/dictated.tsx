import { useEffect, useRef, type TextareaHTMLAttributes } from 'react';
import { quiet } from '../lib/dictation.ts';
import { MicButton, useVoice } from './mic.tsx';

interface Props extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  /** The session Claude's dictation is started for; without one, the box is only typed in. */
  voiceKey?: string;
  /** Tells this box from the others: there is one microphone. */
  owner: string;
  value: string;
  onText: (text: string) => void;
  attempt: (action: () => Promise<undefined>) => Promise<boolean>;
}

/** A large text box with Claude's microphone, for the small windows that ask something. */
export function Dictated({ voiceKey, owner, value, onText, attempt, placeholder, ...others }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const voice = useVoice({ sessionKey: voiceKey ?? '', owner, box, text: value, onText, attempt });
  const isOn = useRef(false);
  useEffect(() => {
    isOn.current = voice.phase !== undefined && voice.phase !== 'elsewhere';
  });
  // The window that asked for it closes: nobody is left to read what is said.
  useEffect(() => () => void (isOn.current && quiet()), []);
  return (
    <span className="dictated">
      <textarea
        {...others}
        ref={box}
        value={value}
        placeholder={voice.placeholder ?? placeholder}
        readOnly={voice.listening || voice.waiting}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => void (voiceKey !== undefined && voice.onKey(event))}
      />
      {voiceKey !== undefined && <MicButton voice={voice} />}
    </span>
  );
}
