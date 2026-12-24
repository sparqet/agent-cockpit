import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CapySource } from '../../src/server/sources/capy/source.ts';
import type { Observed } from '../../src/server/sources/source.ts';

/** A Capy that answers from a file, with the calls it got. */
export function fakeCapy(answers: Record<string, string>, kept?: string) {
  const folder = mkdtempSync(join(tmpdir(), 'cockpit-capy-'));
  const [answersFile, callsFile] = [join(folder, 'answers.json'), join(folder, 'calls.jsonl')];
  writeFileSync(answersFile, JSON.stringify(answers));
  writeFileSync(callsFile, '');
  const server = fileURLToPath(new URL('fake-capy.ts', import.meta.url));
  let memory = kept;
  const reached: boolean[] = [];
  const source = new CapySource(
    [process.execPath, server, answersFile, callsFile],
    () => true,
    { read: () => memory, write: (value) => (memory = value) },
    (reachable) => reached.push(reachable),
  );
  const seen = new Map<string, Observed>();
  const sink = { upsert: (session: Observed) => seen.set(session.id, session), remove() {}, messages() {} };
  const calls = () =>
    readFileSync(callsFile, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as [string, Record<string, unknown>]);
  /** From now on Capy answers this; text that is not answers makes it fail. */
  const answer = (next: Record<string, string> | string) =>
    writeFileSync(answersFile, typeof next === 'string' ? next : JSON.stringify(next));
  return { source, sink, seen, calls, reached, answer, remembered: () => memory };
}
