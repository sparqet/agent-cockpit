import { randomUUID } from 'node:crypto';
import type { Queued, Session } from '../shared/types.ts';
import type { Hub } from './hub.ts';
import { errorText, Refusal } from './lib/errors.ts';
import { t } from '../shared/texts/index.ts';

/** The end of a turn is told in several steps, and an agent may go on by itself: it has finished once it rests. */
const RESTS = 4000;
/** What the sources first say of a session dates from before the cockpit started. */
const STARTS = 20_000;
/** Time only matters here to the messages and the sessions that wait: nothing is read from outside. */
const EVERY = 1000;

interface Deps {
  hub: Hub;
  /** Sends a message to a session, or says why it did not. */
  send: (key: string, text: string) => Promise<unknown>;
  /** Asks the agent itself, right before a message leaves, whether it is free. */
  isFree: (session: Session) => Promise<boolean>;
  /** Tells the user, wherever they are, something about a session. */
  tell?: (session: Session, text: string) => void;
  /** Shorter in the tests. */
  rests?: number;
  starts?: number;
}

/** Whether nothing keeps the next message: the agent has answered, and asks nothing. */
const isDone = ({ status, ask, choices, settled, sent, subAgents }: Session) =>
  status === 'done' &&
  !subAgents.some((agent) => agent.status === 'running') &&
  !ask &&
  choices.length === 0 &&
  !settled &&
  sent === undefined;

/**
 * What waits for an agent to finish, or for an hour: the messages the user prepared, and the sessions put off.
 * A message leaves at most once: it is written down as leaving before it does, and one whose fate is unknown
 * stays there until the user decides.
 */
export class Waits {
  readonly #deps: Deps;
  readonly #rests: number;
  readonly #ready: number;
  /** Since when each session rests. */
  readonly #resting = new Map<string, number>();
  /** Sessions a message is leaving for, and when the last one left. */
  readonly #leaving = new Set<string>();
  readonly #left = new Map<string, number>();
  readonly #timer: NodeJS.Timeout;
  readonly #unfollow: () => void;

  constructor(deps: Deps) {
    this.#deps = deps;
    this.#rests = deps.rests ?? RESTS;
    this.#ready = Date.now() + (deps.starts ?? STARTS);
    for (const [key, queue] of deps.hub.queues()) {
      if (queue.some(({ left }) => left)) deps.hub.setQueue(key, queue.map(cutShort));
    }
    this.#unfollow = deps.hub.follow((event) => {
      if (event.type !== 'sessions') return;
      for (const { key, status } of event.sessions) {
        if (status === 'working') this.#resting.delete(key);
        else if (!this.#resting.has(key)) this.#resting.set(key, Date.now());
      }
      for (const key of event.removed) this.#resting.delete(key);
    });
    this.#timer = setInterval(() => this.#look(), EVERY);
    this.#timer.unref();
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#unfollow();
  }

  /**
   * Prepares a message: it leaves by itself once the agent has finished, after the ones already there. Or it leaves
   * at once, and is kept here if it cannot.
   */
  add(key: string, text: string, now = false): void {
    const { reach } = this.#session(key);
    const message = text.trim();
    if (!message) throw new Refusal(t.refused.emptyMessage);
    if (reach === 'terminal') throw new Refusal(t.refused.useTerminal);
    if (reach === 'none' || reach === 'cloud') throw new Refusal(t.refused.openElsewhere);
    const queued: Queued = { id: randomUUID(), text: message };
    this.#deps.hub.setQueue(key, [...this.#queue(key), queued]);
    if (now) void this.#leave(key, queued);
  }

  /** Takes a prepared message away. One that is leaving can no longer be held back. */
  drop(key: string, id: string): void {
    if (this.#queue(key).some((one) => one.id === id && one.left)) throw new Refusal(t.refused.leaving);
    this.#without(key, id);
  }

  /** Sends a prepared message now, whatever the agent does. */
  async sendNow(key: string, id: string): Promise<void> {
    const queued = this.#queue(key).find((one) => one.id === id);
    if (!queued || queued.left) return;
    await this.#leave(key, queued);
    const refused = this.#queue(key).find((one) => one.id === id)?.refused;
    if (refused) throw new Refusal(refused);
  }

  #session(key: string): Session {
    const session = this.#deps.hub.session(key);
    if (!session) throw new Refusal(t.refused.gone);
    return session;
  }

  #queue(key: string): Queued[] {
    return this.#deps.hub.queues().get(key) ?? [];
  }

  #without(key: string, id: string): void {
    this.#deps.hub.setQueue(
      key,
      this.#queue(key).filter((one) => one.id !== id),
    );
  }

  #change(key: string, id: string, patch: Partial<Queued>): void {
    this.#deps.hub.setQueue(
      key,
      this.#queue(key).map((one) => (one.id === id ? { ...one, ...patch } : one)),
    );
  }

  #hasRested(key: string): boolean {
    const now = Date.now();
    const since = this.#resting.get(key);
    return now >= this.#ready && since !== undefined && now - since >= this.#rests;
  }

  #look(): void {
    const { hub, tell } = this.#deps;
    if (hub.meta.reading) return;
    for (const session of hub.state().sessions) {
      const { key, later, queue } = session;
      if (later && this.#isOver(later)) {
        hub.wake(key);
        tell?.(session, t.notification.back);
      }
      const [next] = queue;
      if (next && !next.refused && isDone(session) && this.#hasRested(key) && this.#tookLast(session)) {
        void this.#leaveIfFree(session, next);
      }
    }
  }

  #isOver({ until, after }: NonNullable<Session['later']>): boolean {
    if (until !== undefined) return Date.now() >= until;
    // One that is not there may still be read: the user sees what it waits for, and can take it back.
    return after !== undefined && this.#hasRested(after);
  }

  /** Whether the agent took up the message that left before: the next one never piles up on it. */
  #tookLast({ key, lastAt }: Session): boolean {
    const left = this.#left.get(key);
    return left === undefined || lastAt >= left - RESTS;
  }

  async #leaveIfFree(session: Session, queued: Queued): Promise<void> {
    if (this.#leaving.has(session.key)) return;
    this.#leaving.add(session.key);
    try {
      const free = await this.#deps.isFree(session).catch(() => false);
      const now = this.#deps.hub.session(session.key);
      const [next] = this.#queue(session.key);
      // The user may have written, or changed their mind, while the agent was asked.
      if (free && now && isDone(now) && next?.id === queued.id && !next.left) {
        await this.#leave(session.key, queued);
      }
    } finally {
      this.#leaving.delete(session.key);
    }
  }

  async #leave(key: string, { id, text }: Queued): Promise<void> {
    this.#change(key, id, { left: true, refused: undefined });
    try {
      await this.#deps.send(key, text);
      this.#left.set(key, Date.now());
      this.#without(key, id);
    } catch (error) {
      const refused = errorText(error);
      this.#change(key, id, { left: undefined, refused });
      const session = this.#deps.hub.session(key);
      if (session) this.#deps.tell?.(session, refused);
    }
  }
}

/** The cockpit stopped while this message was leaving: nobody knows whether it did. */
const cutShort = (queued: Queued): Queued =>
  queued.left ? { ...queued, left: undefined, refused: t.queue.cutShort } : queued;
