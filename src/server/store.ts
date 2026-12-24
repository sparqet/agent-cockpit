import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Later, Queued, Size } from '../shared/types.ts';
import type { History } from './sources/history.ts';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS history (
    path TEXT PRIMARY KEY, agent TEXT NOT NULL, offset INTEGER NOT NULL, state TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS marks (
    key TEXT PRIMARY KEY, pinned INTEGER NOT NULL, hidden_at INTEGER, feature TEXT, title TEXT
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`;

/** Columns of the marks that came after the first version: a table made before lacks them. */
const ADDED = {
  feature: 'TEXT',
  title: 'TEXT',
  place: 'REAL',
  size: 'TEXT',
  queue: 'TEXT',
  later: 'TEXT',
  cloud_id: 'TEXT',
};

/** Bump when a reducer changes: histories are read again from the start. */
const HISTORY_VERSION = 14;

/** What the user decided about a session's window. */
export interface Marks {
  pinned: boolean;
  /** When the user declared the session finished; anything that happens later reopens it. */
  settledAt?: number;
  /** Feature the user put it under. */
  feature?: string;
  /** Name the user gave it here, when its own application cannot be told. */
  title?: string;
  /** Where the user put its window among the others. */
  place?: number;
  /** The size the user gave its window. */
  size?: Size;
  /** Messages the user prepared for it. */
  queue?: Queued[];
  /** When it comes back, once put off; then when it did. */
  later?: Later & { back?: number };
  /** Id of a cloud session, given by the user. */
  cloudId?: string;
}

const parsed = <Value>(json: unknown): Value | undefined =>
  typeof json === 'string' ? (JSON.parse(json) as Value) : undefined;
const written = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));

/** What the cockpit remembers between two runs. The agents' own files are never written. */
export class Store {
  readonly #db: DatabaseSync;

  constructor(dataDir: string) {
    this.#db = new DatabaseSync(dataDir === ':memory:' ? dataDir : join(dataDir, 'cockpit.db'));
    this.#db.exec(SCHEMA);
    const columns = this.#db.prepare('PRAGMA table_info(marks)').all();
    for (const [added, type] of Object.entries(ADDED)) {
      if (!columns.some(({ name }) => name === added))
        this.#db.exec(`ALTER TABLE marks ADD COLUMN ${added} ${type}`);
    }
    const version = this.#db.prepare('PRAGMA user_version').get()?.user_version;
    if (version !== HISTORY_VERSION) {
      this.#db.exec(`DELETE FROM history; PRAGMA user_version = ${HISTORY_VERSION}`);
    }
  }

  close(): void {
    this.#db.close();
  }

  /** What a source keeps from one run to the next, so as not to fetch it again. */
  kept(name: string): string | undefined {
    const row = this.#db.prepare('SELECT value FROM kept WHERE name = ?').get(name);
    return typeof row?.value === 'string' ? row.value : undefined;
  }

  keep(name: string, value: string): void {
    this.#db.prepare('INSERT OR REPLACE INTO kept (name, value) VALUES (?, ?)').run(name, value);
  }

  histories(agent: string): { path: string; offset: number; history: History }[] {
    return this.#db
      .prepare('SELECT path, offset, state FROM history WHERE agent = ?')
      .all(agent)
      .map((row) => ({
        path: String(row.path),
        offset: Number(row.offset),
        history: JSON.parse(String(row.state)) as History,
      }));
  }

  saveHistory(agent: string, path: string, offset: number, history: History): void {
    this.#db
      .prepare('INSERT OR REPLACE INTO history (path, agent, offset, state) VALUES (?, ?, ?, ?)')
      .run(path, agent, offset, JSON.stringify(history));
  }

  removeHistory(path: string): void {
    this.#db.prepare('DELETE FROM history WHERE path = ?').run(path);
  }

  marks(): Map<string, Marks> {
    const rows = this.#db.prepare('SELECT * FROM marks').all();
    return new Map(
      rows.map((row) => [
        String(row.key),
        {
          pinned: row.pinned === 1,
          settledAt: row.hidden_at === null ? undefined : Number(row.hidden_at),
          feature: row.feature === null ? undefined : String(row.feature),
          title: row.title === null ? undefined : String(row.title),
          place: row.place === null ? undefined : Number(row.place),
          size: parsed<Size>(row.size),
          queue: parsed<Queued[]>(row.queue),
          later: parsed<Marks['later']>(row.later),
          cloudId: row.cloud_id === null ? undefined : String(row.cloud_id),
        },
      ]),
    );
  }

  saveMarks(key: string, marks: Marks): void {
    this.#db
      .prepare(
        'INSERT OR REPLACE INTO marks (key, pinned, hidden_at, feature, title, place, size, queue, later, cloud_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        key,
        Number(marks.pinned),
        marks.settledAt ?? null,
        marks.feature ?? null,
        marks.title ?? null,
        marks.place ?? null,
        written(marks.size),
        written(marks.queue),
        written(marks.later),
        marks.cloudId ?? null,
      );
  }

  removeMarks(key: string): void {
    this.#db.prepare('DELETE FROM marks WHERE key = ?').run(key);
  }
}
