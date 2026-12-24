import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '../src/shared/types.ts';
import { inFeatures, inSections, toCards } from '../src/web/lib/wall.ts';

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
    [['Wallet', 'early', 'late']],
  );
  assert.deepEqual(others.map((card) => card.session.key).sort(), ['alone', 'over']);
});
