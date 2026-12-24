import type { Feature, Session, Status, SubAgent, ChatItem } from '../../shared/types.ts';

const HOUR = 60 * 60_000;
const RECENT = 24 * HOUR;
/** Something left waiting stays on the wall longer than something finished. */
const PENDING = 72 * HOUR;

const RANK: Record<Status, number> = { attention: 0, error: 0, working: 1, done: 2, idle: 3, unknown: 3 };

/** One window: a session, and the sessions of other agents it gives work to. */
export interface Card {
  session: Session;
  threads: Session[];
  /** State of the whole: an agent that rests while its threads work is not done. */
  status: Status;
}

/** Cards are built anew for each update; the sessions they hold change only when their content does. */
export function sameCard(a: Card, b: Card): boolean {
  const threads = a.threads.length === b.threads.length && a.threads.every((t, i) => t === b.threads[i]);
  return a.session === b.session && a.status === b.status && threads;
}

/** Whether a session deserves a window without being asked for. */
export function isCurrent(session: Session, now: number): boolean {
  if (session.pinned || session.live || session.terminal) return true;
  if (session.feature && !session.settled) return true;
  const age = now - session.lastAt;
  return age < (RANK[session.status] === 0 ? PENDING : RECENT);
}

/** Puts each session under the one that last gave it work, when both are shown. */
export function toCards(sessions: Session[]): Card[] {
  const shown = new Map(sessions.map((session) => [session.key, session]));
  const leaders = new Map<string, { leader: Session; at: number }>();
  for (const leader of sessions.toSorted((a, b) => a.lastAt - b.lastAt)) {
    for (const { key, at } of leader.leads) {
      const thread = shown.get(key);
      const isFree = thread?.pinned === false && !thread.feature;
      if (isFree && at >= (leaders.get(key)?.at ?? 0)) leaders.set(key, { leader, at });
    }
  }
  return sessions
    .filter((session) => !leaders.has(session.key))
    .map((session) => {
      const threads = session.leads.flatMap(({ key }) => {
        const thread = leaders.get(key)?.leader === session ? shown.get(key) : undefined;
        return thread ? [thread] : [];
      });
      return { session, threads: threads.toReversed(), status: overall(session, threads) };
    });
}

function overall({ status }: Session, threads: Session[]): Status {
  if (RANK[status] < RANK.done) return status;
  return (['working', 'attention'] as const).find((name) => threads.some((t) => t.status === name)) ?? status;
}

/** Latest first, except windows at work: they keep their place, so that none moves while being read. */
function byTime(a: Card, b: Card): number {
  if (a.status === 'working' && b.status === 'working') {
    return (b.session.startedAt ?? 0) - (a.session.startedAt ?? 0);
  }
  return b.session.lastAt - a.session.lastAt;
}

/** Whether the user has something to do there. */
export const awaitsUser = ({ status }: Card) => RANK[status] === 0;

/** What needs the user first, then what works, then the rest. */
const byNeed = (a: Card, b: Card) =>
  Math.min(RANK[a.status], 2) - Math.min(RANK[b.status], 2) || byTime(a, b);

/** The first that holds a card takes it. Finished ones are shown last. */
const SECTIONS: { name: string; title: string; holds: (card: Card) => boolean }[] = [
  { name: 'settled', title: 'Terminées', holds: ({ session }) => session.settled },
  { name: 'pinned', title: 'Épinglées', holds: ({ session }) => session.pinned },
  { name: 'attention', title: 'À toi', holds: awaitsUser },
  { name: 'working', title: 'Au travail', holds: ({ status }) => status === 'working' },
  { name: 'ready', title: 'Au repos', holds: () => true },
];

/** Groups of windows in the order they are shown, without the empty ones. */
export function inSections(cards: Card[]) {
  const groups = Map.groupBy(cards, (card) => SECTIONS.find(({ holds }) => holds(card))?.name);
  return [...SECTIONS.slice(1), ...SECTIONS.slice(0, 1)].flatMap(({ name, title }) => {
    // Pinned windows are of every kind, so the ones that await the user come first.
    const group = groups.get(name)?.toSorted(name === 'pinned' ? byNeed : byTime);
    return group ? [{ name, title, cards: group }] : [];
  });
}

/** Splits the wall: the features the user made, and the windows that are in none. */
export function inFeatures(cards: Card[], features: Feature[]) {
  const names = new Set(features.map(({ name }) => name));
  const featureOf = ({ session }: Card) =>
    session.feature && !session.settled && names.has(session.feature) ? session.feature : undefined;
  const groups = Map.groupBy(cards, featureOf);
  return {
    groups: features.flatMap((feature) => {
      // By age: a window keeps its place whatever happens in it.
      const group = groups
        .get(feature.name)
        ?.toSorted((a, b) => (a.session.startedAt ?? 0) - (b.session.startedAt ?? 0));
      return group ? [{ feature, cards: group }] : [];
    }),
    others: groups.get(undefined) ?? [],
  };
}

export function matches(session: Session, search: string): boolean {
  const text = `${session.title} ${session.mission ?? ''} ${session.project} ${session.agent} ${session.feature ?? ''}`;
  return normalize(text).includes(normalize(search));
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} j`;
}

const MAX_AGENTS = 8;

/** « 2 sous-agents au travail, 5 ont fini » */
export function countAgents(agents: SubAgent[]): string {
  const running = agents.filter(({ status }) => status === 'running').length;
  const over = agents.length - running;
  const named = (count: number) => `${count} sous-agent${count > 1 ? 's' : ''}`;
  if (running === 0) return `${named(over)}, ${over > 1 ? 'tous ont fini' : 'il a fini'}`;
  const rest = over > 0 ? `, ${over} ${over > 1 ? 'ont' : 'a'} fini` : '';
  return `${named(running)} au travail${rest}`;
}

/** Those at work first, then the latest ones that are over. */
export function latestAgents(agents: SubAgent[]): SubAgent[] {
  const running = agents.filter(({ status }) => status === 'running');
  const over = agents.filter(({ status }) => status !== 'running');
  const room = Math.max(MAX_AGENTS - running.length, 0);
  return [...running.slice(-MAX_AGENTS), ...(room > 0 ? over.slice(-room) : [])];
}

/** A run of actions is folded from this many on: the reader came for what the agent said. */
const FOLDED_FROM = 4;

/** Several actions in a row, shown as one line that opens. The last one stays in sight. */
export interface Calls {
  id: string;
  calls: ChatItem[];
}

/** A conversation with its long runs of actions folded. */
export function foldCalls(items: ChatItem[]): (ChatItem | Calls)[] {
  const folded: (ChatItem | Calls)[] = [];
  let run: ChatItem[] = [];
  const close = () => {
    const [first] = run;
    if (first && run.length >= FOLDED_FROM) {
      // Named after its first action: the run keeps its line, open or not, while it grows.
      folded.push({ id: `calls-${first.id}`, calls: run.slice(0, -1) }, ...run.slice(-1));
    } else {
      folded.push(...run);
    }
    run = [];
  };
  for (const item of items) {
    if (item.tool) {
      run.push(item);
      continue;
    }
    close();
    folded.push(item);
  }
  close();
  return folded;
}

/** « 7 actions », « 7 actions, dont 1 en échec » */
export function countCalls(calls: ChatItem[]): string {
  const failed = calls.filter(({ tool }) => tool?.failed).length;
  return `${calls.length} actions${failed > 0 ? `, dont ${failed} en échec` : ''}`;
}

/** The last request and what was answered since: what a small window has room for. */
export function lastExchange(items: ChatItem[]): ChatItem[] {
  return items.slice(
    Math.max(
      items.findLastIndex(({ role }) => role === 'user'),
      0,
    ),
  );
}
