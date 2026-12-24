import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeCodex, reduceCodex, toCodexChat } from '../src/server/sources/codex/source.ts';
import { parseMessages, parseProjects, parseThreads } from '../src/server/sources/capy/parse.ts';
import { observeCapy } from '../src/server/sources/capy/source.ts';
import { emptyHistory } from '../src/server/sources/history.ts';

const line = (type: string, payload: object) => ({ type, timestamp: '2026-01-02T10:00:00Z', payload });
const message = (role: string, value: string) =>
  line('response_item', { type: 'message', role, content: [{ type: 'input_text', text: value }] });
const ROLLOUT = [
  line('session_meta', { cwd: '/work/app' }),
  message('user', '<environment_context>…</environment_context>'),
  message('user', 'Add a test'),
  line('event_msg', { type: 'task_started' }),
  line('response_item', {
    type: 'function_call',
    call_id: 'c1',
    name: 'shell',
    arguments: '{"cmd":"npm test"}',
  }),
  line('response_item', { type: 'function_call_output', call_id: 'c1', output: 'ok' }),
  message('assistant', 'Added.'),
];

test('codex: reads the request, the actions and the state of the turn', () => {
  const history = emptyHistory('c');
  for (const entry of ROLLOUT) reduceCodex(history, entry);
  const now = Date.parse('2026-01-02T10:01:00Z');
  assert.equal(history.mission, 'Add a test');
  assert.deepEqual(
    history.feed.map((item) => item.text),
    ['Add a test', 'npm test', 'Added.'],
  );
  assert.equal(observeCodex(history, now)?.status, 'working');
  assert.equal(observeCodex(history, now + 3_600_000)?.status, 'idle');
  reduceCodex(history, line('event_msg', { type: 'task_complete' }));
  assert.equal(observeCodex(history, now)?.status, 'done');
});

test('codex: shows the conversation without the injected context', () => {
  const items = toCodexChat(ROLLOUT);
  assert.deepEqual(
    items.map((item) => item.text ?? item.tool?.output),
    ['Add a test', 'ok', 'Added.'],
  );
});

test('capy: reads threads and what they ask', () => {
  const [first, second] = parseThreads(
    [
      'jam_01  [idle]  Fix the import',
      '    last activity 2026-01-02T10:00:00Z  model m-1  project project_1  NEEDS YOU, unread',
      '    asks (question): Merge now?',
      'jam_02  [working]  Refactor',
      '    last activity 2026-01-02T11:00:00Z  model None  project project_1',
    ].join('\n'),
  );
  assert.ok(first && second);
  const observed = observeCapy(first, 'team/app');
  assert.equal(observed.status, 'attention');
  assert.equal(observed.reason, 'Merge now?');
  assert.equal(observeCapy(second).status, 'working');
  assert.equal(second.model, undefined);
});

test('capy: reads projects and messages', () => {
  assert.equal(parseProjects('project_1  App  team/app@main, team/api@dev').get('project_1'), 'team/app');
  const items = parseMessages(
    [
      '--- user · Sam · 2026-01-02T10:00:00Z · m1',
      'Go',
      '',
      '--- tool · execute · 2026-01-02T10:01:00Z · m2',
      'npm test',
      '--- assistant · assistant · 2026-01-02T10:02:00Z · m3',
      'Two',
      'lines',
    ].join('\n'),
  );
  assert.deepEqual(
    items.map((item) => [item.role, item.text ?? item.tool?.summary]),
    [
      ['user', 'Go'],
      ['tool', 'npm test'],
      ['agent', 'Two\nlines'],
    ],
  );
});
