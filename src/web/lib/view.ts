import { useState } from 'react';
import type { Session } from '../../shared/types.ts';

export type View = 'conversation' | 'terminal';

/** What a large window shows of a session: its conversation, or its terminal. */
export function useView(session: Session) {
  const { terminal } = session;
  const hasHistory = session.mission !== undefined || !terminal;
  const [choice, setChoice] = useState<View>();
  // A prompt can only be answered in the terminal, so that is what opens then.
  const [wantsTerminal] = useState(
    session.status === 'attention' || (session.reach === 'terminal' && session.mission !== undefined),
  );
  const preferred = wantsTerminal ? 'terminal' : 'conversation';
  const view: View = !terminal ? 'conversation' : !hasHistory ? 'terminal' : (choice ?? preferred);
  return { view, canSwitch: terminal !== undefined && hasHistory, setView: setChoice };
}
