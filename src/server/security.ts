import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const COOKIE = 'cockpit';
const YEAR = 365 * 24 * 60 * 60;

function sameSecret(given: string | undefined, expected: string): boolean {
  const [a, b] = [Buffer.from(given ?? ''), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookie(request: FastifyRequest): string | undefined {
  const pairs = (request.headers.cookie ?? '').split(';').map((pair) => pair.trim().split('='));
  return pairs.find(([name]) => name === COOKIE)?.[1];
}

/**
 * The cockpit can type in terminals, so being on this machine is not enough to use it.
 *
 * - The Host check stops a website that resolves its own name to 127.0.0.1.
 * - The Origin check stops requests and sockets opened by another site.
 * - The cookie stops other programs and other accounts of this computer. It is set by the link the
 *   launcher opens, which holds the token.
 */
export function protect(app: FastifyInstance, token: string, port: number): void {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  app.addHook('onRequest', async (request, reply) => {
    const { host, origin } = request.headers;
    if (!host || !hosts.has(host)) return reply.code(403).send({ error: 'Hôte refusé' });
    if (origin && !hosts.has(origin.replace(/^http:\/\//, ''))) {
      return reply.code(403).send({ error: 'Origine refusée' });
    }
    const { pathname, searchParams } = new URL(request.url, 'http://cockpit');
    if (pathname === '/' && searchParams.has('token')) {
      if (!sameSecret(searchParams.get('token') ?? undefined, token))
        return reply.code(403).send('Lien refusé');
      const attributes = `HttpOnly; SameSite=Strict; Path=/; Max-Age=${YEAR}`;
      return reply.header('set-cookie', `${COOKIE}=${token}; ${attributes}`).redirect('/');
    }
    if (!sameSecret(cookie(request), token)) {
      const message = 'Ouvre le cockpit avec la commande « agent-cockpit ».';
      return reply.code(401).type('text/plain; charset=utf-8').send(message);
    }
  });
}
