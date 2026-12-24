import type { Feature, Session, Status, SubAgent, ChatItem } from '../../shared/types.ts';

const HOUR = 60 * 60_000;
const RECENT = 24 * HOUR;
/** Something left waiting stays on the wall longer than something finished. */
const PENDING = 72 * HOUR;

const RANK: Record<Status, number> = { attention: 0, error: 0, working: 1, done: 2, idle: 3, unknown: 3 };

/** One window: a session, and the sessions under it: those it opened, and those of other agents it gives work to. */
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

/** A session under it that awaits the user makes the whole await them, even while the others work. */
function overall({ status }: Session, threads: Session[]): Status {
  if (RANK[status] === 0) return status;
  if (threads.some((thread) => RANK[thread.status] === 0)) return 'attention';
  return status === 'working' || threads.some((thread) => thread.status === 'working') ? 'working' : status;
}

/** The sessions under another that its window has room for: those that await the user, then those at work. */
export function foremost(threads: Session[], room: number): Session[] {
  return threads
    .filter(({ settled }) => !settled)
    .toSorted((a, b) => Math.min(RANK[a.status], 2) - Math.min(RANK[b.status], 2))
    .slice(0, room);
}

/** Between two windows, the room of a minute of sessions. */
const APART = 60_000;

/** Where a window stands among the others: where the user put it, else the latest session first. */
const rankOf = ({ place, startedAt }: Session) => place ?? -(startedAt ?? 0);

/** Each window has its place, which nothing that happens in it changes: only the user moves it. */
const byPlace = (a: Card, b: Card) =>
  rankOf(a.session) - rankOf(b.session) || a.session.key.localeCompare(b.session.key);

/** The place of a window put between two others; at an end of a row, one of them is missing. */
function placeBetween(before?: Session, after?: Session): number | undefined {
  if (before && after) return (rankOf(before) + rankOf(after)) / 2;
  if (before) return rankOf(before) + APART;
  return after && rankOf(after) - APART;
}

/** Whether the user has something to do there. */
export const awaitsUser = ({ status }: Card) => RANK[status] === 0;

/** Where a window is shown: its group, and its rank there. */
export interface Spot {
  section: string;
  index: number;
}

/** The groups a window goes through by itself, as its agent stops, works and asks. */
const BY_STATE = ['attention', 'working', 'ready'];

/** The first that holds a card takes it. Finished ones are shown last. */
const SECTIONS: { name: string; title: string; holds: (card: Card) => boolean }[] = [
  { name: 'settled', title: 'Terminées', holds: ({ session }) => session.settled },
  { name: 'pinned', title: 'Épinglées', holds: ({ session }) => session.pinned },
  { name: 'attention', title: 'À toi', holds: awaitsUser },
  { name: 'working', title: 'Au travail', holds: ({ status }) => status === 'working' },
  { name: 'ready', title: 'Au repos', holds: () => true },
];

/**
 * Groups of windows in the order they are shown, without the empty ones. A window the user is on stays at the
 * spot it had, whatever its agent does meanwhile: nothing moves under the hand.
 */
export function inSections(cards: Card[], held: ReadonlyMap<string, Spot> = new Map()) {
  const sectionOf = (card: Card) => {
    const own = SECTIONS.find(({ holds }) => holds(card))?.name ?? '';
    const spot = held.get(card.session.key);
    // What the user decides, pinning or finishing, moves it at once.
    return spot && BY_STATE.includes(own) && BY_STATE.includes(spot.section) ? spot.section : own;
  };
  const groups = Map.groupBy(cards, sectionOf);
  return [...SECTIONS.slice(1), ...SECTIONS.slice(0, 1)].flatMap(({ name, title }) => {
    const group = groups.get(name)?.toSorted(byPlace);
    return group ? [{ name, title, cards: atTheirSpots(group, name, held) }] : [];
  });
}

/** The windows in use, back at the rank they had; the others around them, in order. */
function atTheirSpots(cards: Card[], section: string, held: ReadonlyMap<string, Spot>): Card[] {
  const rank = ({ session }: Card) => {
    const spot = held.get(session.key);
    return spot?.section === section ? spot.index : undefined;
  };
  const kept = cards.filter((card) => rank(card) !== undefined);
  const placed = cards.filter((card) => rank(card) === undefined);
  for (const card of kept.toSorted((a, b) => (rank(a) ?? 0) - (rank(b) ?? 0)))
    placed.splice(Math.min(rank(card) ?? 0, placed.length), 0, card);
  return placed;
}

/** Where each window of these groups is shown. */
export function spotsOf(sections: { name: string; cards: Card[] }[]): Map<string, Spot> {
  return new Map(
    sections.flatMap(({ name, cards }) =>
      cards.map(({ session }, index) => [session.key, { section: name, index }] as const),
    ),
  );
}

/** Splits the wall: the features the user made, and the windows that are in none. */
export function inFeatures(cards: Card[], features: Feature[]) {
  const names = new Set(features.map(({ name }) => name));
  const featureOf = ({ session }: Card) =>
    session.feature && !session.settled && names.has(session.feature) ? session.feature : undefined;
  const groups = Map.groupBy(cards, featureOf);
  return {
    groups: features.flatMap((feature) => {
      const group = groups.get(feature.name)?.toSorted(byPlace);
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

const EXACT = new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeStyle: 'short' });

/** « 24 déc. 2026, 14:32 »: what « 3 h » stands for. */
export const exactTime = (at: number): string => EXACT.format(at);

const CLOCK = new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('fr', { weekday: 'long', day: 'numeric', month: 'long' });
const DAY_OF_A_YEAR = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', year: 'numeric' });
const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** « 14:32 » */
export const hourOf = (at: number): string => CLOCK.format(at);

/** « Aujourd’hui », « Hier », then « mardi 22 décembre »: the day something was said, seen from now. */
export function dayOf(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days <= 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return (sameYear ? DAY : DAY_OF_A_YEAR).format(at);
}

/** For each line of a conversation, the day it opens: named once, above the first line of that day. */
export function openedDays(times: (number | undefined)[], now: number): (string | undefined)[] {
  let day: string | undefined;
  return times.map((at) => {
    const own = at === undefined ? undefined : dayOf(at, now);
    if (own === undefined || own === day) return undefined;
    day = own;
    return own;
  });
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

/** A row of the wall: the windows of a feature, or of one of the groups. */
export interface Row {
  feature?: string;
  section?: string;
  cards: Card[];
}

/** What changes for a window dropped beside another one: its place, and the row it joins. */
export function dropBeside(row: Row, key: string, on: string, side: 'before' | 'after') {
  const others = row.cards.map(({ session }) => session).filter((session) => session.key !== key);
  const at = others.findIndex((session) => session.key === on);
  if (at < 0) return undefined;
  const place = placeBetween(
    others[at - (side === 'before' ? 1 : 0)],
    others[at + (side === 'before' ? 0 : 1)],
  );
  if (row.feature) return { place, feature: row.feature };
  if (row.section === 'settled') return { place, settled: true };
  // The groups by state are not chosen: there, a window only changes rank.
  return { place, feature: null, pinned: row.section === 'pinned' };
}

/** A window as it is drawn on the page. */
export interface Placed {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export type Way = 'left' | 'right' | 'up' | 'down';

/**
 * The window the keyboard goes to from another one. Left and right follow the order of the wall, from a row to
 * the next; up and down go to the nearest window above or below. Without a start, the first window.
 */
export function neighbour(placed: Placed[], from: string | undefined, way: Way): string | undefined {
  const index = placed.findIndex(({ key }) => key === from);
  const own = placed[index];
  if (!own) return placed[0]?.key;
  if (way === 'left' || way === 'right') return placed[index + (way === 'right' ? 1 : -1)]?.key ?? from;
  const away = (other: Placed) =>
    way === 'down' ? other.top - (own.top + own.height) : own.top - (other.top + other.height);
  const shared = (other: Placed) =>
    Math.min(other.left + other.width, own.left + own.width) - Math.max(other.left, own.left);
  const beyond = placed.filter((other) => away(other) >= -1);
  // What is in line with it first; a window above or below nothing goes to the nearest row.
  const inLine = beyond.filter((other) => shared(other) > 0);
  const [nearest] = (inLine.length > 0 ? inLine : beyond).toSorted(
    (a, b) => away(a) - away(b) || shared(b) - shared(a),
  );
  return nearest?.key ?? from;
}
