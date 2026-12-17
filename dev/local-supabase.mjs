// A stand-in for Supabase, for trying the app without any accounts: real Postgres
// with the real migration and row-level security, behind the small part of the
// Supabase HTTP API this app uses. Development only: login accepts any password,
// routes are straight-line estimates, and data disappears when you stop it.
import { createServer } from 'node:http'
import { as, createDb } from './pglite.mjs'

const PORT = 54321
const db = await createDb()
const ADMIN = '00000000-0000-4000-8000-000000000001'
await db.exec(`
  insert into auth.users values
    ('${ADMIN}', 'admin@example.test', now()),
    ('00000000-0000-4000-8000-000000000002', 'bass@example.test', now()),
    ('00000000-0000-4000-8000-000000000003', 'stranger@example.test', now());
  insert into members (name, email, role, is_admin, home_address, home_lat, home_lng) values
    ('Alex', 'admin@example.test', 'Guitar', true, 'Korenmarkt, Gent', 51.0546, 3.7219),
    ('Billie', 'bass@example.test', 'Double bass', false, 'Markt, Brugge', 51.2089, 3.2242),
    ('Charlie', 'vocals@example.test', 'Vocals', false, null, null, null);
  insert into members (name, email, role, is_substitute) values ('Dana', 'sub@example.test', 'Double bass', true);
  update members set is_essential = true where name = 'Charlie';
  update members set plays_weddings = true where name in ('Alex', 'Charlie');
  insert into setlists (title) values ('Summer set');
  insert into songs (title, artist, musical_key, bpm, duration_seconds, structure, lyrics, recordings, doc_url, is_cover) values
    ('First Song', 'The Examples', 'G', 110, 215, 'Intro, verse, chorus', E'G        C\nLa la la la\nG        D\nLa la la', '[{"label":"","url":"https://drive.google.com/file/d/abc123/view"}]', null, true),
    ('Second Song', null, 'Am', 92, 260, null, null, '[{"label":"","url":"https://files.example.test/second.mp3"},{"label":"Without drums","url":"https://drive.google.com/file/d/def456/view"}]', 'https://docs.google.com/document/d/doc123/edit', false),
    ('Third Song', null, null, null, null, null, null, '[]', null, null);
  insert into setlist_items (setlist_id, position, song_title, musical_key, bpm, duration_seconds)
    select id, 1, 'First Song', 'G', 110, 215 from setlists union all
    select id, 2, 'Second Song', 'Am', 92, 260 from setlists;
  update setlist_items i set song_id = s.id from songs s where s.title = i.song_title;
  insert into gig_inquiries (sender_name, sender_email, subject, raw_snippet, proposed_date, start_time, end_time, venue_name, venue_address, offered_fee)
    values ('Robin Peeters', 'robin@example.test', 'Summer party', 'Beste, wij zoeken een band voor ons zomerfeest. Zouden jullie graag komen spelen? Met vriendelijke groeten, Robin',
      current_date + 60, '20:00', '22:00', 'De Zaal', 'Grote Markt, Antwerpen', 850);
  insert into gigs (title, gig_date, venue_name, contact_name, contact_email, gross_fee, status) values
    ('Garden party', current_date - 400, 'Tuin', 'Noor Claes', 'noor@example.test', 700, 'completed'),
    ('Garden party again', current_date - 200, 'Tuin', 'Noor Claes', 'Noor@example.test', 900, 'completed');
  insert into rehearsals (rehearsal_date, start_time, end_time, location_name)
    values (current_date + 7, '19:30', '22:00', 'The Shed');
`)

const ident = (s) => {
  if (!/^[a-z_]+$/.test(s)) throw new Error(`bad identifier ${s}`)
  return `"${s}"`
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

function session(user) {
  const exp = Math.floor(Date.now() / 1000) + 86400
  return {
    access_token: `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated' })}.${b64('local')}`,
    token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: user.id,
    user: { id: user.id, email: user.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  }
}
function userId(req) {
  try {
    return JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub
  } catch {
    return null
  }
}

async function rest(req, url, body) {
  const path = url.pathname.replace('/rest/v1/', '')
  const uid = userId(req)
  if (path.startsWith('rpc/')) {
    const names = Object.keys(body)
    const values = names.map((n) => (body[n] && typeof body[n] === 'object' ? JSON.stringify(body[n]) : body[n]))
    const args = names.map((n, i) => `${ident(n)} => $${i + 1}`).join(', ')
    const { rows } = await as(db, uid, (tx) => tx.query(`select to_json(${ident(path.slice(4))}(${args})) as r`, values))
    return rows[0].r
  }
  const table = ident(path)
  const params = []
  const conditions = []
  for (const [k, v] of url.searchParams) {
    if (['select', 'order', 'columns', 'on_conflict'].includes(k)) continue
    if (v.startsWith('in.(')) {
      params.push(v.slice(4, -1).split(','))
      conditions.push(`${ident(k)}::text = any($${params.length})`)
      continue
    }
    if (!v.startsWith('eq.')) throw new Error(`filter ${v} is not supported by the local server`)
    params.push(v.slice(3))
    conditions.push(`${ident(k)}::text = $${params.length}`)
  }
  const where = conditions.length ? `where ${conditions.join(' and ')}` : ''
  let sql
  if (req.method === 'GET') {
    const order = url.searchParams.get('order')
    sql = `select * from ${table} ${where} ${order ? `order by ${ident(order.split('.')[0])}` : ''}`
  } else if (req.method === 'DELETE') {
    sql = `delete from ${table} ${where} returning *`
  } else {
    const list = Array.isArray(body) ? body : [body]
    const cols = Object.keys(list[0]).map(ident).join(', ')
    params.push(JSON.stringify(list))
    const source = `select ${cols} from json_populate_recordset(null::${table}, $${params.length})`
    if (req.method === 'PATCH') {
      sql = `update ${table} set (${cols}) = (${source}) ${where} returning *`
    } else {
      const conflict = url.searchParams.get('on_conflict')
      const updates = Object.keys(list[0]).map((c) => `${ident(c)} = excluded.${ident(c)}`).join(', ')
      sql = `insert into ${table} (${cols}) ${source} ${conflict ? `on conflict (${conflict.split(',').map(ident)}) do update set ${updates}` : ''} returning *`
    }
  }
  // As JSON, so numbers and dates look the way PostgREST sends them
  const { rows } = await as(db, uid, (tx) => tx.query(`with t as (${sql}) select coalesce(json_agg(t), '[]') as r from t`, params))
  if (req.headers.accept?.includes('vnd.pgrst.object')) {
    if (rows[0].r.length !== 1) throw new Error('Cannot coerce the result to a single JSON object')
    return rows[0].r[0]
  }
  return rows[0].r
}

async function handle(req, url, body) {
  const p = url.pathname
  if (p.startsWith('/rest/v1/')) return rest(req, url, body)
  if (p === '/auth/v1/token') {
    const key = url.searchParams.get('grant_type') === 'refresh_token' ? ['id', body.refresh_token] : ['email', body.email]
    const { rows } = await db.query(`select id, email from auth.users where ${key[0]}::text = $1`, [key[1]])
    if (!rows[0]) throw new Error('Invalid login credentials')
    return session(rows[0])
  }
  if (p === '/auth/v1/user') {
    const { rows } = await db.query('select id, email from auth.users where id = $1', [userId(req)])
    return session(rows[0]).user
  }
  if (p === '/auth/v1/logout') return {}
  if (p === '/functions/v1/routing') {
    if (body.action === 'geocode') return { lat: 51.2213, lng: 4.4005, label: body.address, sure: true }
    const rad = Math.PI / 180
    const dx = (body.to.lng - body.from.lng) * rad * Math.cos(body.from.lat * rad)
    return { km: Math.hypot(dx, (body.to.lat - body.from.lat) * rad) * 6371 * 1.25 }
  }
  if (p === '/functions/v1/extract') {
    // Example answers: the local version has no AI
    if (body.kind === 'contacts') {
      return { contacts: body.text.split('\n').filter((l) => l.trim()).map((l) => ({ organization: l.split(/[,:]/)[0], email: l.match(/\S+@\S+/)?.[0] ?? null, notes: l })) }
    }
    if (body.kind === 'calendar') {
      const title = body.text.match(/^Event: (.*)/)[1]
      return { outcome: /verjaardag/i.test(title) ? 'not_a_gig' : /optie/i.test(title) ? 'not_agreed' : 'agreed', organizer_name: 'An Peeters', phone: '0470 11 22 33', organizer_email: 'made.up@example.test', venue_name: title.split(' - ')[0], fee: 600, occasion: 'public', start_time: '20:00' }
    }
    if (/every wednesday|elke woensdag/i.test(body.text)) {
      // A place that asks which dates suit the band
      return {
        is_gig_request: true, gig_type: 'event', organizer_name: 'Pub De Kroon', organizer_email: 'kroon@example.test', phone: null, organization: 'De Kroon', date: null, start_time: '21:00', end_time: '23:00',
        venue_name: 'De Kroon', venue_address: 'Markt 3, Leuven', fee: 300, event_type: 'caféconcert', occasion: 'public', audience_size: null, gig_size: 'small', pa: 'venue', details: null,
        possible_dates: [], weekdays: ['wednesday', 'friday'], period_from: '2027-03-01', period_until: '2027-04-30',
      }
    }
    return {
      is_gig_request: true, outcome: 'not_agreed', gig_type: 'wedding', organizer_name: 'Sofie Maes', organizer_email: 'sofie@example.test', phone: '0470 00 00 00', organization: 'VZW Voorbeeld',
      date: '2027-06-12', start_time: '20:00', end_time: null, venue_name: 'De Schuur', venue_address: 'Dorpsstraat 1, Gent', fee: 750,
      event_type: 'trouwfeest', occasion: 'wedding', audience_size: 80, gig_size: 'small', pa: 'band', details: '2 sets van 45 minuten\nBuiten, tent voorzien',
    }
  }
  if (p === '/functions/v1/reply') return { text: `(Example text: the local version has no AI. Asked for: ${body.kind}, ${body.language}${body.note ? `, ${body.note}` : ''})` }
  throw new Error(`${p} is not supported by the local server`)
}

createServer(async (req, res) => {
  const headers = {
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, authorization',
    'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json',
  }
  if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
  try {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const result = await handle(req, new URL(req.url, 'http://localhost'), raw ? JSON.parse(raw) : {})
    res.writeHead(200, headers).end(JSON.stringify(result ?? null))
  } catch (e) {
    console.error(req.method, req.url, e.message)
    res.writeHead(400, headers).end(JSON.stringify({ message: e.message, msg: e.message, code: 'local' }))
  }
}).listen(PORT, 'localhost', () => {
  console.log(`Local Supabase stand-in on http://localhost:${PORT}`)
  console.log('Log in as admin@example.test or bass@example.test, with any password.')
})
