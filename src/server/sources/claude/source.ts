import type { ChatPage, PlanUsage, Reach, Status, SubAgent, Task } from '../../../shared/types.ts';
import type { Paths } from '../../config.ts';
import type { Store } from '../../store.ts';
import { HistoryIndex } from '../history-index.ts';
import type { History } from '../history.ts';
import { sessionKey, type Observed, type Sink, type Source } from '../source.ts';
import type { Closing } from './closing.ts';
import { DesktopMetadata, type DesktopSession } from './desktop.ts';
import { LiveSessions, type LiveSession } from './live.ts';
import { readChat } from './messages.ts';
import { isRelevant, reduceClaude } from './reducer.ts';
import { Suggestions, type Suggestion } from './suggestions.ts';

const AGENT = 'claude';
const SESSION_FILE = /^[^/]+\/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/;

/** Folder Claude Code gives its agents for their own trials. */
const SCRATCHPAD = /^\/(private\/)?tmp\/claude-\d+\//;

export interface Facts {
  history?: History;
  desktop?: DesktopSession;
  live?: LiveSession;
  suggestion?: Suggestion;
}

const WAITING: Record<string, string> = {
  'permission prompt': 'Attend une autorisation',
  'input needed': 'Attend une réponse',
  'sandbox request': 'Attend une autorisation réseau',
};

/** The question that ended the last turn, unless something was said since. */
function closingOf({ history, desktop }: Facts): Closing | undefined {
  if (history?.proposed) return { ask: history.question, choices: history.proposed };
  const closing = desktop?.closing;
  return closing && closing.after === history?.answerId ? closing : undefined;
}

type Judgement = Pick<Observed, 'status' | 'headline' | 'ask'>;

/** State of a session, from the most to the least authoritative evidence. */
export function judge(facts: Facts): Judgement {
  const { history, desktop, live } = facts;
  const said = history?.said;
  if (live?.status === 'waiting') {
    const waiting = WAITING[live.waitingFor ?? ''] ?? 'Attend ton intervention';
    return { status: 'attention', headline: said, ask: history?.prompt?.text ?? waiting };
  }
  if (live?.status === 'busy') return { status: 'working', headline: said };

  const lastAt = Math.max(history?.lastAt ?? 0, desktop?.lastActivityAt ?? 0);
  const recentError = (desktop?.errorAt ?? 0) >= lastAt - 60_000 ? desktop?.error : undefined;
  const error =
    history?.error ?? recentError ?? (live?.state === 'failed' ? 'La session a échoué' : undefined);
  if (error) return { status: 'error', headline: error };

  const summary = desktop?.summary;
  const closing = closingOf(facts);
  const question = closing?.ask ?? history?.question;
  // Once the agent has summed up its turn, its last words are that summary.
  const headline = closing?.recap ?? ((history?.proposed ? said : summary?.detail) || said);
  if (summary?.category === 'blocked') {
    return { status: 'attention', headline, ask: question ?? (summary.action || undefined) };
  }
  if (closing?.choices.length) return { status: 'attention', headline, ask: question };
  if (summary) return { status: 'done', headline, ask: question };
  if (history?.turn === 'agent') return { status: 'idle', headline: 'Interrompue avant la fin' };
  if (history?.mission) {
    return { status: 'done', headline, ask: question };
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

/** What the user can send next. Only the agent's own words: the cockpit makes none up. */
function proposals(facts: Facts, status: Status): Pick<Observed, 'replies' | 'choices'> {
  const { history, live, suggestion } = facts;
  // A prompt is answered with its own choices, not with a message.
  if (status === 'working' || live?.status === 'waiting') return {};
  return {
    replies: suggestion && suggestion.promptId === history?.promptId ? [suggestion.text] : [],
    choices: closingOf(facts)?.choices,
  };
}

/** Agents and scripts also run Claude Code; those runs leave files that nobody will come back to. */
function isHelperRun(history?: History): boolean {
  return !history?.mission || history.headless === true || SCRATCHPAD.test(history.cwd ?? '');
}

/** One conversation, never a copy: a message goes to whoever holds the session, or nowhere. */
function reachOf({ desktop, live }: Facts): Reach {
  if (live?.status === 'waiting') return 'none';
  if (desktop?.appId) return 'desktop';
  return !live || live.status === 'unknown' ? 'resume' : 'none';
}

export function observeClaude(id: string, facts: Facts): Observed | undefined {
  const { history, desktop, live } = facts;
  if (!desktop && !live && isHelperRun(history)) return undefined;
  if (desktop?.archived && !live) return undefined;
  const { status, headline, ask } = judge(facts);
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
    detail: status === 'working' ? history?.doing : history?.said,
    ask,
    ...proposals(facts, status),
    live: running,
    startedAt: history?.startedAt ?? desktop?.createdAt,
    lastAt: Math.max(history?.lastAt ?? 0, desktop?.lastActivityAt ?? 0),
    tasks,
    subAgents: settleSubAgents(history?.subAgents ?? [], running),
    pullRequests,
    leads: history?.leads,
    reach: reachOf(facts),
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
  readonly suggestions: Suggestions;
  #sink?: Sink;

  constructor(paths: Omit<Paths, 'codex'>, store: Store, events: ClaudeEvents) {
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
    this.suggestions = new Suggestions(paths, (suggestion) =>
      this.#merge(suggestion.sessionId, { suggestion }),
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
    await Promise.all([this.#desktop.start(), this.#live.start(), this.suggestions.start()]);
    await this.#index.start();
  }

  stop(): void {
    this.#index.stop();
    this.#desktop.stop();
    this.#live.stop();
    this.suggestions.stop();
  }

  async messages(id: string, before?: number): Promise<ChatPage | undefined> {
    const path = this.#index.pathOf(id);
    return path ? readChat(path, before) : undefined;
  }

  /** Id that Claude Desktop gives to a session it knows. */
  desktopId(id: string): string | undefined {
    return this.#facts.get(id)?.desktop?.appId;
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
