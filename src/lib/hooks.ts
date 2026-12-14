import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { DEFAULT_COLORS, type ColorKind, type Colors } from '../utils/colors'
import { db } from './supabase'
import type { BandSettings, Member } from './types'

export function useRows<T>(table: string, filter: Record<string, string> = {}, order?: string, columns?: string) {
  return useQuery({ queryKey: [table, filter, order, columns], queryFn: () => db.list<T>(table, filter, order, columns) })
}

export function useMembers() {
  return useRows<Member>('members', {}, 'name')
}

export function useSettings() {
  return useRows<BandSettings>('band_settings').data?.[0]
}

/** The name that own songs get as the artist. */
export const useBandName = () => useSettings()?.band_name.trim() || 'Bearfeet'

/** The band's colors for own songs, covers and notes. */
export function useColors(): Colors {
  const rows = useRows<{ kind: ColorKind; color: string }>('song_colors').data ?? []
  return { ...DEFAULT_COLORS, ...Object.fromEntries(rows.map((r) => [r.kind, r.color])) }
}

/** Runs a write: disables buttons, refreshes every list, reports errors. */
export function useRun() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function run(action: () => Promise<unknown>, success?: string) {
    setBusy(true)
    try {
      await action()
      if (success) toast.success(success)
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong')
      return false
    } finally {
      await client.invalidateQueries()
      setBusy(false)
    }
  }
  return { run, busy }
}
