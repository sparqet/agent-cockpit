import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { agentEnv } from './env.ts';
import { contentText } from './values.ts';

/** Calls the tools of a local MCP server, started on first use and restarted if it stops. */
export class McpToolbox {
  readonly #command: string[];
  #client?: Promise<Client>;

  constructor(command: string[]) {
    this.#command = command;
  }

  async call(tool: string, args: Record<string, unknown>): Promise<string> {
    this.#client ??= this.#connect();
    const client = await this.#client.catch((error: unknown) => {
      this.#client = undefined;
      throw error;
    });
    const result = await client.callTool({ name: tool, arguments: args });
    const text = contentText(result.content);
    if (result.isError === true) throw new Error(text || `${tool} failed`);
    return text;
  }

  async close(): Promise<void> {
    const client = await this.#client?.catch(() => undefined);
    await client?.close();
  }

  async #connect(): Promise<Client> {
    const [command = '', ...args] = this.#command;
    const client = new Client({ name: 'agent-cockpit', version: '0.1.0' });
    client.onclose = () => {
      this.#client = undefined;
    };
    await client.connect(new StdioClientTransport({ command, args, env: agentEnv(), stderr: 'ignore' }));
    return client;
  }
}
