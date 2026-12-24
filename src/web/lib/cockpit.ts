import { useEffect, useState } from 'react';
import type { CockpitState, ServerEvent } from '../../shared/types.ts';

const messageListeners = new Map<string, Set<() => void>>();

/** Calls back when the conversation of a session changes. */
export function onMessages(key: string, listener: () => void): () => void {
  const listeners = messageListeners.get(key) ?? new Set();
  messageListeners.set(key, listeners.add(listener));
  return () => listeners.delete(listener);
}

function apply(state: CockpitState | undefined, event: ServerEvent): CockpitState | undefined {
  if (event.type === 'state') {
    // The cockpit was updated behind this page.
    if (state && state.version !== event.state.version) location.reload();
    return event.state;
  }
  if (!state) return state;
  if (event.type === 'meta') return { sessions: state.sessions, ...event.meta };
  if (event.type !== 'sessions') return state;
  const sessions = new Map(state.sessions.map((session) => [session.key, session]));
  for (const session of event.sessions) sessions.set(session.key, session);
  for (const key of event.removed) sessions.delete(key);
  return { ...state, sessions: [...sessions.values()] };
}

/** State of the cockpit, kept current by the server. */
export function useCockpit(): { state?: CockpitState; connected: boolean } {
  const [state, setState] = useState<CockpitState>();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const events = new EventSource('/api/events');
    events.onopen = () => setConnected(true);
    events.onerror = () => setConnected(false);
    events.onmessage = ({ data }: MessageEvent<string>) => {
      const event = JSON.parse(data) as ServerEvent;
      if (event.type === 'messages') messageListeners.get(event.key)?.forEach((listener) => listener());
      else setState((current) => apply(current, event));
    };
    return () => events.close();
  }, []);
  return { state, connected };
}
