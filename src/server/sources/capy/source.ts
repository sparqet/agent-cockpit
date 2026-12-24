import { isCardRequest } from '../../../shared/requests.ts';
import type { Agent, ChatItem, ChatPage, Status, SubAgent } from '../../../shared/types.ts';
import { McpToolbox } from '../../lib/mcp.ts';
import { closingQuestion, headline } from '../../lib/redact.ts';
import type { Standing } from '../history.ts';
import { sessionKey, type Observed, type Sink, type Source } from '../source.ts';
import { readStanding } from '../standing.ts';
import {
  parseMessages,
  parseProjects,
  parseSubAgents,
  parseThreads,
  type CapyProject,
  type CapyThread,
} from './parse.ts';
import { t } from '../../../shared/texts/index.ts';

const AGENT = 'capy';
const WATCHED = 45_000;
const UNATTENDED = 5 * 60_000;
/** After a message left: its thread wakes up, then answers, and the user is waiting for both. */
const AWAITED = { every: 12_000, during: 5 * 60_000 };
/** Refreshes that fail in a row before Capy is said not to answer: one alone is a passing cut. */
const MISSES = 2;
/** Threads whose latest messages are fetched at each refresh, to keep requests few. */
const MAX_READS = 12;
/** Enough to find the last answer, what was asked since, and the summary before it. */
const LATEST = 6;
/** The most the tool gives at once. */
const PAGE = 100;
const STATUSES: Record<string, Status> = {
  working: 'working',
  waiting: 'working',
  failed: 'error',
  idle: 'done',
};

/** What the latest messages of a thread say about it. */
interface Gist {
  /** Last answer, without its summary. */
  said?: string;
  /** Summary of the last answer, unless something was asked since. */
  standing?: Standing;
  topic?: string;
  /** Whether the cockpit's request for a summary is still unanswered. */
  briefing?: boolean;
  subAgents?: SubAgent[];
}

/** Where the source keeps what it read, so that a new run shows it at once and reads only what changed. */
export interface Memory {
  read(): string | undefined;
  write(value: string): void;
}

/** Capy has no setting that asks for a summary: it writes one when asked, then with each answer. */
function gist(items: ChatItem[]): Gist {
  const spoken = items.filter((item) => item.role !== 'tool' && item.text);
  const last = spoken.at(-1);
  const answers = spoken.filter((item) => item.role === 'agent').map((item) => readStanding(item.text ?? ''));
  const answer = answers.at(-1);
  return {
    said: answer?.rest.trim() || undefined,
    standing: last?.role === 'agent' ? answer?.standing : undefined,
    topic: answers.findLast(({ standing }) => standing?.topic)?.standing?.topic,
    briefing: last?.role === 'user' && isCardRequest(last.text ?? '') ? true : undefined,
  };
}

export function observeCapy(thread: CapyThread, repo?: string, known: Gist = {}): Observed {
  const { state, waiting, todo } = known.standing ?? {};
  const own = STATUSES[thread.status] ?? 'unknown';
  // A thread that rests with something for the user to do is waiting for them.
  const status = thread.needsUser || (own === 'done' && todo) ? 'attention' : own;
  const fallback = {
    attention: t.capy.awaitsAnswer,
    error: t.capy.failed,
    working: thread.status === 'waiting' ? t.capy.paused : t.capy.atWork,
  }[status as string];
  const told = state ?? headline(known.said ?? '');
  // The summary tells what to do to someone who forgot the rest; a question alone needs the conversation.
  const question = todo ?? thread.question ?? closingQuestion(known.said ?? '');
  return {
    agent: AGENT,
    id: thread.id,
    title: thread.title,
    topic: known.topic,
    carded: state !== undefined ? true : undefined,
    briefing: known.briefing === true && status === 'working' ? true : undefined,
    repo,
    model: thread.model,
    status,
    headline: told || fallback,
    waiting,
    ask: status === 'working' ? undefined : question,
    live: status === 'working',
    lastAt: thread.lastActivityAt,
    subAgents: known.subAgents,
    reach: 'remote',
    canInterrupt: status === 'working',
  };
}

/** What the cockpit asked for its wall is not something the user said, and the summary is for the wall. */
function shown(item: ChatItem): ChatItem[] {
  if (item.role === 'user' && isCardRequest(item.text ?? '')) {
    return [{ ...item, role: 'notice', text: t.sessions.summaryAsked }];
  }
  if (item.role !== 'agent') return [item];
  const text = readStanding(item.text ?? '').rest.trim();
  return text ? [{ ...item, text }] : [];
}

/**
 * Capy threads, through the user's own Capy MCP server, which keeps the API key to itself.
 * That server has no push channel, so threads are listed at a slow pace. No model is involved.
 */
export class CapySource implements Source {
  readonly agent = AGENT;
  readonly #tools: McpToolbox;
  readonly #isWatched: () => boolean;
  readonly #memory?: Memory;
  readonly #onReach?: (reachable: boolean) => void;
  readonly #known = new Map<string, Gist & { at: number }>();
  #sink?: Sink;
  #projects: CapyProject[] = [];
  #timer?: NodeJS.Timeout;
  #refreshedAt = 0;
  #awaitedUntil = 0;
  #refreshing = false;
  #missed = 0;
  /** A read planned before the stop would start Capy's server again. */
  #stopped = false;

  /** `onReach` is told when Capy stops answering, then when it answers again. */
  constructor(
    command: string[],
    isWatched: () => boolean,
    memory?: Memory,
    onReach?: (reachable: boolean) => void,
  ) {
    this.#tools = new McpToolbox(command);
    this.#isWatched = isWatched;
    this.#memory = memory;
    this.#onReach = onReach;
    try {
      const known = JSON.parse(memory?.read() ?? '[]') as [string, Gist & { at: number }][];
      for (const [id, gist] of known) this.#known.set(id, gist);
    } catch {
      // Read again from Capy.
    }
  }

  async start(sink: Sink): Promise<void> {
    this.#sink = sink;
    this.#timer = setInterval(() => {
      const usual = this.#isWatched() ? WATCHED : UNATTENDED;
      const period = Date.now() < this.#awaitedUntil ? AWAITED.every : usual;
      if (Date.now() - this.#refreshedAt >= period - 1000) void this.refresh();
    }, AWAITED.every);
    this.#timer.unref();
    await this.refresh();
  }

  stop(): void {
    this.#stopped = true;
    clearInterval(this.#timer);
    void this.#tools.close();
  }

  retell(): void {
    void this.refresh();
  }

  async refresh(): Promise<void> {
    // One at a time: the server answers its calls one after the other anyway.
    if (this.#refreshing || this.#stopped) return;
    this.#refreshing = true;
    this.#refreshedAt = Date.now();
    try {
      await this.#readProjects();
      const threads = parseThreads(await this.#tools.call('capy_threads', { limit: 40 }));
      if (this.#missed >= MISSES) this.#onReach?.(true);
      this.#missed = 0;
      for (const thread of threads) this.#report(thread);
      const changed = threads
        .filter((thread) => this.#known.get(thread.id)?.at !== thread.lastActivityAt)
        .toSorted((a, b) => Number(b.status !== 'idle') - Number(a.status !== 'idle'));
      for (const thread of changed.slice(0, MAX_READS)) {
        const latest = gist(await this.#read(thread.id, LATEST, false));
        // Only a thread at work has agents of its own to follow.
        const busy = thread.status === 'working' || thread.status === 'waiting';
        const subAgents = busy
          ? parseSubAgents(await this.#tools.call('capy_status', { thread: thread.id }))
          : undefined;
        this.#known.set(thread.id, { ...latest, subAgents, at: thread.lastActivityAt });
        this.#report(thread);
        this.#sink?.messages(sessionKey(AGENT, thread.id));
      }
      if (changed.length > 0) {
        const listed = new Set(threads.map(({ id }) => id));
        this.#memory?.write(JSON.stringify([...this.#known].filter(([id]) => listed.has(id))));
      }
    } catch (error) {
      console.error('[cockpit] capy:', error instanceof Error ? error.message : error);
      this.#missed += 1;
      if (this.#missed === MISSES) this.#onReach?.(false);
    } finally {
      this.#refreshing = false;
    }
  }

  /**
   * The latest messages with the actions between them. Before those, what was said only: actions outnumber
   * messages ten to one, and the tool takes seconds to go back through them, so they are read when asked for.
   */
  async messages(id: string, before?: number): Promise<ChatPage> {
    if (before !== undefined) {
      const spoken = await this.#read(id, PAGE, false);
      return { items: spoken.filter((item) => (item.at ?? 0) < before).flatMap(shown) };
    }
    const latest = await this.#read(id, PAGE, true);
    return { items: latest.flatMap(shown), before: latest.length < PAGE ? undefined : latest[0]?.at };
  }

  async send(id: string, text: string): Promise<void> {
    await this.#tools.call('capy_send', { thread: id, text, delivery: 'queue' });
    this.#awaitedUntil = Date.now() + AWAITED.during;
    setTimeout(() => void this.refresh(), 2000).unref();
  }

  /** Opens a new thread in one of the user's Capy projects. Returns its id. */
  async open(project: string, text: string): Promise<string> {
    const [thread] = parseThreads(await this.#tools.call('capy_new', { project, text }));
    if (!thread) throw new Error(t.capy.noThread);
    this.#report(thread);
    this.#awaitedUntil = Date.now() + AWAITED.during;
    setTimeout(() => void this.refresh(), 2000).unref();
    return thread.id;
  }

  async interrupt(id: string): Promise<void> {
    await this.#tools.call('capy_stop', { thread: id });
    await this.refresh();
  }

  /** Capy, as an agent that can be started: in one of its projects, not in a folder. */
  async describe(): Promise<Agent> {
    const agent = { id: AGENT, name: 'Capy', installed: true, signedIn: true, takesPrompt: true };
    try {
      await this.#readProjects();
      return { ...agent, places: this.#projects.map(({ id, name }) => ({ id, name })) };
    } catch {
      return { ...agent, places: [], note: t.capy.unreachable };
    }
  }

  async #readProjects(): Promise<void> {
    if (this.#projects.length === 0)
      this.#projects = parseProjects(await this.#tools.call('capy_projects', {}));
  }

  async #read(id: string, limit: number, tools: boolean): Promise<ChatItem[]> {
    return parseMessages(await this.#tools.call('capy_read', { thread: id, limit, tools }));
  }

  #report(thread: CapyThread): void {
    const repo = this.#projects.find(({ id }) => id === thread.projectId)?.repo;
    this.#sink?.upsert(observeCapy(thread, repo, this.#known.get(thread.id)));
  }
}
