import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { LOCALES } from '../shared/texts/index.ts';

const schema = z.object({
  port: z.number().int().min(1024).max(65535).default(4400),
  /** Opens the cockpit; anyone holding it can type in the agents' terminals. */
  token: z.string().min(32),
  notifications: z.boolean().default(false),
  /** Asks the repository the cockpit was cloned from, a few times a day, whether a newer commit exists. */
  updates: z.boolean().default(true),
  /** Shows Claude's cloud sessions too, from the list Claude Code keeps for each project. */
  cloud: z.boolean().default(true),
  /** Lets Claude's applications write in the sessions started here, through Remote Control. */
  sharing: z.boolean().default(false),
  /** Groups of sessions made by the user. */
  features: z.array(z.object({ name: z.string().min(1), color: z.number().int().min(0) })).default([]),
  /** Language of the cockpit itself; the system language when absent. */
  locale: z.enum(LOCALES).optional(),
  /** Dictation language; the system language when absent. */
  language: z.string().optional(),
  /** Agents to add to the built-in list: any command-line program. */
  agents: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
        name: z.string().min(1),
        command: z.array(z.string()).min(1),
      }),
    )
    .default([]),
  /** Command of the Capy MCP server; detected when absent, null to leave Capy out. */
  capy: z.array(z.string()).min(1).nullable().optional(),
});

export type Config = z.infer<typeof schema>;

export interface Paths {
  data: string;
  claude: string;
  claudeDesktop: string;
  codex: string;
}

export function defaultPaths(env: NodeJS.ProcessEnv = process.env): Paths {
  const home = homedir();
  return {
    data: env.AGENT_COCKPIT_HOME ?? join(home, '.agent-cockpit'),
    claude: env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'),
    claudeDesktop: join(home, 'Library', 'Application Support', 'Claude'),
    codex: env.CODEX_HOME ?? join(home, '.codex'),
  };
}

/** Settings of the cockpit, in a file only the user can read. */
export class ConfigFile {
  readonly #path: string;
  #value: Config;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.#path = join(dataDir, 'config.json');
    const stored: unknown = existsSync(this.#path) ? JSON.parse(readFileSync(this.#path, 'utf8')) : {};
    this.#value = schema.parse({ token: randomBytes(24).toString('hex'), ...(stored as object) });
    this.#write();
  }

  get value(): Config {
    return this.#value;
  }

  update(patch: Partial<Config>): void {
    this.#value = schema.parse({ ...this.#value, ...patch });
    this.#write();
  }

  #write(): void {
    const temporary = `${this.#path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(this.#value, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.#path);
  }
}
