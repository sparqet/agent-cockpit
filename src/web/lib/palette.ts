import type { Session } from '../../shared/types.ts';
import { normalize } from './wall.ts';

/** What a word is worth by where it is found: the start of a word of the name first, letters in order last. */
const WORTH = { start: 8, inside: 4, aside: 2, letters: 1 };

/** Whether a word holds these letters in this order, from its first one: « rfd » finds « Refund ». */
function hasLetters(own: string, letters: string): boolean {
  let at = -1;
  return own[0] === letters[0] && [...letters].every((letter) => (at = own.indexOf(letter, at + 1)) !== -1);
}

/** How well a name answers a search, or undefined when a word of it is found nowhere. */
function score(name: string, search: string, aside = ''): number | undefined {
  const title = normalize(name);
  const words = title.split(/[^\p{L}\p{N}]+/u);
  const others = normalize(aside);
  let total = 0;
  for (const word of normalize(search).split(/\s+/).filter(Boolean)) {
    if (words.some((own) => own.startsWith(word))) total += WORTH.start;
    else if (title.includes(word)) total += WORTH.inside;
    else if (others.includes(word)) total += WORTH.aside;
    else if (word.length > 2 && words.some((own) => hasLetters(own, word))) total += WORTH.letters;
    else return undefined;
  }
  return total;
}

/** The items that answer a search, best first; items worth the same keep their order. */
export function found<Item>(items: Item[], search: string, read: (item: Item) => [string, string?]): Item[] {
  return items
    .flatMap((item) => {
      const worth = score(read(item)[0], search, read(item)[1]);
      return worth === undefined ? [] : [{ item, worth }];
    })
    .toSorted((a, b) => b.worth - a.worth)
    .map(({ item }) => item);
}

/** What a session can be found by, beside its name. */
export const aboutSession = ({ project, agent, feature, topic }: Session): string =>
  [project, agent, feature, topic].filter(Boolean).join(' ');
