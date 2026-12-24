import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { parseLine, readTail } from '../../lib/jsonl.ts';
import { run } from '../../lib/run.ts';
import { asObject, asString, asTime, type Json } from '../../lib/values.ts';
import { AgentTerminal } from '../../terminals.ts';

const AGENT = 'claude';
const MINUTE = 60_000;
const APPEARS_WITHIN = 8000;
const LOADS_WITHIN = 30_000;
const LEAVES_WITHIN = 2000;
const SEND_WITHIN = 60_000;
/** Claude Code offers its commands while one is typed: Enter comes once it has settled. */
const TYPED = 600;
/** What Claude Code writes after the conversation fits in this. */
const END = 256 * 1024;
/** Wide enough for whole titles. */
const SCREEN = { columns: 220, rows: 60 };
const [ESCAPE, ENTER, DOWN] = ['\u001b', '\r', '\u001b[B'];
/** The empty prompt of a conversation, which no list and no question of Claude Code shows. */
const PROMPT = /^\s*❯\s*$/m;
/**
 * The Claude Code that fetches a copy cannot do anything with it: no tool, no server, no hook. It is never sent a
 * message, so no model is called.
 */
const IDLE = [
  ...['--strict-mcp-config', '--tools', '', '--permission-mode', 'plan'],
  ...['--settings', JSON.stringify({ disableAllHooks: true })],
];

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

interface Row extends CloudRow {
  /** Under the cursor of the list. */
  chosen: boolean;
  /** Of this computer, shared through Remote Control: the wall already has it. */
  local: boolean;
}

const HEADER = /^\s*Updated\s+Origin\s+Session title/;

/** Reads the list that `claude --teleport` shows. Undefined when it is not on screen. */
function parseRows(screen: string): Row[] | undefined {
  const lines = screen.split('\n');
  const top = lines.findIndex((line) => HEADER.test(line));
  const header = lines[top];
  if (header === undefined) return undefined;
  const [updated, origin, title] = ['Updated', 'Origin', 'Session title'].map((name) => header.indexOf(name));
  return lines.slice(top + 1).flatMap((line) => {
    const number = /^\s*(❯?)\s*\d+\. /.exec(line);
    if (!number) return [];
    const [, count = '0', letter = 's'] = /(\d+)\s*(mo|[smhdwy])/.exec(line.slice(updated, origin)) ?? [];
    const unit = UNITS[letter] ?? MINUTE;
    const local = /remote control/i.test(line.slice(origin, title));
    const age = Number(count) * unit;
    return [{ title: line.slice(title).trim(), age, unit, local, chosen: number[1] !== '' }];
  });
}

/** The cloud sessions of that list. */
export const parseCloudList = (screen: string): CloudRow[] | undefined =>
  parseRows(screen)
    ?.filter(({ title, local }) => title && !local)
    .map(({ title, age, unit }) => ({ title, age, unit }));

/** The id of a cloud session, in its address. */
export const cloudIdIn = (address: string): string | undefined =>
  /\b(?:session|cse)_[A-Za-z0-9]{8,}\b/.exec(address)?.[0];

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

/** Claude Code notes in the conversation of a cloud session which one it is. */
export function ownCloudId(entry: Json): string | undefined {
  const note = asObject(entry.attachment);
  return note?.type === 'remote_session_change' ? cloudIdIn(asString(note.url) ?? '') : undefined;
}

/** Where a project is on this computer: a folder the user already works in, and the address git gives for it. */
export interface Place {
  cwd: string;
  origin: string;
}

interface Options {
  /** Where the cockpit keeps its own files. */
  folder: string;
  /** Where Claude Code keeps its own. */
  claude: string;
  /** Called with the id under which Claude Code runs, so that it is never shown as a conversation. */
  onSession: (sessionId: string) => void;
}

/**
 * Sees Claude's cloud sessions through the one command documented for it, `claude --teleport`: it lists those of a
 * project, and brings a copy of a conversation to this computer. The cloud session goes on without noticing.
 */
export class CloudCommand {
  readonly #options: Options;
  #terminal?: AgentTerminal;
  #stopped = false;

  constructor(options: Options) {
    this.#options = options;
  }

  stop(): void {
    this.#stopped = true;
    this.#terminal?.kill();
  }

  /** The sessions of a project. Undefined when the list did not come. */
  list(place: Place): Promise<CloudRow[] | undefined> {
    return this.#open(place, [], async (terminal) => {
      const listed = await shows(terminal, APPEARS_WITHIN, (screen) => parseCloudList(screen) !== undefined);
      const rows = listed ? parseCloudList(terminal.screen()) : undefined;
      terminal.write(ESCAPE);
      await within(LEAVES_WITHIN, () => terminal.exited);
      return rows;
    });
  }

  /**
   * Writes the conversation of a cloud session to a file: the one of that id, or the first of that title in the
   * list. Resolves to whether it came.
   */
  async copy(place: Place, session: { title: string; cloudId?: string }, path: string): Promise<boolean> {
    const { title, cloudId } = session;
    const from = Date.now();
    const copied = await this.#open(place, cloudId ? [cloudId] : [], async (terminal, id) => {
      if (!cloudId && !(await choose(terminal, title))) return false;
      if (!(await shows(terminal, LOADS_WITHIN, (screen) => PROMPT.test(screen)))) return false;
      // Claude Code writes a conversation down when something is done in it: its own export is enough.
      const exported = `${path}.${id}.txt`;
      terminal.write(`/export ${exported}`);
      await pause(TYPED);
      terminal.write(ENTER);
      // It writes the conversation in several steps; the export itself comes last.
      const done = await within(LOADS_WITHIN, async () => {
        const written = await this.#transcriptOf(id);
        return written !== undefined && (await endsWith(written, exported));
      });
      await rm(exported, { force: true });
      const written = done ? await this.#transcriptOf(id) : undefined;
      return written !== undefined && (await cleanCopy(written, path, from));
    });
    return copied === true;
  }

  /**
   * Runs `claude --teleport` for a project. Claude Code would put the user's folder on the branch of the session:
   * the system forbids it to write there. Git is pointed at an empty copy of ours that only holds the address of
   * the project, so that it does not ask what to do with the work under way either.
   */
  async #open<Result>(
    { cwd, origin }: Place,
    session: string[],
    use: (terminal: AgentTerminal, id: string) => Promise<Result>,
  ): Promise<Result | undefined> {
    const mirror = join(this.#options.folder, createHash('sha256').update(origin).digest('hex').slice(0, 16));
    await mkdir(mirror, { recursive: true, mode: 0o700 });
    const git = { GIT_DIR: join(mirror, '.git'), GIT_WORK_TREE: mirror };
    const made = await run('git', ['init', '-q'], { cwd: mirror, env: git });
    const named = await run('git', ['config', 'remote.origin.url', origin], { cwd: mirror, env: git });
    const guard = await guardFor(cwd, this.#options);
    if (!made.ok || !named.ok || !guard || this.#stopped) return undefined;

    const id = randomUUID();
    this.#options.onSession(id);
    const command = [...guard, 'claude', '--session-id', id, ...IDLE, '--teleport', ...session];
    const nothing = () => undefined;
    const terminal = new AgentTerminal({ agent: AGENT, command, cwd, env: git }, nothing, nothing);
    this.#terminal = terminal;
    try {
      terminal.resize(SCREEN.columns, SCREEN.rows);
      return await use(terminal, id);
    } finally {
      terminal.kill();
      await within(LEAVES_WITHIN, () => terminal.exited);
      await this.#forget(id);
    }
  }

  async #transcriptOf(id: string): Promise<string | undefined> {
    const projects = join(this.#options.claude, 'projects');
    for (const project of await readdir(projects).catch(() => [])) {
      const path = join(projects, project, `${id}.jsonl`);
      if ((await sizeOf(path)) > 0) return path;
    }
    return undefined;
  }

  /** Takes away what that run of ours left, so that it does not fill the list of conversations to resume. */
  async #forget(id: string): Promise<void> {
    const transcript = await this.#transcriptOf(id);
    const { claude } = this.#options;
    const left = [transcript, join(claude, 'session-env', id), join(claude, 'file-history', id)];
    for (const path of left) if (path) await rm(path, { recursive: true, force: true });
  }
}

/**
 * What to start a command with so that macOS lets it write nowhere in the user's home but where Claude Code keeps
 * its own files, and never in the project. Undefined when the project cannot be told: nothing is run then.
 */
async function guardFor(
  cwd: string,
  { folder, claude }: Pick<Options, 'folder' | 'claude'>,
): Promise<string[] | undefined> {
  const asked = ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'];
  const { ok, stdout } = await run('git', asked, { cwd });
  const project = stdout.split('\n').filter(Boolean);
  if (!ok || project.length !== 2) return undefined;
  const real = async (path: string) => JSON.stringify(await realpath(path).catch(() => path));
  const under = async (paths: string[]) =>
    (await Promise.all(paths.map(real))).map((path) => `(subpath ${path})`).join(' ');
  const home = homedir();
  const own = [claude, ...['Library', '.cache', '.local'].map((name) => join(home, name))];
  const settings = JSON.stringify(`^${join(home, '.claude.json').replace(/[^\w/]/g, '\\$&')}`);
  const profile = [
    '(version 1) (allow default)',
    `(deny file-write* ${await under([home])})`,
    `(allow file-write* ${await under(own)} (regex ${settings}))`,
    // The last rule that fits wins.
    `(deny file-write* ${await under(project)})`,
    `(allow file-write* ${await under([folder])})`,
  ];
  return ['/usr/bin/sandbox-exec', '-p', profile.join('\n')];
}

/** Moves the cursor of the list to a title, and opens it once the cursor is there for sure. */
async function choose(terminal: AgentTerminal, title: string): Promise<boolean> {
  const cursor = () => parseRows(terminal.screen())?.findIndex(({ chosen }) => chosen) ?? -1;
  if (!(await shows(terminal, APPEARS_WITHIN, (screen) => parseRows(screen) !== undefined))) return false;
  const target = parseRows(terminal.screen())?.findIndex((row) => row.title === title && !row.local) ?? -1;
  if (target < 0) return false;
  for (let at = cursor(); at >= 0 && at < target; at = cursor()) {
    terminal.write(DOWN);
    if (!(await within(LEAVES_WITHIN, () => cursor() === at + 1))) return false;
  }
  const row = parseRows(terminal.screen())?.find(({ chosen }) => chosen);
  if (row?.title !== title || row.local) return false;
  terminal.write(ENTER);
  return true;
}

/** Keeps what was said in the cloud: what Claude Code added on this computer while copying is newer than `from`. */
async function cleanCopy(source: string, path: string, from: number): Promise<boolean> {
  const lines = createInterface({ input: createReadStream(source), crlfDelay: Infinity });
  async function* kept() {
    for await (const line of lines) {
      const entry = parseLine(Buffer.from(line));
      const at = asTime(entry?.timestamp);
      if (entry && ((at !== undefined && at < from) || ownCloudId(entry))) yield `${line}\n`;
    }
  }
  const draft = `${path}.new`;
  await pipeline(kept, createWriteStream(draft, { mode: 0o600 }));
  // A conversation without a word is one that did not come.
  if ((await sizeOf(draft)) === 0) {
    await rm(draft, { force: true });
    return false;
  }
  await rename(draft, path);
  return true;
}

/** Whether the end of a transcript mentions something. */
async function endsWith(path: string, words: string): Promise<boolean> {
  const { lines } = await readTail(path, END);
  return lines.some((line) => line.includes(words));
}

const sizeOf = async (path: string): Promise<number> => (await stat(path).catch(() => undefined))?.size ?? 0;
const pause = (delay: number) => new Promise((resolve) => setTimeout(resolve, delay));

async function within(limit: number, test: () => boolean | Promise<boolean>): Promise<boolean> {
  for (const start = Date.now(); Date.now() - start < limit; await pause(150)) if (await test()) return true;
  return false;
}

/** Whether the screen comes to show something, once two looks at it agree: it is drawn in several steps. */
async function shows(
  terminal: AgentTerminal,
  limit: number,
  test: (screen: string) => boolean,
): Promise<boolean> {
  let before = '';
  let found = false;
  await within(limit, () => {
    const screen = terminal.screen();
    found = screen === before && test(screen);
    before = screen;
    return found || terminal.exited;
  });
  return found;
}
