import { readFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join, extname } from 'node:path';
import { homedir } from 'node:os';

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
};

const snowWork = () => process.env.SNOW_WORK || join(homedir(), '.cache', 'cabin-snow', 'work');

// The web container has a read-only mount. Only the collector writes forecasts.
export async function snowRefresh(send, target = null) {
  if (target !== null && (typeof target !== 'string' || !/^(all|resort:[a-z0-9_-]{1,64})$/.test(target)))
    return send(400, 'Invalid forecast target.');
  const socket = createConnection(join(snowWork(), 'refresh.sock'));
  socket.setTimeout(5000, () => socket.destroy(new Error('Collector timeout')));
  try {
    socket.write((target ?? '?') + '\n');
    let result = '';
    for await (const chunk of socket) result += chunk;
    if (!Object.keys(JSON.parse(result)).length) return send(400, 'Unknown forecast target.');
    return send(target === null ? 200 : 202, result, 'application/json');
  } catch {
    return send(503, 'Forecast collector unavailable.');
  } finally {
    socket.destroy();
  }
}

export async function serveSnow(relative, res, send) {
  const file = relative || 'index.html';
  const type = types[extname(file)];
  if (!type || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/.test(file))
    return send(404);
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'self'");
  let body;
  try {
    body = await readFile(join(snowWork(), 'public', file));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (file === 'index.html')
      return send(
        503,
        '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><h2>Waiting for Turbo Snow</h2><p>Start the local forecast collector and refresh this page.</p><a href="./">Retry</a> <a target="_top" href="/cabin/">Return to Cabin</a>',
        'text/html',
      );
    return send(404, 'Local snow data is not ready.');
  }
  // The upstream app has inline controls and reads public weather, road and avalanche feeds.
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-ancestors 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'none'",
  );
  return send(200, body, type);
}
