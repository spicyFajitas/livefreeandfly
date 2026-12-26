import { readFile } from 'node:fs/promises';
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

export async function serveSnow(relative, res, send) {
  const file = relative || 'index.html';
  const type = types[extname(file)];
  if (!type || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/.test(file))
    return send(404);
  const work = process.env.SNOW_WORK || join(homedir(), '.cache', 'cabin-snow', 'work');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'self'");
  let body;
  try {
    body = await readFile(join(work, 'public', file));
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
