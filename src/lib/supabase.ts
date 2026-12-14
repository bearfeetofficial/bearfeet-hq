import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)

// Implicit flow, not PKCE: a magic link must also work when the mail app opens
// it in a different browser than the one that asked for it.
export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { flowType: 'implicit' },
})

interface Result {
  data: unknown
  error: { message: string } | null
}

async function unwrap<T>(query: PromiseLike<Result>): Promise<T> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as T
}

type Filter = Record<string, string>

export const db = {
  list<T>(table: string, filter: Filter = {}, order?: string, columns = '*') {
    let query = supabase.from(table).select(columns).match(filter)
    if (order) query = query.order(order)
    return unwrap<T[]>(query)
  },
  insert<T>(table: string, row: Partial<T>) {
    return unwrap<T>(supabase.from(table).insert(row as never).select().single())
  },
  /** Fails when nothing was updated, e.g. because row-level security hid the row. */
  update<T>(table: string, id: string | number, changes: Partial<T>) {
    return unwrap<T>(supabase.from(table).update(changes as never).eq('id', id).select().single())
  },
  upsert<T>(table: string, rows: Partial<T>[], onConflict: string) {
    return unwrap<null>(supabase.from(table).upsert(rows as never, { onConflict }))
  },
  remove(table: string, id: string) {
    return unwrap<unknown>(supabase.from(table).delete().eq('id', id).select().single())
  },
  /** Changes (or, without changes, deletes) several rows. Fails when some were refused or already gone. */
  async many<T>(table: string, ids: string[], changes: Partial<T> | null) {
    let done = 0
    for (let i = 0; i < ids.length; i += 50) { // the ids go in the address, which can't be endless
      const rows = changes ? supabase.from(table).update(changes as never) : supabase.from(table).delete()
      done += (await unwrap<unknown[]>(rows.in('id', ids.slice(i, i + 50)).select('id'))).length
    }
    if (done < ids.length) throw new Error(`Only ${done} of ${ids.length} were changed. Please check the list.`)
  },
  rpc<T>(fn: string, args: Record<string, unknown> = {}) {
    return unwrap<T>(supabase.rpc(fn, args))
  },
}

/** Calls an Edge Function and surfaces the error message it sent back. */
export async function callFunction<T>(name: string, body: Record<string, unknown>, unavailable: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    const response = (error as { context?: unknown }).context
    const detail = response instanceof Response ? await response.json().catch(() => null) : null
    throw new Error(detail?.error ?? unavailable)
  }
  return data as T
}
