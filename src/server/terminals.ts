import { randomUUID } from 'node:crypto';
import serializeAddon from '@xterm/addon-serialize';
import headless from '@xterm/headless';
import { spawn, type IPty } from 'node-pty';
import { agentEnv } from './lib/env.ts';
import { redact } from './lib/redact.ts';

const COLUMNS = 110;
const ROWS = 32;
const SCROLLBACK = 4000;
const SCREEN_LINES = 9;
const REPORT_EVERY = 400;
/** A program is considered at rest after this long without output. */
const QUIET = 4000;
/** An agent that stops this early failed to start: its window stays so that the reason can be read. */
const FAILED_START = 8000;
/** Start of Claude Code's prompt line, and of the example it holds in a new conversation. */
const PROMPT = '❯';
const EXAMPLE = /^Try "/;
/** What Claude Code writes under its prompt while it listens. */
const LISTENING = /● REC|listening…/;

interface Options {
  agent: string;
  command: string[];
  cwd: string;
  /** Session shown by this terminal, when it is known from the start. */
  key?: string;
}

/** One agent running in the cockpit, in a real terminal. */
export class AgentTerminal {
  readonly id = randomUUID();
  readonly agent: string;
  readonly cwd: string;
  readonly startedAt = Date.now();
  key: string;
  listening = false;
  /** Set when the program stopped right after it was started. */
  failed = false;
  readonly #pty: IPty;
  readonly #screen = new headless.Terminal({
    cols: COLUMNS,
    rows: ROWS,
    scrollback: SCROLLBACK,
    allowProposedApi: true,
  });
  readonly #serializer = new serializeAddon.SerializeAddon();
  readonly #viewers = new Set<(data: string) => void>();
  readonly #onChange: () => void;
  #reporting?: NodeJS.Timeout;
  #quieting?: NodeJS.Timeout;
  #lastOutput = Date.now();

  constructor(options: Options, onChange: () => void, onExit: () => void) {
    this.agent = options.agent;
    this.cwd = options.cwd;
    this.key = options.key ?? `${options.agent}:${this.id}`;
    this.#onChange = onChange;
    this.#screen.loadAddon(this.#serializer);
    const [command = '', ...args] = options.command;
    this.#pty = spawn(command, args, {
      name: 'xterm-256color',
      cols: COLUMNS,
      rows: ROWS,
      cwd: options.cwd,
      env: { ...agentEnv(), COLORTERM: 'truecolor' },
    });
    this.#pty.onData((data) => this.#receive(data));
    this.#pty.onExit(({ exitCode }) => {
      clearTimeout(this.#reporting);
      clearTimeout(this.#quieting);
      this.listening = false;
      this.failed = exitCode !== 0 && Date.now() - this.startedAt < FAILED_START;
      onExit();
    });
  }

  get active(): boolean {
    return !this.failed && Date.now() - this.#lastOutput < QUIET;
  }

  get lastOutput(): number {
    return this.#lastOutput;
  }

  write(data: string): void {
    if (!this.failed) this.#pty.write(data);
  }

  /** Types a message as a paste, so that its line breaks do not send it in pieces, then sends it. */
  send(text: string): void {
    // eslint-disable-next-line no-control-regex -- keys hidden in a pasted text must not reach the agent
    const safe = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    this.write(`\u001b[200~${safe}\u001b[201~`);
    setTimeout(() => this.write('\r'), 150);
  }

  resize(columns: number, rows: number): void {
    if (this.failed) return;
    this.#pty.resize(columns, rows);
    this.#screen.resize(columns, rows);
  }

  /** Streams the output to a viewer, starting with what is on screen. */
  view(onData: (data: string) => void): () => void {
    onData(this.#serializer.serialize());
    this.#viewers.add(onData);
    return () => this.#viewers.delete(onData);
  }

  /** Last lines on screen that hold text. */
  lines(): string[] {
    const buffer = this.#screen.buffer.active;
    const lines: string[] = [];
    for (let row = buffer.baseY + this.#screen.rows - 1; row >= 0 && lines.length < SCREEN_LINES; row--) {
      const line = buffer.getLine(row)?.translateToString(true) ?? '';
      if (/[\p{L}\p{N}]/u.test(line)) lines.unshift(redact(line));
    }
    return lines;
  }

  /**
   * Message Claude Code proposes in its empty prompt, shown dimmed. The example it shows in a new
   * conversation is left out.
   */
  suggestion(): string | undefined {
    const buffer = this.#screen.buffer.active;
    for (let row = buffer.length - 1; row >= buffer.baseY; row--) {
      const line = buffer.getLine(row);
      if (line?.getCell(0)?.getChars() !== PROMPT || !line.getCell(2)?.isDim()) continue;
      let text = line.translateToString(true).slice(2);
      for (let next = row + 1; next < buffer.length; next++) {
        const more = buffer.getLine(next);
        if (!more?.getCell(2)?.isDim()) break;
        text += ` ${more.translateToString(true).trim()}`;
      }
      return EXAMPLE.test(text) ? undefined : redact(text.trim());
    }
    return undefined;
  }

  kill(): void {
    this.#viewers.clear();
    if (!this.failed) this.#pty.kill();
  }

  #receive(data: string): void {
    this.#lastOutput = Date.now();
    this.#screen.write(data);
    for (const viewer of this.#viewers) viewer(data);
    this.#reporting ??= setTimeout(() => {
      this.#reporting = undefined;
      this.listening = LISTENING.test(this.lines().join('\n'));
      this.#onChange();
    }, REPORT_EVERY);
    clearTimeout(this.#quieting);
    this.#quieting = setTimeout(() => this.#onChange(), QUIET + 100);
  }
}

/** The agents running in the cockpit. They keep running when the page is closed. */
export class Terminals {
  readonly #terminals = new Map<string, AgentTerminal>();
  readonly #onChange: (terminal: AgentTerminal) => void;
  readonly #onClose: (terminal: AgentTerminal) => void;

  constructor(onChange: (terminal: AgentTerminal) => void, onClose: (terminal: AgentTerminal) => void) {
    this.#onChange = onChange;
    this.#onClose = onClose;
  }

  start(options: Options): AgentTerminal {
    const terminal: AgentTerminal = new AgentTerminal(
      options,
      () => this.#onChange(terminal),
      () => {
        if (terminal.failed) this.#onChange(terminal);
        else this.close(terminal.id);
      },
    );
    this.#terminals.set(terminal.id, terminal);
    this.#onChange(terminal);
    return terminal;
  }

  get(id: string): AgentTerminal | undefined {
    return this.#terminals.get(id);
  }

  forKey(key: string): AgentTerminal | undefined {
    return this.all().find((terminal) => terminal.key === key);
  }

  all(): AgentTerminal[] {
    return [...this.#terminals.values()];
  }

  close(id: string): void {
    const terminal = this.#terminals.get(id);
    if (!terminal || !this.#terminals.delete(id)) return;
    terminal.kill();
    this.#onClose(terminal);
  }

  closeAll(): void {
    for (const { id } of this.all()) this.close(id);
  }
}
