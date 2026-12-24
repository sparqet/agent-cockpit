import { readFile, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal } from '../../lib/errors.ts';
import { asArray, asObject, type Json } from '../../lib/values.ts';
import { t } from '../../../shared/texts/index.ts';

/** Text as one word of a shell command. */
export const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export interface HookEntry {
  matcher?: string;
  hooks: [{ type: 'command'; command: string; timeout: number }];
}

/** A hook of the cockpit that the user can add to their own Claude Code settings, or take out. */
export class UserHook {
  readonly entry: HookEntry;
  readonly #event: string;
  readonly #settings: string;

  constructor(claudeFolder: string, event: string, entry: HookEntry) {
    this.#settings = join(claudeFolder, 'settings.json');
    this.#event = event;
    this.entry = entry;
  }

  async isOn(): Promise<boolean> {
    const settings = await this.#read().catch(() => undefined);
    return asArray(asObject(settings?.hooks)?.[this.#event]).some((entry) => this.#isOurs(entry));
  }

  /** Nothing else is changed in the settings. */
  async turn(on: boolean): Promise<void> {
    const { hooks: allHooks, ...others } = await this.#read();
    const { [this.#event]: current, ...otherHooks } = asObject(allHooks) ?? {};
    const entries = asArray(current).filter((entry) => !this.#isOurs(entry));
    if (on) entries.push(this.entry);
    const hooks = entries.length > 0 ? { ...otherHooks, [this.#event]: entries } : otherHooks;
    const next = Object.keys(hooks).length > 0 ? { ...others, hooks } : others;
    const target = await realpath(this.#settings).catch(() => this.#settings);
    await writeFile(target, `${JSON.stringify(next, null, 2)}\n`);
  }

  #isOurs(entry: unknown): boolean {
    return JSON.stringify(entry).includes(JSON.stringify(this.entry.hooks[0].command));
  }

  async #read(): Promise<Json> {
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
    throw new Refusal(t.refused.unreadableSettings);
  }
}
