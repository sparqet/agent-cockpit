import { mkdirSync, watch, type FSWatcher } from 'node:fs';
import { readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal } from '../../lib/errors.ts';
import { redact } from '../../lib/redact.ts';
import { coalesce, SerialQueue } from '../../lib/schedule.ts';
import { asArray, asObject, asString, type Json } from '../../lib/values.ts';

const KEPT = 7 * 24 * 60 * 60_000;
const EVENT = 'SubagentStop';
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

/** A hook that drops each suggestion in a folder of the cockpit. It asks no model. */
function suggestionHook(folder: string) {
  const quoted = `'${folder.replaceAll("'", `'\\''`)}'`;
  const command = `[ -d ${quoted} ] && cat > "$(mktemp ${quoted}/XXXXXXXXXX)" || true`;
  return { matcher: '^$', hooks: [{ type: 'command', command, timeout: 5 }] };
}

/** Receives the suggestions of every Claude Code session that has the hook. */
export class Suggestions {
  readonly #folder: string;
  readonly #settings: string;
  readonly #onSuggestion: (suggestion: Suggestion) => void;
  readonly #queue = new SerialQueue();
  /** File of the latest suggestion of each session. */
  readonly #latest = new Map<string, { path: string; at: number }>();
  readonly #read = new Set<string>();
  #watcher?: FSWatcher;

  constructor(paths: { data: string; claude: string }, onSuggestion: (suggestion: Suggestion) => void) {
    this.#folder = join(paths.data, 'suggestions');
    this.#settings = join(paths.claude, 'settings.json');
    this.#onSuggestion = onSuggestion;
  }

  get hook() {
    return suggestionHook(this.#folder);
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

  /** Whether the user's own Claude Code settings hold the hook, so that every session sends its suggestions. */
  async isEverywhere(): Promise<boolean> {
    const settings = await this.#readSettings().catch(() => undefined);
    return asArray(asObject(settings?.hooks)?.[EVENT]).some((entry) => this.#isOurs(entry));
  }

  /** Adds the hook to the user's Claude Code settings, or takes it out. Nothing else is changed. */
  async setEverywhere(enabled: boolean): Promise<void> {
    const { hooks: allHooks, ...others } = await this.#readSettings();
    const { [EVENT]: current, ...otherHooks } = asObject(allHooks) ?? {};
    const entries = asArray(current).filter((entry) => !this.#isOurs(entry));
    if (enabled) entries.push(this.hook);
    const hooks = entries.length > 0 ? { ...otherHooks, [EVENT]: entries } : otherHooks;
    const next = Object.keys(hooks).length > 0 ? { ...others, hooks } : others;
    const target = await realpath(this.#settings).catch(() => this.#settings);
    await writeFile(target, `${JSON.stringify(next, null, 2)}\n`);
  }

  #isOurs(entry: unknown): boolean {
    return JSON.stringify(entry).includes(JSON.stringify(this.hook.hooks[0]?.command));
  }

  async #readSettings(): Promise<Json> {
    const content = await readFile(this.#settings, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '{}';
      throw error;
    });
    try {
      const settings = asObject(JSON.parse(content));
      if (settings) return settings;
    } catch {
      // Not ours to repair.
    }
    throw new Refusal('Le fichier de réglages de Claude Code est illisible : je n’y touche pas.');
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
