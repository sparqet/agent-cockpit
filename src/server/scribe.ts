import { existsSync, statSync } from 'node:fs';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal } from './lib/errors.ts';
import { AgentTerminal } from './terminals.ts';

/** Claude Code takes a key that repeats this fast for a key held down, and records as long as it lasts. */
const HOLD_EVERY = 40;
/** Claude Code's own limit is ten minutes; a page that was closed must not leave the microphone on. */
const LONGEST = 5 * 60_000;
/** A Claude that only listens costs memory: it leaves once nobody has spoken for this long. */
const KEPT_FOR = 10 * 60_000;
const STARTS_WITHIN = 20_000;
const HEARS_WITHIN = 10_000;
const WRITES_WITHIN = 8000;
/** After the key is released, the last words are still being written: nothing moves on screen once they are. */
const SETTLED_AFTER = 900;
const HANDS_OVER_WITHIN = 5000;

const READY = /^\s*❯/m;
const TRUST = /Trust this folder\?|trust the files/i;
const WARMING = /keep holding…/;
const LISTENING = /listening…/;
const BUSY = /keep holding…|listening…/;
/** What Claude Code answers when it cannot listen. */
const REFUSED = /^.*(voice|microphone|dictation|speech|claude\.ai).*$/im;
/** Claude Code's shortcut that opens the text of its prompt in the user's editor. */
const OPEN_IN_EDITOR = '\u0007';

/**
 * Stands in for a text editor. Claude Code hands it the text of its prompt in a file: the cockpit takes the text, and
 * gives back an empty file, which empties the prompt.
 */
const EDITOR = `#!/bin/sh
cp "$1" "$SCRIBE_TEXT"
: > "$1"
`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(test: () => boolean | Promise<boolean>, within: number, every = 100): Promise<boolean> {
  for (const start = Date.now(); Date.now() - start < within; await sleep(every)) {
    if (await test()) return true;
  }
  return test();
}

const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory();

interface Options {
  /** Where the cockpit keeps its own files. */
  folder: string;
  /** The command that starts Claude Code under a session id, with its dictation on. */
  command: (sessionId: string) => Promise<string[]>;
  /** Called with the id of the session that listens, so that it is never shown as a conversation. */
  onSession: (sessionId: string) => void;
  newId: () => string;
}

/**
 * Claude Code's own dictation, for every session of every agent.
 *
 * A Claude Code that nobody talks to is kept for its ears: the cockpit holds its dictation key, Claude Code writes
 * what it hears in its prompt, and the cockpit takes the text from there. Nothing is ever sent to that Claude, so no
 * model is called; Anthropic's documentation says that transcription uses neither messages nor tokens.
 */
export class Scribe {
  readonly #options: Options;
  #terminal?: AgentTerminal;
  #holding?: NodeJS.Timeout;
  #limit?: NodeJS.Timeout;
  #leaving?: NodeJS.Timeout;
  /** Whether the prompt may hold words that nobody took. */
  #dirty = false;
  #busy = false;

  constructor(options: Options) {
    this.#options = options;
  }

  get listening(): boolean {
    return this.#holding !== undefined;
  }

  /** Turns the microphone on. `folders` are places where Claude Code already ran: it asks nothing there. */
  async listen(folders: string[]): Promise<void> {
    if (this.#busy) throw new Refusal('Le micro est déjà en train de s’allumer ou de s’éteindre.');
    this.#busy = true;
    try {
      if (this.listening) await this.#release();
      const terminal = await this.#started(folders);
      if (this.#dirty) await this.#take(terminal);
      this.#dirty = true;
      this.#holding = setInterval(() => terminal.write(' '), HOLD_EVERY);
      const hears = await until(() => LISTENING.test(terminal.screen()) || terminal.failed, HEARS_WITHIN);
      if (hears && !terminal.failed) {
        this.#limit = setTimeout(() => void this.quiet(), LONGEST);
        return;
      }
      await this.#release();
      const said = REFUSED.exec(terminal.screen().replace(WARMING, ''))?.[0].trim();
      throw new Refusal(`Claude Code n’a pas pu écouter. ${said ?? 'Vérifie que le micro est autorisé.'}`);
    } finally {
      this.#busy = false;
    }
  }

  /** Turns the microphone off and gives what was heard. */
  async heard(): Promise<string> {
    const terminal = this.#terminal;
    if (!terminal || this.#busy) return '';
    this.#busy = true;
    try {
      await this.#release();
      return (await this.#take(terminal)).trim();
    } finally {
      this.#busy = false;
    }
  }

  /** Turns the microphone off; what was heard is dropped before the next time. */
  async quiet(): Promise<void> {
    if (this.listening) await this.#release();
  }

  stop(): void {
    clearInterval(this.#holding);
    clearTimeout(this.#limit);
    clearTimeout(this.#leaving);
    this.#holding = undefined;
    this.#terminal?.kill();
    this.#terminal = undefined;
  }

  async #release(): Promise<void> {
    clearInterval(this.#holding);
    clearTimeout(this.#limit);
    this.#holding = undefined;
    const terminal = this.#terminal;
    if (!terminal) return;
    await until(() => !BUSY.test(terminal.screen()), WRITES_WITHIN);
    await until(() => Date.now() - terminal.lastOutput > SETTLED_AFTER, WRITES_WITHIN);
  }

  /** Takes the text of the prompt, which leaves it empty. */
  async #take(terminal: AgentTerminal): Promise<string> {
    const file = join(this.#options.folder, 'heard.txt');
    await rm(file, { force: true });
    terminal.write(OPEN_IN_EDITOR);
    if (!(await until(() => existsSync(file), HANDS_OVER_WITHIN))) {
      throw new Refusal('Claude Code n’a pas rendu le texte dicté. Réessaie.');
    }
    const text = await readFile(file, 'utf8');
    await rm(file, { force: true });
    this.#dirty = false;
    return text;
  }

  async #started(folders: string[]): Promise<AgentTerminal> {
    clearTimeout(this.#leaving);
    this.#leaving = setTimeout(() => this.stop(), KEPT_FOR);
    this.#leaving.unref();
    if (this.#terminal) return this.#terminal;
    const { folder } = this.#options;
    const editor = join(folder, 'hand-over.sh');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(editor, EDITOR);
    await chmod(editor, 0o700);
    for (const cwd of folders.filter(isFolder)) {
      const sessionId = this.#options.newId();
      this.#options.onSession(sessionId);
      const terminal: AgentTerminal = new AgentTerminal(
        {
          agent: 'claude',
          command: await this.#options.command(sessionId),
          cwd,
          env: { EDITOR: editor, VISUAL: editor, SCRIBE_TEXT: join(folder, 'heard.txt') },
        },
        () => undefined,
        () => {
          if (this.#terminal === terminal) this.stop();
        },
      );
      const asks = () => TRUST.test(terminal.screen());
      await until(() => READY.test(terminal.screen()) || asks() || terminal.exited, STARTS_WITHIN);
      if (READY.test(terminal.screen()) && !asks() && !terminal.exited) {
        this.#terminal = terminal;
        this.#dirty = false;
        return terminal;
      }
      terminal.kill();
    }
    throw new Refusal(
      'Claude Code n’a pas démarré pour écouter. Lance-le une fois dans le dossier d’une de tes sessions, puis réessaie.',
    );
  }
}
