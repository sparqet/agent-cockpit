import { basename } from 'node:path';
import { oneLine } from '../../lib/redact.ts';
import { asArray, asString, type Json } from '../../lib/values.ts';

/** Tools whose effect is shown elsewhere in the window. */
export const SILENT_TOOLS = new Set([
  'mcp__ccd_turn__update_plan',
  'mcp__ccd_turn__wrap_up',
  'TodoWrite',
  'TaskCreate',
  'TaskUpdate',
  'ToolSearch',
]);

const NAMES: Record<string, string> = {
  Bash: 'Terminal',
  Agent: 'Sous-agent',
  Skill: 'Compétence',
  Claude_Browser: 'Navigateur',
  'claude-in-chrome': 'Chrome',
  'computer-use': 'Ordinateur',
  Claude_Code_iOS_Simulator: 'Simulateur iPhone',
  'claude-artifacts': 'Artifacts',
  terminal: 'Terminal',
  memory: 'Mémoire',
  visualize: 'Visuel',
  capy: 'Capy',
};

/** Name of a tool, or of the server that offers it, as a person would say it. */
export function toolName(name: string): string {
  const server = /^mcp__(.+?)__/.exec(name)?.[1] ?? name;
  if (NAMES[server]) return NAMES[server];
  if (server.startsWith('ccd_')) return 'Claude Desktop';
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(server) ? 'Connecteur' : server.replaceAll('_', ' ');
}

/** What an action means to a person; nothing when only its raw command is known. */
export function described(name: string, input: Json): string | undefined {
  const file = asString(input.file_path);
  if (file && name === 'Read') return `Lit ${basename(file)}`;
  if (file) return `Modifie ${basename(file)}`;
  if (name === 'WebSearch') return `Cherche « ${oneLine(String(input.query), 80)} »`;
  if (name === 'Skill') return `Suit la compétence ${asString(input.skill) ?? ''}`.trim();
  if (name === 'TaskStop') return 'Arrête une tâche de fond';
  if (name === 'SendUserFile') {
    return `Envoie ${asArray(input.files)
      .map((path) => basename(String(path)))
      .join(', ')}`;
  }
  const steps = asArray(input.actions).length;
  if (name.endsWith('__browser_batch')) return `${toolName(name)} : ${steps} action${steps > 1 ? 's' : ''}`;
  const text = asString(input.description) ?? asString(input.summary) ?? asString(input.action_summary);
  return text && oneLine(text, 120);
}

/** One line for any action, the most readable one its input allows. */
export function toolSummary(name: string, input: Json): string {
  const known = described(name, input);
  if (known) return known;
  const fields = ['path', 'command', 'query', 'pattern', 'url', 'title', 'text'];
  const field = fields.find((candidate) => asString(input[candidate]));
  if (field) return oneLine(String(input[field]), 160);
  const step = name.startsWith('mcp__') ? name.split('__').at(-1)?.replaceAll('_', ' ') : undefined;
  const action = asString(input.action)?.replaceAll('_', ' ') ?? step;
  return action ? `${toolName(name)} : ${action}` : toolName(name);
}
