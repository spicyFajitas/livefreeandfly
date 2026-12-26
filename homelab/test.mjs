import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';
import { openHouse } from './database.mjs';
import { cabin } from './server.mjs';
import { googleAuth } from './auth.mjs';

const email = 'host@example.com';
const origin = 'https://cabin.example.com';
const add = (table, row) => ({ op: 'add', table, row });

test('browser build is isolated from original backend and forecast publishers', () => {
  for (const path of ['cabin/index.html', 'cabin/sw.js', 'snow/index.html', 'snow/map3d.js']) {
    const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    assert.ok(
      !/supabase\.co\b|livefreeandfly\.org|raw\.githubusercontent\.com|api\.github\.com/i.test(source),
      path,
    );
  }
});

test('row policies, guest prices, financial entries, backup and restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cabin-pg-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let db = await openHouse(dir, email);
  t.after(() => db.pg.close());
  const admin = await db.admit('host', email);
  await db.write(admin, add('members', { name: 'Sam', email: 'sam@example.com', phone: '' }));
  const user = await db.admit('sam', 'sam@example.com');
  assert.ok(user);
  assert.equal(await db.admit('other', 'sam@example.com'), undefined);
  await assert.rejects(
    db.write(user, add('members', { name: 'Test', email: 'test@example.com', phone: '' })),
  );
  const night = {
    member_id: user,
    night: '2026-12-11',
    guests: 1,
    guest_names: ['Tim'],
    guest_fee_cents: 1,
  };
  await assert.rejects(db.write(user, add('stays', { ...night, member_id: admin })));
  await db.write(user, add('stays', night));
  await db.write(user, add('stays', { ...night, night: '2026-12-09' }));
  const bill = { paid_by: user, description: 'Firewood', amount_cents: 555, split_among: [admin, user] };
  await db.write(user, add('expenses', bill));
  await db.write(user, add('payments', { from_member: user, to_member: admin, amount_cents: 200 }));
  await db.write(user, {
    op: 'edit',
    table: 'members',
    key: user,
    row: { is_admin: true, theme: { dark: true } },
  });
  const data = await db.load(user);
  assert.equal(data.members.find((m) => m.id === user).is_admin, false);
  assert.deepEqual(data.stays.map((s) => s.guest_fee_cents).sort(), [4000, 6000]);
  assert.equal(data.expenses[0].created_by, user);
  assert.equal(data.payments.length, 1);
  await db.write(user, { op: 'delete', table: 'expenses', key: data.expenses[0].id });
  const dump = await pgDump({
    pg: db.pg,
    args: ['--data-only', '--column-inserts', '--schema=public', '--schema=auth'],
  });
  const sql = await dump.text();
  for (const name of ['auth.identities', 'public.members', 'public.stays'])
    assert.ok(sql.includes('INSERT INTO ' + name));
  await db.pg.close();
  db = await openHouse(dir, email);
  assert.equal((await db.load(user)).stays.length, 2);
  assert.equal((await db.load(user)).expenses.length, 0);
  await db.write(admin, { op: 'edit', table: 'members', key: user, row: { active: false } });
  assert.equal(await db.load(user), undefined);
});

test('Google login, session checks, same-origin writes and revocable calendar', async (t) => {
  const db = await openHouse('memory://', email);
  t.after(() => db.pg.close());
  const profile = { email, sub: 'test', email_verified: true };
  const auth = googleAuth({ origin, clientId: 'mock', secret: 'mock' }, async (url) =>
    Response.json(url.endsWith('/token') ? { access_token: 'mock' } : profile),
  );
  const server = cabin(db, origin, auth).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const req = (path, options = {}) =>
    fetch('http://127.0.0.1:' + server.address().port + path, { redirect: 'manual', ...options });
  for (const path of ['/api', '/snow/', '/snow/data/index.json', '/changes'])
    assert.equal((await req(path)).status, 401);
  assert.equal((await req('/cabin/schema.sql')).status, 404);
  assert.equal((await req('/cabin/')).status, 200);
  const login = async (invalid = false) => {
    const r = await req('/login');
    const state = new URL(r.headers.get('location')).searchParams.get('state');
    return req('/callback?code=mock&state=' + (invalid ? 'bad' : state), {
      headers: { cookie: r.headers.get('set-cookie').split(';')[0] },
    });
  };
  assert.ok(!(await login(true)).headers.has('set-cookie'));
  profile.email_verified = false;
  assert.ok(!(await login()).headers.has('set-cookie'));
  profile.email_verified = true;
  const cookie = (await login()).headers.get('set-cookie').split(';')[0];
  const post = (body, path = '/api', site = origin) =>
    req(path, {
      method: 'POST',
      headers: { cookie, origin: site, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const data = await (await req('/api', { headers: { cookie } })).json();
  assert.equal((await post({}, '/api', 'https://other.example')).status, 403);
  for (const night of ['2026-12-11', '2026-12-12']) {
    assert.equal((await post(add('stays', { night, member_id: data.members[0].id }))).status, 200);
  }
  const token = (await (await post({ op: 'calendar' })).json()).token;
  const url = '/calendar?token=' + token;
  const ics = await (await req(url)).text();
  assert.ok(ics.includes('DTEND;VALUE=DATE:20261213'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 1);
  await post({ op: 'rotate' });
  assert.equal((await req(url)).status, 404);
  await post({}, '/logout');
  assert.equal((await req('/api', { headers: { cookie } })).status, 401);
});
