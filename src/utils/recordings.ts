import type { Recording } from '../lib/types'

/** The same file in Google Drive can have different links. */
const fileOf = (url: string) => url.match(/(?:\/d\/|[?&]id=)([\w-]{10,})/)?.[1] ?? url.trim()

/** Adds recordings that aren't in the list yet. */
export function addRecordings(list: Recording[], more: Recording[]): Recording[] {
  const result = [...list]
  for (const r of more) if (!result.some((x) => fileOf(x.url) === fileOf(r.url))) result.push(r)
  return result
}

export const recordingName = (list: Recording[], i: number) => list[i].label.trim() || (list.length > 1 ? `Recording ${i + 1}` : 'Recording')
