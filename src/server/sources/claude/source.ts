import type { ChatPage, PlanUsage, Status, SubAgent, Task } from '../../../shared/types.ts';
import type { Store } from '../../store.ts';
import { HistoryIndex } from '../history-index.ts';
import { hasUnfinished, type History } from '../history.ts';
import { suggestReplies } from '../replies.ts';
import { sessionKey, type Observed, type Sink, type Source } from '../source.ts';
import { DesktopMetadata, type DesktopSession } from './desktop.ts';
import { LiveSessions, type LiveSession } from './live.ts';
import { readChat } from './messages.ts';
import { isRelevant, reduceClaude } from './reducer.ts';

const AGENT = 'claude';
const SESSION_FILE = /^[^/]+\/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/;

/** Folder Claude Code gives its agents for their own trials. */
const SCRATCHPAD = /^\/(private\/)?tmp\/claude-\d+\//;

export interface Facts {
  history?: History;
  desktop?: DesktopSession;
  live?: LiveSession;
}

const WAITING: Record<string, string> = {
  'permission prompt': 'Attend une autorisation',
  'input needed': 'Attend une réponse',
  'sandbox request': 'Attend une autorisation réseau',
};

/** State of a session, from the most to the least authoritative evidence. */
export function judge({ history, desktop, live }: Facts): { status: Status; headline?: string } {
  if (live?.status === 'waiting') {
    const waiting = WAITING[live.waitingFor ?? ''] ?? 'Attend ton intervention';
    return { status: 'attention', headline: history?.prompt?.text ?? waiting };
  }
  const said = history?.said;
  if (live?.status === 'busy') return { status: 'working', headline: said };

  const lastAt = Math.max(history?.lastAt ?? 0, desktop?.lastActivityAt ?? 0);
  const recentError = (desktop?.errorAt ?? 0) >= lastAt - 60_000 ? desktop?.error : undefined;
  const error =
    history?.error ?? recentError ?? (live?.state === 'failed' ? 'La session a échoué' : undefined);
  if (error) return { status: 'error', headline: error };

  const summary = desktop?.summary;
  const question = history?.question ?? desktop?.ask;
  if (summary?.category === 'blocked') {
    return { status: 'attention', headline: question ?? (summary.action || said) };
  }
  if (summary) return { status: 'done', headline: question ?? said ?? summary.detail };
  if (history?.turn === 'agent') return { status: 'idle', headline: 'Interrompue avant la fin' };
  if (history?.mission) {
    return { status: history.proposed?.length ? 'attention' : 'done', headline: question ?? said };
  }
  return { status: live ? 'idle' : 'unknown' };
}

/** The desktop app ticks the last step when a turn ends normally; the transcript does not say so. */
function settleTasks(tasks: Task[], status: Status): Task[] {
  const open = tasks.filter((task) => task.status !== 'completed');
  if (status !== 'done' || open.length !== 1 || open[0]?.status !== 'in_progress') return tasks;
  return tasks.map((task) => ({ ...task, status: 'completed' }));
}

function settleSubAgents(agents: SubAgent[], running: boolean): SubAgent[] {
  return running
    ? agents
    : agents.map((agent) => (agent.status === 'running' ? { ...agent, status: 'done' } : agent));
}

/** Agents and scripts also run Claude Code; those runs leave files that nobody will come back to. */
function isHelperRun(history?: History): boolean {
  return !history?.mission || history.headless === true || SCRATCHPAD.test(history.cwd ?? '');
}

export function observeClaude(id: string, facts: Facts): Observed | undefined {
  const { history, desktop, live } = facts;
  if (!desktop && !live && isHelperRun(history)) return undefined;
  if (desktop?.archived && !live) return undefined;
  const { status, headline } = judge(facts);
  const tasks = settleTasks(history?.tasks ?? [], status);
  const running = live !== undefined && live.status !== 'unknown';
  const pullRequests = [...(desktop?.pullRequests ?? [])];
  for (const pr of history?.pullRequests ?? []) {
    if (!pullRequests.some((known) => known.url === pr.url)) pullRequests.push(pr);
  }
  return {
    agent: AGENT,
    id,
    title: desktop?.title ?? history?.title ?? live?.name,
    mission: history?.mission,
    cwd: desktop?.cwd ?? history?.cwd ?? live?.cwd,
    branch: desktop?.branch ?? history?.branch,
    model: history?.model ?? desktop?.model,
    status,
    headline,
    doing: status === 'working' ? history?.doing : undefined,
    // A prompt is answered with its own choices, not with a message.
    replies:
      live?.status === 'waiting'
        ? []
        : suggestReplies({
            status,
            proposed: history?.proposed,
            question: history?.question,
            unfinished: history?.turn === 'agent' || hasUnfinished(tasks),
          }),
    live: running,
    startedAt: history?.startedAt ?? desktop?.createdAt,
    lastAt: Math.max(history?.lastAt ?? 0, desktop?.lastActivityAt ?? 0),
    tasks,
    subAgents: settleSubAgents(history?.subAgents ?? [], running),
    pullRequests,
    leads: history?.leads,
    reach: !running ? 'resume' : live.status === 'idle' ? 'copy' : 'none',
    canOpen: desktop !== undefined,
  };
}

export interface ClaudeEvents {
  usage(usage?: PlanUsage): void;
  progress(progress?: { done: number; total: number }): void;
}

/** Local Claude Code sessions, whatever started them: Desktop, a terminal, an editor or the cockpit. */
export class ClaudeSource implements Source {
  readonly agent = AGENT;
  readonly #facts = new Map<string, Facts>();
  readonly #index: HistoryIndex;
  readonly #desktop: DesktopMetadata;
  readonly #live: LiveSessions;
  #sink?: Sink;

  constructor(paths: { claude: string; claudeDesktop: string }, store: Store, events: ClaudeEvents) {
    this.#index = new HistoryIndex(
      {
        agent: AGENT,
        root: `${paths.claude}/projects`,
        idOf: (path) => SESSION_FILE.exec(path)?.[1],
        isRelevant,
        reduce: reduceClaude,
      },
      store,
      (history) => {
        const known = this.#facts.get(history.id)?.history;
        if (known && known.lastAt > history.lastAt) return;
        this.#merge(history.id, { history });
        this.#sink?.messages(sessionKey(AGENT, history.id));
      },
      (progress) => events.progress(progress),
    );
    this.#desktop = new DesktopMetadata(
      paths.claudeDesktop,
      (desktop) => this.#merge(desktop.id, { desktop }),
      (usage) => events.usage(usage),
    );
    this.#live = new LiveSessions(paths.claude, (live) => {
      for (const id of new Set([...live.keys(), ...this.#facts.keys()])) {
        const [before, after] = [this.#facts.get(id)?.live, live.get(id)];
        if (JSON.stringify(before) !== JSON.stringify(after)) this.#merge(id, { live: after });
      }
    });
  }

  async start(sink: Sink): Promise<void> {
    this.#sink = sink;
    await Promise.all([this.#desktop.start(), this.#live.start()]);
    await this.#index.start();
  }

  stop(): void {
    this.#index.stop();
    this.#desktop.stop();
    this.#live.stop();
  }

  async messages(id: string, before?: number): Promise<ChatPage | undefined> {
    const path = this.#index.pathOf(id);
    return path ? readChat(path, before) : undefined;
  }

  /** State of a running session, asked again rather than remembered. */
  async liveStatus(id: string): Promise<LiveSession['status'] | undefined> {
    await this.#live.refresh();
    return this.#facts.get(id)?.live?.status;
  }

  #merge(id: string, patch: Partial<Facts>): void {
    const facts = { ...this.#facts.get(id), ...patch };
    this.#facts.set(id, facts);
    const session = observeClaude(id, facts);
    if (session) this.#sink?.upsert(session);
    else this.#sink?.remove(sessionKey(AGENT, id));
  }
}
