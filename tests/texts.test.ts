import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { cardRequest, isCardRequest } from '../src/shared/requests.ts';
import { en } from '../src/shared/texts/en.ts';
import { fr } from '../src/shared/texts/fr.ts';
import { LOCALES, speak, spoken, t } from '../src/shared/texts/index.ts';
import { toolSummary } from '../src/server/sources/claude/tools.ts';
import { ago, countAgents, countCalls, dayOf, hourOf } from '../src/web/lib/wall.ts';
import type { ChatItem, SubAgent } from '../src/shared/types.ts';

afterEach(() => speak('en'));

test('the cockpit speaks the first language of the computer that it knows, or else English', () => {
  assert.equal(spoken(['fr-CA', 'en-CA']), 'fr');
  assert.equal(spoken(['de-DE', 'fr']), 'fr');
  assert.equal(spoken(['EN_us']), 'en');
  assert.equal(spoken(['ja-JP']), 'en');
  assert.equal(spoken([]), 'en');
});

test('what is shown follows the language, times and counts included', () => {
  const now = new Date(2026, 5, 12, 18).getTime();
  const earlier = new Date(2026, 5, 9, 9, 5).getTime();
  const agents = (['running', 'done', 'done'] as const).map((status, index): SubAgent => ({
    id: String(index),
    title: 'Look',
    status,
  }));
  const calls = [true, false].map((failed, index): ChatItem => ({
    id: String(index),
    role: 'tool',
    tool: { name: 'Terminal', summary: 'ls', done: true, failed },
  }));
  const shown = () => [
    t.sections.attention,
    ago(earlier, now),
    dayOf(earlier, now),
    hourOf(earlier),
    countAgents(agents),
    countCalls(calls),
    toolSummary('Read', { file_path: '/shop/cart.ts' }),
  ];
  assert.deepEqual(shown(), [
    'Your turn',
    '3 d',
    'Tuesday, June 9',
    '9:05 AM',
    '1 sub-agent at work, 2 done',
    '2 actions, 1 failed',
    'Reads cart.ts',
  ]);
  speak('fr');
  assert.deepEqual(shown(), [
    'À toi',
    '3 j',
    'mardi 9 juin',
    '09:05',
    '1 sous-agent au travail, 2 ont fini',
    '2 actions, dont 1 en échec',
    'Lit cart.ts',
  ]);
});

test('a request for a summary is known in every language, whichever the cockpit speaks', () => {
  const requests = LOCALES.flatMap((locale) => {
    speak(locale);
    return [cardRequest('claude'), cardRequest('capy')];
  });
  assert.equal(new Set(requests).size, 4);
  for (const locale of LOCALES) {
    speak(locale);
    assert.deepEqual(requests.map(isCardRequest), [true, true, true, true]);
    assert.equal(isCardRequest(`${cardRequest('claude')} And open the PR.`), false);
  }
});

test('no text was left in the other language', () => {
  const texts = (value: unknown): string[] =>
    typeof value === 'function'
      ? [String(value)]
      : typeof value === 'object'
        ? Object.values(value ?? {}).flatMap(texts)
        : [String(value)];
  assert.deepEqual(
    texts(en).filter((text) => /[éèêàçùîô«»]/i.test(text)),
    [],
  );
  assert.equal(texts(fr).length, texts(en).length);
});
