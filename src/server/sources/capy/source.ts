import type { ChatPage, FeedItem, Status } from '../../../shared/types.ts';
import { McpToolbox } from '../../lib/mcp.ts';
import { oneLine, plain } from '../../lib/redact.ts';
import { sessionKey, type Observed, type Sink, type Source } from '../source.ts';
import { parseMessages, parseProjects, parseThreads, type CapyThread } from './parse.ts';

const AGENT = 'capy';
const WATCHED = 45_000;
const UNATTENDED = 5 * 60_000;
/** Threads whose latest messages are fetched at each refresh, to keep requests few. */
const MAX_FEEDS = 12;
const STATUSES: Record<string, Status> = {
  working: 'working',
  waiting: 'working',
  failed: 'error',
  idle: 'done',
};

export function observeCapy(thread: CapyThread, repo?: string, feed: FeedItem[] = []): Observed {
  const status = thread.needsUser ? 'attention' : (STATUSES[thread.status] ?? 'unknown');
  const reason = {
    attention: 'Capy attend ta réponse',
    error: 'Le fil s’est terminé en erreur',
    working: thread.status === 'waiting' ? 'En pause, reprend tout seul' : undefined,
  }[status as string];
  return {
    agent: AGENT,
    id: thread.id,
    title: thread.title,
    repo,
    model: thread.model,
    status,
    reason: thread.question ?? reason,
    live: status === 'working',
    lastAt: thread.lastActivityAt,
    feed,
    reach: 'remote',
    canInterrupt: status === 'working',
  };
}

function toFeed(page: ChatPage): FeedItem[] {
  const feed = page.items.flatMap(({ role, text, tool, at = 0 }): FeedItem[] => {
    // An action without a description only repeats the name of its tool.
    const line = tool ? (tool.input ? tool.summary : undefined) : plain(text ?? '');
    return line && line !== 'Waiting' && role !== 'notice' ? [{ role, text: oneLine(line, 320), at }] : [];
  });
  return feed.slice(-8);
}

/**
 * Capy threads, through the user's own Capy MCP server, which keeps the API key to itself.
 * That server has no push channel, so threads are listed at a slow pace. No model is involved.
 */
export class CapySource implements Source {
  readonly agent = AGENT;
  readonly #tools: McpToolbox;
  readonly #isWatched: () => boolean;
  readonly #feeds = new Map<string, { at: number; feed: FeedItem[] }>();
  #sink?: Sink;
  #repos = new Map<string, string>();
  #timer?: NodeJS.Timeout;
  #refreshedAt = 0;

  constructor(command: string[], isWatched: () => boolean) {
    this.#tools = new McpToolbox(command);
    this.#isWatched = isWatched;
  }

  async start(sink: Sink): Promise<void> {
    this.#sink = sink;
    this.#timer = setInterval(() => {
      const period = this.#isWatched() ? WATCHED : UNATTENDED;
      if (Date.now() - this.#refreshedAt >= period - 1000) void this.refresh();
    }, WATCHED);
    this.#timer.unref();
    await this.refresh();
  }

  stop(): void {
    clearInterval(this.#timer);
    void this.#tools.close();
  }

  async refresh(): Promise<void> {
    this.#refreshedAt = Date.now();
    try {
      if (this.#repos.size === 0) this.#repos = parseProjects(await this.#tools.call('capy_projects', {}));
      const threads = parseThreads(await this.#tools.call('capy_threads', { limit: 40 }));
      for (const thread of threads) this.#report(thread);
      const changed = threads
        .filter((thread) => this.#feeds.get(thread.id)?.at !== thread.lastActivityAt)
        .toSorted((a, b) => Number(b.status !== 'idle') - Number(a.status !== 'idle'));
      for (const thread of changed.slice(0, MAX_FEEDS)) {
        this.#feeds.set(thread.id, {
          at: thread.lastActivityAt,
          feed: toFeed(await this.messages(thread.id, undefined, 20)),
        });
        this.#report(thread);
        this.#sink?.messages(sessionKey(AGENT, thread.id));
      }
    } catch (error) {
      console.error('[cockpit] capy:', error instanceof Error ? error.message : error);
    }
  }

  async messages(id: string, _before?: number, limit = 60): Promise<ChatPage> {
    return { items: parseMessages(await this.#tools.call('capy_read', { thread: id, limit, tools: true })) };
  }

  async send(id: string, text: string): Promise<void> {
    await this.#tools.call('capy_send', { thread: id, text, delivery: 'queue' });
    setTimeout(() => void this.refresh(), 2000).unref();
  }

  async interrupt(id: string): Promise<void> {
    await this.#tools.call('capy_stop', { thread: id });
    await this.refresh();
  }

  #report(thread: CapyThread): void {
    const repo = this.#repos.get(thread.projectId ?? '');
    this.#sink?.upsert(observeCapy(thread, repo, this.#feeds.get(thread.id)?.feed));
  }
}
