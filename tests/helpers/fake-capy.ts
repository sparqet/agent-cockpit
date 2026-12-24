import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

/**
 * Stands in for the user's Capy MCP server: answers each tool with the text written for it in a file, and
 * notes the calls it received in another.
 */
const [answersFile = '', callsFile = ''] = process.argv.slice(2);

function answer(name: string, args: Record<string, unknown>): string {
  const answers = JSON.parse(readFileSync(answersFile, 'utf8')) as Record<string, string>;
  const specific = [name, args.thread, args.tools === true ? 'tools' : undefined].filter(Boolean).join(' ');
  return answers[specific] ?? answers[name] ?? '(nothing)';
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const {
    id,
    method,
    params = {},
  } = JSON.parse(line) as {
    id?: number;
    method: string;
    params?: { protocolVersion?: string; name?: string; arguments?: Record<string, unknown> };
  };
  if (id === undefined) return;
  let result: unknown = {};
  if (method === 'initialize') {
    result = {
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'capy', version: '1.0.0' },
    };
  } else if (method === 'tools/call') {
    const { name = '', arguments: args = {} } = params;
    appendFileSync(callsFile, `${JSON.stringify([name, args])}\n`);
    result = { content: [{ type: 'text', text: answer(name, args) }] };
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
});
