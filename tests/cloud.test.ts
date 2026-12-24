import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { cloudIdIn, parseCloudList, sendToCloud } from '../src/server/sources/claude/cloud-command.ts';
import { CloudSource, projectsOf } from '../src/server/sources/claude/cloud.ts';
import type { Observed } from '../src/server/sources/source.ts';
import type { Session } from '../src/shared/types.ts';
import { answered, fakeWorld, said, text, tool, until, type World } from './helpers/world.ts';

const LIST = `────────────────
  Teleport
  shop/web-app
       Updated  Origin          Session title
  ❯ 1. 11m ago                  Audit 1: cart and checkout
    2. 2h ago   Remote Control  Already on this Mac
    3. 4d ago                   Translate the e-mails
  ↑/↓ to navigate · enter to resume · esc to cancel`;

/** How Claude ends a turn in the cloud. */
const WRAP_UP = {
  recap: 'The cart has two problems.',
  ask: 'Shall I fix them?',
  actions: [{ label: 'Fix them' }],
};

let world: World;
before(() => {
  world = fakeWorld();
});
after(() => world.cleanUp());

const checkout = (name: string, origin: string) => world.checkout(`work/${name}`, origin);

test('reads the cloud sessions of the list, without those of this computer', () => {
  assert.deepEqual(parseCloudList(LIST), [
    { title: 'Audit 1: cart and checkout', age: 11 * 60_000, unit: 60_000 },
    { title: 'Translate the e-mails', age: 4 * 86_400_000, unit: 86_400_000 },
  ]);
  assert.equal(parseCloudList('Working directory has changes\n ❯ 1. Stash changes and continue'), undefined);
  assert.equal(parseCloudList('Trust this folder?'), undefined);
});

test('knows a cloud session from its address', () => {
  assert.equal(cloudIdIn('https://claude.ai/code/session_01AbCdEfGh?from=cli'), 'session_01AbCdEfGh');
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

/** Reads the cloud for one project, and keeps what the wall would show. */
function watchCloud(cwd: string, folder: string, every: number) {
  const shown = new Map<string, Observed>();
  const hidden: string[] = [];
  const source = new CloudSource({
    folder: world.folder(folder),
    claude: world.paths.claude,
    sessions: () => [{ cwd, lastAt: Date.now() }] as Session[],
    isWatched: () => true,
    onSession: (id) => hidden.push(id),
    look: 100,
    every,
  });
  void source.start({
    upsert: (session) => void shown.set(session.id, session),
    remove: (key) => void shown.delete(key.replace('claude:', '')),
    messages: () => undefined,
  });
  const titled = (title: string) => [...shown.values()].find((session) => session.title?.startsWith(title));
  return { shown, hidden, source, titled };
}

test('lists the cloud sessions of a project, and keeps them when the list does not come', async () => {
  const cwd = checkout('app', 'https://example.com/shop/web-app.git');
  world.inCloud(LIST);
  const { shown, source, titled } = watchCloud(cwd, 'data/listed', 300);
  await until(() => shown.size === 2);
  const first = titled('Audit 1');
  assert.ok(first);
  assert.deepEqual([first.repo, first.reach, first.status], ['shop/web-app', 'cloud', 'unknown']);
  // Its conversation does not load: whoever asks for it is told.
  await assert.rejects(source.messages(first.id));

  // One session gone, the other a minute older: it did not move.
  world.inCloud(LIST.replace('11m ago', '12m ago').replace(/^ {4}3\..*\n/m, ''));
  await until(() => shown.size === 1, 20_000);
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
});

test('reads the conversation of a cloud session from a copy, and changes nothing in the project', async () => {
  const cwd = checkout('copied', 'https://example.com/shop/copied.git');
  world.inCloud(LIST);
  world.cloudTalks([
    {
      title: 'Audit 1: cart and checkout',
      id: 'session_01AuditCart',
      entries: [
        said(1, 'Audit the cart'),
        answered(2, [tool('w1', 'WrapUp', WRAP_UP)], 'tool_use'),
        answered(3, [text('Two problems.')]),
      ],
    },
    {
      title: 'Translate the e-mails',
      id: 'session_01Emails',
      entries: [
        said(56, 'Translate them'),
        answered(57, [tool('t1', 'Bash', { command: 'ls' })], 'tool_use'),
      ],
    },
  ]);
  const { hidden, source, titled } = watchCloud(cwd, 'data/copied', 60_000);
  await until(
    () => titled('Audit 1')?.cloudId !== undefined && titled('Translate')?.cloudId !== undefined,
    25_000,
  );
  const [audit, emails] = [titled('Audit 1'), titled('Translate')];
  assert.ok(audit && emails);
  assert.deepEqual(
    [audit.cloudId, audit.status, audit.repo],
    ['session_01AuditCart', 'attention', 'shop/copied'],
  );
  assert.deepEqual([emails.cloudId, emails.status], ['session_01Emails', 'working']);
  assert.deepEqual(
    [audit.mission, audit.headline, audit.ask],
    ['Audit the cart', WRAP_UP.recap, WRAP_UP.ask],
  );
  assert.deepEqual(audit.choices, [{ label: 'Fix them', message: 'Fix them' }]);
  const page = await source.messages(audit.id);
  assert.deepEqual(
    page?.items.map((item) => item.text),
    ['Audit the cart', 'Two problems.'],
  );

  // Once written to, it is copied again, by its id this time.
  world.cloudTalks([
    {
      title: 'Any',
      id: 'session_01AuditCart',
      entries: [said(1, 'Audit the cart'), answered(58, [text('Fixed.')])],
    },
  ]);
  source.written(audit.id);
  await until(() => titled('Audit 1')?.headline === 'Fixed.', 25_000);
  assert.ok(world.cloud('lists.jsonl').some((line) => line.includes('"asked":"session_01AuditCart"')));
  source.stop();

  await until(() => readdirSync(join(world.paths.claude, 'projects/copied')).length === 0);
  assert.ok(hidden.length > 0);
  // Claude Code tried to put the folder on the branch of the session: the system did not let it.
  assert.equal(readFileSync(join(cwd, '.git/HEAD'), 'utf8').trim(), 'ref: refs/heads/mine');
  assert.equal(existsSync(join(world.paths.data, 'copied', `${audit.id}.jsonl`)), true);
  // Nothing was typed but moves in the list and the export.
  const keys = new Set(world.cloud('keys.txt').map((line) => JSON.parse(line) as string));
  for (const key of keys) assert.ok(['\r', '\u001b[B'].includes(key) || key.startsWith('/export '), key);
});

test('leaves a message to a cloud session, or says why it was refused', async () => {
  assert.deepEqual(await sendToCloud('session_01AbCdEfGh', '-- go on'), {});
  assert.deepEqual(JSON.parse(world.cloud('sent.jsonl')[0] ?? ''), {
    id: 'session_01AbCdEfGh',
    message: '-- go on',
  });
  assert.deepEqual(await sendToCloud('session_01gone', 'Hello'), { error: 'Session not found' });
});
