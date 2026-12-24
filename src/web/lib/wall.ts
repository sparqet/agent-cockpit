import { t } from '../../shared/texts/index.ts';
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
  if (session.pinned || session.live || session.terminal || session.later) return true;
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
  if (threads.some((thread) => RANK[thread.status] === 0 && !thread.later)) return 'attention';
  return status === 'working' || threads.some((thread) => thread.status === 'working') ? 'working' : status;
}

/** The sessions under another that its window has room for: those that await the user, then those at work. */
export function foremost(threads: Session[], room: number): Session[] {
  return threads
    .filter(({ settled, later }) => !settled && !later)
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

/** Whether the user has something to do there, now. */
export const awaitsUser = ({ session, status }: Card) => RANK[status] === 0 && !session.later;

/** What one line has room for, with the mark that says what it is. */
export interface Gist {
  mark: string;
  text: string;
}

/** What to know of a window in one line: what the user has to do, else what is under way, else where it stands. */
export function gistOf({ session, threads }: Card): Gist {
  const { ask, waiting, doing, headline, topic, request, mission, tasks } = session;
  if (session.sent !== undefined) return { mark: '✉️', text: t.card.sent };
  const orders =
    ask ?? (RANK[session.status] === 0 ? (waiting ?? headline ?? t.status[session.status]) : undefined);
  if (orders) return { mark: '👉', text: orders };
  const [thread] = foremost(threads, 1);
  if (thread && RANK[thread.status] === 0)
    return { mark: '👉', text: `${thread.title} · ${thread.ask ?? t.status[thread.status]}` };
  const step = tasks.find(({ status }) => status === 'in_progress')?.title;
  if (session.status === 'working') return { mark: '⏳', text: step ?? waiting ?? doing ?? t.card.atWork };
  if (headline) return { mark: '✅', text: headline };
  if (topic) return { mark: '📍', text: topic };
  return { mark: '💬', text: request ?? mission ?? t.status[session.status] };
}

/** Where a window is shown: its group, and its rank there. */
export interface Spot {
  section: string;
  index: number;
}

/** The groups a window goes through by itself, as its agent stops, works and asks. */
const BY_STATE = ['attention', 'working', 'cloud', 'ready'];

/** The first that holds a card takes it. Those put off and those finished are shown last. */
const SECTIONS: { name: keyof typeof t.sections; holds: (card: Card) => boolean }[] = [
  { name: 'settled', holds: ({ session }) => session.settled },
  { name: 'later', holds: ({ session }) => session.later !== undefined },
  { name: 'pinned', holds: ({ session }) => session.pinned },
  { name: 'attention', holds: awaitsUser },
  { name: 'working', holds: ({ status }) => status === 'working' },
  // Until its discussion is read, nobody can tell whether it is at work.
  { name: 'cloud', holds: ({ session, status }) => session.reach === 'cloud' && status === 'unknown' },
  { name: 'ready', holds: () => true },
];
const ASIDE = ['later', 'settled'];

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
  const names = SECTIONS.map(({ name }) => name).filter((name) => !ASIDE.includes(name));
  return [...names, 'later' as const, 'settled' as const].flatMap((name) => {
    const group = groups.get(name)?.toSorted(byPlace);
    return group ? [{ name, title: t.sections[name], cards: atTheirSpots(group, name, held) }] : [];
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
    session.feature && !session.settled && !session.later && names.has(session.feature)
      ? session.feature
      : undefined;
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

/** Without accents or capitals: what a search compares. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return t.time.now;
  if (minutes < 60) return t.time.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? t.time.hours(hours) : t.time.days(Math.floor(hours / 24));
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** A date in the language of the cockpit. Its format is made once: a conversation holds hundreds of hours. */
function written(at: number, options: Intl.DateTimeFormatOptions): string {
  const key = `${t.dates} ${JSON.stringify(options)}`;
  const format = formats.get(key) ?? new Intl.DateTimeFormat(t.dates, options);
  formats.set(key, format);
  return format.format(at);
}

/** « Dec 24, 2026, 2:32 PM »: what « 3 h » stands for. */
export const exactTime = (at: number): string => written(at, { dateStyle: 'medium', timeStyle: 'short' });

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** « 2:32 PM » */
export const hourOf = (at: number): string => written(at, { timeStyle: 'short' });

/** « Today », « Yesterday », then « Tuesday, December 22 »: the day something was said, seen from now. */
export function dayOf(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days === 0) return t.time.today;
  if (days === 1) return t.time.yesterday;
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return written(at, {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? { weekday: 'long' } : { year: 'numeric' }),
  });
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

/** « 2 sub-agents at work, 5 done » */
export function countAgents(agents: SubAgent[]): string {
  const running = agents.filter(({ status }) => status === 'running').length;
  const over = agents.length - running;
  return running === 0 ? t.agents.over(over) : t.agents.working(running, over);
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

/** « 7 actions », « 7 actions, 1 failed » */
export function countCalls(calls: ChatItem[]): string {
  const failed = calls.filter(({ tool }) => tool?.failed).length;
  return t.chat.actions(calls.length, failed);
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
  if (row.section === 'later') return { place };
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
