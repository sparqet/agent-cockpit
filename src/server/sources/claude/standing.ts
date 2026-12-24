import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { oneLine, plain } from '../../lib/redact.ts';
import type { Standing } from '../history.ts';
import { quoted, UserHook } from './user-hook.ts';

const EVENT = 'UserPromptSubmit';
const REQUEST = `The user follows this session from Agent Cockpit, in a small window among many, and turned on this setting: begin the final answer of every turn, short ones included, with a card made for that window. Each mark is an item of a list:
- 📍 <the subject: what this work is for, for whom, in which product>
- ✅ <where it stands: the result so far, and what is not done yet>
- ⏳ <what is under way or awaited, and from whom>
- 👉 <what the user must do now: the decision to take, or the message to send, to whom and to say what>
Example:
- 📍 In the online shop, let customers be refunded for part of an order instead of all of it.
- ✅ Partial refunds work and are tested, but customers do not have them yet: the update is not online.
- ⏳ Paul is checking the text of the e-mail that customers will receive.
- 👉 Tell me if I can put the update online: the shop stays open meanwhile.
The user runs many projects at once, has forgotten this one, and reads only the card. So it covers the whole work of the session, not only the last question, and is understood without the conversation: say who people are and what things do, give the result itself, no jargon, no file names, no bare pull request numbers. Plain full sentences in the language of the conversation, 200 characters at most for each. Leave ⏳ out when nothing is awaited. 👉 is only what the user can do right now, and that the work needs. Leave it out when the work goes on, or is over, without them: an offer or an optional idea is not for the card. What they will have to do later, once something else has happened, goes in ⏳. What another session, agent or person takes care of goes in ⏳ with its name, even when this work cannot go on without it: « tell me when it is finished » is never a 👉. The card must stay true while you work, not only at the end: each time you complete a step of your plan, or learn something that changes ✅, ⏳ or 👉, write the card again in a short message of its own, then go on working. Leave it out only when the answer must be pure data. The rest of the answer stays as usual.`;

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

/** Asks Claude, with each message a person sends, to say where the work stands. Scripts are left alone. */
export function standingHook(paths: { data: string; claude: string }): UserHook {
  mkdirSync(paths.data, { recursive: true, mode: 0o700 });
  const file = join(paths.data, 'standing.json');
  const hookSpecificOutput = { hookEventName: EVENT, additionalContext: REQUEST };
  writeFileSync(file, JSON.stringify({ hookSpecificOutput }));
  const command = `case "$CLAUDE_CODE_ENTRYPOINT" in cli|claude-desktop|claude-vscode) cat ${quoted(file)} 2>/dev/null;; esac; true`;
  return new UserHook(paths.claude, EVENT, {
    hooks: [{ type: 'command', command, timeout: 5 }],
  });
}
