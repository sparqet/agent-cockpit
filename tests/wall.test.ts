import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '../src/shared/types.ts';
import { backWhen, laterTimes } from '../src/web/lib/later.ts';
import {
  awaitsUser,
  countAgents,
  countCalls,
  dayOf,
  dropBeside,
  foldCalls,
  foremost,
  hourOf,
  inFeatures,
  inSections,
  lastExchange,
  latestAgents,
  neighbour,
  openedDays,
  spotsOf,
  toCards,
} from '../src/web/lib/wall.ts';

const session = (key: string, patch: Partial<Session> = {}) =>
  ({ key, status: 'done', leads: [], pinned: false, lastAt: 0, ...patch }) as unknown as Session;
const summary = (sessions: Session[]) =>
  toCards(sessions).map((card) => [
    card.session.key,
    card.status,
    ...card.threads.map((thread) => thread.key),
  ]);

test('a thread is shown under the session that last gave it work', () => {
  const first = session('claude:1', { leads: [{ key: 'capy:x', at: 1 }] });
  const second = session('claude:2', { leads: [{ key: 'capy:x', at: 2 }] });
  const thread = session('capy:x', { status: 'working' });
  assert.deepEqual(summary([first, second, thread]), [
    ['claude:1', 'done'],
    ['claude:2', 'working', 'capy:x'],
  ]);
  assert.deepEqual(summary([thread]), [['capy:x', 'working']]);
  assert.equal(toCards([first, { ...thread, pinned: true }]).length, 2);
});

test('a session that needs the user says so, whatever its threads do', () => {
  const leader = session('claude:1', { status: 'attention', leads: [{ key: 'capy:x', at: 1 }] });
  assert.equal(toCards([leader, session('capy:x', { status: 'working' })])[0]?.status, 'attention');
});

test('groups come in order: what waits, what works, what can go on, and what the user finished', () => {
  const sessions = [
    session('a'),
    session('b', { status: 'working' }),
    session('c', { status: 'error' }),
    session('d', { settled: true }),
  ];
  assert.deepEqual(
    inSections(toCards(sessions)).map(({ name }) => name),
    ['attention', 'working', 'ready', 'settled'],
  );
});

test('what was put off waits apart, asks nothing, and leaves its feature; a cloud session not read yet has its own group', () => {
  const later = { until: 1 };
  const sessions = [
    session('a', { status: 'attention', later, feature: 'Wallet' }),
    session('b', { status: 'attention', later, pinned: true }),
    session('c', { settled: true }),
    session('d', { status: 'unknown', reach: 'cloud' }),
    session('e'),
    session('g', { status: 'done', reach: 'cloud' }),
  ];
  const cards = toCards(sessions);
  assert.deepEqual(
    inSections(cards).map(({ name, cards }) => [name, cards.length]),
    [
      ['cloud', 1],
      ['ready', 2],
      ['later', 2],
      ['settled', 1],
    ],
  );
  assert.equal(cards.some(awaitsUser), false);
  assert.equal(inFeatures(cards, [{ name: 'Wallet', color: 0 }]).groups.length, 0);
  // Under another session, it does not make the whole await the user either.
  const leader = session('f', { leads: [{ key: 'g', at: 1 }] });
  const thread = session('g', { status: 'attention', later });
  assert.equal(toCards([leader, thread])[0]?.status, 'done');
});

test('says when a session comes back, and offers the evening only while some of the day is left', () => {
  const at = (day: number, hour: number) => new Date(2026, 5, day, hour).getTime();
  const names = (now: number) => laterTimes(now).map(({ name }) => name);
  assert.deepEqual(names(at(9, 10)), ['hour', 'evening', 'tomorrow']);
  assert.deepEqual(names(at(9, 18)), ['hour', 'tomorrow']);
  assert.equal(laterTimes(at(30, 23)).at(-1)?.until, new Date(2026, 6, 1, 9).getTime());
  const back = (until: number) => backWhen({ until }, at(9, 10), String);
  assert.match(back(at(9, 15)), /^Back at 3:00/);
  assert.match(back(at(10, 9)), /^Back tomorrow at 9:00/);
  assert.match(back(at(12, 9)), /^Back on Friday, June 12 at 9:00/);
  assert.equal(
    backWhen({ after: 'x' }, 0, () => 'Cart'),
    'Back when “Cart” stops',
  );
});

test('a feature holds its sessions, each at its place, until they are finished', () => {
  const sessions = [
    session('late', { feature: 'Wallet', startedAt: 2 }),
    session('early', { feature: 'Wallet', startedAt: 1, status: 'attention', lastAt: 9 }),
    session('over', { feature: 'Wallet', settled: true }),
    session('alone'),
  ];
  const features = [
    { name: 'Empty', color: 0 },
    { name: 'Wallet', color: 1 },
  ];
  const { groups, others } = inFeatures(toCards(sessions), features);
  assert.deepEqual(
    groups.map(({ feature, cards }) => [feature.name, ...cards.map((card) => card.session.key)]),
    [['Wallet', 'late', 'early']],
  );
  assert.deepEqual(others.map((card) => card.session.key).sort(), ['alone', 'over']);
});

test('a session under another shows there, and makes the whole await the user when it does', () => {
  const lead = (key: string) => ({ key, at: 1 });
  const parent = session('parent', { status: 'working', leads: [lead('asks'), lead('works'), lead('over')] });
  const under = [
    session('over', { settled: true }),
    session('works', { status: 'working' }),
    session('asks', { status: 'attention' }),
  ];
  const [card, ...rest] = toCards([parent, ...under]);
  assert.equal(rest.length, 0);
  assert.equal(card?.status, 'attention');
  // The window lists what awaits the user first, and leaves out what they finished.
  assert.deepEqual(
    foremost(card?.threads ?? [], 4).map(({ key }) => key),
    ['asks', 'works'],
  );
  const quiet = toCards([{ ...parent, status: 'done' } as Session, under[1] as Session]);
  assert.equal(quiet[0]?.status, 'working');
});

test('each window has its place, which only the user changes', () => {
  const keys = (sessions: Session[], name: string) =>
    inSections(toCards(sessions))
      .find((section) => section.name === name)
      ?.cards.map((card) => card.session.key);
  const wall = [
    session('old', { startedAt: 1, lastAt: 9, status: 'attention', pinned: true }),
    session('new', { startedAt: 3, lastAt: 1, pinned: true }),
    session('mid', { startedAt: 2, lastAt: 5, status: 'working', pinned: true }),
  ];
  // The latest session first: neither what happens in a window nor its state moves it.
  assert.deepEqual(keys(wall, 'pinned'), ['new', 'mid', 'old']);
  const row = { section: 'pinned', cards: toCards(wall) };
  const first = dropBeside(row, 'old', 'new', 'before');
  assert.deepEqual({ pinned: first?.pinned, feature: first?.feature }, { pinned: true, feature: null });
  const moved = wall.map((one) => (one.key === 'old' ? { ...one, place: first?.place } : one));
  assert.deepEqual(keys(moved, 'pinned'), ['old', 'new', 'mid']);
  const between = dropBeside({ ...row, cards: toCards(moved) }, 'mid', 'old', 'after');
  const again = moved.map((one) => (one.key === 'mid' ? { ...one, place: between?.place } : one));
  assert.deepEqual(keys(again, 'pinned'), ['old', 'mid', 'new']);
  // Dropped in a feature, a window joins it; among the finished ones, it is finished.
  assert.equal(
    dropBeside({ feature: 'Wallet', cards: toCards(wall) }, 'old', 'mid', 'after')?.feature,
    'Wallet',
  );
  assert.equal(
    dropBeside({ section: 'settled', cards: toCards(wall) }, 'old', 'mid', 'after')?.settled,
    true,
  );
  assert.equal(dropBeside(row, 'old', 'gone', 'after'), undefined);
});

test('a window the user is on stays at its spot, whatever its agent does', () => {
  const keys = (sections: ReturnType<typeof inSections>) =>
    sections.map(({ name, cards }) => `${name}: ${cards.map((card) => card.session.key).join(' ')}`);
  const waiting = (key: string, startedAt: number) => session(key, { status: 'attention', startedAt });
  const before = [waiting('a', 3), waiting('b', 2), waiting('c', 1)];
  const spots = spotsOf(inSections(toCards(before)));
  assert.deepEqual(spots.get('b'), { section: 'attention', index: 1 });
  // The user answers in « b »: it starts working, and a new session asks for them.
  const after = [
    waiting('new', 4),
    waiting('a', 3),
    { ...waiting('b', 2), status: 'working' },
    waiting('c', 1),
  ];
  const held = new Map([['b', { section: 'attention', index: 1 }]]);
  assert.deepEqual(keys(inSections(toCards(after as Session[]), held)), ['attention: new b a c']);
  assert.deepEqual(keys(inSections(toCards(after as Session[]))), ['attention: new a c', 'working: b']);
  // What the user decides moves it at once, held or not.
  const pinned = after.map((one) => (one.key === 'b' ? { ...one, pinned: true } : one));
  assert.deepEqual(keys(inSections(toCards(pinned as Session[]), held)), ['pinned: b', 'attention: new a c']);
});

test('counts the agents a thread gave work to, those at work first', () => {
  const agent = (id: string, status: 'running' | 'done') => ({ id, title: id, status });
  const done = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => agent(id, 'done'));
  assert.equal(countAgents([agent('x', 'running'), ...done]), '1 sub-agent at work, 9 done');
  assert.equal(countAgents([agent('x', 'running'), agent('y', 'running')]), '2 sub-agents at work');
  assert.equal(countAgents(done.slice(0, 1)), '1 sub-agent, done');
  assert.deepEqual(
    latestAgents([...done, agent('x', 'running')]).map(({ id }) => id),
    ['x', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
  );
});

test('folds a long run of actions and keeps the last one in sight', () => {
  const call = (id: string, failed = false) => ({
    id,
    role: 'tool' as const,
    tool: { name: 'Terminal', summary: id, done: true, failed },
  });
  const say = (id: string) => ({ id, role: 'agent' as const, text: id });
  const short = [say('a'), call('c1'), call('c2'), call('c3'), say('b')];
  assert.deepEqual(foldCalls(short), short);
  const long = [say('a'), call('c1'), call('c2', true), call('c3'), call('c4'), say('b'), call('c5')];
  const folded = foldCalls(long);
  assert.deepEqual(
    folded.map((entry) => ('calls' in entry ? `${entry.id}:${entry.calls.length}` : entry.id)),
    ['a', 'calls-c1:3', 'c4', 'b', 'c5'],
  );
  const [, run] = folded;
  assert.equal(run && 'calls' in run && countCalls(run.calls), '3 actions, 1 failed');
});

test('a small window shows the last request and what was answered since', () => {
  const item = (id: string, role: 'user' | 'agent') => ({ id, role, text: id });
  const ids = (items: { id: string }[]) => items.map(({ id }) => id).join(' ');
  const talk = [item('q1', 'user'), item('a1', 'agent'), item('q2', 'user'), item('a2', 'agent')];
  assert.equal(ids(lastExchange([...talk, item('a3', 'agent')])), 'q2 a2 a3');
  // A conversation read from its middle starts with answers.
  assert.equal(ids(lastExchange([item('a0', 'agent'), item('a1', 'agent')])), 'a0 a1');
});

test('a conversation names each day once, and each message has its hour', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute).getTime();
  const now = at(12, 18);
  assert.equal(hourOf(at(12, 9, 5)), '9:05 AM');
  assert.deepEqual(
    [at(12, 0), at(11, 23, 59), at(9, 12), new Date(2025, 11, 31, 12).getTime()].map((time) =>
      dayOf(time, now),
    ),
    ['Today', 'Yesterday', 'Tuesday, June 9', 'December 31, 2025'],
  );
  // An action without a time belongs to the day of what is around it.
  assert.deepEqual(openedDays([at(11, 10), at(11, 22), undefined, at(12, 8), at(12, 9)], now), [
    'Yesterday',
    undefined,
    undefined,
    'Today',
    undefined,
  ]);
});

test('the keyboard goes from a window to the next one, in the order of the wall or straight up and down', () => {
  const at = (key: string, column: number, top: number, columns = 1, height = 200) =>
    ({ key, left: column * 380, top, width: columns * 380 - 10, height }) as const;
  // A wide window over two columns, a row of three, then one window alone under the second column.
  const wall = [at('wide', 0, 0, 2), at('a', 0, 300), at('b', 1, 300), at('c', 2, 300), at('last', 1, 600)];
  const go = (from: string | undefined, way: 'left' | 'right' | 'up' | 'down') => neighbour(wall, from, way);
  assert.equal(go(undefined, 'right'), 'wide');
  assert.deepEqual([go('wide', 'right'), go('a', 'left'), go('c', 'right')], ['a', 'wide', 'last']);
  assert.deepEqual([go('wide', 'left'), go('last', 'right')], ['wide', 'last']);
  assert.deepEqual(
    [go('wide', 'down'), go('b', 'up'), go('b', 'down'), go('last', 'up')],
    ['a', 'wide', 'last', 'b'],
  );
  // Nothing is in line above the third column or under the first: the nearest row takes it.
  assert.deepEqual([go('c', 'up'), go('a', 'down'), go('last', 'down')], ['wide', 'last', 'last']);
  // A window that left the wall hands over to the first one.
  assert.equal(go('gone', 'down'), 'wide');
});
