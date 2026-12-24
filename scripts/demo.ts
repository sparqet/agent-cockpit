/**
 * Runs the cockpit on an invented workspace, to try the interface or take screenshots.
 * Nothing real is read: the home folder is temporary and `claude` is the stand-in of the tests.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answered, fakeWorld, said, text, tool } from '../tests/helpers/world.ts';

const world = fakeWorld();
process.env.HOME = world.folder('home');
process.env.AGENT_COCKPIT_HOME = world.paths.data;
process.env.CLAUDE_CONFIG_DIR = world.paths.claude;
process.env.CODEX_HOME = world.paths.codex;
writeFileSync(
  join(world.paths.data, 'config.json'),
  JSON.stringify({ port: 4402, capy: null, token: 'demo'.repeat(8) }),
);

interface Demo {
  title: string;
  project: string;
  status?: 'busy' | 'waiting' | 'idle';
  steps?: [done: number, names: string[]];
  helper?: string;
  request: string;
  feed: (string | { does: string })[];
  ends?: boolean;
}

const DEMOS: Demo[] = [
  {
    title: 'Refund flow for partial orders',
    project: 'shop-api',
    status: 'waiting',
    steps: [
      3,
      ['Read the order model', 'Add partial refunds', 'Cover edge cases', 'Run the migration', 'Open the PR'],
    ],
    request: 'Customers should be able to get part of an order refunded.',
    feed: [
      { does: 'Run the payment tests' },
      'All 48 tests pass. The migration adds one column; I need your OK to run it.',
    ],
  },
  {
    title: 'Faster product search',
    project: 'shop-api',
    status: 'busy',
    steps: [
      2,
      ['Profile the slow query', 'Add the index', 'Rewrite the ranking', 'Compare before and after'],
    ],
    helper: 'Benchmark the new ranking',
    request: 'Search takes two seconds on large catalogues. Bring it under 200 ms.',
    feed: [
      'The index alone brings it from 2.1 s to 640 ms.',
      { does: 'Rewrite the ranking query' },
      { does: 'Run the benchmark on 1M products' },
    ],
  },
  {
    title: 'Dark mode for the dashboard',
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
      '212 colours replaced by 14 tokens.',
      { does: 'src/theme/tokens.css' },
      { does: 'Check the contrast of every token pair' },
    ],
  },
  {
    title: 'Flaky checkout test',
    project: 'web-app',
    status: 'busy',
    request: 'The checkout test fails once in ten runs. Find out why.',
    feed: [
      { does: 'Run the test 50 times' },
      'It fails when the clock passes midnight UTC during the run.',
      { does: 'src/checkout/schedule.ts' },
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
      'Staging runs on Node 24, all health checks are green. The PR is ready to merge.',
    ],
    ends: true,
  },
  {
    title: 'Release notes 4.2',
    project: 'docs',
    request: 'Write the release notes from the merged pull requests.',
    feed: ['Release notes written from 31 pull requests, grouped by feature.'],
    ends: true,
  },
];

const running: object[] = [];
DEMOS.forEach((demo, index) => {
  const id = `${index}`.padStart(8, '0') + '-0000-4000-8000-000000000000';
  const cwd = world.folder(`home/${demo.project}`);
  mkdirSync(join(cwd, '.git'), { recursive: true });
  const [done, names] = demo.steps ?? [0, []];
  const items = names.map((content, step) => ({
    content,
    status: step < done ? 'completed' : step === done ? 'in_progress' : 'pending',
  }));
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
        demo.ends ? 'end_turn' : null,
      ),
    ),
  ]);
  running.push({ sessionId: id, status: demo.status ?? 'idle', cwd, waitingFor: 'permission prompt' });
});
running.forEach((session, index) =>
  writeFileSync(join(world.folder('fake/running'), `demo-${index}.json`), JSON.stringify(session)),
);

const { startCockpit } = await import('../src/server/main.ts');
const { url } = await startCockpit();
console.log(`Demo: ${url}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    world.cleanUp();
    process.exit(0);
  });
}
