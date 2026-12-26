import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const tables = ['members', 'house', 'stays', 'expenses', 'payments'];
const schema = readFileSync(new URL('../cabin/schema.sql', import.meta.url), 'utf8')
  .replace('create extension if not exists pgcrypto;', '')
  .replace(/-- Live updates:[\s\S]*?(?=create or replace function public.cabin_guest_rate)/, '');
if (schema.includes('insert into members') || !schema.includes('public.cabin_guest_rate'))
  throw Error('Review upstream bootstrap before running this schema');

export async function openHouse(path, email) {
  const pg = await PGlite.create(path);
  if (!(await pg.query("select to_regclass('public.members') as existing")).rows[0].existing) {
    await pg.transaction(async (tx) => {
      await tx.exec(`
        CREATE ROLE authenticated;
        CREATE ROLE service_role;
        CREATE SCHEMA auth;
        CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
          $$ SELECT jsonb_build_object('email', current_setting('cabin.email',true)) $$;
        GRANT USAGE ON SCHEMA auth TO authenticated;
        ${schema}
        GRANT SELECT,INSERT,UPDATE,DELETE ON members,house,stays,expenses,payments TO authenticated;
        CREATE TABLE auth.identities (member_id uuid PRIMARY KEY REFERENCES members(id), subject text UNIQUE NOT NULL);
        UPDATE house SET name='Cabin', deposit_cents=0;
      `);
      await tx.query(
        "INSERT INTO members(name,email,phone,color,is_admin) VALUES('Host',$1,'','#39d0a4',true)",
        [email],
      );
    });
  }
  const columns = (
    await pg.query(
      "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'",
    )
  ).rows;

  async function admit(subject, email) {
    return pg.transaction(async (tx) => {
      const {
        rows: [member],
      } = await tx.query(`SELECT id FROM members WHERE active AND lower(email)=$1`, [email]);
      if (!member) return;
      await tx.query('INSERT INTO auth.identities VALUES ($1,$2) ON CONFLICT DO NOTHING', [
        member.id,
        subject,
      ]);
      const {
        rows: [identity],
      } = await tx.query('SELECT member_id FROM auth.identities WHERE member_id=$1 AND subject=$2', [
        member.id,
        subject,
      ]);
      return identity?.member_id;
    });
  }

  async function actor(id, fn) {
    if (!id) return;
    return pg.transaction(async (tx) => {
      const {
        rows: [m],
      } = await tx.query('SELECT email FROM members WHERE id=$1 AND active', [id]);
      if (!m) return;
      await tx.query("SELECT set_config('cabin.email',$1,true)", [m.email]);
      await tx.exec('SET LOCAL ROLE authenticated');
      return fn(tx, m.email);
    });
  }

  const load = (id) =>
    actor(id, async (tx, email) => {
      const data = { email };
      for (const table of tables) {
        const { rows } = await tx.query(`SELECT to_json(t) AS item FROM ${table} t`);
        data[table] = rows.map((r) => r.item);
      }
      data.house = data.house[0];
      data.calToken = (await tx.query('SELECT token FROM calendar_tokens')).rows[0]?.token ?? null;
      return data;
    });

  const write = (id, { op, table, row, key }) =>
    actor(id, async (tx) => {
      if (op === 'calendar' || op === 'rotate') {
        const update = op === 'rotate' ? 'gen_random_uuid()' : 'calendar_tokens.token';
        return (
          await tx.query(
            `INSERT INTO calendar_tokens(member_id) VALUES($1)
        ON CONFLICT(member_id) DO UPDATE SET token=${update} RETURNING token`,
            [id],
          )
        ).rows[0];
      }
      if (!tables.includes(table)) throw Error('Invalid table');
      if (op === 'delete') {
        if (['members', 'house'].includes(table)) throw Error('Cannot delete');
        const result = await tx.query(`DELETE FROM ${table} WHERE id=$1 RETURNING id`, [key]);
        if (!result.rows.length) throw Error('Not deleted');
        return {};
      }
      if (!['add', 'edit'].includes(op) || !row || typeof row !== 'object')
        throw Error('Invalid command');
      // Identifiers originate only from the installed schema. JSON values remain bound parameters.
      const fields = columns
        .filter(
          (c) =>
            c.table_name === table &&
            c.column_name !== 'created_at' &&
            (op === 'add' || c.column_name !== 'id') &&
            Object.hasOwn(row, c.column_name),
        )
        .map((c) => c.column_name);
      if (!fields.length) throw Error('Empty row');
      const names = fields.join(',');
      const values = `SELECT ${names} FROM json_populate_record(NULL::${table},$1)`;
      const query =
        op === 'add'
          ? `INSERT INTO ${table} (${names}) ${values}`
          : `UPDATE ${table} SET (${names}) = (${values}) WHERE id=$2`;
      const params = [JSON.stringify(row)];
      if (op === 'edit') params.push(key);
      const prev =
        table === 'members' && op === 'edit'
          ? (await tx.query('SELECT email FROM members WHERE id=$1', [key])).rows[0]
          : null;
      const result = await tx.query(
        query + (prev ? ' RETURNING id,email,active' : ' RETURNING id'),
        params,
      );
      if (!result.rows.length) throw Error('No change');
      if (prev && (prev.email !== result.rows[0].email || !result.rows[0].active)) {
        await tx.exec('RESET ROLE');
        if (prev.email !== result.rows[0].email)
          await tx.query('DELETE FROM auth.identities WHERE member_id=$1', [key]);
        await tx.query('DELETE FROM calendar_tokens WHERE member_id=$1', [key]);
        return { revoke: key };
      }
      return {};
    });
  return { pg, admit, actor, load, write };
}
