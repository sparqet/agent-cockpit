import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Session } from '../shared/types.ts';
import { claudeSignIn, isInstalled, listAgents, programs, type AgentProgram } from './agents.ts';
import type { ConfigFile, Paths } from './config.ts';
import type { Hub, MarksPatch } from './hub.ts';
import { errorText, Refusal } from './lib/errors.ts';
import { run } from './lib/run.ts';
import { asObject, asString } from './lib/values.ts';
import type { CapySource } from './sources/capy/source.ts';
import { sessionKey } from './sources/source.ts';
import { cloudIdIn, cloudLink, sendToCloud, type CloudSource } from './sources/claude/cloud.ts';
import type { ClaudeSource } from './sources/claude/source.ts';
import { desktopLink, typeInDesktop } from './sources/claude/type-in-desktop.ts';
import { oneLine } from './lib/redact.ts';
import { Scribe } from './scribe.ts';
import { Waits } from './waits.ts';
import { REMOTE_CONTROL, type AgentTerminal, type Terminals } from './terminals.ts';
import { speak, t, type Locale } from '../shared/texts/index.ts';
import { systemLanguages } from './language.ts';
import type { Source } from './sources/source.ts';

const ESCAPE = '\u001b';
/** How many folders are tried to start the Claude Code that listens: it asks nothing where it already ran. */
const TRUSTED_FOLDERS = 6;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function featureName(text: string): string {
  const name = oneLine(text, 40);
  if (!name) throw new Refusal(t.refused.featureName);
  return name;
}

const isSameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/** Everything the user can ask for from the interface. */
const MAX_TITLE = 80;

export class Actions {
  readonly #config: ConfigFile;
  readonly #paths: Paths;
  readonly #hub: Hub;
  readonly #terminals: Terminals;
  readonly #claude: ClaudeSource;
  readonly #capy?: CapySource;
  readonly #cloud?: CloudSource;
  readonly #sources: Source[];
  readonly #scribe: Scribe;
  /** The messages that leave by themselves, and the sessions put off. */
  readonly waits: Waits;

  constructor(deps: {
    config: ConfigFile;
    paths: Paths;
    hub: Hub;
    terminals: Terminals;
    claude: ClaudeSource;
    capy?: CapySource;
    cloud?: CloudSource;
    /** Everything that reports sessions, to have them told again in another language. */
    sources: Source[];
    /** Tells the user, wherever they are, something about a session. */
    tell?: (session: Session, text: string) => void;
    /** How long an agent rests before what waits for it goes on, and how long the cockpit takes to know. */
    rests?: number;
    starts?: number;
  }) {
    this.#config = deps.config;
    this.#paths = deps.paths;
    this.#hub = deps.hub;
    this.#terminals = deps.terminals;
    this.#claude = deps.claude;
    this.#capy = deps.capy;
    this.#cloud = deps.cloud;
    this.#sources = deps.sources;
    this.waits = new Waits({
      hub: deps.hub,
      send: (key, text) => this.#send(key, text),
      isFree: async ({ agent, id }) => {
        const status = agent === 'claude' ? await this.#claude.liveStatus(id) : undefined;
        return status !== 'busy' && status !== 'waiting';
      },
      tell: deps.tell,
      rests: deps.rests,
      starts: deps.starts,
    });
    this.#scribe = new Scribe({
      folder: join(deps.paths.data, 'scribe'),
      newId: randomUUID,
      onSession: (id) => deps.claude.hide(id),
      command: async (id) => {
        // Held, the key records and the words wait in the prompt; no tool and no server: it only listens.
        const settings = {
          voice: { enabled: true, mode: 'hold', autoSubmit: false },
          ...(await this.#language()),
        };
        const options = ['--strict-mcp-config', '--tools', '', '--settings', JSON.stringify(settings)];
        return [...this.#program('claude').command, ...options, '--session-id', id];
      },
    });
  }

  async readUserHooks(): Promise<void> {
    const { suggestions, standing } = this.#claude;
    this.#hub.setMeta({ suggestions: await suggestions.hook.isOn(), standing: await standing.isOn() });
  }

  /** Lets every Claude session pass on its suggestions, through a hook in the user's settings. */
  async setSuggestions(enabled: boolean): Promise<void> {
    await this.#claude.suggestions.hook.turn(enabled);
    await this.readUserHooks();
  }

  /** Has every Claude session say where it stands, through a hook in the user's settings. */
  async setStanding(enabled: boolean): Promise<void> {
    await this.#claude.standing.turn(enabled);
    await this.readUserHooks();
  }

  async refreshAgents(): Promise<void> {
    const [local, capy] = await Promise.all([listAgents(this.#config.value), this.#capy?.describe()]);
    const agents = capy ? [...local, capy] : local;
    this.#hub.setMeta({ agents: agents.sort((a, b) => Number(b.installed) - Number(a.installed)) });
  }

  /** Starts a new agent in a folder, under a feature if one is named. Returns the key of its window. */
  async start(agent: string, cwd: string, prompt: string, feature?: string): Promise<string> {
    // Made sure of first: an agent that started must not be told of as one that did not.
    if (feature !== undefined) featureName(feature);
    const key = await this.#start(agent, cwd, prompt);
    if (feature !== undefined) this.#file(key, feature);
    return key;
  }

  async #start(agent: string, cwd: string, prompt: string): Promise<string> {
    const text = prompt.trim();
    if (agent === this.#capy?.agent) {
      if (!text) throw new Refusal(t.capy.needsRequest);
      const id = await this.#capy.open(cwd, text).catch((error: unknown) => {
        // Capy says why itself: no machine chosen for new threads, no credits left.
        throw new Refusal(t.capy.notOpened(oneLine(errorText(error), 300)));
      });
      return sessionKey(agent, id);
    }
    const program = this.#program(agent);
    const first = text && program.prompt ? program.prompt(text) : [];
    if (agent !== 'claude') return this.#run(program, first, cwd).key;
    await this.#requireSubscription();
    const id = randomUUID();
    const args = [
      ...(await this.#claudeOptions(oneLine(text, 60) || 'Agent Cockpit')),
      '--session-id',
      id,
      ...first,
    ];
    return this.#run(program, args, cwd, `claude:${id}`).key;
  }

  /** Opens the agent's own sign-in, in a window of the cockpit. The cockpit never sees credentials. */
  signIn(agent: string): string {
    const program = this.#program(agent);
    if (!program.login) throw new Refusal(t.refused.signInElsewhere(program.name));
    const terminal = this.#terminals.start({ agent, command: program.login, cwd: this.#paths.data });
    return terminal.key;
  }

  /** Sends a message of the user. Returns the key of the window where the answer appears. */
  async send(key: string, text: string): Promise<string> {
    const target = await this.#send(key, text);
    // Writing to a session that was put off is coming back to it.
    if (this.#hub.session(key)?.later) this.#hub.mark(key, { later: null });
    return target;
  }

  async #send(key: string, text: string): Promise<string> {
    const target = await this.#deliver(key, text);
    // Nothing tells when a cloud session takes a message up.
    if (this.#hub.session(target)?.reach !== 'cloud') this.#hub.sent(target);
    return target;
  }

  async #deliver(key: string, text: string): Promise<string> {
    const session = this.#session(key);
    const message = text.trim();
    if (!message) throw new Refusal(t.refused.emptyMessage);
    if (session.reach === 'remote' && this.#capy) {
      await this.#capy.send(session.id, message);
      return key;
    }
    if (session.reach === 'cloud') {
      await this.#leaveInCloud(session, message);
      return key;
    }
    if (session.reach === 'direct') {
      const terminal = await this.#readyTerminal(session);
      terminal.send(message);
      return key;
    }
    if (session.reach === 'desktop') {
      const appId = this.#claude.desktopId(session.id);
      if (!appId) throw new Refusal(t.refused.unknownToDesktop);
      await typeInDesktop({ appId, title: session.title }, message);
      return key;
    }
    return (await this.#continue(session, message)).key;
  }

  /**
   * Names a session. Claude's own command renames it where it lives, so that Claude's applications show the
   * same name; it runs on the user's computer and calls no model. Other sessions are named here only.
   */
  async rename(key: string, name: string): Promise<void> {
    const session = this.#session(key);
    const title = name
      .replace(/\s+/g, ' ')
      .trim()
      // A name that starts like a command would be run as one.
      .replace(/^[/\s]+/, '')
      .slice(0, MAX_TITLE);
    if (!title) throw new Refusal(t.refused.sessionName);
    const appId = session.agent === 'claude' ? this.#claude.desktopId(session.id) : undefined;
    if (session.reach === 'desktop' && appId) {
      await typeInDesktop({ appId, title: session.title }, `/rename ${title}`);
    } else if (session.agent === 'claude' && session.reach === 'direct') {
      (await this.#readyTerminal(session)).send(`/rename ${title}`);
    } else {
      this.#hub.setTitle(key, title);
      return;
    }
    this.#hub.setTitle(key, undefined);
  }

  /**
   * Turns the microphone on for a message to a session, with Claude Code's own dictation. The words stay in the
   * cockpit until the user sends them.
   */
  async listen(key: string): Promise<void> {
    const session = this.#session(key);
    if (!(await isInstalled(this.#program('claude').command[0] ?? ''))) {
      throw new Refusal(t.refused.noVoice);
    }
    await this.#requireSubscription();
    const others = this.#hub
      .state()
      .sessions.filter(({ agent }) => agent === 'claude')
      .sort((a, b) => b.lastAt - a.lastAt)
      .map(({ cwd }) => cwd);
    const folders = [session.cwd, ...others].filter((cwd): cwd is string => Boolean(cwd));
    await this.#scribe.listen([...new Set(folders)].slice(0, TRUSTED_FOLDERS));
  }

  /** Remembers which cloud session a window stands for, from its id or its address. */
  linkCloud(key: string, address: string): void {
    const id = cloudIdIn(address);
    if (this.#session(key).reach !== 'cloud' || !id) throw new Refusal(t.refused.cloudAddress);
    this.#hub.setCloudId(key, id);
  }

  async #leaveInCloud({ cloudId }: Session, message: string): Promise<void> {
    if (!cloudId) throw new Refusal(t.refused.cloudAddress);
    await this.#requireSubscription();
    const { error, unsure } = await sendToCloud(cloudId, message);
    if (unsure) throw new Refusal(t.refused.cloudUnsure);
    if (error !== undefined) throw new Refusal(t.refused.cloudRefused(oneLine(error, 300)));
    this.#cloud?.refresh();
  }

  /** Turns the microphone off and gives what was said. */
  heard(): Promise<string> {
    return this.#scribe.heard();
  }

  /** Turns the microphone off and drops what was said. */
  async stopListening(): Promise<void> {
    await this.#scribe.quiet();
  }

  /** Ends what goes on by itself, before the cockpit stops. */
  close(): void {
    this.waits.stop();
    this.#scribe.stop();
  }

  /** Resumes a session in a terminal of the cockpit, without sending anything. */
  async resume(key: string): Promise<string> {
    const session = this.#session(key);
    return (this.#terminals.forKey(key) ?? (await this.#continue(session))).key;
  }

  async interrupt(key: string): Promise<void> {
    const session = this.#session(key);
    if (session.reach === 'remote') await this.#capy?.interrupt(session.id);
    else if (session.canInterrupt) this.#terminals.forKey(key)?.write(ESCAPE);
  }

  /** Refuses while an agent started here is at work or waits for an answer: stopping would cut it. */
  async requireNoWork(): Promise<void> {
    for (const session of this.#hub.state().sessions) {
      if (!session.terminal) continue;
      const status = session.agent === 'claude' && (await this.#claude.liveStatus(session.id));
      if (session.status === 'working' || status === 'busy' || status === 'waiting') {
        throw new Refusal(t.refused.notFinished(session.title));
      }
    }
  }

  /** Stops the agent of a window; its conversation stays and can be resumed. */
  stop(key: string): void {
    const terminal = this.#terminals.forKey(key);
    if (terminal) this.#terminals.close(terminal.id);
  }

  /** Shows a session in Claude Desktop, which takes over the ones that run here. */
  async open(key: string): Promise<void> {
    const session = this.#session(key);
    if (!session.canOpen) throw new Refusal(t.refused.cannotOpen);
    if (session.reach === 'cloud') {
      const { ok } = await run('open', [cloudLink(session.cloudId)]);
      if (!ok) throw new Refusal(t.refused.cannotOpen);
      return;
    }
    const terminal = this.#terminals.forKey(key);
    if (terminal && !terminal.shared) await this.#release(session, terminal);
    const appId = this.#claude.desktopId(session.id);
    // A session that the app has never shown is brought in with the link Claude Code itself uses.
    const link = appId ? desktopLink(appId) : `claude://resume?session=${encodeURIComponent(session.id)}`;
    const { ok } = await run('open', [link]);
    if (!ok) throw new Refusal(t.refused.desktopDidNotOpen);
  }

  /** Changes the language of the cockpit, sessions included: each source tells them again. */
  setLocale(locale: Locale): void {
    this.#config.update({ locale });
    speak(locale);
    for (const source of this.#sources) source.retell();
    this.#hub.retell();
    this.#hub.setMeta({ locale });
    void this.refreshAgents();
  }

  setSharing(enabled: boolean): void {
    this.#config.update({ sharing: enabled });
    this.#hub.setMeta({ sharing: enabled });
  }

  /** Lets Claude's applications write in this session and the next ones. It restarts at once if it runs. */
  async share(key: string): Promise<void> {
    const session = this.#session(key);
    const terminal = this.#terminals.forKey(key);
    if (terminal && (await this.#claude.liveStatus(session.id)) !== 'idle') {
      throw new Refusal(t.refused.stillWorking);
    }
    this.setSharing(true);
    if (!terminal || terminal.shared) return;
    await this.#release(session, terminal);
    await this.#continue(session);
  }

  /** What the user decides about a window. A feature it names is made if needed; null takes the session out of its own. */
  mark(key: string, patch: MarksPatch): void {
    if (patch.feature === undefined) return this.#hub.mark(key, patch);
    this.#session(key);
    const { feature, ...others } = patch;
    this.#hub.mark(key, others);
    this.#file(key, feature);
  }

  #file(key: string, feature: string | null): void {
    this.#hub.mark(key, { feature: feature === null ? null : this.#featureNamed(feature) });
    this.#keepUsedFeatures();
  }

  /** Renames a feature. Given the name of another, it joins it. */
  renameFeature(from: string, to: string): void {
    const { features } = this.#config.value;
    const name = featureName(to);
    const other = features.find((known) => known.name !== from && isSameName(known.name, name));
    if (!other) {
      const renamed = features.map((known) => (known.name === from ? { ...known, name } : known));
      this.#config.update({ features: renamed });
    }
    this.#hub.renameFeature(from, other?.name ?? name);
    this.#keepUsedFeatures();
  }

  #featureNamed(text: string): string {
    const { features } = this.#config.value;
    const name = featureName(text);
    const known = features.find((feature) => isSameName(feature.name, name));
    if (known) return known.name;
    // The first free colour, so that two features are told apart as long as possible.
    let color = 0;
    while (features.some((feature) => feature.color === color)) color += 1;
    this.#config.update({ features: [...features, { name, color }] });
    return name;
  }

  #keepUsedFeatures(): void {
    const used = this.#hub.usedFeatures();
    this.#config.update({ features: this.#config.value.features.filter(({ name }) => used.has(name)) });
    this.#hub.setMeta({ features: this.#config.value.features });
  }

  setNotifications(enabled: boolean): void {
    this.#config.update({ notifications: enabled });
    this.#hub.setMeta({ notifications: enabled });
  }

  // Building blocks

  #session(key: string): Session {
    const session = this.#hub.session(key);
    if (!session) throw new Refusal(t.refused.gone);
    return session;
  }

  #program(agent: string): AgentProgram {
    const program = programs(this.#config.value).find((candidate) => candidate.id === agent);
    if (!program) throw new Refusal(t.refused.unknownAgent);
    if (!isInstalled(program.command[0] ?? '')) throw new Refusal(t.refused.notInstalled(program.name));
    return program;
  }

  #run(program: AgentProgram, args: string[], cwd: string, key?: string): AgentTerminal {
    if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
      throw new Refusal(t.refused.noFolder(cwd));
    }
    return this.#terminals.start({ agent: program.id, command: [...program.command, ...args], cwd, key });
  }

  /** Continues a session that nobody holds, in a terminal of the cockpit. */
  async #continue(session: Session, message?: string): Promise<AgentTerminal> {
    const program = this.#program(session.agent);
    if (!program.resume || !session.cwd) throw new Refusal(t.refused.cannotResume);
    const first = message && program.prompt ? program.prompt(message) : [];
    if (session.agent !== 'claude') {
      if (session.reach !== 'resume') throw new Refusal(t.refused.useTerminal);
      return this.#run(program, [...program.resume(session.id), ...first], session.cwd, session.key);
    }
    await this.#requireSubscription();
    const options = await this.#claudeOptions(session.title);
    const resume = program.resume(session.id);
    // Two processes writing one conversation lose messages: check again who holds it.
    if ((await this.#claude.liveStatus(session.id)) !== undefined) {
      throw new Refusal(t.refused.openElsewhere);
    }
    return this.#run(program, [...options, ...resume, ...first], session.cwd, session.key);
  }

  /** Stops the agent of a window and waits until nobody holds the conversation. */
  async #release(session: Session, terminal: AgentTerminal): Promise<void> {
    this.#terminals.close(terminal.id);
    for (let attempt = 0; await this.#claude.liveStatus(session.id); attempt++) {
      if (attempt === 10) throw new Refusal(t.refused.didNotStop);
      await sleep(300);
    }
  }

  async #requireSubscription(): Promise<void> {
    const signIn = await claudeSignIn();
    if (signIn === 'billed') {
      throw new Refusal(t.refused.billed);
    }
    if (signIn === 'none') throw new Refusal(t.refused.signInFirst);
  }

  /**
   * The language Claude Code answers and dictates in, for the windows of the cockpit only, when the user chose none
   * in Claude Code's own settings, which are not modified.
   */
  async #language(): Promise<{ language?: string }> {
    const own = await readFile(join(this.#paths.claude, 'settings.json'), 'utf8')
      .then((content) => asObject(JSON.parse(content)))
      .catch(() => undefined);
    if (asString(own?.language)) return {};
    const system = systemLanguages()[0]?.split('-')[0];
    const language = this.#config.value.language ?? system;
    return language && language !== 'en' ? { language } : {};
  }

  /** Passes suggestions on, and sharing if wanted, for the windows of the cockpit only. */
  async #claudeOptions(title: string): Promise<string[]> {
    const settings: Record<string, unknown> = {
      hooks: { SubagentStop: [this.#claude.suggestions.hook.entry] },
      ...(await this.#language()),
    };
    const sharing = this.#config.value.sharing ? [`${REMOTE_CONTROL}=${title}`] : [];
    return ['--settings', JSON.stringify(settings), ...sharing];
  }

  /** Terminal of a Claude session, refused while a prompt is open: Enter would answer it. */
  async #readyTerminal(session: Session): Promise<AgentTerminal> {
    const terminal = this.#terminals.forKey(session.key);
    const status = await this.#claude.liveStatus(session.id);
    if (!terminal || (status !== 'idle' && status !== 'busy')) {
      throw new Refusal(t.refused.preciseAnswer);
    }
    return terminal;
  }
}
