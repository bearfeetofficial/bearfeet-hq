// Real Postgres (WASM) with just enough of Supabase's auth schema to run the
// migration and its row-level security. Used by the tests and by `npm run dev:db`.
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const migrations = new URL('../supabase/migrations/', import.meta.url)

export async function createDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
    $$;
    grant usage on schema public, auth to anon, authenticated;
    -- Supabase's own defaults, which the migration has to undo where needed
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `)
  for (const f of readdirSync(migrations).sort()) {
    await db.exec(readFileSync(new URL(f, migrations), 'utf8'))
  }
  return db
}

/** Run fn the way PostgREST would for this user (null = not logged in). */
export function as(db, userId, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [userId ? JSON.stringify({ sub: userId }) : ''])
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    return fn(tx)
  })
}
