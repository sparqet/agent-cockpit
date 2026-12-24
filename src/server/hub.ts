import type { CockpitState, Later, Queued, ServerEvent, Session, Size } from '../shared/types.ts';
import { coalesce } from './lib/schedule.ts';
import { projectName } from './projects.ts';
import { sessionKey, type Observed, type Sink } from './sources/source.ts';
import type { Marks, Store } from './store.ts';
import type { AgentTerminal } from './terminals.ts';
import { t } from '../shared/texts/index.ts';

/** Sessions older than this are left out, unless pinned or running. */
const HORIZON = 14 * 24 * 60 * 60_000;
const NEEDS_USER = new Set<Session['status']>(['attention', 'error']);
/** How long a message that left is waited for: a cloud agent takes minutes to wake up. */
const TAKEN_UP_WITHIN = 5 * 60_000;
/** An agent on this computer shows at once that it works: without that, a change means it has answered. */
const ANSWERED_AFTER = 20_000;
/** The clocks of a service and of this computer differ a little. */
const CLOCKS = 5000;

/** A change to what the user decided about a window. Null takes a size, a feature or a delay away. */
export interface MarksPatch {
  pinned?: boolean;
  settled?: boolean;
  place?: number;
  size?: Size | null;
  feature?: string | null;
  later?: Later | null;
}

/** A message that left for a session, and how the session looked then. */
interface Sent {
  at: number;
  lastAt: number;
}

type Meta = Omit<CockpitState, 'sessions'>;

/** Merges what the sources see with the agents running in the cockpit, and tells the interface. */
export class Hub implements Sink {
  readonly #store: Store;
  readonly #marks: Map<string, Marks>;
  readonly #observed = new Map<string, Observed>();
  readonly #terminals = new Map<string, AgentTerminal>();
  readonly #sessions = new Map<string, Session>();
  readonly #listeners = new Set<(event: ServerEvent) => void>();
  /** Parts of the server that follow the sessions: unlike a page, they do not mean that someone is watching. */
  readonly #followers = new Set<(event: ServerEvent) => void>();
  readonly #onNeed: (session: Session) => void;
  readonly #schedule = coalesce<'flush'>(120, () => this.#flush());
  readonly #dirty = new Set<string>();
  readonly #sent = new Map<string, Sent>();
  #meta: Meta = {
    version: '',
    agents: [],
    unreachable: [],
    notifications: false,
    suggestions: false,
    standing: false,
    sharing: false,
    features: [],
    locale: 'en',
  };

  constructor(store: Store, onNeed: (session: Session) => void) {
    this.#store = store;
    this.#marks = store.marks();
    this.#onNeed = onNeed;
  }

  // What the sources report

  upsert(observed: Observed): void {
    const key = sessionKey(observed.agent, observed.id);
    this.#observed.set(key, observed);
    this.#adopt(key, observed);
    this.#touch(key);
  }

  remove(key: string): void {
    if (this.#observed.delete(key)) this.#touch(key);
  }

  /** Describes every session again: the cockpit now speaks another language. */
  retell(): void {
    for (const key of this.#sessions.keys()) this.#touch(key);
  }

  messages(key: string): void {
    if (this.#sessions.has(key)) this.#emit({ type: 'messages', key });
  }

  terminalChanged(terminal: AgentTerminal): void {
    this.#terminals.set(terminal.key, terminal);
    this.#touch(terminal.key);
  }

  terminalClosed(terminal: AgentTerminal): void {
    this.#terminals.delete(terminal.key);
    this.#touch(terminal.key);
  }

  // What the interface reads

  get watched(): boolean {
    return this.#listeners.size > 0;
  }

  get meta(): Meta {
    return this.#meta;
  }

  session(key: string): Session | undefined {
    return this.#sessions.get(key);
  }

  state(): CockpitState {
    return { ...this.#meta, sessions: [...this.#sessions.values()] };
  }

  listen(listener: (event: ServerEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  follow(follower: (event: ServerEvent) => void): () => void {
    this.#followers.add(follower);
    return () => this.#followers.delete(follower);
  }

  setMeta(patch: Partial<Meta>): void {
    this.#meta = { ...this.#meta, ...patch };
    this.#emit({ type: 'meta', meta: this.#meta });
  }

  /** What the user decides about a window. A null size gives it back its own height. */
  mark(key: string, patch: MarksPatch): void {
    const current = this.#marks.get(key) ?? { pinned: false };
    const marks: Marks = {
      ...current,
      pinned: patch.pinned ?? current.pinned,
      place: patch.place ?? current.place,
      size: patch.size === undefined ? current.size : (patch.size ?? undefined),
      feature: patch.feature === undefined ? current.feature : (patch.feature ?? undefined),
      settledAt: patch.settled === undefined ? current.settledAt : patch.settled ? Date.now() : undefined,
      // Finished is no longer to come back to.
      later: patch.settled
        ? undefined
        : patch.later === undefined
          ? current.later
          : (patch.later ?? undefined),
    };
    this.#save(key, marks);
  }

  /** A session that was put off is back. */
  wake(key: string): void {
    this.#save(key, { ...(this.#marks.get(key) ?? { pinned: false }), later: { back: Date.now() } });
  }

  /** The messages prepared for each session that has some. */
  queues(): Map<string, Queued[]> {
    return new Map([...this.#marks].flatMap(([key, { queue }]) => (queue ? [[key, queue] as const] : [])));
  }

  setQueue(key: string, queue: Queued[]): void {
    const current = this.#marks.get(key) ?? { pinned: false };
    this.#save(key, { ...current, queue: queue.length > 0 ? queue : undefined });
  }

  /** A message just left for a session: it shows as starting until its agent takes the message up. */
  sent(key: string): void {
    this.#sent.set(key, { at: Date.now(), lastAt: this.#observed.get(key)?.lastAt ?? 0 });
    this.#touch(key);
    for (const delay of [ANSWERED_AFTER, TAKEN_UP_WITHIN])
      setTimeout(() => this.#touch(key), delay + 500).unref();
  }

  /** Features that hold at least one session. */
  usedFeatures(): Set<string> {
    return new Set([...this.#marks.values()].flatMap(({ feature }) => feature ?? []));
  }

  /** Names a session here; without a name, it shows the one its application gives it. */
  setTitle(key: string, title?: string): void {
    this.#save(key, { ...(this.#marks.get(key) ?? { pinned: false }), title });
  }

  /** The sessions under a feature, those the wall does not show included. */
  inFeature(name: string): string[] {
    return [...this.#marks].flatMap(([key, { feature }]) => (feature === name ? [key] : []));
  }

  renameFeature(from: string, to: string): void {
    for (const [key, marks] of this.#marks)
      if (marks.feature === from) this.#save(key, { ...marks, feature: to });
  }

  #save(key: string, marks: Marks): void {
    this.#marks.set(key, marks);
    this.#store.saveMarks(key, marks);
    this.#touch(key);
  }

  /** Links a session that just appeared to the terminal it was started in. */
  #adopt(key: string, observed: Observed): void {
    if (this.#terminals.has(key)) return;
    for (const [current, terminal] of this.#terminals) {
      const same =
        terminal.agent === observed.agent &&
        terminal.cwd === observed.cwd &&
        !this.#observed.has(current) &&
        (observed.startedAt ?? 0) >= terminal.startedAt - 2000;
      if (!same) continue;
      this.#terminals.delete(current);
      this.#touch(current);
      terminal.key = key;
      this.#terminals.set(key, terminal);
      // What the user decided about its window before its agent gave it a name stays decided.
      const marks = this.#marks.get(current);
      if (marks) {
        this.#marks.delete(current);
        this.#store.removeMarks(current);
        this.#save(key, { ...marks, ...this.#marks.get(key) });
      }
      return;
    }
  }

  #touch(key: string): void {
    this.#dirty.add(key);
    this.#schedule('flush');
  }

  #flush(): void {
    const sessions: Session[] = [];
    const removed: string[] = [];
    for (const key of this.#dirty) {
      const before = this.#sessions.get(key);
      const after = this.#build(key);
      if (!after) {
        if (this.#sessions.delete(key)) removed.push(key);
        continue;
      }
      if (before && JSON.stringify(before) === JSON.stringify(after)) continue;
      this.#sessions.set(key, after);
      sessions.push(after);
      // Reading the discussion of a cloud session for the first time tells its state: nothing just happened.
      const learned = after.reach === 'cloud' && before?.status === 'unknown';
      const needs = NEEDS_USER.has(after.status) && before && before.status !== after.status && !learned;
      if (needs && !this.#meta.reading && !after.later) this.#onNeed(after);
    }
    this.#dirty.clear();
    if (sessions.length > 0 || removed.length > 0) this.#emit({ type: 'sessions', sessions, removed });
  }

  #build(key: string): Session | undefined {
    const observed = this.#observed.get(key);
    const terminal = this.#terminals.get(key);
    const marks = this.#marks.get(key) ?? { pinned: false };
    const recent = observed && Date.now() - observed.lastAt < HORIZON;
    if (!terminal && !(observed && (recent || observed.live || marks.pinned))) return undefined;
    const session = buildSession(key, observed, terminal, marks);
    return session && this.#awaited(session);
  }

  /** Between a message leaving and its agent starting, nothing else shows that it was received. */
  #awaited(session: Session): Session {
    const sent = this.#sent.get(session.key);
    if (!sent) return session;
    const waited = Date.now() - sent.at;
    const local = session.reach !== 'remote' && session.reach !== 'cloud';
    const moved = local ? session.lastAt > sent.lastAt && waited > ANSWERED_AFTER : false;
    const over = session.status === 'working' || session.lastAt > sent.at + CLOCKS || moved;
    if (over || waited > TAKEN_UP_WITHIN) {
      this.#sent.delete(session.key);
      return session;
    }
    // What it asked has just been answered.
    return { ...session, status: 'working', sent: sent.at, ask: undefined, choices: [], replies: [] };
  }

  #emit(event: ServerEvent): void {
    for (const listener of [...this.#followers, ...this.#listeners]) listener(event);
  }
}

function buildSession(
  key: string,
  observed: Observed | undefined,
  terminal: AgentTerminal | undefined,
  marks: Marks,
): Session | undefined {
  const agent = observed?.agent ?? terminal?.agent;
  if (!agent) return undefined;
  const isClaude = agent === 'claude';
  // Without a readable history, or before it exists, the screen itself shows what is going on.
  const following = observed?.live === true && observed.mission !== undefined;
  const cwd = observed?.cwd ?? terminal?.cwd;
  const lastAt = observed?.lastAt || terminal?.startedAt || 0;
  const session: Session = {
    key,
    agent,
    id: observed?.id ?? key.slice(agent.length + 1),
    title: marks.title ?? observed?.title ?? observed?.mission ?? t.sessions.untitled,
    mission: observed?.mission,
    topic: observed?.topic,
    request: observed?.request,
    briefing: observed?.briefing,
    carded: observed?.carded,
    project: projectName(cwd, observed?.repo),
    cwd,
    branch: observed?.branch,
    model: observed?.model,
    status: observed?.status ?? 'unknown',
    headline: observed?.headline,
    waiting: observed?.waiting,
    doing: observed?.doing,
    ask: observed?.ask,
    replies: observed?.replies ?? [],
    choices: observed?.choices ?? [],
    live: observed?.live ?? terminal !== undefined,
    startedAt: observed?.startedAt ?? terminal?.startedAt,
    lastAt,
    tasks: observed?.tasks ?? [],
    subAgents: observed?.subAgents ?? [],
    pullRequests: observed?.pullRequests ?? [],
    leads: observed?.leads ?? [],
    reach: observed?.reach ?? 'none',
    canOpen: observed?.canOpen ?? false,
    canInterrupt: observed?.canInterrupt ?? false,
    pinned: marks.pinned,
    feature: marks.feature,
    settled: false,
    place: marks.place,
    size: marks.size,
    queue: marks.queue ?? [],
    later: marks.later?.back === undefined ? marks.later : undefined,
    back: marks.later?.back,
    cloudId: observed?.cloudId,
  };
  if (terminal) {
    const claudeReady = isClaude && observed?.live === true;
    session.reach = claudeReady ? 'direct' : 'terminal';
    session.canInterrupt = claudeReady && session.status === 'working';
    // Claude Desktop takes over a conversation of the cockpit once it rests.
    session.canOpen = claudeReady && session.mission !== undefined && session.status !== 'working';
    session.terminal = {
      id: terminal.id,
      shared: terminal.shared,
      screen: following ? undefined : terminal.lines(),
    };
    if (terminal.failed) {
      session.status = 'error';
      session.headline = t.sessions.couldNotStart;
    } else if (!observed?.live) {
      session.status = terminal.active ? 'working' : 'idle';
      session.lastAt = Math.max(lastAt, Math.floor(terminal.lastOutput / 10_000) * 10_000);
    }
  }
  const news = session.status === 'working' || session.lastAt > (marks.settledAt ?? 0);
  session.settled = marks.settledAt !== undefined && !news;
  return session;
}
