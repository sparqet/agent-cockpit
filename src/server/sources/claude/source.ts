import type { ChatPage, Lead, PlanUsage, Reach, Status, SubAgent, Task } from '../../../shared/types.ts';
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
import { standingHook } from './standing.ts';
import { Suggestions, type Suggestion } from './suggestions.ts';
import type { UserHook } from './user-hook.ts';
import { t } from '../../../shared/texts/index.ts';

const AGENT = 'claude';
const SESSION_FILE = /^[^/]+\/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/;

/** Folder Claude Code gives its agents for their own trials. */
const SCRATCHPAD = /^\/(private\/)?tmp\/claude-\d+\//;

export interface Facts {
  history?: History;
  desktop?: DesktopSession;
  live?: LiveSession;
  suggestion?: Suggestion;
  /** The sessions it opened in the desktop app, and when. */
  opened?: Lead[];
}

/** What a session at a prompt waits for, by the name Claude Code gives it. */
const WAITING: Record<string, () => string> = {
  'permission prompt': () => t.sessions.awaitsPermission,
  'input needed': () => t.sessions.awaitsAnswer,
  'sandbox request': () => t.sessions.awaitsNetwork,
};

/** The question that ended the last turn, unless something was said since. */
function closingOf({ history, desktop }: Facts): Closing | undefined {
  if (history?.proposed) return { ask: history.question, choices: history.proposed };
  const closing = desktop?.closing;
  return closing && closing.after === history?.answerId ? closing : undefined;
}

type Judgement = Pick<Observed, 'status' | 'headline' | 'waiting' | 'ask'>;

/** State of a session, from the most to the least authoritative evidence. */
export function judge(facts: Facts): Judgement {
  const { history, desktop, live } = facts;
  const said = history?.said;
  const { state, waiting, todo } = history?.standing ?? {};
  if (live?.status === 'waiting') {
    const prompt = WAITING[live.waitingFor ?? '']?.() ?? t.sessions.awaitsYou;
    return { status: 'attention', headline: state ?? said, ask: history?.prompt?.text ?? prompt };
  }
  if (live?.status === 'busy') {
    // Remarks made along the way mean little on their own; what it set out to do is clearer.
    return { status: 'working', headline: state ?? history?.plan ?? said, waiting };
  }

  const lastAt = Math.max(history?.lastAt ?? 0, desktop?.lastActivityAt ?? 0);
  const recentError = (desktop?.errorAt ?? 0) >= lastAt - 60_000 ? desktop?.error : undefined;
  const error = history?.error ?? recentError ?? (live?.state === 'failed' ? t.sessions.failed : undefined);
  if (error) return { status: 'error', headline: error };

  const summary = desktop?.summary;
  const closing = closingOf(facts);
  // The card tells what to do to someone who forgot the rest; a question alone needs the conversation.
  const ask = todo ?? closing?.ask ?? history?.question;
  // The app's own note comes last: it is a few keywords, often in English.
  const headline = state ?? closing?.recap ?? said ?? (summary?.detail || undefined);
  const found = { headline, waiting, ask };
  if (summary?.category === 'blocked') {
    return { status: 'attention', ...found, ask: ask ?? waiting ?? (summary.action || undefined) };
  }
  if (todo || closing?.choices.length) return { status: 'attention', ...found };
  if (summary) return { status: 'done', ...found };
  if (history?.turn === 'agent') return { status: 'idle', headline: t.sessions.cutShort };
  // The request itself may be lost, in a copy of a conversation that was summed up.
  if (history?.mission || said) return { status: 'done', ...found };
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
  const { status, headline, waiting, ask } = judge(facts);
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
    topic: history?.topic,
    request: history?.request,
    briefing: history?.briefing === true && status === 'working' ? true : undefined,
    carded: headline !== undefined && headline === history?.standing?.state ? true : undefined,
    cwd: desktop?.cwd ?? history?.cwd ?? live?.cwd,
    branch: desktop?.branch ?? history?.branch,
    model: history?.model ?? desktop?.model,
    status,
    headline,
    waiting,
    doing: status === 'working' ? history?.doing : undefined,
    ask,
    ...proposals(facts, status),
    live: running,
    startedAt: history?.startedAt ?? desktop?.createdAt,
    lastAt: Math.max(history?.lastAt ?? 0, desktop?.lastActivityAt ?? 0),
    tasks,
    subAgents: settleSubAgents(history?.subAgents ?? [], running),
    pullRequests,
    leads: [...(history?.leads ?? []), ...(facts.opened ?? [])],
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
  readonly standing: UserHook;
  #sink?: Sink;
  readonly #hidden = new Set<string>();
  /** Each session the desktop app knows, by the id the app gives it. */
  readonly #apps = new Map<string, string>();
  /** Each session that another one opened: the app's id of that one, and when. */
  readonly #openers = new Map<string, { by: string; at: number }>();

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
      (desktop) => this.#mergeDesktop(desktop),
      (usage) => events.usage(usage),
    );
    this.standing = standingHook(paths);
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

  retell(): void {
    for (const id of this.#facts.keys()) this.#merge(id, {});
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

  /** A Claude Code that the cockpit runs for itself is not a conversation. */
  hide(id: string): void {
    this.#hidden.add(id);
    this.#sink?.remove(sessionKey(AGENT, id));
  }

  /** A session that another one opened shows under it: both are told of each other, whichever is read first. */
  #mergeDesktop(desktop: DesktopSession): void {
    if (desktop.appId) this.#apps.set(desktop.appId, desktop.id);
    const { openedBy } = desktop;
    if (openedBy) this.#openers.set(desktop.id, { by: openedBy, at: desktop.createdAt ?? 0 });
    this.#merge(desktop.id, { desktop });
    const opener = openedBy && this.#apps.get(openedBy);
    if (opener) this.#merge(opener, {});
  }

  #openedBy(appId?: string): Lead[] {
    return [...this.#openers].flatMap(([id, { by, at }]) =>
      by === appId ? [{ key: sessionKey(AGENT, id), at }] : [],
    );
  }

  #merge(id: string, patch: Partial<Facts>): void {
    if (this.#hidden.has(id)) return;
    const known = { ...this.#facts.get(id), ...patch };
    const facts = { ...known, opened: this.#openedBy(known.desktop?.appId) };
    this.#facts.set(id, facts);
    const session = observeClaude(id, facts);
    if (session) this.#sink?.upsert(session);
    else this.#sink?.remove(sessionKey(AGENT, id));
  }
}
