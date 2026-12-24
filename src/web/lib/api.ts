import type { ChatPage, Size } from '../../shared/types.ts';
import { whileLeaving } from './leaving.ts';
import { t, type Locale } from '../../shared/texts/index.ts';

async function call<Result>(method: string, path: string, body?: unknown): Promise<Result> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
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
}

export const api = {
  messages: (key: string, before?: number) =>
    call<ChatPage>('GET', `${session(key)}/messages${before ? `?before=${before}` : ''}`),
  send: (key: string, text: string): Target =>
    whileLeaving(key, () => call('POST', `${session(key)}/send`, { text })),
  dictation: (step: 'listen' | 'heard' | 'quiet', key?: string) =>
    call<{ text: string }>('POST', '/dictation', { step, key }),
  act: (key: string, action: 'resume' | 'interrupt' | 'stop' | 'open' | 'share'): Target =>
    call('POST', `${session(key)}/${action}`, {}),
  /** Null takes a size or a feature away. */
  mark: (key: string, marks: Marks) => call<undefined>('PATCH', session(key), marks),
  rename: (key: string, title: string) => call<undefined>('PUT', `${session(key)}/title`, { title }),
  renameFeature: (from: string, to: string) => call<undefined>('PUT', '/features', { from, to }),
  start: (agent: string, cwd: string, prompt: string): Target =>
    call('POST', '/agents', { agent, cwd, prompt }),
  signIn: (agent: string): Target => call('POST', `/agents/${agent}/sign-in`, {}),
  refreshAgents: () => call('POST', '/agents/refresh', {}),
  standing: (enabled: boolean) => call<undefined>('PUT', '/standing', { enabled }),
  suggestions: (enabled: boolean) => call<undefined>('PUT', '/suggestions', { enabled }),
  sharing: (enabled: boolean) => call<undefined>('PUT', '/sharing', { enabled }),
  language: (locale: Locale) => call<undefined>('PUT', '/language', { locale }),
  notifications: (enabled: boolean) => call('PUT', '/notifications', { enabled }),
};
