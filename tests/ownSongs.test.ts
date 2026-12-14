import { expect, it } from 'vitest'
import { markOwn, withArtist, withKind } from '../src/utils/ownSongs'

it('keeps the artist and own song or cover in step', () => {
  const open = { artist: null, is_cover: null }
  expect(withArtist(open, 'bear feet', 'Bearfeet')).toEqual({ artist: 'bear feet', is_cover: false })
  expect(withArtist(open, 'Joni Mitchell', 'Bearfeet')).toEqual({ artist: 'Joni Mitchell', is_cover: null })
  expect(withArtist({ artist: 'Bearfeet', is_cover: false }, 'Bearfee', 'Bearfeet')).toEqual({ artist: 'Bearfee', is_cover: null })
  expect(withArtist({ artist: 'Joni', is_cover: true }, 'Joni M', 'Bearfeet').is_cover).toBe(true)
  expect(withKind(open, false, 'Bearfeet')).toEqual({ artist: 'Bearfeet', is_cover: false })
  expect(withKind({ artist: 'Bearfeet', is_cover: false }, true, 'Bearfeet')).toEqual({ artist: null, is_cover: true })
  expect(withKind({ artist: 'Joni', is_cover: null }, true, 'Bearfeet')).toEqual({ artist: 'Joni', is_cover: true })
  expect(markOwn({ artist: 'Bearfeet' }, 'Bearfeet')).toEqual({ artist: 'Bearfeet', is_cover: false })
  expect(markOwn({ artist: 'Bearfeet' }, 'Bearfeet', true)).toEqual({ artist: 'Bearfeet' })
})
