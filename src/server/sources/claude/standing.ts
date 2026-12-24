import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { oneLine, plain } from '../../lib/redact.ts';
import { quoted, UserHook } from './user-hook.ts';

/** Where the work stands and what comes next, as Claude wrote it for the wall. */
export interface Standing {
  now: string;
  next?: string;
}

const EVENT = 'UserPromptSubmit';
const REQUEST = `The user follows this session from Agent Cockpit, in a small window among many, and turned on this setting: begin the final answer of every turn, short ones included, with one line made for that window.
📍 <where things stand now> → <what comes next, or what you need from the user>
Example: 📍 Partial refunds work, but customers do not have them yet. → I need your OK to put them online.
Before the arrow, a sentence with a verb that gives the result itself: not « Comparison done » but « The two lists agree, except for Capy ». Write in the language of the conversation, for someone who has forgotten the details: plain full sentences, at most 140 characters on each side of the arrow, that name the subject, without jargon, file names or bare pull request numbers. When nothing is left to do, stop before the arrow. During long work, also write such a line at each important step. Leave it out only when the answer must be pure data. The rest of the answer stays as usual.`;
const LINE = /^[ \t>*]*📍[ \t]*(.+)$/gmu;

const sentence = (text: string) => oneLine(text.charAt(0).toUpperCase() + text.slice(1), 220);

/** Finds the line in a message, and gives back the message without it. */
export function readStanding(message: string): { standing?: Standing; rest: string } {
  const line = [...message.matchAll(LINE)].at(-1)?.[1];
  if (!line) return { rest: message };
  const [now = '', ...next] = plain(line).split(/\s*→\s*/);
  return {
    standing: now ? { now: sentence(now), next: sentence(next.join(' → ')) || undefined } : undefined,
    rest: message.replace(LINE, ''),
  };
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
