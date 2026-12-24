import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  cloudIdIn,
  CloudSource,
  parseCloudList,
  projectsOf,
  sendToCloud,
} from '../src/server/sources/claude/cloud.ts';
import type { Observed } from '../src/server/sources/source.ts';
import type { Session } from '../src/shared/types.ts';
import { fakeWorld, until, type World } from './helpers/world.ts';

const LIST = `────────────────
  Teleport
  shop/web-app
       Updated  Origin          Session title
  ❯ 1. 11m ago                  Audit 1: cart and checkout
    2. 2h ago   Remote Control  Already on this Mac
    3. 4d ago                   Translate the e-mails
  ↑/↓ to navigate · enter to resume · esc to cancel`;

let world: World;
before(() => {
  world = fakeWorld();
});
after(() => world.cleanUp());

const checkout = (name: string, origin: string) => {
  const cwd = world.folder(`work/${name}`);
  mkdirSync(join(cwd, '.git'), { recursive: true });
  writeFileSync(join(cwd, '.git/config'), `[remote "origin"]\n\turl = ${origin}\n`);
  return cwd;
};

test('reads the cloud sessions of the list, without those of this computer', () => {
  assert.deepEqual(parseCloudList(LIST), [
    { title: 'Audit 1: cart and checkout', age: 11 * 60_000, unit: 60_000 },
    { title: 'Translate the e-mails', age: 4 * 86_400_000, unit: 86_400_000 },
  ]);
  assert.equal(parseCloudList('Working directory has changes\n ❯ 1. Stash changes and continue'), undefined);
  assert.equal(parseCloudList('Trust this folder?'), undefined);
});

test('knows a cloud session from its id or its address', () => {
  assert.equal(cloudIdIn('session_01AbCdEfGh'), 'session_01AbCdEfGh');
  assert.equal(cloudIdIn('https://claude.ai/code/session_01AbCdEfGh?from=cli'), 'session_01AbCdEfGh');
  assert.equal(cloudIdIn(' cse_01AbCdEfGh '), 'cse_01AbCdEfGh');
  assert.equal(cloudIdIn('https://claude.ai/code'), undefined);
});

test('lists the projects in use once each, without the password an address may hold', () => {
  const now = Date.now();
  const main = checkout('shop', 'https://user:secret@example.com/shop/web-app.git');
  const copy = checkout('shop-copy', 'https://example.com/shop/web-app.git');
  const old = checkout('old', 'https://example.com/shop/old.git');
  const sessions = [
    { cwd: main, lastAt: now - 5000 },
    { cwd: copy, lastAt: now },
    { cwd: main, lastAt: now - 9000 },
    { cwd: old, lastAt: now - 40 * 86_400_000 },
    { cwd: world.folder('work/no-git'), lastAt: now },
  ];
  assert.deepEqual(projectsOf(sessions, now), [
    { origin: 'https://example.com/shop/web-app.git', folders: [copy, main] },
  ]);
});

test('shows the cloud sessions of a project, pressing nothing but Escape', async () => {
  const cwd = checkout('app', 'https://example.com/shop/web-app.git');
  world.inCloud(LIST);
  const shown = new Map<string, Observed>();
  const hidden: string[] = [];
  const source = new CloudSource({
    folder: world.folder('data/cloud'),
    sessions: () => [{ cwd, lastAt: Date.now() }] as Session[],
    isWatched: () => true,
    onSession: (id) => hidden.push(id),
    look: 100,
    every: 0,
  });
  await source.start({
    upsert: (session) => void shown.set(session.id, session),
    remove: (key) => void shown.delete(key.replace('claude:', '')),
    messages: () => undefined,
  });
  await until(() => shown.size === 2);
  const [first] = shown.values();
  assert.ok(first);
  assert.equal(first.title, 'Audit 1: cart and checkout');
  assert.deepEqual([first.repo, first.reach, first.status], ['shop/web-app', 'cloud', 'unknown']);

  // One session gone, the other a minute older: it did not move.
  world.inCloud(LIST.replace('11m ago', '12m ago').replace(/^ {4}3\..*\n/m, ''));
  await until(() => shown.size === 1);
  assert.equal(shown.get(first.id)?.lastAt, first.lastAt);
  // A list that does not come takes nothing away.
  world.inCloud('Could not load cloud sessions');
  const asked = world.cloud('lists.jsonl').length;
  await until(() => world.cloud('lists.jsonl').length > asked + 1, 25_000);
  assert.equal(shown.size, 1);
  source.stop();

  assert.deepEqual(JSON.parse(world.cloud('lists.jsonl')[0] ?? ''), {
    cwd,
    origin: 'https://example.com/shop/web-app.git',
  });
  assert.deepEqual(world.cloud('keys.txt'), []);
  assert.ok(hidden.length > 0);
});

test('leaves a message to a cloud session, or says why it was refused', async () => {
  assert.deepEqual(await sendToCloud('session_01AbCdEfGh', '-- go on'), {});
  assert.deepEqual(JSON.parse(world.cloud('sent.jsonl')[0] ?? ''), {
    id: 'session_01AbCdEfGh',
    message: '-- go on',
  });
  assert.deepEqual(await sendToCloud('session_01gone', 'Hello'), { error: 'Session not found' });
});
