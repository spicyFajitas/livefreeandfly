import { createServer, get } from 'node:http';
import { chmodSync, rmSync } from 'node:fs';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';

const socketPath = '/tmp/cabin-backup.sock';
export function serveBackup(pg) {
  rmSync(socketPath, { force: true });
  return createServer(async (_req, res) => {
    try {
      const dump = await pgDump({
        pg,
        args: ['--data-only', '--column-inserts', '--schema=public', '--schema=auth'],
      });
      res.end(Buffer.from(await dump.arrayBuffer()));
    } catch {
      res.writeHead(500);
      res.end();
    }
  }).listen(socketPath, () => chmodSync(socketPath, 0o600));
}

if (import.meta.main) {
  if (process.stdout.isTTY) throw Error('For k8up only');
  get({ socketPath, path: '/' }, (res) => {
    if (res.statusCode !== 200) process.exit(1);
    res.pipe(process.stdout);
  });
}
