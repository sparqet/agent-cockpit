import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Hub } from '../src/server/hub.ts';
import type { Observed } from '../src/server/sources/source.ts';
import { Store } from '../src/server/store.ts';
import { Waits } from '../src/server/waits.ts';
import { fakeWorld, until, type World } from './helpers/world.ts';

const KEY = 'claude:one';
const OTHER = 'claude:two';
/** Longer than it takes to look again, for what must not happen. */
const calm = () => new Promise((resolve) => setTimeout(resolve, 1500));

let world: World;
let store: Store;
let hub: Hub;
let waits: Waits | undefined;
let sent: string[];
let told: string[];
let free: boolean;
let failure: Error | undefined;

const see = (key: string, patch: Partial<Observed> = {}) =>
  hub.upsert({
    agent: 'claude',
    id: key.slice('claude:'.length),
    title: key,
    status: 'done',
    live: true,
    lastAt: Date.now(),
    reach: 'desktop',
    ...patch,
  });
const queue = () => hub.session(KEY)?.queue ?? [];
const texts = () => queue().map(({ text }) => text);
const start = () =>
  new Waits({
    hub,
    send: (key, text) => {
      if (failure) return Promise.reject(failure);
      sent.push(`${key} ${text}`);
      hub.sent(key);
      return Promise.resolve();
    },
    isFree: () => Promise.resolve(free),
    tell: (_session, text) => told.push(text),
    rests: 100,
    starts: 0,
  });

before(() => {
  world = fakeWorld();
  store = new Store(world.paths.data);
});
beforeEach(async () => {
  waits?.stop();
  for (const key of [KEY, OTHER]) store.removeMarks(key);
  hub = new Hub(store, (session) => told.push(`needs ${session.key}`));
  [sent, told, free, failure] = [[], [], true, undefined];
  see(KEY, { status: 'working' });
  see(OTHER, { status: 'working' });
  waits = start();
  await until(() => hub.session(OTHER) !== undefined);
});
after(() => {
  waits?.stop();
  store.close();
  world.cleanUp();
});

test('a prepared message leaves once the agent has finished, and the next one after its answer', async () => {
  waits?.add(KEY, ' First ');
  waits?.add(KEY, 'Second');
  await calm();
  assert.deepEqual(sent, []);
  see(KEY);
  await until(() => sent.length === 1);
  await calm();
  assert.deepEqual([sent, texts()], [[`${KEY} First`], ['Second']]);
  see(KEY, { status: 'working' });
  await until(() => hub.session(KEY)?.sent === undefined);
  see(KEY);
  await until(() => sent.length === 2 && queue().length === 0);
  assert.equal(sent[1], `${KEY} Second`);
});

test('a prepared message waits while the agent asks something, errs, or is busy after all', async () => {
  waits?.add(KEY, 'Go on');
  for (const state of [{ status: 'attention' }, { ask: 'Which colour?' }, { status: 'error' }] as const) {
    see(KEY, state);
    await calm();
  }
  free = false;
  see(KEY);
  await calm();
  assert.deepEqual([sent, texts()], [[], ['Go on']]);
  free = true;
  await until(() => sent.length === 1);
});

test('a message that did not leave stays, says why, and is not sent again by itself', async () => {
  failure = new Error('Claude is closed');
  waits?.add(KEY, 'Go on');
  see(KEY);
  await until(() => queue()[0]?.refused !== undefined);
  assert.equal(queue()[0]?.refused, 'Claude is closed');
  assert.deepEqual(told, ['Claude is closed']);
  failure = undefined;
  await calm();
  assert.deepEqual(sent, []);
  await waits?.sendNow(KEY, queue()[0]?.id ?? '');
  await until(() => queue().length === 0);
  assert.equal(sent.length, 1);
});

test('a message that was leaving when the cockpit stopped is never sent twice', async () => {
  hub.setQueue(KEY, [{ id: 'a', text: 'Pay the invoice', left: true }]);
  waits?.stop();
  waits = start();
  see(KEY);
  await until(() => queue()[0]?.refused !== undefined);
  await calm();
  assert.deepEqual([sent, texts()], [[], ['Pay the invoice']]);
  waits.drop(KEY, 'a');
  await until(() => queue().length === 0);
});

test('a message to several leaves at once where the agent rests, and is kept if it cannot', async () => {
  see(KEY);
  waits?.add(KEY, 'Same for all', true);
  await until(() => sent.length === 1 && queue().length === 0);
  failure = new Error('Closed');
  waits?.add(KEY, 'Again', true);
  await until(() => queue()[0]?.refused === 'Closed');
});

test('a session put off awaits nobody, and comes back at its hour', async () => {
  hub.mark(KEY, { later: { until: Date.now() + 1200 } });
  see(KEY, { status: 'attention' });
  await until(() => hub.session(KEY)?.status === 'attention');
  assert.deepEqual(told, []);
  await until(() => hub.session(KEY)?.later === undefined);
  assert.ok(hub.session(KEY)?.back);
  assert.equal(told.length, 1);
});

test('a session put off until another stops comes back then, not before', async () => {
  see(KEY);
  hub.mark(KEY, { later: { after: OTHER } });
  await calm();
  assert.deepEqual(hub.session(KEY)?.later, { after: OTHER });
  see(OTHER);
  await until(() => hub.session(KEY)?.later === undefined);
  // Finished for good, it no longer has to come back.
  hub.mark(KEY, { later: { after: OTHER } });
  hub.mark(KEY, { settled: true });
  await until(() => hub.session(KEY)?.settled === true);
  assert.equal(hub.session(KEY)?.later, undefined);
});
