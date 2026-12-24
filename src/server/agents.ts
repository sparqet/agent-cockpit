import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Agent } from '../shared/types.ts';
import type { Config } from './config.ts';
import { agentEnv } from './lib/env.ts';
import { run } from './lib/run.ts';
import { asObject } from './lib/values.ts';

export interface AgentProgram {
  id: string;
  name: string;
  command: string[];
  /** Arguments that start a conversation with a first message, when the program has any. */
  prompt?: (text: string) => string[];
  /** Arguments that resume a conversation. */
  resume?: (id: string) => string[];
  login?: string[];
  install?: string;
}

/** A message that starts with a dash would be read as an option. */
const positional = (text: string) => [text.startsWith('-') ? ` ${text}` : text];

const BUILT_IN: AgentProgram[] = [
  {
    id: 'claude',
    name: 'Claude',
    command: ['claude'],
    prompt: positional,
    resume: (id) => ['--resume', id],
    login: ['claude', 'auth', 'login'],
    install: 'curl -fsSL https://claude.ai/install.sh | bash',
  },
  {
    id: 'codex',
    name: 'Codex',
    command: ['codex'],
    prompt: positional,
    resume: (id) => ['resume', id],
    login: ['codex', 'login'],
    install: 'npm install -g @openai/codex',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    command: ['gemini'],
    prompt: (text) => ['-i', text],
    install: 'npm install -g @google/gemini-cli',
  },
  { id: 'amp', name: 'Amp', command: ['amp'], install: 'npm install -g @sourcegraph/amp' },
  { id: 'opencode', name: 'OpenCode', command: ['opencode'], install: 'npm install -g opencode-ai' },
  { id: 'copilot', name: 'Copilot', command: ['copilot'], install: 'npm install -g @github/copilot' },
  { id: 'cursor', name: 'Cursor', command: ['cursor-agent'] },
];

export function programs(config: Config): AgentProgram[] {
  const custom = config.agents.filter((agent) => !BUILT_IN.some((known) => known.id === agent.id));
  return [...BUILT_IN, ...custom];
}

export function isInstalled(command: string): boolean {
  if (command.includes('/')) return existsSync(command);
  return (agentEnv().PATH ?? '').split(delimiter).some((folder) => {
    try {
      accessSync(join(folder, command), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

export type ClaudeSignIn = 'subscription' | 'none' | 'billed';

/** How Claude Code is signed in. Only a subscription is accepted: anything else could be billed. */
export async function claudeSignIn(): Promise<ClaudeSignIn> {
  const { stdout } = await run('claude', ['auth', 'status']);
  try {
    const status = asObject(JSON.parse(stdout));
    if (status?.loggedIn !== true) return 'none';
    return status.authMethod === 'claude.ai' || status.authMethod === 'oauth_token'
      ? 'subscription'
      : 'billed';
  } catch {
    return 'none';
  }
}

/** Agents offered in the interface: the installed ones, then the ones that could be. */
export async function listAgents(config: Config): Promise<Agent[]> {
  const agents = programs(config).map(({ id, name, command, prompt, install }): Agent => ({
    id,
    name,
    installed: isInstalled(command[0] ?? ''),
    signedIn: true,
    takesPrompt: prompt !== undefined,
    install,
  }));
  const claude = agents.find((agent) => agent.id === 'claude');
  if (claude?.installed) {
    const signIn = await claudeSignIn();
    claude.signedIn = signIn === 'subscription';
    if (signIn === 'billed')
      claude.note = 'Claude Code est relié à une clé API facturée, pas à ton abonnement.';
  }
  return agents.sort((a, b) => Number(b.installed) - Number(a.installed));
}

/** Command of the Capy MCP server: the configured one, or the one of the Capy skill. */
export function capyCommand(config: Config): string[] | undefined {
  if (config.capy !== undefined) return config.capy ?? undefined;
  const script = join(homedir(), '.claude', 'skills', 'capy', 'capy.py');
  return existsSync(script) ? ['/usr/bin/python3', '-I', script, 'mcp'] : undefined;
}
