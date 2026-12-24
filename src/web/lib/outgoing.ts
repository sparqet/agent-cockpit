import { useState } from 'react';

/** A message on its way, shown before the agent's history holds it. */
export interface Outgoing {
  at: number;
  text: string;
}

/** The messages that left a window, for the discussion it shows. */
export function useOutgoing() {
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  return {
    outgoing,
    sending: (text: string) => setOutgoing((sent) => [...sent, { at: Date.now(), text }]),
    unsent: (text: string) => setOutgoing((sent) => sent.filter((one) => one.text !== text)),
  };
}
