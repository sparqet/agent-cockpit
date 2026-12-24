import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { rehypeAiry, rehypeLines } from '../src/web/lib/reading.ts';

const html = (text: string, plugins = [rehypeLines, rehypeAiry]) =>
  renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm], rehypePlugins: plugins }, text));
const words = (page: string) =>
  page
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const count = (page: string, tag: string) => page.split(`<${tag}>`).length - 1;

const SENTENCE = 'The cart now keeps its items when the customer signs in from another page. ';
const LONG = SENTENCE.repeat(9).trim();

test('cuts a block of text between two sentences, and stresses the first one', () => {
  const page = html(LONG);
  assert.equal(count(page, 'p'), 3);
  assert.ok(page.startsWith(`<p><strong>${SENTENCE}</strong>`));
  assert.equal(words(page), LONG);
});

test('leaves a short text, a list, a table and code as they are', () => {
  for (const text of [
    SENTENCE,
    `- ${LONG}\n- Two`,
    `| a | b |\n|---|---|\n| ${LONG} | 2 |`,
    `\`\`\`\n${LONG}\nNext\n\`\`\``,
  ])
    assert.equal(html(text), html(text, []));
});

test('stresses nothing where the author did, and never cuts inside what is marked', () => {
  const page = html(`${LONG} **Nothing is online yet.** ${LONG}`);
  assert.equal(count(page, 'strong'), 1);
  assert.ok(page.includes('<strong>Nothing is online yet.</strong>'));
  const link = `[${LONG}](https://example.com)`;
  assert.equal(html(link), html(link, []));
});

test('does not take an abbreviation, a version or an address for the end of a sentence', () => {
  const start = `${'word '.repeat(50)}`;
  for (const end of [
    'seen by M. Martin today',
    'in version 2.5 of Node',
    'on example.com Today',
    'e.g. Paris',
  ])
    assert.equal(count(html(start + end), 'p'), 1);
});

test('keeps every word of an answer, whatever it holds and wherever its writing stands', () => {
  const answer = `# Title\n\n${LONG} See \`run.ts\`. Then *this*! ${LONG}\nA line.\nAnother  \nand one more.\n\n1. ${LONG}\n\n   Below.\n\n> ${LONG}\n\n${LONG}`;
  for (let end = 0; end <= answer.length; end += 7) {
    const text = answer.slice(0, end);
    assert.equal(words(html(text)), words(html(text, [])));
  }
});

test('a line ends where its author ended it', () => {
  assert.equal(html('One\nTwo  \nThree'), '<p>One<br/>Two<br/>Three</p>');
  assert.equal(html('**One**\n`Two`'), '<p><strong>One</strong><br/><code>Two</code></p>');
  assert.equal(html('- One\n- Two'), html('- One\n- Two', []));
});
