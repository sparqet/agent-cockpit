import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardRequest, isCardRequest } from '../src/shared/requests.ts';
import type { ChatItem } from '../src/shared/types.ts';
import { observeCodex, reduceCodex, toCodexChat } from '../src/server/sources/codex/source.ts';
import { parseMessages, parseProjects, parseThreads } from '../src/server/sources/capy/parse.ts';
import { observeCapy } from '../src/server/sources/capy/source.ts';
import { emptyHistory } from '../src/server/sources/history.ts';
import { fakeCapy } from './helpers/capy.ts';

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
  assert.equal(history.said, 'Added.');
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
  assert.equal(observed.ask, 'Merge now?');
  assert.equal(observeCapy(second).status, 'working');
  assert.equal(second.model, undefined);
});

test('capy: reads projects and messages', () => {
  assert.deepEqual(parseProjects('project_1  App  team/app@main, team/api@dev\nproject_2  Docs  '), [
    { id: 'project_1', name: 'App', repo: 'team/app' },
    { id: 'project_2', name: 'Docs', repo: undefined },
  ]);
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

const CARD = [
  '- 📍 In the shop, let customers pay in three times.',
  '- ✅ It works on the test site, not online yet.',
  '- ⏳ Paul reviews the wording.',
  '- 👉 Tell me if I can put it online.',
].join('\n');

test('capy: shows its summary, its own agents, and asks for the summary in words it understands', async () => {
  const request = cardRequest('capy');
  assert.ok(
    isCardRequest(request) && isCardRequest(cardRequest('claude')) && !isCardRequest('Fais le point'),
  );
  const answers = {
    capy_projects: 'project_1  Shop  team/shop@main',
    capy_threads: [
      'jam_01  [idle]  Pay in three times',
      '    last activity 2026-01-02T10:00:00Z  model m-1  project project_1',
      'jam_02  [working]  Refactor',
      '    last activity 2026-01-02T11:00:00Z  model m-1  project project_1',
      'jam_03  [idle]  Old one',
      '    last activity 2026-01-01T11:00:00Z  model m-1  project project_1',
    ].join('\n'),
    'capy_read jam_01': [
      '--- user · Sam · 2026-01-02T09:00:00Z · m1',
      request,
      '--- assistant · assistant · 2026-01-02T10:00:00Z · m2',
      `${CARD}\n\nThe payment page is ready.`,
    ].join('\n'),
    'capy_read jam_01 tools': [
      '--- user · Sam · 2026-01-02T09:00:00Z · m1',
      request,
      '--- tool · execute · 2026-01-02T09:30:00Z · t1',
      'npm test',
      '--- assistant · assistant · 2026-01-02T10:00:00Z · m2',
      `${CARD}\n\nThe payment page is ready.`,
    ].join('\n'),
    'capy_read jam_02': [
      '--- assistant · assistant · 2026-01-02T10:00:00Z · m3',
      `${CARD}\n\nDone.`,
      '--- user · Sam · 2026-01-02T10:30:00Z · m4',
      request,
    ].join('\n'),
    'capy_read jam_03': '--- assistant · assistant · 2026-01-01T11:00:00Z · m5\nAll merged.',
    'capy_status jam_02': [
      'jam_02  [working]  Refactor',
      '    subagent jam_10 [done] Read the code',
      '    subagent jam_11 [working] Write the tests',
      '    subagent jam_12 [failed] Try the old way',
    ].join('\n'),
    capy_new:
      'request id 1 (reuse it)\njam_09  [working]  New one\n    last activity 2026-01-03T10:00:00Z  model m-1  project project_1',
  };
  const { source, sink, seen, calls, remembered } = fakeCapy(answers);
  await source.start(sink);
  const [carded, working, plain] = ['jam_01', 'jam_02', 'jam_03'].map((id) => seen.get(id));
  assert.deepEqual(
    [carded?.status, carded?.topic, carded?.headline, carded?.waiting, carded?.ask, carded?.carded],
    [
      'attention',
      'In the shop, let customers pay in three times.',
      'It works on the test site, not online yet.',
      'Paul reviews the wording.',
      'Tell me if I can put it online.',
      true,
    ],
  );
  assert.equal(carded?.repo, 'team/shop');
  // A new request makes the last summary an earlier state; its subject stays.
  assert.deepEqual(
    [working?.status, working?.topic, working?.carded, working?.briefing, working?.headline],
    ['working', 'In the shop, let customers pay in three times.', undefined, true, 'Done.'],
  );
  assert.deepEqual(
    working?.subAgents?.map(({ title, status }) => [title, status]),
    [
      ['Read the code', 'done'],
      ['Write the tests', 'running'],
      ['Try the old way', 'error'],
    ],
  );
  assert.deepEqual([plain?.status, plain?.headline, plain?.topic], ['done', 'All merged.', undefined]);
  // Only a thread at work is asked for its agents.
  assert.deepEqual(
    calls().flatMap(([name, args]) => (name === 'capy_status' ? [args.thread] : [])),
    ['jam_02'],
  );

  const said = (items: ChatItem[]) => items.map((item) => [item.role, item.text ?? item.tool?.summary]);
  const latest = await source.messages('jam_01');
  assert.deepEqual(said(latest.items), [
    ['notice', 'Summary asked for from the cockpit'],
    ['tool', 'npm test'],
    ['agent', 'The payment page is ready.'],
  ]);
  // Everything fitted in one page, so nothing older is offered.
  assert.equal(latest.before, undefined);
  const older = await source.messages('jam_01', Date.parse('2026-01-02T09:15:00Z'));
  assert.deepEqual(said(older.items), [['notice', 'Summary asked for from the cockpit']]);

  assert.deepEqual((await source.describe()).places, [{ id: 'project_1', name: 'Shop' }]);
  assert.equal(await source.open('project_1', 'Add a page'), 'jam_09');
  assert.deepEqual(calls().at(-1), ['capy_new', { project: 'project_1', text: 'Add a page' }]);
  assert.equal(seen.get('jam_09')?.status, 'working');
  source.stop();

  // A new run shows at once what the last one read, and reads only the threads that changed since.
  const kept = remembered();
  assert.ok(kept?.includes('jam_01'));
  const again = fakeCapy(answers, kept);
  await again.source.start(again.sink);
  assert.equal(again.seen.get('jam_01')?.topic, 'In the shop, let customers pay in three times.');
  assert.deepEqual(
    again.calls().map(([name]) => name),
    ['capy_projects', 'capy_threads'],
  );
  again.source.stop();
});

test('capy: tells when its service stops answering, then when it answers again', async () => {
  const answers = {
    capy_projects: 'project_1  Shop  team/shop@main',
    capy_threads:
      'jam_01  [idle]  Pay in three times\n    last activity 2026-01-02T10:00:00Z  model m-1  project project_1',
    'capy_read jam_01': '--- assistant · assistant · 2026-01-02T10:00:00Z · m1\nDone.',
  };
  const { source, sink, reached, answer } = fakeCapy(answers);
  await source.start(sink);
  assert.deepEqual(reached, []);
  answer('not answers');
  await source.refresh();
  // One failure alone is a passing cut.
  assert.deepEqual(reached, []);
  await source.refresh();
  assert.deepEqual(reached, [false]);
  answer(answers);
  await source.refresh();
  assert.deepEqual(reached, [false, true]);
  source.stop();
});
