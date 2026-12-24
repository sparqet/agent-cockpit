/**
 * Runs the cockpit on an invented workspace, to try the interface or take screenshots.
 * Nothing real is read: the home folder is temporary and `claude` is the stand-in of the tests.
 */
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../src/server/store.ts';
import { answered, fakeWorld, said, text, tool } from '../tests/helpers/world.ts';

const world = fakeWorld();
process.env.HOME = world.folder('home');
process.env.AGENT_COCKPIT_HOME = world.paths.data;
process.env.CLAUDE_CONFIG_DIR = world.paths.claude;
process.env.CODEX_HOME = world.paths.codex;
symlinkSync(world.paths.claudeDesktop, join(world.folder('home/Library/Application Support'), 'Claude'));
writeFileSync(
  join(world.paths.data, 'config.json'),
  JSON.stringify({
    port: 4402,
    capy: null,
    token: 'demo'.repeat(8),
    features: [
      { name: 'Checkout', color: 0 },
      { name: 'New look', color: 1 },
    ],
  }),
);

interface Demo {
  title: string;
  project: string;
  feature?: string;
  status?: 'busy' | 'waiting' | 'idle';
  steps?: [done: number, names: string[]];
  helper?: string;
  request: string;
  feed: (string | { does: string })[];
  /** How the turn ends: a summary, and maybe a question with its prepared answers. */
  end?: { recap: string; ask?: string; answers?: string[] };
}

const DEMOS: Demo[] = [
  {
    title: 'Refund flow for partial orders',
    feature: 'Checkout',
    project: 'shop-api',
    status: 'waiting',
    steps: [
      3,
      ['Read the order model', 'Add partial refunds', 'Cover edge cases', 'Run the migration', 'Open the PR'],
    ],
    request: 'Customers should be able to get part of an order refunded.',
    feed: [
      { does: 'Run the payment tests' },
      '📍 In the online shop, let customers be refunded for part of an order instead of all of it.\n✅ Partial refunds work and are tested, but customers do not have them yet: the database is not updated.',
    ],
  },
  {
    title: 'Faster product search',
    feature: 'Checkout',
    project: 'shop-api',
    status: 'busy',
    steps: [
      2,
      ['Profile the slow query', 'Add the index', 'Rewrite the ranking', 'Compare before and after'],
    ],
    helper: 'Benchmark the new ranking',
    request: 'Search takes two seconds on large catalogues. Bring it under 200 ms.',
    feed: [
      '📍 Make the product search of the shop fast, even with a million products.\n✅ A search takes 0.6 s instead of 2.1 s. The goal is 0.2 s.\n⏳ I am rewriting how results are ranked, then I measure again.',
      { does: 'Rewrite the ranking query' },
      { does: 'Run the benchmark on 1M products' },
    ],
  },
  {
    title: 'Dark mode for the dashboard',
    feature: 'New look',
    project: 'web-app',
    status: 'busy',
    steps: [
      4,
      [
        'List hard-coded colours',
        'Define the tokens',
        'Migrate components',
        'Check contrast',
        'Take screenshots',
        'Open the PR',
      ],
    ],
    request: 'Add a dark theme that follows the system.',
    feed: [
      '📍 Give the dashboard a dark theme that follows the setting of the computer.\n✅ Every page has it. Nothing is online yet.\n⏳ I am checking that all texts stay readable.',
      { does: 'src/theme/tokens.css' },
      { does: 'Check the contrast of every token pair' },
    ],
  },
  {
    title: 'Upgrade to Node 24',
    project: 'infra',
    status: 'idle',
    steps: [4, ['Update images', 'Update CI', 'Fix deprecations', 'Deploy to staging']],
    request: 'Move every service to Node 24.',
    feed: [
      { does: 'Watch the staging deployment' },
      '📍 Move every service of the shop to Node 24, the new version of the engine they run on.\n✅ Everything runs on Node 24 on the test servers, without errors. The real servers still run the old one.\n👉 Tell me if I can put it on the real servers: nothing stops meanwhile.\n\nStaging runs on Node 24, all health checks are green.',
    ],
    end: {
      recap: 'Everything runs on Node 24 on the test servers, without errors.',
      ask: 'Staging runs on Node 24. Merge the PR?',
      answers: ['Yes, merge it', 'Wait until Monday'],
    },
  },
  {
    title: 'Release notes 4.2',
    project: 'docs',
    request: 'Write the release notes from the merged pull requests.',
    feed: ['Release notes written from 31 pull requests, grouped by feature.'],
    end: { recap: 'Release notes written from 31 pull requests.' },
  },
];

const wrapUp = ({ recap, ask, answers = [] }: NonNullable<Demo['end']>) => ({
  recap,
  ask,
  actions: answers.map((label) => ({ label })),
});

const store = new Store(world.paths.data);
const running: object[] = [];
DEMOS.forEach((demo, index) => {
  const id = `${index}`.padStart(8, '0') + '-0000-4000-8000-000000000000';
  const cwd = world.folder(`home/${demo.project}`);
  if (demo.feature) store.saveMarks(`claude:${id}`, { pinned: false, feature: demo.feature });
  mkdirSync(join(cwd, '.git'), { recursive: true });
  const [done, names] = demo.steps ?? [0, []];
  const items = names.map((content, step) => ({
    content,
    status: step < done ? 'completed' : step === done ? 'in_progress' : 'pending',
  }));
  world.inDesktop(id, `local_${id}`, demo.title);
  let minute = 40 + index;
  world.transcript(demo.project, id, [
    { type: 'custom-title', customTitle: demo.title, sessionId: id },
    said(minute++, demo.request, { cwd, gitBranch: 'main' }),
    answered(minute++, [tool(`p${index}`, 'TodoWrite', { todos: items })], null),
    ...(demo.helper
      ? [answered(minute++, [tool(`h${index}`, 'Agent', { description: demo.helper })], null)]
      : []),
    ...demo.feed.map((item) =>
      answered(
        minute++,
        [typeof item === 'string' ? text(item) : tool(`t${minute}`, 'Bash', { description: item.does })],
        null,
      ),
    ),
    ...(demo.end ? [answered(minute++, [tool('end', 'mcp__ccd_turn__wrap_up', wrapUp(demo.end))])] : []),
  ]);
  running.push({ sessionId: id, status: demo.status ?? 'idle', cwd, waitingFor: 'permission prompt' });
});
const codexLine = (type: string, payload: object) =>
  `${JSON.stringify({ type, timestamp: new Date().toISOString(), payload })}\n`;
const codexMessage = (role: string, value: string) =>
  codexLine('response_item', { type: 'message', role, content: [{ type: 'input_text', text: value }] });
writeFileSync(
  join(
    world.folder('codex/sessions/2026/01/02'),
    'rollout-2026-01-02T10-00-00-00000009-0000-4000-8000-000000000000.jsonl',
  ),
  codexLine('session_meta', { cwd: world.folder('home/web-app') }) +
    codexMessage('user', 'Find the flaky checkout test') +
    codexLine('event_msg', { type: 'task_started' }) +
    codexMessage('assistant', 'It fails when the clock passes midnight UTC during the run.'),
);

running.forEach((session, index) =>
  writeFileSync(join(world.folder('fake/running'), `demo-${index}.json`), JSON.stringify(session)),
);

store.close();
const { startCockpit } = await import('../src/server/main.ts');
const { url } = await startCockpit();
console.log(`Demo: ${url}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    world.cleanUp();
    process.exit(0);
  });
}
