import { basename } from 'node:path';
import { oneLine } from '../../lib/redact.ts';
import { asArray, asString, type Json } from '../../lib/values.ts';
import { t } from '../../../shared/texts/index.ts';

/** How Claude sums up its turn: in Claude Desktop, and in the cloud. */
export const WRAP_UPS = new Set(['mcp__ccd_turn__wrap_up', 'WrapUp']);

/** Tools whose effect is shown elsewhere in the window, or that say nothing of the work. */
export const SILENT_TOOLS = new Set([
  ...WRAP_UPS,
  'mcp__ccd_turn__update_plan',
  'ReadNotifications',
  'TodoWrite',
  'TaskCreate',
  'TaskUpdate',
  'ToolSearch',
]);

const NAMES: Record<string, () => string> = {
  Bash: () => t.tools.terminal,
  Agent: () => t.tools.subAgent,
  Skill: () => t.tools.skill,
  Claude_Browser: () => t.tools.browser,
  'claude-in-chrome': () => 'Chrome',
  'computer-use': () => t.tools.computer,
  Claude_Code_iOS_Simulator: () => t.tools.simulator,
  'claude-artifacts': () => 'Artifacts',
  terminal: () => t.tools.terminal,
  memory: () => t.tools.memory,
  visualize: () => t.tools.visual,
  capy: () => 'Capy',
};

/** Name of a tool, or of the server that offers it, as a person would say it. */
export function toolName(name: string): string {
  const server = /^mcp__(.+?)__/.exec(name)?.[1] ?? name;
  const known = NAMES[server]?.();
  if (known) return known;
  if (server.startsWith('ccd_')) return 'Claude Desktop';
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(server) ? t.tools.connector : server.replaceAll('_', ' ');
}

/** What an action means to a person; nothing when only its raw command is known. */
export function described(name: string, input: Json): string | undefined {
  const file = asString(input.file_path);
  if (file && name === 'Read') return t.tools.reads(basename(file));
  if (file) return t.tools.edits(basename(file));
  if (name === 'WebSearch') return t.tools.searches(oneLine(String(input.query), 80));
  if (name === 'Skill') return t.tools.followsSkill(asString(input.skill) ?? '');
  if (name === 'TaskStop') return t.tools.stopsTask;
  if (name === 'SendUserFile') {
    const files = asArray(input.files).map((path) => basename(String(path)));
    return t.tools.sends(files.join(', '));
  }
  const steps = asArray(input.actions).length;
  if (name.endsWith('__browser_batch')) return t.tools.steps(toolName(name), steps);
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
  return action ? t.tools.does(toolName(name), action) : toolName(name);
}
