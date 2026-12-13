// Picks the right place from the map service's answers. It knows places all over the world, so
// "'t Oud Gebinte" alone could end up anywhere.

export interface Feature {
  geometry?: { coordinates?: number[] }
  properties?: { label?: string; layer?: string }
}
export interface Place {
  lat: number
  lng: number
  /** What was found, so people can see whether it is right */
  label: string
  /** Everything that was asked for is in the name of the place */
  sure: boolean
}

// Too big to be an address
const VAGUE = new Set(['country', 'dependency', 'macroregion', 'region', 'macrocounty', 'county', 'continent', 'empire', 'ocean', 'marinearea'])
const COUNTRY = /^(belgie|belgium|belgique|belgien|nederland|netherlands|france|frankrijk|duitsland|germany|luxemburg|luxembourg)$/

const words = (text: string) =>
  (text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !/^\d{4,}$/.test(w) && !COUNTRY.test(w))

export function pickPlace(asked: string, features: Feature[]): Place | null {
  const wanted = words(asked)
  const places = features.flatMap((f): Place[] => {
    const [lng, lat] = f.geometry?.coordinates ?? []
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || VAGUE.has(f.properties?.layer ?? '')) return []
    const label = f.properties?.label ?? ''
    const found = new Set(words(label))
    return [{ lat, lng, label, sure: wanted.length > 0 && wanted.every((w) => found.has(w)) }]
  })
  return places.find((p) => p.sure) ?? places[0] ?? null
}
