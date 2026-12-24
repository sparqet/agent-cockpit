import type { ChatPage, Later, Size } from '../../shared/types.ts';
import { whileLeaving } from './leaving.ts';
import { t, type Locale } from '../../shared/texts/index.ts';

/** Browsers let a closed page finish small requests only: 64 kB in all, and a character takes up to 3 bytes. */
const KEPT_ALIVE = 4000;

async function call<Result>(method: string, path: string, body?: unknown): Promise<Result> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(`/api${path}`, {
    method,
    headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
    body: payload,
    // A message still leaves when the page is closed right after.
    keepalive: payload !== undefined && payload.length < KEPT_ALIVE,
  });
  const result = (await response.json().catch(() => ({}))) as Result & { error?: string };
  if (!response.ok) throw new Error(result.error ?? t.page.failed(response.status));
  return result;
}

const session = (key: string) => `/sessions/${encodeURIComponent(key)}`;
type Target = Promise<{ key: string }>;

/** What the user decides about a window. */
interface Marks {
  pinned?: boolean;
  settled?: boolean;
  feature?: string | null;
  place?: number;
  size?: Size | null;
  later?: Later | null;
}

export const api = {
  messages: (key: string, before?: number) =>
    call<ChatPage>('GET', `${session(key)}/messages${before ? `?before=${before}` : ''}`),
  send: (key: string, text: string): Target =>
    whileLeaving(key, () => call('POST', `${session(key)}/send`, { text })),
  /** Prepares a message: it leaves once the agent has finished, or right away and is kept if it cannot. */
  queue: (key: string, text: string, now = false) =>
    call<undefined>('POST', `${session(key)}/queue`, { text, now }),
  sendQueued: (key: string, id: string): Target =>
    whileLeaving(key, () => call('POST', `${session(key)}/queue/${id}`, {})),
  dropQueued: (key: string, id: string) => call<undefined>('DELETE', `${session(key)}/queue/${id}`),
  dictation: (step: 'listen' | 'heard' | 'quiet', key?: string) =>
    call<{ text: string }>('POST', '/dictation', { step, key }),
  act: (key: string, action: 'resume' | 'interrupt' | 'stop' | 'open' | 'share'): Target =>
    call('POST', `${session(key)}/${action}`, {}),
  /** Null takes a size, a feature or a delay away. */
  mark: (key: string, marks: Marks) => call<undefined>('PATCH', session(key), marks),
  rename: (key: string, title: string) => call<undefined>('PUT', `${session(key)}/title`, { title }),
  renameFeature: (from: string, to: string) => call<undefined>('PUT', '/features', { from, to }),
  /** Takes a feature away. Gives the sessions that were in it: they stay on the wall. */
  undoFeature: (name: string) => call<{ keys: string[] }>('DELETE', `/features/${encodeURIComponent(name)}`),
  start: (agent: string, cwd: string, prompt: string, feature?: string): Target =>
    call('POST', '/agents', { agent, cwd, prompt, feature }),
  signIn: (agent: string): Target => call('POST', `/agents/${agent}/sign-in`, {}),
  refreshAgents: () => call('POST', '/agents/refresh', {}),
  standing: (enabled: boolean) => call<undefined>('PUT', '/standing', { enabled }),
  suggestions: (enabled: boolean) => call<undefined>('PUT', '/suggestions', { enabled }),
  sharing: (enabled: boolean) => call<undefined>('PUT', '/sharing', { enabled }),
  language: (locale: Locale) => call<undefined>('PUT', '/language', { locale }),
  notifications: (enabled: boolean) => call('PUT', '/notifications', { enabled }),
};
