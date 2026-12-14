import type { Song } from '../lib/types'
import { titleKey } from './songImport'

type Who = Pick<Song, 'artist' | 'is_cover'>

/** Also "bearfeet" and "Bear Feet". */
export const isBand = (artist: string | null | undefined, band: string) => !!artist && titleKey(artist) === titleKey(band)

/** The band as the artist makes it an own song. Taking the band away leaves the choice open again. */
export function withArtist(song: Who, artist: string | null, band: string): Who {
  if (isBand(artist, band)) return { artist, is_cover: false }
  return { artist, is_cover: isBand(song.artist, band) && song.is_cover === false ? null : song.is_cover }
}

/** An own song is by the band, and a cover isn't. */
export function withKind(song: Who, is_cover: boolean | null, band: string): Who {
  if (is_cover === false) return { is_cover, artist: band }
  return { is_cover, artist: isBand(song.artist, band) ? null : song.artist }
}

/** For songs that get an artist in bulk: marks the band's own, unless someone already chose. */
export const markOwn = <T extends Partial<Song>>(changes: T, band: string, now: boolean | null = null): T =>
  (isBand(changes.artist, band) && now === null ? { ...changes, is_cover: false } : changes)
