import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseLine, readLines } from '../lib/jsonl.ts';
import { coalesce, SerialQueue } from '../lib/schedule.ts';
import type { Json } from '../lib/values.ts';
import type { Store } from '../store.ts';
import { emptyHistory, type History } from './history.ts';

export interface HistoryFormat {
  agent: string;
  root: string;
  /** Session id of a conversation file, or undefined when the file is something else. */
  idOf(relativePath: string): string | undefined;
  isRelevant(line: Buffer): boolean;
  reduce(history: History, entry: Json): void;
}

interface Entry {
  offset: number;
  history: History;
}

/**
 * Keeps a summary of every conversation file of an agent.
 *
 * Files only grow, so each one is read once and then only from where the previous read stopped,
 * including after a restart. Changes come from file system events: there is no polling.
 */
export class HistoryIndex {
  readonly #entries = new Map<string, Entry>();
  readonly #queue = new SerialQueue();
  readonly #format: HistoryFormat;
  readonly #store: Store;
  readonly #onChange: (history: History) => void;
  readonly #onProgress: (progress?: { done: number; total: number }) => void;
  #watcher?: FSWatcher;

  constructor(
    format: HistoryFormat,
    store: Store,
    onChange: (history: History) => void,
    onProgress: (progress?: { done: number; total: number }) => void = () => undefined,
  ) {
    this.#format = format;
    this.#store = store;
    this.#onChange = onChange;
    this.#onProgress = onProgress;
  }

  async start(): Promise<void> {
    for (const { path, offset, history } of this.#store.histories(this.#format.agent)) {
      this.#entries.set(path, { offset, history });
      this.#onChange(history);
    }
    const files = await this.#scan();
    if (!files) return;
    const known = new Set(files.map((file) => file.path));
    for (const path of this.#entries.keys()) {
      if (!known.has(path)) this.#forget(path);
    }
    const schedule = coalesce<string>(350, (path) => void this.#queue.add(() => this.#update(path)));
    this.#watcher = watch(this.#format.root, { recursive: true }, (_event, name) => {
      if (name && this.#format.idOf(name)) schedule(join(this.#format.root, name));
    });
    this.#watcher.on('error', (error) => console.error('[cockpit] watcher:', error.message));
    const stale = files.filter((file) => file.size !== this.#entries.get(file.path)?.offset);
    stale.forEach((file, index) => {
      void this.#queue.add(async () => {
        await this.#update(file.path);
        const done = index + 1;
        this.#onProgress(done === stale.length ? undefined : { done, total: stale.length });
      });
    });
  }

  /** Reports every conversation again. */
  retell(): void {
    for (const { history } of this.#entries.values()) this.#onChange(history);
  }

  stop(): void {
    this.#watcher?.close();
  }

  /** Most recent file of a session: a moved session can leave an older copy behind. */
  pathOf(id: string): string | undefined {
    let best: [path: string, at: number] | undefined;
    for (const [path, { history }] of this.#entries) {
      if (history.id === id && (!best || history.lastAt > best[1])) best = [path, history.lastAt];
    }
    return best?.[0];
  }

  /** Conversation files, most recent first. */
  async #scan(): Promise<{ path: string; size: number; at: number }[] | undefined> {
    let names: string[];
    try {
      names = await readdir(this.#format.root, { recursive: true });
    } catch {
      return undefined;
    }
    const files = await Promise.all(
      names
        .filter((name) => this.#format.idOf(name))
        .map(async (name) => {
          const path = join(this.#format.root, name);
          const info = await stat(path).catch(() => undefined);
          return info?.isFile() ? { path, size: info.size, at: info.mtimeMs } : undefined;
        }),
    );
    return files.filter((file) => file !== undefined).sort((a, b) => b.at - a.at);
  }

  #forget(path: string): void {
    this.#entries.delete(path);
    this.#store.removeHistory(path);
  }

  async #update(path: string): Promise<void> {
    const id = this.#format.idOf(path.slice(this.#format.root.length + 1));
    const info = await stat(path).catch(() => undefined);
    if (!id) return;
    if (!info) {
      this.#forget(path);
      return;
    }
    let entry = this.#entries.get(path) ?? { offset: 0, history: emptyHistory(id) };
    if (info.size < entry.offset) entry = { offset: 0, history: emptyHistory(id) };
    if (info.size === entry.offset) return;
    const { history } = entry;
    entry.offset = await readLines(path, entry.offset, (line) => {
      if (!this.#format.isRelevant(line)) return;
      const parsed = parseLine(line);
      if (parsed) this.#format.reduce(history, parsed);
    });
    this.#entries.set(path, entry);
    this.#store.saveHistory(this.#format.agent, path, entry.offset, history);
    this.#onChange(history);
  }
}
