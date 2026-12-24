import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChatPage, Session } from '../../../shared/types.ts';
import { Refusal } from '../../lib/errors.ts';
import { parseLine, readLines } from '../../lib/jsonl.ts';
import { originOf } from '../../projects.ts';
import { emptyHistory, type History } from '../history.ts';
import { sessionKey, type Observed, type Sink, type Source } from '../source.ts';
import { CloudCommand, ownCloudId, type CloudRow, type Place } from './cloud-command.ts';
import { readChat } from './messages.ts';
import { isRelevant, reduceClaude } from './reducer.ts';
import { observeClaude } from './source.ts';
import { t } from '../../../shared/texts/index.ts';

const AGENT = 'claude';
const MINUTE = 60_000;
/** Everything here happens while someone looks at the wall. The list of a project is read this often at most. */
const LIST_EVERY = 5 * MINUTE;
/** How old the copy of a conversation may get: one at work, one that is being read, one just written to. */
const COPY_EVERY = { working: 2 * MINUTE, read: MINUTE, readAtWork: 20_000, written: 10_000 };
/** The page asks for a conversation on screen again and again: after this long, nobody reads it any more. */
const READ_WITHIN = 45_000;
const ANSWERS_WITHIN = 5 * MINUTE;
const RETRY = 5 * MINUTE;
/** A turn that has not ended is at work, unless nothing came for this long: its machine was put away. */
const SILENT = 30 * MINUTE;
const LOOK = 5000;
/** Projects nobody touched for this long are left alone, and only the latest ones are read. */
const IN_USE = 14 * 24 * 60 * MINUTE;
const MAX_PROJECTS = 6;
/** Claude Code may ask whether it trusts a folder, or be slow in a large one: another one is tried then. */
const MAX_FOLDERS = 3;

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

/** What the cockpit has of a cloud session. */
interface Known {
  origin: string;
  title: string;
  /** When it last moved, as far as the list tells. */
  lastAt: number;
  history?: History;
  cloudId?: string;
  copiedAt?: number;
  failedAt?: number;
  readAt?: number;
  writtenAt?: number;
}

interface Options {
  /** Where the cockpit keeps its own files. */
  folder: string;
  /** Where Claude Code keeps its own. */
  claude: string;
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
 * Claude's cloud sessions. They leave nothing on this computer: Claude Code lists them, and brings a copy of their
 * conversation when asked. The cockpit keeps the latest copy of each, and has it brought again when the session
 * moves or is being read. One Claude Code runs at a time, for a few seconds, and no model is called.
 */
export class CloudSource implements Source {
  readonly agent = AGENT;
  readonly #options: Options;
  readonly #command: CloudCommand;
  readonly #known = new Map<string, Known>();
  /** The projects as last seen, and when the list of each was asked for. */
  readonly #projects = new Map<string, Project>();
  readonly #listedAt = new Map<string, number>();
  /** The folder where Claude Code answered for each project. */
  readonly #works = new Map<string, string>();
  /** Conversations someone waits for: they come first. */
  readonly #awaited = new Map<string, (() => void)[]>();
  #sink?: Sink;
  #timer?: NodeJS.Timeout;
  #busy = false;
  #stopped = false;

  constructor(options: Options) {
    this.#options = options;
    this.#command = new CloudCommand(options);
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
    this.#command.stop();
    this.#answer();
  }

  retell(): void {
    for (const id of this.#known.keys()) this.#tell(id);
  }

  /** The latest copy. Being asked for means being read: a fresher one follows, now and then. */
  async messages(id: string, before?: number): Promise<ChatPage | undefined> {
    const session = this.#known.get(id);
    if (!session) return undefined;
    session.readAt = Date.now();
    if (!session.copiedAt) {
      session.failedAt = undefined;
      await new Promise<void>((resolve) => {
        this.#awaited.set(id, [...(this.#awaited.get(id) ?? []), resolve]);
        void this.#look();
      });
      if (!session.copiedAt) throw new Refusal(t.refused.cloudUnread);
    }
    return readChat(this.#pathOf(id), before);
  }

  /** A message just left for a session: its answer is looked for. */
  written(id: string): void {
    const session = this.#known.get(id);
    if (session) session.writtenAt = Date.now();
  }

  /** Does what is due, one thing at a time, until nothing is. */
  async #look(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      for (let next = this.#next(); next && !this.#stopped; next = this.#next()) await next();
    } catch (error) {
      console.error('[cockpit] claude cloud:', error instanceof Error ? error.message : error);
    } finally {
      this.#busy = false;
    }
  }

  #next(): (() => Promise<void>) | undefined {
    const [awaited] = this.#awaited.keys();
    if (awaited !== undefined) return () => this.#fetch(awaited);
    if (!this.#options.isWatched()) return undefined;
    const now = Date.now();
    for (const project of projectsOf(this.#options.sessions(), now)) {
      this.#projects.set(project.origin, project);
      const listedAt = this.#listedAt.get(project.origin) ?? 0;
      if (now - listedAt >= (this.#options.every ?? LIST_EVERY)) return () => this.#list(project);
    }
    const due = [...this.#known]
      .filter(([, session]) => isDue(session, now))
      .sort(([, a], [, b]) => (b.readAt ?? 0) - (a.readAt ?? 0) || b.lastAt - a.lastAt);
    const [first] = due;
    return first && (() => this.#fetch(first[0]));
  }

  async #list(project: Project): Promise<void> {
    this.#listedAt.set(project.origin, Date.now());
    for (const place of this.#places(project)) {
      const rows = await this.#command.list(place);
      if (!rows) continue;
      this.#works.set(project.origin, place.cwd);
      return this.#report(project.origin, rows);
    }
    // A list that did not come says nothing: what was known stays.
    this.#works.delete(project.origin);
  }

  #places({ origin, folders }: Project): Place[] {
    const known = this.#works.get(origin);
    const order = known && folders.includes(known) ? [known] : folders.slice(0, MAX_FOLDERS);
    return order.map((cwd) => ({ cwd, origin }));
  }

  async #report(origin: string, rows: CloudRow[]): Promise<void> {
    const now = Date.now();
    const seen = new Set<string>();
    for (const { title, age, unit } of rows) {
      const id = `cloud-${createHash('sha256').update(`${origin}\n${title}`).digest('hex').slice(0, 20)}`;
      // Two sessions with one name cannot be told apart: the latest one is shown.
      if (seen.has(id)) continue;
      seen.add(id);
      const known = this.#known.get(id);
      const session: Known = known ?? { origin, title, lastAt: 0 };
      const at = now - age;
      // « 2h ago » stays true for an hour: the session did not move each time the list is read.
      if (Math.abs(at - session.lastAt) >= unit * 1.5) session.lastAt = at;
      this.#known.set(id, session);
      // The copy of an earlier run of the cockpit is there at once.
      if (!known && existsSync(this.#pathOf(id))) await this.#read(id);
      this.#tell(id);
    }
    for (const [id, session] of this.#known) {
      if (session.origin !== origin || seen.has(id)) continue;
      this.#known.delete(id);
      this.#answer(id);
      this.#sink?.remove(sessionKey(AGENT, id));
    }
  }

  async #fetch(id: string): Promise<void> {
    const session = this.#known.get(id);
    const project = session && this.#projects.get(session.origin);
    try {
      const [place] = project ? this.#places(project) : [];
      if (!session || !place) return;
      if (await this.#command.copy(place, session, this.#pathOf(id))) {
        await this.#read(id);
        this.#tell(id);
        this.#sink?.messages(sessionKey(AGENT, id));
      } else session.failedAt = Date.now();
    } catch (error) {
      if (session) session.failedAt = Date.now();
      throw error;
    } finally {
      this.#answer(id);
    }
  }

  /** Sums up the copy of a conversation, the way a local one is. */
  async #read(id: string): Promise<void> {
    const session = this.#known.get(id);
    if (!session) return;
    const path = this.#pathOf(id);
    const history = emptyHistory(id);
    await readLines(path, 0, (line) => {
      const entry = isRelevant(line) ? parseLine(line) : undefined;
      if (!entry) return;
      session.cloudId = ownCloudId(entry) ?? session.cloudId;
      reduceClaude(history, entry);
    });
    session.history = history;
    session.failedAt = undefined;
    session.copiedAt = (await stat(path)).mtimeMs;
  }

  #tell(id: string): void {
    const session = this.#known.get(id);
    if (session) this.#sink?.upsert(observeCloud(id, session));
  }

  /** Lets go of who waits for a conversation, or for any: it came, or it will not. */
  #answer(id?: string): void {
    for (const key of id === undefined ? [...this.#awaited.keys()] : [id]) {
      const waiting = this.#awaited.get(key) ?? [];
      this.#awaited.delete(key);
      for (const resolve of waiting) resolve();
    }
  }

  #pathOf(id: string): string {
    return join(this.#options.folder, `${id}.jsonl`);
  }
}

const isAtWork = ({ history }: Known, now: number) =>
  history?.turn === 'agent' && !history.prompt && now - history.lastAt < SILENT;

function isDue(session: Known, now: number): boolean {
  const { copiedAt, failedAt, readAt = 0, writtenAt = 0, lastAt } = session;
  if (failedAt && now - failedAt < RETRY) return false;
  if (now - lastAt < IN_USE && (!copiedAt || lastAt > copiedAt)) return true;
  if (!copiedAt) return false;
  const age = now - copiedAt;
  const working = isAtWork(session, now);
  if (now - writtenAt < ANSWERS_WITHIN && age > COPY_EVERY.written) return true;
  if (now - readAt < READ_WITHIN && age > (working ? COPY_EVERY.readAtWork : COPY_EVERY.read)) return true;
  return working && age > COPY_EVERY.working;
}

function observeCloud(id: string, session: Known): Observed {
  const { origin, title, history, cloudId } = session;
  const own = {
    agent: AGENT,
    id,
    title,
    repo: nameOf(origin),
    reach: 'cloud',
    canOpen: true,
    cloudId,
  } as const;
  if (!history) return { ...own, status: 'unknown', live: false, lastAt: session.lastAt };
  const working = isAtWork(session, Date.now());
  const status = working ? 'busy' : history.prompt ? 'waiting' : 'idle';
  const observed = observeClaude(id, { history, live: { id, status } });
  // The folder and the branch are those the copy was made in, not those of the session.
  const place = { cwd: undefined, branch: undefined };
  return {
    status: 'unknown',
    ...observed,
    ...own,
    ...place,
    live: working,
    lastAt: history.lastAt || session.lastAt,
  };
}
