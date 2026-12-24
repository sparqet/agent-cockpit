import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Session } from '../src/shared/types.ts';
import { withPane } from '../src/web/lib/desk.ts';
import { digitOf } from '../src/web/lib/keys.ts';
import { makeOutbox, type Answer } from '../src/web/lib/outbox.ts';
import { aboutSession, found } from '../src/web/lib/palette.ts';
import { gistOf, toCards } from '../src/web/lib/wall.ts';

const session = (key: string, patch: Partial<Session> = {}) =>
  ({
    key,
    status: 'done',
    leads: [],
    tasks: [],
    pinned: false,
    settled: false,
    lastAt: 0,
    ...patch,
  }) as unknown as Session;

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

test('one line says what the user has to do first, then what is under way, then where it stands', () => {
  const gist = (...sessions: Session[]) => {
    const [card] = toCards(sessions);
    assert.ok(card);
    const { mark, text } = gistOf(card);
    return `${mark} ${text}`;
  };
  const steps: Session['tasks'] = [
    { title: 'Read', status: 'completed' },
    { title: 'Measure', status: 'in_progress' },
  ];
  assert.equal(
    gist(session('a', { status: 'attention', ask: 'Ship it?', headline: 'Ready' })),
    '👉 Ship it?',
  );
  assert.equal(gist(session('a', { status: 'error', headline: 'The build broke' })), '👉 The build broke');
  assert.equal(gist(session('a', { status: 'working', tasks: steps, doing: 'npm test' })), '⏳ Measure');
  assert.equal(gist(session('a', { status: 'working' })), '⏳ At work');
  assert.equal(gist(session('a', { headline: 'It is online', topic: 'The shop' })), '✅ It is online');
  assert.equal(gist(session('a', { request: 'Fix the menu' })), '💬 Fix the menu');
  assert.equal(gist(session('a', { sent: 1, ask: 'Ship it?' })), '✉️ Message sent. It is getting started…');
  // A sub-session that asks speaks for the whole line.
  const leader = session('a', { status: 'working', leads: [{ key: 'b', at: 1 }] });
  const thread = session('b', { status: 'attention', title: 'Reviews', ask: 'Which size?' });
  assert.equal(gist(leader, thread), '👉 Reviews · Which size?');
});

test('an answer given with one key leaves after a moment, and can be taken back until then', () => {
  const left: Answer[] = [];
  const outbox = makeOutbox((answer) => left.push(answer), 5000);
  outbox.hold({ key: 'a', message: 'Yes' });
  mock.timers.tick(4999);
  assert.deepEqual(left, []);
  mock.timers.tick(1);
  assert.deepEqual(left, [{ key: 'a', message: 'Yes' }]);
  outbox.hold({ key: 'b', message: 'No' });
  assert.deepEqual(outbox.takeBack(), { key: 'b', message: 'No' });
  mock.timers.tick(10_000);
  assert.equal(outbox.takeBack(), undefined);
  assert.equal(left.length, 1);
});

test('answers given one after the other all leave, once each, and so do they when the page closes', () => {
  const left: string[] = [];
  const outbox = makeOutbox(({ key }) => left.push(key), 5000);
  outbox.hold({ key: 'a', message: 'Yes' });
  outbox.hold({ key: 'b', message: 'Yes' });
  assert.deepEqual(left, ['a']);
  outbox.flush();
  outbox.flush();
  mock.timers.tick(10_000);
  assert.deepEqual(left, ['a', 'b']);
});

test('a digit is known by its key: a French keyboard writes & with the one of 1', () => {
  assert.deepEqual(
    ['Digit1', 'Numpad3', 'Digit0', 'KeyA'].map((code) => digitOf({ code })),
    [1, 3, undefined, undefined],
  );
});

test('up to four sessions are side by side; a fifth takes the place of the one in use', () => {
  assert.deepEqual(withPane(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(withPane(['a', 'b'], 'a'), ['a', 'b']);
  assert.deepEqual(withPane(['a', 'b', 'c', 'd'], 'e', 'b'), ['a', 'e', 'c', 'd']);
  assert.deepEqual(withPane(['a', 'b', 'c', 'd'], 'e', 'gone'), ['a', 'b', 'c', 'e']);
});

test('a few letters find a session: by the start of its words first, then anywhere, then by its project', () => {
  const sessions = [
    session('1', { title: 'Prerefund checks', project: 'api', agent: 'claude' }),
    session('2', { title: 'Refund flow', project: 'api', agent: 'claude' }),
    session('3', { title: 'Écran d’accueil', project: 'refunds', agent: 'codex' }),
    session('4', { title: 'Dark mode', project: 'web', agent: 'claude' }),
  ];
  const keys = (search: string) =>
    found(sessions, search, (one) => [one.title, aboutSession(one)]).map(({ key }) => key);
  assert.deepEqual(keys('ref'), ['2', '1', '3']);
  assert.deepEqual(keys('ecran'), ['3']);
  assert.deepEqual(keys('codex ref'), ['3']);
  assert.deepEqual(keys('rfd'), ['2']);
  assert.deepEqual(keys('flow dark'), []);
  assert.deepEqual(keys(''), ['1', '2', '3', '4']);
});
