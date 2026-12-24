import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Suggestions, type Suggestion } from '../src/server/sources/claude/suggestions.ts';
import { standingHook } from '../src/server/sources/claude/standing.ts';
import { readStanding } from '../src/server/sources/standing.ts';
import { fakeWorld, until, type World } from './helpers/world.ts';

const OWN = {
  language: 'fr',
  hooks: { SubagentStop: [{ hooks: [{ type: 'command', command: 'true' }] }], Stop: [] },
};
let world: World;
let suggestions: Suggestions;
let settings: string;
const received: Suggestion[] = [];

before(async () => {
  world = fakeWorld();
  settings = join(world.paths.claude, 'settings.json');
  suggestions = new Suggestions(world.paths, (suggestion) => received.push(suggestion));
  await suggestions.start();
});

after(() => {
  suggestions.stop();
  world.cleanUp();
});

test('the hook hands over what Claude suggests', async () => {
  const input = { session_id: 's', prompt_id: 'p', agent_type: '', last_assistant_message: 'go on' };
  execFileSync('/bin/sh', ['-c', suggestions.hook.entry.hooks[0].command], { input: JSON.stringify(input) });
  await until(() => received.length === 1);
  assert.deepEqual(received[0], { sessionId: 's', promptId: 'p', text: 'go on' });
});

test('turning it on and off leaves the rest of the settings as it was', async () => {
  writeFileSync(settings, JSON.stringify(OWN));
  await suggestions.hook.turn(true);
  await suggestions.hook.turn(true);
  const current = JSON.parse(readFileSync(settings, 'utf8')) as typeof OWN;
  assert.equal(current.hooks.SubagentStop.length, 2);
  assert.equal(await suggestions.hook.isOn(), true);
  await suggestions.hook.turn(false);
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), OWN);
});

test('a settings file it cannot read is left alone', async () => {
  writeFileSync(settings, '{ broken');
  await assert.rejects(suggestions.hook.turn(true), /cannot be read/);
  assert.equal(readFileSync(settings, 'utf8'), '{ broken');
});

test('people are told where the work stands, scripts are not disturbed', () => {
  const { command } = standingHook(world.paths).entry.hooks[0];
  const run = (entrypoint: string) =>
    execFileSync('/bin/sh', ['-c', command], { env: { PATH: '/bin', CLAUDE_CODE_ENTRYPOINT: entrypoint } });
  assert.match(run('claude-desktop').toString(), /📍/);
  assert.equal(run('sdk-cli').toString(), '');
});

test('reads the card Claude writes, and leaves the rest of the message', () => {
  const card = '- 📍 Refund **part** of an order.\n- ✅ it works.\n- ⏳ Paul checks the text.\n- 👉 Say yes.';
  const { standing, rest } = readStanding(`${card}\n\nDetails:\n- ✅ one test`);
  assert.deepEqual(standing, {
    topic: 'Refund part of an order.',
    state: 'It works.',
    waiting: 'Paul checks the text.',
    todo: 'Say yes.',
  });
  assert.equal(rest.trim(), 'Details:\n- ✅ one test');
  assert.deepEqual(readStanding('📍 Shop.\n✅ Online.\n\n⏳ Nothing.\n👉 Rien à faire.').standing, {
    topic: 'Shop.',
    state: 'Online.',
  });
  assert.deepEqual(readStanding('📍 Ready. → your OK').standing, { state: 'Ready.', waiting: 'Your OK' });
  const twice = readStanding('📍 Shop.\n⏳ Paul reads.\n⏳ Capy tests.').standing;
  assert.equal(twice?.waiting, 'Paul reads. Capy tests.');
  assert.equal(readStanding('The 📍 mark\n✅ done').standing, undefined);
});
