import { mkdirSync, watch, type FSWatcher } from 'node:fs';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { redact } from '../../lib/redact.ts';
import { coalesce, SerialQueue } from '../../lib/schedule.ts';
import { asObject, asString, type Json } from '../../lib/values.ts';
import { quoted, UserHook } from './user-hook.ts';

const KEPT = 7 * 24 * 60 * 60_000;
/** Claude Code suggests a few words, never a text. */
const MAX_LENGTH = 300;

/** Next message Claude Code suggests, the one it shows in grey in its own prompt. */
export interface Suggestion {
  sessionId: string;
  /** Request it follows; the suggestion is worth nothing after another one. */
  promptId: string;
  text: string;
}

/** Other internal agents end the same way: they hand back data, or a summary of the conversation. */
function isMessage(text: string): boolean {
  return text !== '' && text.length <= MAX_LENGTH && !/^[{[<]|\n/.test(text);
}

export function parseSuggestion(data: Json): Suggestion | undefined {
  const [sessionId, promptId] = [asString(data.session_id), asString(data.prompt_id)];
  const text = redact(asString(data.last_assistant_message)?.trim() ?? '');
  // Sub-agents have a type; the internal agent that writes suggestions has none.
  if (!sessionId || !promptId || !isMessage(text) || data.agent_type !== '') return undefined;
  return { sessionId, promptId, text };
}

/** Drops each suggestion in a folder of the cockpit. It asks no model. */
function suggestionHook(paths: { claude: string }, folder: string): UserHook {
  const target = quoted(folder);
  const command = `[ -d ${target} ] && cat > "$(mktemp ${target}/XXXXXXXXXX)" || true`;
  return new UserHook(paths.claude, 'SubagentStop', {
    matcher: '^$',
    hooks: [{ type: 'command', command, timeout: 5 }],
  });
}

/** Receives the suggestions of every Claude Code session that has the hook. */
export class Suggestions {
  readonly hook: UserHook;
  readonly #folder: string;
  readonly #onSuggestion: (suggestion: Suggestion) => void;
  readonly #queue = new SerialQueue();
  /** File of the latest suggestion of each session. */
  readonly #latest = new Map<string, { path: string; at: number }>();
  readonly #read = new Set<string>();
  #watcher?: FSWatcher;

  constructor(paths: { data: string; claude: string }, onSuggestion: (suggestion: Suggestion) => void) {
    this.#folder = join(paths.data, 'suggestions');
    this.hook = suggestionHook(paths, this.#folder);
    this.#onSuggestion = onSuggestion;
  }

  async start(): Promise<void> {
    mkdirSync(this.#folder, { recursive: true, mode: 0o700 });
    const schedule = coalesce<'all'>(150, () => void this.#queue.add(() => this.#collect()));
    this.#watcher = watch(this.#folder, () => schedule('all'));
    this.#watcher.on('error', () => undefined);
    await this.#queue.add(() => this.#collect());
  }

  stop(): void {
    this.#watcher?.close();
  }

  /** Reads the new files, and keeps only the latest of each session. */
  async #collect(): Promise<void> {
    for (const name of await readdir(this.#folder)) {
      const path = join(this.#folder, name);
      if (this.#read.has(path)) continue;
      const { mtimeMs: at } = await stat(path);
      let data: Json | undefined;
      try {
        data = asObject(JSON.parse(await readFile(path, 'utf8')));
      } catch {
        // Still being written: the next event reads it.
        if (Date.now() - at < KEPT) continue;
      }
      const suggestion = data && parseSuggestion(data);
      const known = suggestion && this.#latest.get(suggestion.sessionId);
      if (!suggestion || Date.now() - at > KEPT || (known && known.at > at)) {
        await rm(path, { force: true });
        continue;
      }
      if (known) await rm(known.path, { force: true });
      this.#read.add(path);
      this.#latest.set(suggestion.sessionId, { path, at });
      this.#onSuggestion(suggestion);
    }
  }
}
