import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '../src/shared/types.ts';
import {
  countAgents,
  countCalls,
  foldCalls,
  inFeatures,
  inSections,
  lastExchange,
  latestAgents,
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

test('counts the agents a thread gave work to, those at work first', () => {
  const agent = (id: string, status: 'running' | 'done') => ({ id, title: id, status });
  const done = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => agent(id, 'done'));
  assert.equal(countAgents([agent('x', 'running'), ...done]), '1 sous-agent au travail, 9 ont fini');
  assert.equal(countAgents([agent('x', 'running'), agent('y', 'running')]), '2 sous-agents au travail');
  assert.equal(countAgents(done.slice(0, 1)), '1 sous-agent, il a fini');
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
  assert.equal(run && 'calls' in run && countCalls(run.calls), '3 actions, dont 1 en échec');
});

test('a small window shows the last request and what was answered since', () => {
  const item = (id: string, role: 'user' | 'agent') => ({ id, role, text: id });
  const ids = (items: { id: string }[]) => items.map(({ id }) => id).join(' ');
  const talk = [item('q1', 'user'), item('a1', 'agent'), item('q2', 'user'), item('a2', 'agent')];
  assert.equal(ids(lastExchange([...talk, item('a3', 'agent')])), 'q2 a2 a3');
  // A conversation read from its middle starts with answers.
  assert.equal(ids(lastExchange([item('a0', 'agent'), item('a1', 'agent')])), 'a0 a1');
});
