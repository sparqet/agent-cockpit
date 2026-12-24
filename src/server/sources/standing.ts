import { oneLine, plain } from '../lib/redact.ts';
import type { Standing } from './history.ts';

const MARKS = { '📍': 'topic', '✅': 'state', '⏳': 'waiting', '👉': 'todo' } as const;
const START = /^[\s>*-]*📍/u;
const ITEM = /^[\s>*-]*([📍✅⏳👉])\uFE0F?\s*(.+)$/u;

const NOTHING = /^(nothing|none|no one|rien|aucune?|personne)\b/i;

const sentence = (text: string) => oneLine(text.charAt(0).toUpperCase() + text.slice(1), 320);

/** Finds the last card in a message, and gives back the message without any. */
export function readStanding(message: string): { standing?: Standing; rest: string } {
  let standing: Standing | undefined;
  let inCard = false;
  const rest = message.split('\n').filter((line) => {
    if (START.test(line)) {
      standing = {};
      inCard = true;
    }
    // The same marks elsewhere in the answer mean something else.
    const [, mark, text] = (inCard && ITEM.exec(line)) || [];
    if (mark && text && standing) {
      const part = MARKS[mark as keyof typeof MARKS];
      // Two things can be awaited, each on its line.
      standing[part] = sentence([standing[part], plain(text).trim()].filter(Boolean).join(' '));
    } else if (line.trim() !== '') inCard = false;
    return !mark;
  });
  // « Nothing to do » must not call the user.
  if (standing?.waiting && NOTHING.test(standing.waiting)) delete standing.waiting;
  if (standing?.todo && NOTHING.test(standing.todo)) delete standing.todo;
  // A single line, « where it stands → what comes next », was the first form of the card.
  if (standing?.topic && Object.keys(standing).length === 1) {
    const [state = '', ...next] = standing.topic.split(/\s*→\s*/);
    standing = { state, waiting: next.length > 0 ? sentence(next.join(' → ')) : undefined };
  }
  return { standing, rest: rest.join('\n') };
}
