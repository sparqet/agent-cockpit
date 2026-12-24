import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { t } from '../../shared/texts/index.ts';

interface Props {
  session: Session;
  as: 'h1' | 'h2';
  /** Whether the name is being changed. */
  renaming: boolean;
  /** Asked for by a double click on the name. */
  onRename: () => void;
  onDone: () => void;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
}

/** The name of a session, which the user can change. */
export function SessionTitle({ session, as: Heading, renaming, onRename, onDone, attempt }: Props) {
  // The new name is shown at once; the session's own application takes a moment to tell it back.
  const [sent, setSent] = useState<{ name: string; was: string }>();
  const title = sent?.was === session.title ? sent.name : session.title;
  const rename = (name: string) => {
    onDone();
    const wanted = name.trim();
    if (!wanted || wanted === title) return;
    setSent({ name: wanted, was: session.title });
    const renamed = attempt(async () => {
      await api.rename(session.key, wanted);
      return undefined;
    });
    void renamed.then((done) => done || setSent(undefined));
  };
  if (!renaming) {
    return (
      <Heading title={title} onDoubleClick={onRename}>
        {title}
      </Heading>
    );
  }
  return (
    <input
      className="rename"
      autoFocus
      defaultValue={title}
      maxLength={80}
      aria-label={t.feature.sessionName}
      onFocus={(event) => event.target.select()}
      onBlur={(event) => rename(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') rename(event.currentTarget.value);
        if (event.key === 'Escape') onDone();
      }}
    />
  );
}
