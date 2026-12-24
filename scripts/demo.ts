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
    locale: 'en',
    updates: false,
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
      [
        '📍 In the online shop, let customers be refunded for part of an order instead of all of it.',
        '✅ Partial refunds work and are tested, but customers do not have them yet: the database is not updated.',
        '',
        'A refund now takes the lines of the order to give back, each with its quantity.',
        '',
        '- **Amounts**: taxes and discounts are split line by line, to the cent.',
        '- **Twice the same line**: refused once the whole quantity is refunded.',
        '- **Shipping**: given back only with the last line of the order.',
        '',
        'The 48 payment tests pass. The database needs one new column before this can go online.',
      ].join('\n'),
      { does: 'Run the migration on the database' },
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
      { does: 'Profile the search on one million products' },
      [
        '📍 Make the product search of the shop fast, even with a million products.',
        '✅ A search takes 0.6 s instead of 2.1 s. The goal is 0.2 s.',
        '⏳ I am rewriting how results are ranked, then I measure again.',
        '',
        'Most of the time went into reading every product to compare names. An index on the name and the category removes that step, and it weighs only 40 MB for a million products. I tried two others: one on the name alone, which still read half the catalogue, and one on the description, which was slower than no index at all. The new one is built while the shop stays open, in about four minutes.',
        '',
        '| Catalogue | Before | With the index |',
        '| --- | --- | --- |',
        '| 10 000 products | 0.08 s | 0.03 s |',
        '| 1 000 000 products | 2.1 s | 0.6 s |',
        '',
        'What is left is the ranking, which still sorts every match.',
      ].join('\n'),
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
    title: 'New product page',
    project: 'web-app',
    status: 'idle',
    steps: [3, ['Lay out the page', 'Photo gallery', 'Reviews', 'Compare on phones']],
    request: 'Rebuild the product page from the new mock-ups.',
    feed: [
      { does: 'Take screenshots on four phone sizes' },
      [
        '📍 Rebuild the page of a product in the shop from the new design, on computers and phones.',
        '✅ The page, its photos and its reviews are done. It is not online.',
        '👉 Look at the page on your phone and tell me if the photos are large enough.',
        '',
        'The gallery now swipes with one finger and keeps the chosen colour. Reviews load only when they come into view, so the page opens in 0.9 s on a slow phone.',
      ].join('\n'),
    ],
    end: { recap: 'The page, its photos and its reviews are done. It is not online.' },
  },
  {
    title: 'Upgrade to Node 24',
    project: 'infra',
    status: 'idle',
    steps: [4, ['Update images', 'Update CI', 'Fix deprecations', 'Deploy to staging']],
    request: 'Move every service to Node 24.',
    feed: [
      { does: 'Watch the staging deployment' },
      [
        '📍 Move every service of the shop to Node 24, the new version of the engine they run on.',
        '✅ Everything runs on Node 24 on the test servers, without errors. The real servers still run the old one.',
        '👉 Tell me if I can put it on the real servers: nothing stops meanwhile.',
        '',
        'The twelve services build and run on Node 24.',
        '',
        '- **Images**: every service starts from the Node 24 image.',
        '- **Checks**: they run in nine minutes instead of fourteen.',
        '- **Old calls**: three uses of the former address parser are replaced.',
        '',
        'The test servers have run it since this morning: no error in the logs, same response times.',
      ].join('\n'),
    ],
    end: {
      recap: 'Everything runs on Node 24 on the test servers, without errors.',
      ask: 'Staging runs on Node 24. Merge the PR?',
      answers: ['Yes, merge it', 'Wait until Monday'],
    },
  },
  {
    title: 'Invoices as PDF',
    project: 'billing',
    status: 'idle',
    steps: [2, ['Design the template', 'Render the PDF', 'Send it by e-mail']],
    request: 'Customers ask for their invoices as PDF.',
    feed: [
      { does: 'Render the 2 300 invoices of last year' },
      [
        '📍 Let customers of the shop download each invoice as a PDF, and receive it by e-mail.',
        '✅ The PDF is right for every invoice of last year. It is not sent by e-mail yet.',
        '👉 Choose who signs the e-mail: the shop, or the account manager of the customer.',
        '',
        'I rendered the 2 300 invoices of last year and compared each total with the accounts: all match. Long orders run over several pages, with the total repeated on the last one.',
      ].join('\n'),
    ],
    end: {
      recap: 'The PDF is right for every invoice of last year.',
      ask: 'Who signs the e-mail that carries the invoice?',
      answers: ['The shop', 'The account manager'],
    },
  },
  {
    title: 'Welcome e-mails in five languages',
    project: 'docs',
    request: 'Translate the welcome e-mails.',
    feed: [
      [
        '📍 Welcome new customers of the shop in their own language: English, French, German, Spanish, Italian.',
        '✅ The five e-mails are written, checked by a native reader each, and sent since Tuesday.',
        '',
        'Each new customer now gets the e-mail in the language of their browser, English otherwise.',
      ].join('\n'),
    ],
    end: { recap: 'The five e-mails are written and sent since Tuesday.' },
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

world.checkout('home/billing', 'https://example.com/shop/billing.git');
world.inCloud(`
       Updated  Origin          Session title
  ❯ 1. 11m ago                  Audit the payment service
`);
const RECAP = {
  recap: 'The audit is done: no serious flaw. A refund sent twice is paid twice, and I have a fix for it.',
  ask: 'Shall I open a pull request with the fix?',
  actions: [{ label: 'Open the pull request' }, { label: 'Show me the fix first' }],
};
world.cloudTalks([
  {
    title: 'Audit the payment service',
    id: 'session_01DemoPayments',
    entries: [
      said(20, 'Audit the payment service. Look for ways to pay or refund twice.'),
      answered(
        24,
        [tool('c1', 'Bash', { command: 'npm test', description: 'Run the payment tests' })],
        'tool_use',
      ),
      answered(48, [tool('c2', 'WrapUp', RECAP)], 'tool_use'),
      answered(49, [
        text(
          '**No serious flaw.** I read the 14 payment routes and replayed every one of them twice.\n\nOne thing to fix: a refund sent twice within a second is paid twice, because the check comes after the transfer. Moving it before is enough, and a test now shows the problem.',
        ),
      ]),
    ],
  },
]);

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
