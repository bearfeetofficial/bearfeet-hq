// Address lookup and driving distance via OpenRouteService, so the API key stays on the server.
// Secret needed: ORS_API_KEY. Deploy with: supabase functions deploy routing
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pickPlace } from '../_shared/places.ts'

const ORS = 'https://api.heigit.org'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

interface Point {
  lat: number
  lng: number
}
const isPoint = (p: unknown): p is Point =>
  typeof p === 'object' && p !== null && Number.isFinite((p as Point).lat) && Number.isFinite((p as Point).lng)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    // Runs as the caller, so this is the same band-member check the tables use
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: allowed } = await supabase.rpc('is_band_member')
    if (allowed !== true) return json({ error: 'Not allowed' }, 403)

    const key = Deno.env.get('ORS_API_KEY')
    if (!key) return json({ error: 'ORS_API_KEY is not set in Supabase' }, 500)
    const body = await req.json()

    if (body.action === 'geocode' && typeof body.address === 'string') {
      const search = async (extra: Record<string, string>) => {
        const data = await ors(`/pelias/v1/search?${new URLSearchParams({ text: body.address, size: '10', ...extra })}`, key)
        return pickPlace(body.address, data.features ?? [])
      }
      if (!isPoint(body.near)) return json(await search({}))
      // First around the band's homes, then everywhere
      const lat = String(body.near.lat), lng = String(body.near.lng)
      const close = await search({ 'boundary.circle.lat': lat, 'boundary.circle.lon': lng, 'boundary.circle.radius': '100' })
      if (close?.sure) return json(close)
      return json((await search({ 'focus.point.lat': lat, 'focus.point.lon': lng })) ?? close)
    }

    if (body.action === 'distance' && isPoint(body.from) && isPoint(body.to)) {
      const params = new URLSearchParams({
        start: `${body.from.lng},${body.from.lat}`,
        end: `${body.to.lng},${body.to.lat}`,
      })
      const data = await ors(`/openrouteservice/v2/directions/driving-car?${params}`, key)
      const summary = data.features?.[0]?.properties?.summary
      if (!summary) return json({ error: 'No route found' }, 404)
      // ORS leaves distance out when start and end are the same place
      return json({ km: (summary.distance ?? 0) / 1000 })
    }
    return json({ error: 'Bad request' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: 'The route lookup failed' }, 502)
  }
})

async function ors(path: string, key: string) {
  const res = await fetch(ORS + path, { headers: { Authorization: key } })
  if (!res.ok) throw new Error(`OpenRouteService ${res.status}: ${await res.text()}`)
  return res.json()
}
