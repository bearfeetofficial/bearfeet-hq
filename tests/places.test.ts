import { expect, it } from 'vitest'
import { pickPlace, type Feature } from '../supabase/functions/_shared/places'

const at = (label: string, layer = 'venue', lat = 50, lng = 3): Feature => ({ geometry: { coordinates: [lng, lat] }, properties: { label, layer } })

it('prefers the place that has everything that was asked for', () => {
  expect(pickPlace("'t oud Gebinte", [at('Gebinte, Ede, Netherlands'), at("'t Oud Gebinte, Izegem, Belgium", 'venue', 50.9, 3.2)])).toEqual({ lat: 50.9, lng: 3.2, label: "'t Oud Gebinte, Izegem, Belgium", sure: true })
  expect(pickPlace('Beiaardstraat 12, 8870 Izegem, België', [at('Beiaardstraat 12, Izegem, VWV, Belgium', 'address')])?.sure).toBe(true)
  // A nearby namesake isn't the one in Amsterdam
  expect(pickPlace('Paradiso Amsterdam', [at('Paradiso, Gent, Belgium')])).toMatchObject({ label: 'Paradiso, Gent, Belgium', sure: false })
})

it('refuses whole countries and regions', () => {
  expect(pickPlace('Zaal Onbekend', [at('Belgium', 'country'), at('West Flanders, Belgium', 'region')])).toBeNull()
  expect(pickPlace('x', [])).toBeNull()
})
