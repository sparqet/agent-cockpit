import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentEnv } from '../src/server/lib/env.ts';
import { oneLine, plain, redact } from '../src/server/lib/redact.ts';
import { projectName, repoName } from '../src/server/projects.ts';

test('secrets are masked', () => {
  const secrets = [
    'sk-ant-api03-abcdefghijklmnop',
    `ghp_${'a'.repeat(36)}`,
    'Bearer abcdefghijklmnopqrstuvwxyz',
    'postgres://admin:hunter22@db/app',
    'API_KEY=abcdef123456',
    '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
  ];
  for (const secret of secrets) assert.notEqual(redact(secret), secret);
  assert.equal(redact('The password field is empty'), 'The password field is empty');
});

test('markdown is flattened for small places', () => {
  assert.equal(oneLine(plain('## Title\n- **a** [link](https://x.y)\n')), 'Title • a link');
});

test('agents never receive an API key or the settings of a surrounding session', () => {
  const env = agentEnv({
    PATH: '/bin',
    HOME: '/home',
    ANTHROPIC_API_KEY: 'x',
    OPENAI_API_KEY: 'x',
    CLAUDECODE: '1',
    CLAUDE_CODE_OAUTH_TOKEN: 'x',
    CLAUDE_CONFIG_DIR: '/c',
  });
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_CONFIG_DIR', 'HOME', 'PATH']);
});

test('a project is named after its repository', () => {
  const config = (url: string) => `[core]\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs`;
  assert.equal(repoName(config('git@github.com:team/app.git')), 'app');
  assert.equal(repoName(config('https://github.com/team/app')), 'app');
  assert.equal(repoName('[core]\n'), undefined);
  assert.equal(projectName('/nowhere/app/.claude/worktrees/x'), 'app');
  assert.equal(projectName(undefined, 'team/api'), 'api');
});
