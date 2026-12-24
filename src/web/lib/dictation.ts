import { useSyncExternalStore } from 'react';
import { api } from './api.ts';

/** `starting` until Claude Code hears, `writing` while its last words arrive. */
type Phase = 'starting' | 'listening' | 'writing';

/** There is one microphone: the box it writes in, and how far it got. */
let current: { owner: string; phase: Phase } | undefined;
const readers = new Set<() => void>();

function set(next: typeof current): void {
  current = next;
  for (const reader of readers) reader();
}

function watch(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** The microphone seen from one box: its phase there, or that another box has it. */
export function useDictation(owner: string): Phase | 'elsewhere' | undefined {
  return useSyncExternalStore(watch, () =>
    current && current.owner !== owner ? 'elsewhere' : current?.phase,
  );
}

/** Turns the microphone on for a box, with the dictation of a session. Fails with what Claude Code answered. */
export async function listen(key: string, owner: string): Promise<void> {
  if (current) return;
  set({ owner, phase: 'starting' });
  try {
    await api.dictation('listen', key);
    set({ owner, phase: 'listening' });
  } catch (failure) {
    set(undefined);
    throw failure;
  }
}

/** Turns the microphone off. Resolves to what was said. */
export async function heard(): Promise<string> {
  if (current?.phase !== 'listening') return '';
  set({ owner: current.owner, phase: 'writing' });
  try {
    return (await api.dictation('heard')).text;
  } finally {
    set(undefined);
  }
}

/** Turns the microphone off and drops what was said. */
export function quiet(): void {
  if (!current) return;
  set(undefined);
  void api.dictation('quiet').catch(() => undefined);
}

// A page that goes away must not leave the microphone on.
window.addEventListener('pagehide', () => {
  if (current) void fetch('/api/dictation', { method: 'POST', keepalive: true, body: '{"step":"quiet"}' });
});
