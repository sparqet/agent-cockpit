import type { FastifyInstance } from 'fastify';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/**
 * Serves the built interface from memory: an update replaces the files on disk while the server still
 * runs its own version, and the two must not be mixed.
 */
export function serveWeb(app: FastifyInstance, root: string): void {
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const body = readFileSync(file);
    const isPage = entry.name === 'index.html';
    app.get(isPage ? '/' : `/${relative(root, file)}`, (_request, reply) =>
      reply
        .type(TYPES[extname(file)] ?? 'application/octet-stream')
        .header('cache-control', isPage ? 'no-store' : 'max-age=31536000, immutable')
        .send(body),
    );
  }
}
