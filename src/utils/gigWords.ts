// Picks the emails that could be a gig request, in the browser, so only those go to the AI.
// Generous on purpose: the AI sorts out the rest, but what is missed here is easily missed for good.

/** Anywhere in a word, so "trouwfeest", "livemuziek" and "tuinconcert" count too. Without accents. */
const PARTS = [
  'optred', 'optreed', 'muziek', 'muzik', 'music', 'musiq', 'concert', 'festival', 'huwelijk', 'bruiloft', 'bruid', 'ceremon', 'feest', 'receptie',
  'verjaardag', 'jubileum', 'evenement', 'zanger', 'akoestisch', 'boeking', 'getrouwd',
  'wedding', 'marriage', 'birthday', 'anniversar', 'acoustic', 'singer', 'booking',
  'mariage', 'anniversaire', 'chanteu', 'acoustique', 'soiree',
]
const WORDS = new Set([
  'band', 'bands', 'bandje', 'liveband', 'coverband', 'groep', 'groepje', 'live', 'gage', 'duo', 'trio', 'kwartet', 'boeken', 'geboekt', 'spelen', 'speelt',
  'trouw', 'trouwen', 'trouwt', 'trouwdag', 'trouwpartij', 'trouwplannen', 'opening', 'heropening', 'event', 'events', 'beschikbaar', 'beschikbaarheid',
  'gig', 'gigs', 'play', 'playing', 'perform', 'performance', 'party', 'reception', 'ceremony', 'available', 'availability', 'quartet',
  'groupe', 'fete', 'jouer', 'reserver', 'disponible', 'disponibles', 'disponibilite', 'prestation', 'ouverture', 'inauguration',
])
/** Long enough to still recognize with a typo. */
const TYPOS = [
  'optreden', 'optredens', 'muziek', 'livemuziek', 'muzikant', 'muzikanten', 'huwelijk', 'huwelijksfeest', 'trouwfeest', 'trouwceremonie', 'ceremonie',
  'verjaardag', 'verjaardagsfeest', 'jubileum', 'evenement', 'receptie', 'concert', 'festival', 'boeking', 'beschikbaar', 'bruiloft',
  'wedding', 'ceremony', 'reception', 'birthday', 'musician', 'musicians', 'booking', 'marriage', 'available', 'performance',
  'mariage', 'musique', 'musicien', 'musiciens', 'anniversaire', 'disponible',
]
const LOOKALIKES = new Set(['concept', 'concern', 'concerns'])

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Letters missing, added, wrong or swapped between two words. */
export function typos(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

function isGigWord(word: string): boolean {
  if (WORDS.has(word) || PARTS.some((p) => word.includes(p))) return true
  if (word.length < 5 || LOOKALIKES.has(word)) return false
  return TYPOS.some((t) => {
    const allowed = t.length >= 9 ? 2 : 1
    return t[0] === word[0] && Math.abs(t.length - word.length) <= allowed && typos(t, word) <= allowed
  })
}

export function maybeGigRequest(text: string, bandName: string): boolean {
  const all = plain(text)
  if (bandName.trim() && all.includes(plain(bandName.trim()))) return true
  return [...new Set(all.replace(/https?:\/\/\S+/g, ' ').match(/[a-z]+/g))].some(isGigWord)
}
