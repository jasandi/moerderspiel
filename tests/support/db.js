// Frische Test-Datenbank: legt das Supabase-Umfeld nach (Rollen, Schema
// "extensions") und spielt supabase/schema.sql neu ein.
// Verbindung über die üblichen Umgebungsvariablen PGHOST, PGPORT, PGUSER, PGDATABASE.
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const SCHEMA = fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'schema.sql'), 'utf8');

const RESET = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;
  create schema if not exists extensions;
  grant usage on schema public, extensions to anon, authenticated;
  drop table if exists public.moerder_ereignisse, public.moerder_gaeste, public.moerder_admin_sitzungen, public.moerder_runden cascade;
  do $$ declare f record; begin
    for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname like 'moerder%' loop
      execute 'drop function ' || f.sig || ' cascade';
    end loop;
  end $$;
`;

async function resetDb() {
  const pool = new Pool();
  await pool.query(RESET);
  await pool.query(SCHEMA);
  return pool;
}

// Ruft eine Funktion so auf, wie es der Browser über PostgREST tut: als Rolle anon,
// mit benannten Parametern.
async function rpcAsAnon(pool, fn, args = {}) {
  const keys = Object.keys(args);
  const vals = keys.map(k => (args[k] !== null && typeof args[k] === 'object') ? JSON.stringify(args[k]) : args[k]);
  const sql = `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
  const client = await pool.connect();
  try {
    await client.query('set role anon');
    const r = await client.query(sql, vals);
    if (r.fields.length === 1 && r.fields[0].name === fn) return r.rows[0][fn];
    return r.rows;
  } finally {
    await client.query('reset role').catch(() => {});
    client.release();
  }
}

// Beliebiges SQL als Rolle anon (für „darf nicht“-Tests)
async function sqlAsAnon(pool, sql) {
  const client = await pool.connect();
  try {
    await client.query('set role anon');
    return await client.query(sql);
  } finally {
    await client.query('reset role').catch(() => {});
    client.release();
  }
}

module.exports = { resetDb, rpcAsAnon, sqlAsAnon };
