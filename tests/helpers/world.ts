import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const until = async (condition: () => boolean, timeout = 8000): Promise<void> => {
  const deadline = Date.now() + timeout;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
};

/** A temporary home where `claude` is the stand-in, so that no test touches a real account. */
export function fakeWorld() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cockpit-')));
  const folder = (name: string) => {
    mkdirSync(join(root, name), { recursive: true });
    return join(root, name);
  };
  const bin = folder('bin');
  symlinkSync(fileURLToPath(new URL('fake-claude.mjs', import.meta.url)), join(bin, 'claude'));
  // Nothing opens for real: the address is only noted.
  writeFileSync(join(bin, 'open'), `#!/bin/sh\necho "$1" >> '${root}/opened.txt'\n`, { mode: 0o755 });
  // Claude Desktop is never touched: what would be typed there is noted, and the answer is chosen.
  const answer = join(root, 'desktop-answer.txt');
  writeFileSync(answer, 'sent');
  const typist = `#!/bin/sh\ncat > '${root}/desktop-typed.json'\nprintf '{"result":"%s"}' "$(cat '${answer}')"\n`;
  writeFileSync(join(bin, 'osascript'), typist, { mode: 0o755 });
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${previousPath}`;
  process.env.FAKE_CLAUDE_HOME = folder('fake');
  folder('claude/sessions');
  const signIn = (status: object) => writeFileSync(join(root, 'fake', 'auth.json'), JSON.stringify(status));
  signIn({ loggedIn: true, authMethod: 'claude.ai' });
  return {
    paths: {
      data: folder('data'),
      claude: folder('claude'),
      claudeDesktop: folder('desktop'),
      codex: folder('codex'),
    },
    folder,
    signIn,
    /** Makes the sessions started from now on stay at work. */
    keepBusy: () => writeFileSync(join(root, 'fake', 'busy'), ''),
    /** Declares a session held by another application. */
    elsewhere: (sessionId: string, status: string) => {
      writeFileSync(join(folder('fake/running'), 'other.json'), JSON.stringify({ sessionId, status }));
    },
    /** Makes a project whose repository has an address. */
    checkout: (path: string, origin: string) => {
      const cwd = folder(path);
      execFileSync('git', ['init', '-q', '-b', 'mine', cwd]);
      execFileSync('git', ['-C', cwd, 'config', 'remote.origin.url', origin]);
      return cwd;
    },
    /** What Claude Code lists of the cloud, for every project. */
    inCloud: (list: string) => writeFileSync(join(folder('fake'), 'cloud.txt'), list),
    /** The conversations of those sessions. One that is not given does not load. */
    cloudTalks: (talks: { title: string; id: string; entries: object[] }[]) =>
      writeFileSync(join(folder('fake'), 'cloud-talks.json'), JSON.stringify(talks)),
    /** Lines the stand-in noted about the cloud: the lists it showed, the messages it took, the keys it got. */
    cloud: (what: 'lists.jsonl' | 'sent.jsonl' | 'keys.txt') => {
      try {
        return readFileSync(join(root, 'fake', `cloud-${what}`), 'utf8')
          .trim()
          .split('\n');
      } catch {
        return [];
      }
    },
    /** Declares a session that Claude Desktop knows. */
    inDesktop: (sessionId: string, appId: string, title = 'In Desktop', openedBy?: string) => {
      const file = join(folder('desktop/claude-code-sessions/account'), `${appId}.json`);
      const spawnedFrom = openedBy && { sessionId: openedBy };
      const session = { sessionId: appId, cliSessionId: sessionId, title, lastActivityAt: 1, spawnedFrom };
      writeFileSync(file, JSON.stringify(session));
    },
    /** Chooses how the next messages typed in Claude Desktop end. */
    desktopAnswers: (result: string) => writeFileSync(answer, result),
    typedInDesktop: () =>
      JSON.parse(readFileSync(join(root, 'desktop-typed.json'), 'utf8')) as Record<string, string>,
    opened: () => readFileSync(join(root, 'opened.txt'), 'utf8').trim(),
    launches: () =>
      readFileSync(join(root, 'fake', 'launches.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as string[]),
    typed: () => {
      try {
        return readFileSync(join(root, 'fake', 'typed.txt'), 'utf8');
      } catch {
        return '';
      }
    },
    transcript: (project: string, id: string, entries: object[]) => {
      const lines = entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');
      const path = join(folder(`claude/projects/${project}`), `${id}.jsonl`);
      writeFileSync(path, lines, { flag: 'a' });
    },
    cleanUp: () => {
      process.env.PATH = previousPath;
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export type World = ReturnType<typeof fakeWorld>;

const at = (minute: number) => new Date(Date.now() - 3_600_000 + minute * 60_000).toISOString();

export const said = (minute: number, text: string, extra: object = {}) => ({
  parentUuid: null,
  type: 'user',
  uuid: `u${minute}`,
  timestamp: at(minute),
  message: { role: 'user', content: text },
  ...extra,
});

export const answered = (minute: number, content: object[], stop: string | null = 'end_turn') => ({
  parentUuid: null,
  type: 'assistant',
  uuid: `a${minute}`,
  timestamp: at(minute),
  message: { id: `m${minute}`, role: 'assistant', model: 'test-model', content, stop_reason: stop },
});

export const text = (value: string) => ({ type: 'text', text: value });
export const tool = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input });
