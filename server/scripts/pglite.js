// Local Postgres for development and tests: PGlite (Postgres in WebAssembly) with pgvector,
// exposed on a TCP port so the normal `pg` driver connects to it. No install needed.
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export async function startPglite({ port = 54329, dataDir } = {}) {
  const db = await PGlite.create({ dataDir, extensions: { vector, pgcrypto } });
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
  await server.start();
  return { url: `postgres://postgres@127.0.0.1:${port}/postgres`, stop: async () => { await server.stop(); await db.close(); } };
}
