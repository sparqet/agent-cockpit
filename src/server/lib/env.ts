import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

/** Where agents get installed; an app opened from the Finder starts with a bare PATH. */
const HOME = homedir();
const PLACES = [
  join(HOME, '.local/bin'),
  dirname(process.execPath),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  join(HOME, '.bun/bin'),
  join(HOME, '.npm-global/bin'),
];

/**
 * Environment given to every agent process.
 *
 * API keys are removed so that an agent can only use the sign-in of its own application, which is
 * what bills a subscription. Variables of a surrounding Claude Code session are removed too:
 * inherited, they would make a new session act as a child of that one.
 */
const REMOVED =
  /^(ANTHROPIC_|CLAUDECODE$|CLAUDE_(?!CONFIG_DIR$)|OPENAI_API_KEY$|CODEX_API_KEY$|GEMINI_API_KEY$|GOOGLE_API_KEY$|XAI_API_KEY$|MISTRAL_API_KEY$|OPENROUTER_API_KEY$)/;

export function agentEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && !REMOVED.test(name)) env[name] = value;
  }
  const path = (env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin').split(delimiter);
  env.PATH = [...new Set([...path, ...PLACES])].join(delimiter);
  return env;
}
