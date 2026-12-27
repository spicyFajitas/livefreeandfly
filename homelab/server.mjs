import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { googleAuth } from './auth.mjs';
import { openHouse } from './database.mjs';
import { serveSnow, snowRefresh } from './snow.mjs';
import { formatCalendar } from '../cabin/supabase/functions/calendar/format.mts';
import { serveBackup } from './backup.mjs';

const assets = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

async function feed(db, token) {
  if (!/^[a-f0-9-]{36}$/i.test(token)) return;
  return db.pg.transaction(async (tx) => {
    const {
      rows: [link],
    } = await tx.query('SELECT member_id FROM calendar_tokens WHERE token::text=$1', [token]);
    if (!link) return;
    const { rows: members } = await tx.query('SELECT id,name,active FROM members');
    const { rows: stays } = await tx.query(
      'SELECT member_id,night::text,guests,host_away,guest_names,note FROM stays',
    );
    const {
      rows: [house],
    } = await tx.query('SELECT name,address FROM house');
    return formatCalendar(link, members, stays, house);
  });
}

async function body(req) {
  const parts = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > 256 * 1024) throw Error('Request too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts));
}

export function cabin(db, origin, auth) {
  const subscribers = new Set();
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    const send = (code, value = '', type = 'text/plain') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' });
      res.end(value);
    };
    const json = (data) => send(200, JSON.stringify(data), 'application/json');
    const redirect = (dest) => {
      res.writeHead(303, { Location: dest });
      res.end();
    };
    try {
      const { pathname: path, searchParams } = new URL(req.url, origin);
      const id = auth.member(req);
      if (req.method === 'POST') {
        if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
          return send(403);
        if (path === '/logout') {
          auth.logout(req, res);
          return json({});
        }
        if (path === '/snow/refresh') {
          if (!(await db.actor(id, () => true))) return send(401);
          return await snowRefresh(send, (await body(req))?.target ?? '');
        }
        if (path !== '/api') return send(404);
        const command = await body(req);
        const result = await db.write(auth.member(req), command);
        if (!result) return send(401);
        if (result.revoke) auth.revoke(result.revoke);
        for (const stream of subscribers) stream.write('data: refresh\n\n');
        return json(result);
      }
      if (req.method !== 'GET') return send(405);
      if (path === '/') return redirect('/cabin/');
      if (path === '/healthz') return send(200, 'ok');
      if (path === '/login') return redirect(auth.begin(req, res));
      if (path === '/callback') {
        const ok = await auth.finish(req, res, searchParams, db.admit);
        return redirect(
          ok ? '/cabin/' : '/cabin/?error_description=Sign-in+failed.+Check+the+member+list.',
        );
      }
      if (path === '/calendar') {
        const text = await feed(db, searchParams.get('token'));
        return text ? send(200, text, 'text/calendar') : send(404);
      }
      if (path.startsWith('/cabin/')) {
        const file = path.slice(7) || 'index.html';
        const type = assets[extname(file)];
        if (!type || !/^[a-z0-9-]+\.[a-z]+$/.test(file)) return send(404);
        const asset = file === 'privacy.html' ? './privacy.html' : '../cabin/' + file;
        return send(200, readFileSync(new URL(asset, import.meta.url)), type);
      }
      const email = await db.actor(id, (_tx, email) => email);
      if (path === '/session') return json({ email: email ?? null });
      if (!email) return send(401);
      if (path === '/snow/refresh') return await snowRefresh(send);
      if (path.startsWith('/snow/')) return await serveSnow(path.slice(6), res, send);
      if (path === '/api') return json(await db.load(id));
      if (path === '/changes') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
        res.write(': ready\n\n');
        subscribers.add(res);
        const timer = setInterval(
          () => (auth.member(req) ? res.write(': keepalive\n\n') : res.end()),
          20000,
        );
        res.on('close', () => {
          clearInterval(timer);
          subscribers.delete(res);
        });
        return;
      }
      send(404);
    } catch (err) {
      // Database errors can contain row values, including private house details.
      if (err.code === 'ENOENT') return send(404);
      console.error('Cabin request failed', err.name, err.code);
      send(req.method === 'POST' ? 400 : 500, 'Cabin request failed.');
    }
  });
}

if (import.meta.main) {
  const {
    ORIGIN: origin,
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: secret,
    OWNER_EMAIL: owner,
  } = process.env;
  if (
    [origin, clientId, secret, owner].some((v) => !v || v.startsWith('REPLACE')) ||
    !origin.startsWith('https://') ||
    new URL(origin).origin !== origin ||
    !owner.includes('@')
  )
    throw Error('Configure the HTTPS origin, owner and Google OAuth client.');
  const db = await openHouse('/data/pg', owner.toLowerCase());
  serveBackup(db.pg);
  const server = cabin(db, origin, googleAuth({ origin, clientId, secret }));
  server.listen(8080, '0.0.0.0');
  process.once('SIGTERM', async () => {
    server.close();
    server.closeAllConnections();
    await db.pg.close();
    process.exit(0);
  });
}
