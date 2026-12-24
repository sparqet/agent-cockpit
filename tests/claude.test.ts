import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DesktopSession } from '../src/server/sources/claude/desktop.ts';
import { parseDesktopSession, parsePlanUsage } from '../src/server/sources/claude/desktop.ts';
import { parseAgents } from '../src/server/sources/claude/live.ts';
import { toChat } from '../src/server/sources/claude/messages.ts';
import { reduceClaude } from '../src/server/sources/claude/reducer.ts';
import { judge, observeClaude, type Facts } from '../src/server/sources/claude/source.ts';
import { toolSummary } from '../src/server/sources/claude/tools.ts';
import { parseSuggestion } from '../src/server/sources/claude/suggestions.ts';
import { emptyHistory } from '../src/server/sources/history.ts';
import { ASK_CARD } from '../src/shared/requests.ts';
import { answered, said, text, tool } from './helpers/world.ts';

const PLAN = 'mcp__ccd_turn__update_plan';

function read(entries: object[]) {
  const history = emptyHistory('s1');
  for (const entry of entries) reduceClaude(history, entry as Record<string, unknown>);
  return history;
}

const desktop = (patch: Partial<DesktopSession> = {}): DesktopSession => ({
  id: 's1',
  lastActivityAt: 0,
  archived: false,
  pullRequests: [],
  ...patch,
});

test('follows the plan an agent declares, step by step', () => {
  const items = [
    { content: 'Read', status: 'in_progress' },
    { content: 'Write', status: 'pending' },
    { content: 'Check', status: 'pending' },
  ];
  const history = read([
    said(1, 'Go'),
    answered(2, [tool('t1', PLAN, { items })], null),
    answered(3, [tool('t2', PLAN, { advance: true })], null),
  ]);
  assert.deepEqual(
    history.tasks.map((task) => task.status),
    ['completed', 'in_progress', 'pending'],
  );
  assert.equal(history.turn, 'agent');
});

test('a finished plan is cleared by the next request, an open one is kept', () => {
  const finished = [tool('t1', 'TodoWrite', { todos: [{ content: 'Read', status: 'completed' }] })];
  const open = [tool('t1', 'TodoWrite', { todos: [{ content: 'Read', status: 'in_progress' }] })];
  assert.equal(read([answered(1, finished), said(2, 'Next')]).tasks.length, 0);
  assert.equal(read([answered(1, open), said(2, 'Next')]).tasks.length, 1);
});

test('only what a person typed is a request', () => {
  const history = read([
    said(1, 'Fix the bug'),
    said(2, 'injected', { isMeta: true }),
    said(3, '<system-reminder>context</system-reminder>'),
    said(3, '<side-sessions-event>None of the sessions</side-sessions-event>'),
    said(4, 'from another session', { origin: { kind: 'peer' } }),
  ]);
  assert.equal(history.mission, 'Fix the bug');
  const pasted = '\n\n<pasted_content id="b588">\nTwo\nlines\n</pasted_content id="b588">\n';
  assert.equal(read([said(1, pasted)]).mission, 'Two lines');
});

test('a question stays open until it is answered', () => {
  const ask = answered(1, [tool('q1', 'AskUserQuestion', { questions: [{ question: 'Which one?' }] })], null);
  const answer = {
    ...said(2, ''),
    toolUseResult: {},
    message: { content: [{ type: 'tool_result', tool_use_id: 'q1' }] },
  };
  assert.equal(read([ask]).prompt?.text, 'Which one?');
  assert.equal(read([ask, answer]).prompt, undefined);
});

test('a window holds a sentence or two, redacted and without marks', () => {
  const history = read([answered(1, [text('**Done**: see `sk-ant-abcdefghijklmnop` for more. Then this.')])]);
  assert.equal(history.said, 'Done: see [api key] for more. Then this.');
});

test('the summary and the answers an agent prepares win over its full answer', () => {
  const wrapUp = {
    recap: 'Fixed, not deployed.',
    ask: 'Deploy?',
    actions: [{ label: 'Yes', message: 'Yes, deploy' }, { label: 'Later' }],
  };
  const ended = [
    answered(2, [tool('t1', 'mcp__ccd_turn__wrap_up', wrapUp)], null),
    answered(3, [text('A long answer.')]),
  ];
  const history = read([said(1, 'Fix it'), ...ended]);
  const session = observeClaude('s1', { history });
  assert.equal(session?.status, 'attention');
  assert.equal(session?.ask, 'Deploy?');
  const choices = [
    { label: 'Yes', message: 'Yes, deploy' },
    { label: 'Later', message: 'Later' },
  ];
  assert.deepEqual(session?.choices, choices);
  assert.equal(observeClaude('s1', { history, live: { id: 's1', status: 'busy' } })?.choices, undefined);
  assert.equal(read([said(1, 'Fix it'), ...ended, said(4, 'Later')]).proposed, undefined);
});

test('the message Claude suggests comes first, and only for the request it follows', () => {
  const request = { ...said(1, 'Fix it'), promptId: 'p1' };
  const history = read([request, answered(2, [text('Fixed. Deploy?')])]);
  const hook = { session_id: 's1', prompt_id: 'p1', agent_type: '', last_assistant_message: 'yes, deploy' };
  const suggestion = parseSuggestion(hook);
  assert.deepEqual(observeClaude('s1', { history, suggestion })?.replies, ['yes, deploy']);
  assert.deepEqual(observeClaude('s1', { history })?.replies, []);
  reduceClaude(history, { ...said(3, 'No'), promptId: 'p2' });
  assert.deepEqual(observeClaude('s1', { history, suggestion })?.replies, []);
  assert.equal(parseSuggestion({ ...hook, agent_type: 'Explore' }), undefined);
  for (const data of ['{"ask": "Send?"}', '<summary>\nAll of it', 'word '.repeat(100)]) {
    assert.equal(parseSuggestion({ ...hook, last_assistant_message: data }), undefined);
  }
});

test('the buttons of Claude Desktop show until someone writes after them', () => {
  const history = read([said(1, 'Fix it'), answered(2, [text('Fixed. Deploy?')])]);
  const box = { recap: 'Ready.', ask: 'Send it?', actions: [{ label: 'Send' }, { label: 'Not yet' }] };
  const desktop = parseDesktopSession({ cliSessionId: 's1', answerBox: { ...box, afterUuid: 'a2' } });
  const session = observeClaude('s1', { history, desktop });
  assert.deepEqual(
    [session?.status, session?.headline, session?.ask, session?.choices?.map(({ message }) => message)],
    ['attention', 'Ready.', 'Send it?', ['Send', 'Not yet']],
  );
  reduceClaude(history, answered(3, [text('One more thing.')]));
  assert.deepEqual(observeClaude('s1', { history, desktop })?.choices, undefined);
});

test('a running process has the last word on the status', () => {
  const history = read([said(1, 'Go'), answered(2, [text('ok')])]);
  const summary = { id: 'x', category: 'blocked', detail: 'd', action: 'Choose' };
  const live = { id: 's1', status: 'busy' as const };
  assert.equal(judge({ history, desktop: desktop({ summary }), live }).status, 'working');
  const { status, headline, ask } = judge({ history, desktop: desktop({ summary }) });
  assert.deepEqual([status, headline, ask], ['attention', 'ok', 'Choose']);
  const told = read([said(1, 'Go'), answered(2, [text('📍 Shop.\n✅ It is ready.\n👉 your OK, please.')])]);
  assert.equal(judge({ history: told, desktop: desktop({ summary }) }).ask, 'Your OK, please.');
  assert.equal(judge({ history, live: { ...live, status: 'waiting' } }).status, 'attention');
  assert.equal(judge({ history }).status, 'done');
  assert.equal(judge({ history: read([said(1, 'Go')]) }).status, 'idle');
});

test('knows which Capy threads a session gives work to, not the ones it only reads', () => {
  const [one, two, three] = ['A', 'B', 'C'].map((letter) => `jam_${letter.repeat(26)}`);
  const receipt = `NOT SENT (preview). To: Some thread (${three}, waiting), delivery queue`;
  const history = read([
    answered(1, [tool('t1', 'mcp__capy__capy_send', { thread: one, text: 'Go' })], null),
    answered(2, [tool('t2', 'Bash', { command: `~/capy/capy.py read ${two} --limit 5` })], null),
    answered(3, [tool('t3', 'Bash', { command: 'T=$(cat id); capy.py send $T --file p.md' })], null),
    { ...said(4, ''), message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: receipt }] } },
    answered(5, [tool('t4', 'Bash', { command: 'cat old.log' })], null),
    {
      ...said(6, ''),
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 't4', content: receipt.replace(String(three), String(two)) },
        ],
      },
    },
  ]);
  assert.deepEqual(
    history.leads.map((lead) => lead.key),
    [`capy:${one}`, `capy:${three}`],
  );
});

test('a message goes to whoever holds the session, never to a copy', () => {
  const history = read([said(1, 'Go')]);
  const app = parseDesktopSession({ cliSessionId: 's1', sessionId: 'local_1' });
  const reach = (status?: 'idle' | 'busy' | 'waiting', desktop?: typeof app) =>
    observeClaude('s1', { history, desktop, live: status && { id: 's1', status } })?.reach;
  assert.equal(reach(), 'resume');
  assert.equal(reach('idle'), 'none');
  assert.equal(reach('busy'), 'none');
  assert.equal(reach('waiting'), 'none');
  assert.equal(reach(undefined, app), 'desktop');
  assert.equal(reach('busy', app), 'desktop');
  assert.equal(reach('waiting', app), 'none');
});

test('script runs, empty files and archived sessions get no window', () => {
  const script = read([said(1, 'Go', { entrypoint: 'sdk-cli' })]);
  const helper = read([said(1, 'Go', { cwd: '/private/tmp/claude-501/x' })]);
  assert.equal(observeClaude('s1', { history: script }), undefined);
  assert.equal(observeClaude('s1', { history: helper }), undefined);
  assert.ok(observeClaude('s1', { history: helper, live: { id: 's1', status: 'idle' } }));
  assert.equal(observeClaude('s1', { history: emptyHistory('s1') }), undefined);
  assert.equal(observeClaude('s1', { desktop: desktop({ archived: true }) }), undefined);
});

test('an unexpected file from another application is ignored, not fatal', () => {
  assert.equal(parseDesktopSession({}), undefined);
  assert.equal(parseDesktopSession({ cliSessionId: 's1', prs: 'x', postTurnSummary: 3 })?.id, 's1');
  assert.deepEqual(parseAgents('not json'), []);
  assert.deepEqual(parseAgents('[{"sessionId":"s1","status":"new-status"}]')[0]?.status, 'unknown');
  assert.equal(parsePlanUsage({ samples: [null, {}] }), undefined);
});

test('usage comes from the latest sample of the account in use', () => {
  const samples = [
    { t: 1, org: 'a', u: { fh: 10, sd: 20 } },
    { t: 3, org: 'a', u: { fh: 30, sd: 40 } },
    { t: 5, org: 'b', u: { fh: 90, sd: 90 } },
  ];
  assert.deepEqual(parsePlanUsage({ samples }, 'a'), { at: 3, fiveHour: 30, sevenDay: 40 });
});

test('shows each kind of thing a person can send', () => {
  const image = { type: 'image', source: { type: 'base64', data: '' } };
  const queued = (kind: string, prompt: unknown) => ({
    ...said(3, ''),
    type: 'attachment',
    attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind }, prompt },
  });
  const ran =
    '<bash-input>ls &amp;&amp; pwd</bash-input><bash-stdout>/tmp</bash-stdout><bash-stderr></bash-stderr>';
  const entries = [
    { ...said(1, ''), message: { content: [image, text('Look [Image: source: /tmp/3.png]')] } },
    said(2, ran),
    queued('human', 'And also this'),
    queued('peer', 'from another agent'),
  ];
  const chat = toChat(entries);
  assert.deepEqual(
    chat.map(({ role, text, images, tool }) => tool ?? [role, text, images]),
    [
      ['user', 'Look', 1],
      { name: 'Lancé par toi', summary: '$ ls && pwd', input: 'ls && pwd', output: '/tmp', done: true },
      ['user', 'And also this', undefined],
    ],
  );
  assert.equal(read(entries).mission, 'And also this');
});

test('the card and the request for it stay out of the conversation', () => {
  const entries = [
    said(1, 'Fix the total of the invoices'),
    answered(2, [text('- 📍 Invoices.\n- ✅ The total is right.\n\nLong answer.')]),
    said(3, ASK_CARD),
    answered(4, [text('📍 Invoices.\n✅ Nothing new.')]),
  ];
  assert.deepEqual(
    toChat(entries).map(({ role, text: said }) => [role, said]),
    [
      ['user', 'Fix the total of the invoices'],
      ['agent', 'Long answer.'],
      ['notice', 'Résumé demandé depuis le cockpit'],
    ],
  );
  // A request worded by an earlier version is still known for what it is.
  const earlier = said(3, 'Fais le point sur cette session, avec sa fiche. Ne lance rien de nouveau.');
  assert.equal(toChat([earlier])[0]?.role, 'notice');
  // What the cockpit asks for is not what the user wants from the session.
  const asking = read(entries.slice(0, 3));
  assert.deepEqual([asking.mission, asking.briefing], ['Fix the total of the invoices', true]);
  assert.equal(read([...entries, said(5, 'Thanks, now the taxes')]).briefing, false);
});

test('a question and its answer read as a conversation', () => {
  const question = { question: 'Which?', options: [{ label: 'A', description: 'first' }, { label: 'B' }] };
  const result = { type: 'tool_result', tool_use_id: 't1', content: 'The user answered' };
  const chat = toChat([
    answered(1, [tool('t1', 'AskUserQuestion', { questions: [question] })], null),
    { ...said(2, ''), message: { content: [result] }, toolUseResult: { answers: { 'Which?': 'B' } } },
  ]);
  assert.deepEqual(
    chat.map(({ role, text }) => [role, text]),
    [
      ['agent', 'Which?\n\n- **A** : first\n- **B**'],
      ['user', 'B'],
    ],
  );
});

test('a window shows the card of the agent, then its plan or its words', () => {
  const request = said(1, 'Fix the total of the invoices');
  const intro = 'I look, then fix.';
  const planned = answered(2, [tool('p', PLAN, { intro, items: [] })], null);
  const remark = answered(3, [text('Hm, odd.')], 'tool_use');
  const step = answered(4, [text('📍 Invoices.\n✅ The cause is known.\n⏳ Paul looks.')], 'tool_use');
  const end = answered(5, [
    text('- 📍 Invoices.\n- ✅ The total is right.\n- 👉 Tell Paul.\n\nLong answer.'),
  ]);
  const live = { id: 's1', status: 'busy' as const };
  const at = (entries: object[], busy = true) => {
    const facts: Facts = { history: read(entries), live: busy ? live : undefined };
    const { status, headline, waiting, ask } = judge(facts);
    return [status, headline, waiting, ask];
  };
  assert.deepEqual(at([request, planned, remark]), ['working', intro, undefined, undefined]);
  const working = at([request, planned, remark, step]);
  assert.deepEqual(working, ['working', 'The cause is known.', 'Paul looks.', undefined]);
  assert.deepEqual(at([request, step, end], false), [
    'attention',
    'The total is right.',
    undefined,
    'Tell Paul.',
  ]);
  assert.deepEqual(at([request, step, answered(5, [text('Fixed.')])], false)[1], 'Fixed.');
  // The subject and the request that explains it outlive a short answer of the user.
  const { topic, request: asked, standing } = read([request, end, said(6, 'Yes')]);
  assert.deepEqual([topic, asked, standing], ['Invoices.', 'Fix the total of the invoices', undefined]);
});

test('names actions as a person would', () => {
  assert.equal(
    toolSummary('mcp__Claude_Browser__browser_batch', { actions: [1, 2] }),
    'Navigateur : 2 actions',
  );
  assert.equal(toolSummary('mcp__ccd_pr__get_status', {}), 'Claude Desktop : get status');
  assert.equal(toolSummary('SendUserFile', { files: ['/tmp/a.png'] }), 'Envoie a.png');
  assert.equal(toolSummary('Bash', { command: 'ls' }), 'ls');
});

test('a conversation joins each tool call with its result', () => {
  const items = toChat([
    said(1, 'Run it'),
    answered(2, [text('Running'), tool('t1', 'Bash', { command: 'ls', description: 'List files' })]),
    { ...said(3, ''), message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.txt' }] } },
  ]);
  assert.deepEqual(
    items.map((item) => item.role),
    ['user', 'agent', 'tool'],
  );
  assert.equal(items[2]?.tool?.summary, 'List files');
  assert.equal(items[2]?.tool?.output, 'a.txt');
  assert.equal(items[2]?.tool?.done, true);
});

test('a sub-agent sent to the background is at work until its end is announced', () => {
  const launched = {
    ...said(3, ''),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Launched.' }] },
    toolUseResult: { status: 'async_launched' },
  };
  const ended = {
    type: 'attachment',
    timestamp: said(4, '').timestamp,
    attachment: {
      type: 'queued_command',
      prompt:
        '<task-notification>\n<tool-use-id>t1</tool-use-id>\n<status>completed</status>\n</task-notification>',
    },
  };
  const start = [said(1, 'Go'), answered(2, [tool('t1', 'Agent', { description: 'Read the docs' })], null)];
  assert.deepEqual(read([...start, launched]).subAgents, [
    { id: 't1', title: 'Read the docs', status: 'running' },
  ]);
  const after = read([...start, launched, ended]);
  assert.deepEqual(after.subAgents, [{ id: 't1', title: 'Read the docs', status: 'done' }]);
  // The announcement is not something the user asked.
  assert.equal(after.request ?? after.mission, 'Go');
});
