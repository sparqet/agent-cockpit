import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Session } from '../../../shared/types.ts';
import { run } from '../../lib/run.ts';
import { asObject, asString } from '../../lib/values.ts';
import { originOf } from '../../projects.ts';
import { AgentTerminal } from '../../terminals.ts';
import { sessionKey, type Sink, type Source } from '../source.ts';

const AGENT = 'claude';
const MINUTE = 60_000;
/** The list is read while someone looks at the wall, no more often than this for each project. */
const EVERY = 5 * MINUTE;
const LOOK = 5000;
/** Projects nobody touched for this long are left alone, and only the latest ones are read. */
const IN_USE = 14 * 24 * 60 * MINUTE;
const MAX_PROJECTS = 6;
/** Claude Code may ask whether it trusts a folder, or be slow in a large one: another one is tried then. */
const MAX_FOLDERS = 3;
const APPEARS_WITHIN = 8000;
const LEAVES_WITHIN = 2000;
/** Wide enough for whole titles. */
const SCREEN = { columns: 220, rows: 60 };
const ESCAPE = '\u001b';
const SEND_WITHIN = 60_000;

const UNITS: Record<string, number> = {
  s: 1000,
  m: MINUTE,
  h: 60 * MINUTE,
  d: 24 * 60 * MINUTE,
  w: 7 * 24 * 60 * MINUTE,
  mo: 30 * 24 * 60 * MINUTE,
  y: 365 * 24 * 60 * MINUTE,
};

export interface CloudRow {
  title: string;
  /** How long ago something happened there, as precisely as the list says it: « 11m ago » is known to the minute. */
  age: number;
  unit: number;
}

const HEADER = /^(\s*)Updated\s+Origin\s+Session title/;

/**
 * Reads the list that `claude --teleport` shows. Undefined when it is not on screen. The sessions of this computer
 * that are shared through Remote Control are in it too: the wall already has them.
 */
export function parseCloudList(screen: string): CloudRow[] | undefined {
  const lines = screen.split('\n');
  const top = lines.findIndex((line) => HEADER.test(line));
  const header = lines[top];
  if (header === undefined) return undefined;
  const [updated, origin, title] = ['Updated', 'Origin', 'Session title'].map((name) => header.indexOf(name));
  return lines.slice(top + 1).flatMap((line) => {
    if (!/^\s*❯?\s*\d+\. /.test(line)) return [];
    if (/remote control/i.test(line.slice(origin, title))) return [];
    const [, count = '0', letter = 's'] = /(\d+)\s*(mo|[smhdwy])/.exec(line.slice(updated, origin)) ?? [];
    const unit = UNITS[letter] ?? MINUTE;
    const name = line.slice(title).trim();
    return name ? [{ title: name, age: Number(count) * unit, unit }] : [];
  });
}

/** The id of a cloud session, in what Claude's applications copy: the id itself, or the address of the session. */
export const cloudIdIn = (text: string): string | undefined =>
  /\b(?:session|cse)_[A-Za-z0-9]{8,}\b/.exec(text)?.[0];

/** Where Claude shows a cloud session, or all of them. */
export const cloudLink = (id?: string): string => `https://claude.ai/code${id ? `/${id}` : ''}`;

/**
 * Leaves a message to a cloud session, with the command documented for it. It waits there until Claude reads it.
 * Resolves to why it was refused, if it was; `unsure` when nothing says whether it left.
 */
export async function sendToCloud(id: string, text: string): Promise<{ error?: string; unsure?: boolean }> {
  const { stdout } = await run('claude', ['-p', '--cloud', id, '--output-format', 'json'], {
    input: text,
    timeout: SEND_WITHIN,
  });
  const answer = (() => {
    try {
      return asObject(JSON.parse(stdout));
    } catch {
      return undefined;
    }
  })();
  if (answer?.ok === true) return {};
  return answer?.ok === false ? { error: asString(answer.error) ?? '' } : { unsure: true };
}

interface Project {
  origin: string;
  /** Its folders on this computer, the latest used first. */
  folders: string[];
}

/** The projects in use, from the sessions already known. */
export function projectsOf(sessions: Pick<Session, 'cwd' | 'lastAt'>[], now: number): Project[] {
  const projects = new Map<string, Project>();
  for (const { cwd, lastAt } of sessions.toSorted((a, b) => b.lastAt - a.lastAt)) {
    if (!cwd || now - lastAt > IN_USE || !existsSync(cwd)) continue;
    const origin = originOf(cwd);
    if (!origin) continue;
    const project = projects.get(origin) ?? { origin, folders: [] };
    projects.set(origin, project);
    if (!project.folders.includes(cwd)) project.folders.push(cwd);
  }
  return [...projects.values()].slice(0, MAX_PROJECTS);
}

/** « github.com/shop/web-app.git » is shop/web-app. */
const nameOf = (origin: string) =>
  origin
    .replace(/\.git\/?$/, '')
    .split(/[/:]/)
    .slice(-2)
    .join('/');

interface Options {
  /** Where the cockpit keeps its own files. */
  folder: string;
  /** The sessions already known, which tell the projects in use. */
  sessions: () => Session[];
  /** Whether someone looks at the wall. */
  isWatched: () => boolean;
  /** Called with the id under which Claude Code runs, so that it is never shown as a conversation. */
  onSession: (sessionId: string) => void;
  /** Shorter in the tests. */
  look?: number;
  every?: number;
}

/**
 * Claude's cloud sessions. They leave nothing on this computer, and Claude Code documents one way to see them: the
 * list that `claude --teleport` shows for a project. The cockpit opens that list, reads it and leaves with Escape,
 * the only key it ever presses there. It says which sessions exist and when each last moved; neither what they say
 * nor whether they are at work. No model is called.
 */
export class CloudSource implements Source {
  readonly agent = AGENT;
  readonly #options: Options;
  /** The sessions of each project, by key, as the list last showed them. */
  readonly #known = new Map<string, Map<string, { title: string; lastAt: number }>>();
  readonly #readAt = new Map<string, number>();
  /** The folder where the list came for each project. */
  readonly #works = new Map<string, string>();
  #sink?: Sink;
  #timer?: NodeJS.Timeout;
  #reading = false;
  #stopped = false;
  #terminal?: AgentTerminal;

  constructor(options: Options) {
    this.#options = options;
  }

  start(sink: Sink): Promise<void> {
    this.#sink = sink;
    this.#timer = setInterval(() => void this.#look(), this.#options.look ?? LOOK);
    this.#timer.unref();
    return Promise.resolve();
  }

  stop(): void {
    this.#stopped = true;
    clearInterval(this.#timer);
    this.#terminal?.kill();
  }

  /** Nothing it reports depends on the language. */
  retell(): void {
    return undefined;
  }

  /** Claude documents no way to read the conversation of a cloud session from outside. */
  messages(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  /** Has the lists read again soon: something was just sent. */
  refresh(): void {
    this.#readAt.clear();
  }

  async #look(): Promise<void> {
    if (this.#reading || !this.#options.isWatched()) return;
    this.#reading = true;
    try {
      const now = Date.now();
      for (const project of projectsOf(this.#options.sessions(), now)) {
        if (this.#stopped) return;
        if (now - (this.#readAt.get(project.origin) ?? 0) < (this.#options.every ?? EVERY)) continue;
        this.#readAt.set(project.origin, now);
        const rows = await this.#read(project);
        // A list that did not come says nothing: what was known stays.
        if (rows) this.#report(project.origin, rows);
      }
    } catch (error) {
      console.error('[cockpit] claude cloud:', error instanceof Error ? error.message : error);
    } finally {
      this.#reading = false;
    }
  }

  async #read({ origin, folders }: Project): Promise<CloudRow[] | undefined> {
    const known = this.#works.get(origin);
    const order = known && folders.includes(known) ? [known] : folders.slice(0, MAX_FOLDERS);
    this.#works.delete(origin);
    for (const folder of order) {
      const rows = await this.#listIn(folder, origin);
      if (!rows) continue;
      this.#works.set(origin, folder);
      return rows;
    }
    return undefined;
  }

  /**
   * Claude Code lists the sessions of the project that git names. Git is pointed at an empty copy of ours that only
   * holds the address of the project: whatever happens in that list, no file or branch of the user can change.
   */
  async #listIn(cwd: string, origin: string): Promise<CloudRow[] | undefined> {
    const mirror = join(this.#options.folder, createHash('sha256').update(origin).digest('hex').slice(0, 16));
    await mkdir(mirror, { recursive: true, mode: 0o700 });
    const git = { GIT_DIR: join(mirror, '.git'), GIT_WORK_TREE: mirror };
    const made = await run('git', ['init', '-q'], { cwd: mirror, env: git });
    const named = await run('git', ['config', 'remote.origin.url', origin], { cwd: mirror, env: git });
    if (!made.ok || !named.ok || this.#stopped) return undefined;

    const id = randomUUID();
    this.#options.onSession(id);
    const command = ['claude', '--session-id', id, '--teleport'];
    const nothing = () => undefined;
    const terminal = new AgentTerminal({ agent: AGENT, command, cwd, env: git }, nothing, nothing);
    this.#terminal = terminal;
    terminal.resize(SCREEN.columns, SCREEN.rows);
    const rows = await this.#listOn(terminal);
    terminal.write(ESCAPE);
    await within(LEAVES_WITHIN, () => terminal.exited);
    terminal.kill();
    return rows;
  }

  /** The list, once two looks at the screen agree: it is drawn in several steps. */
  async #listOn(terminal: AgentTerminal): Promise<CloudRow[] | undefined> {
    let before = '';
    let rows: CloudRow[] | undefined;
    await within(APPEARS_WITHIN, () => {
      const screen = terminal.screen();
      rows = parseCloudList(screen);
      const steady = rows !== undefined && screen === before;
      before = screen;
      return steady || terminal.exited;
    });
    return rows;
  }

  #report(origin: string, rows: CloudRow[]): void {
    const known = this.#known.get(origin);
    const now = Date.now();
    const seen = new Map<string, { title: string; lastAt: number }>();
    for (const { title, age, unit } of rows) {
      const id = `cloud-${createHash('sha256').update(`${origin}\n${title}`).digest('hex').slice(0, 20)}`;
      // Two sessions with one name cannot be told apart: the latest one is shown.
      if (seen.has(id)) continue;
      const before = known?.get(id)?.lastAt;
      const at = now - age;
      // « 2h ago » stays true for an hour: the session did not move each time the list is read.
      const lastAt = before !== undefined && Math.abs(at - before) < unit * 1.5 ? before : at;
      seen.set(id, { title, lastAt });
      this.#sink?.upsert({
        agent: AGENT,
        id,
        title,
        repo: nameOf(origin),
        status: 'unknown',
        live: false,
        lastAt,
        reach: 'cloud',
        canOpen: true,
      });
    }
    for (const id of known?.keys() ?? []) if (!seen.has(id)) this.#sink?.remove(sessionKey(AGENT, id));
    this.#known.set(origin, seen);
  }
}

async function within(limit: number, test: () => boolean): Promise<void> {
  for (const start = Date.now(); Date.now() - start < limit && !test();) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}
