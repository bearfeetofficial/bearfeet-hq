import type { Song } from '../lib/types'

export type ColorKind = 'own' | 'cover' | 'note'
export type Colors = Record<ColorKind, string>

export const COLOR_LABELS: Record<ColorKind, string> = { own: 'Own song', cover: 'Cover', note: 'Note' }
export const DEFAULT_COLORS: Colors = { own: '#e8c547', cover: '#7bb0fa', note: '#5cc08d' }

/** Null: not chosen yet, so no color. */
export const songKind = (song: { is_cover: boolean | null }): ColorKind | null => (song.is_cover == null ? null : song.is_cover ? 'cover' : 'own')

/** In a setlist, every line that isn't a song is a note. */
export const lineKind = (line: { song?: Song }): ColorKind | null => (line.song ? songKind(line.song) : 'note')

/** Light enough to keep text readable, whatever color is chosen. */
export const tint = (color: string | null | undefined) => (color ? { backgroundColor: `${color}26`, borderColor: `${color}66` } : undefined)
