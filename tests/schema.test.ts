import { beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain JS helper
import { as, createDb } from '../dev/pglite.mjs'

const ADMIN = '00000000-0000-4000-8000-000000000001'
const MEMBER = '00000000-0000-4000-8000-000000000002'
const STRANGER = '00000000-0000-4000-8000-000000000003'
const TABLES = ['band_settings', 'members', 'gig_inquiries', 'inquiry_rsvps', 'setlists', 'setlist_items', 'gigs', 'gig_payouts', 'rehearsals', 'rehearsal_attendance', 'bookers', 'songs', 'song_colors']
const ADMIN_ONLY = ['band_settings', 'gig_inquiries', 'inquiry_rsvps', 'bookers']

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any
const q = (user: string | null, sql: string, params: unknown[] = []) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  as(db, user, async (tx: any) => (await tx.query(sql, params)).rows)

beforeEach(async () => {
  db = await createDb()
  await db.exec(`
    insert into auth.users values
      ('${ADMIN}', 'ann@test.dev', now()), ('${MEMBER}', 'Bob@test.dev', now()), ('${STRANGER}', 'eve@test.dev', now());
    insert into members (name, email, is_admin) values ('Ann', 'ann@test.dev', true), ('Bob', 'bob@test.dev', false);
    insert into setlists (title) values ('Main');
    insert into songs (title) values ('Song');
    insert into setlist_items (setlist_id, position, song_title) select id, 1, 'Song' from setlists;
    insert into rehearsals (rehearsal_date, start_time, location_name) values ('2027-01-01', '20:00', 'Shed');
    insert into rehearsal_attendance (rehearsal_id, member_id) select r.id, m.id from rehearsals r, members m;
    insert into gig_inquiries (sender_name, sender_email, proposed_date, venue_name, offered_fee, status)
      values ('Org', 'org@test.dev', '2027-06-12', 'De Zaal', 600, 'polling');
  `)
  await q(ADMIN, 'select claim_membership()')
  await q(MEMBER, 'select claim_membership()')
}, 30000)

describe('access', () => {
  it('links accounts by email, ignoring case, and only for band members', async () => {
    expect((await q(MEMBER, 'select name from members where auth_user_id = auth.uid()'))[0].name).toBe('Bob')
    expect((await q(STRANGER, 'select claim_membership() as id'))[0].id).toBeNull()
  })

  it('does not link an unconfirmed email', async () => {
    await db.exec(`update members set auth_user_id = null where name = 'Bob'; update auth.users set email_confirmed_at = null`)
    expect((await q(MEMBER, 'select claim_membership() as id'))[0].id).toBeNull()
  })

  it.each(TABLES)('%s: hidden from anonymous visitors and strangers with an account', async (t) => {
    await db.exec(`select 1`)
    await expect(q(null, `select * from ${t}`)).rejects.toThrow(/permission denied/)
    expect(await q(STRANGER, `select * from ${t}`)).toEqual([])
    if (ADMIN_ONLY.includes(t)) expect(await q(MEMBER, `select * from ${t}`)).toEqual([])
    if (!['gigs', 'gig_payouts'].includes(t)) expect((await q(ADMIN_ONLY.includes(t) ? ADMIN : MEMBER, `select * from ${t}`)).length).toBeGreaterThan(0)
  })

  it('stops members promoting themselves or editing others, but lets them edit their own address', async () => {
    await expect(q(MEMBER, `update members set is_admin = true where name = 'Bob'`)).rejects.toThrow(/Only an admin/)
    expect(await q(MEMBER, `update members set iban = 'X' where name = 'Ann' returning id`)).toEqual([])
    expect(await q(MEMBER, `update members set home_address = 'Gent' where name = 'Bob' returning id`)).toHaveLength(1)
    expect(await q(ADMIN, `update members set is_admin = true where name = 'Bob' returning id`)).toHaveLength(1)
  })

  it('locks out deactivated members', async () => {
    await q(ADMIN, `update members set is_active = false where name = 'Bob'`)
    expect(await q(MEMBER, 'select * from members')).toEqual([])
  })
})

describe('RSVP links', () => {
  const tokens = async () => (await db.query(`select r.rsvp_token t from inquiry_rsvps r join members m on m.id = r.member_id order by m.name`)).rows.map((r: { t: string }) => r.t)
  const status = async () => (await db.query('select status from gig_inquiries')).rows[0].status

  it('work without login and advance the inquiry once everyone answered', async () => {
    const [a, b] = await tokens()
    const [{ d }] = await q(null, 'select get_rsvp_by_token($1) d', [a])
    expect(d).toMatchObject({ member_name: 'Ann', venue_name: 'De Zaal', response: 'pending', is_open: true })
    expect((await q(null, `select submit_rsvp_by_token($1, 'available') d`, [a]))[0].d.pending_remaining).toBe(1)
    expect(await status()).toBe('polling')
    expect((await q(null, `select submit_rsvp_by_token($1, 'unavailable', ' away ') d`, [b]))[0].d.pending_remaining).toBe(0)
    expect(await status()).toBe('ready_to_reply')
  })

  it('reject bad tokens, bad answers and closed inquiries', async () => {
    const [a] = await tokens()
    await expect(q(null, `select submit_rsvp_by_token(gen_random_uuid(), 'available')`)).rejects.toThrow(/Invalid RSVP token/)
    await expect(q(null, `select submit_rsvp_by_token($1, 'pending')`, [a])).rejects.toThrow(/Invalid response/)
    await db.exec(`update gig_inquiries set status = 'declined'`)
    await expect(q(null, `select submit_rsvp_by_token($1, 'available')`, [a])).rejects.toThrow(/closed/)
  })
})

describe('bookers', () => {
  const insertGig = (email: string, name = 'Org') =>
    q(ADMIN, `insert into gigs (title, gig_date, venue_name, contact_name, contact_email, contact_phone) values ('G', '2026-01-01', 'V', $2, $1, '04') returning id, booker_id`, [email, name])

  it('gives every request and gig from the same address one profile', async () => {
    const [known] = await q(ADMIN, 'select * from bookers')
    expect(known).toMatchObject({ name: 'Org', email: 'org@test.dev', phone: null })
    const [gig] = await insertGig(' ORG@test.dev ', 'Someone else')
    expect(gig.booker_id).toBe(known.id)
    // Only what was still empty is filled in
    expect(await q(ADMIN, 'select name, phone from bookers')).toEqual([{ name: 'Org', phone: '04' }])
    expect((await q(ADMIN, 'select booker_id from gig_inquiries'))[0].booker_id).toBe(known.id)
  })

  it('does not bring back a deleted booker when the gig is saved, but follows a new address', async () => {
    const [gig] = await insertGig('new@test.dev')
    await q(ADMIN, 'delete from bookers where id = $1', [gig.booker_id])
    const save = (email: string) => q(ADMIN, 'update gigs set title = title, contact_email = $2 where id = $1 returning booker_id', [gig.id, email])
    expect(await save('new@test.dev')).toEqual([{ booker_id: null }])
    expect((await save('other@test.dev'))[0].booker_id).not.toBeNull()
  })

  it('accepts gigs without a contact, and keeps the scan history for admins', async () => {
    expect(await q(ADMIN, `insert into gigs (title, gig_date, venue_name) values ('G', '2026-01-01', 'V') returning booker_id`)).toEqual([{ booker_id: null }])
    await q(ADMIN, `insert into scanned_emails values ('t1')`)
    expect(await q(MEMBER, 'select * from scanned_emails')).toEqual([])
    await expect(q(MEMBER, `insert into scanned_emails values ('t2')`)).rejects.toThrow(/row-level security/)
    await expect(q(null, 'select * from scanned_emails')).rejects.toThrow(/permission denied/)
  })

  it('carries the details of a request over to the gig', async () => {
    const [{ id }] = await q(ADMIN, `update gig_inquiries set sender_phone = '0470', event_type = 'trouwfeest', audience_size = 80, bring_pa = true, notes = 'Buiten' returning id`)
    await q(ADMIN, 'select confirm_inquiry($1)', [id])
    const [gig] = await q(ADMIN, 'select contact_phone, logistics_notes, booker_id from gigs')
    expect(gig).toMatchObject({ contact_phone: '0470', logistics_notes: 'trouwfeest\nAudience: 80\nWe bring our own PA\nBuiten' })
    expect(gig.booker_id).not.toBeNull()
  })

  it('imports contacts once, without touching what is on a profile', async () => {
    await q(ADMIN, `update bookers set phone = '1' where email = 'org@test.dev'`)
    const list = JSON.stringify([
      { name: 'Other name', email: ' ORG@test.dev', phone: '2', website: 'org.be' },
      { organization: 'De Roma', phone: '03' }, { organization: 'de roma', address: 'Borgerhout' },
      { name: 'Jan', organization: 'A' }, { name: 'Jan', organization: 'B' }, { notes: 'nobody' }, { email: 'only@x.be' },
    ])
    expect(await q(ADMIN, 'select import_bookers($1) as n', [list])).toEqual([{ n: 4 }])
    expect(await q(ADMIN, 'select import_bookers($1) as n', [list])).toEqual([{ n: 0 }])
    expect(await q(ADMIN, `select name, email, phone, website, address from bookers where name in ('Org', 'De Roma', 'only@x.be') order by lower(name)`)).toEqual([
      { name: 'De Roma', email: null, phone: '03', website: null, address: 'Borgerhout' },
      { name: 'only@x.be', email: 'only@x.be', phone: null, website: null, address: null },
      { name: 'Org', email: 'org@test.dev', phone: '1', website: 'org.be', address: null },
    ])
    await expect(q(STRANGER, 'select import_bookers($1)', [list])).rejects.toThrow(/row-level security/)
    await expect(q(null, 'select import_bookers($1)', [list])).rejects.toThrow(/permission denied/)
  })

  it('fills in the kind of booker once, from a request or a list', async () => {
    const kind = async (email: string) => (await q(ADMIN, 'select kind from bookers where email = $1', [email]))[0].kind
    const ask = (email: string, occasion: string | null, type: string | null = null) =>
      q(ADMIN, `insert into gig_inquiries (sender_name, sender_email, proposed_date, occasion, gig_type) values ('X', $1, '2027-08-01', $2, $3) returning id`, [email, occasion, type])
    await ask('bar@test.dev', 'public')
    await ask('bar@test.dev', 'private')
    expect(await kind('bar@test.dev')).toBe('public')
    const [{ id }] = await ask('lot@test.dev', null)
    expect(await kind('lot@test.dev')).toBeNull()
    await q(ADMIN, `update gig_inquiries set gig_type = 'wedding' where id = $1`, [id])
    expect(await kind('lot@test.dev')).toBe('wedding')
    await q(ADMIN, `update bookers set kind = 'company' where email = 'lot@test.dev'`)
    await q(ADMIN, `update gig_inquiries set notes = 'x' where id = $1`, [id])
    await q(ADMIN, `select import_bookers('[{"email":"lot@test.dev","kind":"wedding"},{"email":"new@test.dev","kind":"wedding"}]')`)
    expect([await kind('lot@test.dev'), await kind('new@test.dev')]).toEqual(['company', 'wedding'])
  })

  it('keeps weekly busy times private, and remembers calendar events', async () => {
    const put = (user: string, name: string) =>
      q(user, `insert into member_busy select id, '[{"days":[1],"from":"09:00","to":"17:00"}]' from members where name = $1 on conflict (member_id) do update set times = excluded.times returning member_id`, [name])
    expect(await put(MEMBER, 'Bob')).toHaveLength(1)
    expect(await put(ADMIN, 'Ann')).toHaveLength(1)
    await expect(put(MEMBER, 'Ann')).rejects.toThrow(/row-level security/)
    await expect(put(ADMIN, 'Bob')).rejects.toThrow(/row-level security/)
    expect(await q(MEMBER, 'select * from member_busy')).toHaveLength(1)
    expect(await q(ADMIN, 'select * from member_busy')).toHaveLength(2) // to search for a day
    expect(await q(STRANGER, 'select * from member_busy')).toEqual([])
    await expect(q(null, 'select * from member_busy')).rejects.toThrow(/permission denied/)
    await q(ADMIN, `insert into scanned_emails (gmail_thread_id, scan) values ('e1', 'calendar')`)
    await expect(q(ADMIN, `insert into scanned_emails (gmail_thread_id, scan) values ('e1', 'other')`)).rejects.toThrow(/check/)
  })

  it('leaves the logistics empty when nothing is known', async () => {
    await q(ADMIN, 'select confirm_inquiry((select id from gig_inquiries))')
    expect(await q(ADMIN, 'select logistics_notes from gigs')).toEqual([{ logistics_notes: null }])
  })
})

describe('essential members and substitutes', () => {
  const id = async (name: string) => (await db.query('select id from members where name = $1', [name])).rows[0].id
  const inquiry = async () => (await db.query('select id, status from gig_inquiries')).rows[0]
  const answer = async (name: string, response: string) => {
    const t = (await db.query('select rsvp_token t from inquiry_rsvps where member_id = $1', [await id(name)])).rows[0].t
    await q(null, 'select submit_rsvp_by_token($1, $2)', [t, response])
  }
  beforeEach(() => db.exec(`
    update members set is_essential = true where name = 'Ann';
    insert into members (name, email, is_substitute) values ('Sam', 'eve@test.dev', true)`))

  it('settles a request when an essential member says no, and reopens it when they change their mind', async () => {
    await answer('Ann', 'unavailable')
    expect((await inquiry()).status).toBe('ready_to_reply')
    await expect(q(ADMIN, 'select confirm_inquiry($1)', [(await inquiry()).id])).rejects.toThrow(/Not possible without Ann/)
    expect(await q(ADMIN, 'select id from gigs')).toEqual([])
    await answer('Ann', 'available')
    expect((await inquiry()).status).toBe('polling')
  })

  it('asks substitutes only when added, and lets them play only after a yes', async () => {
    expect(await q(ADMIN, 'select id from inquiry_rsvps')).toHaveLength(2)
    await q(ADMIN, 'insert into inquiry_rsvps (inquiry_id, member_id) values ($1, $2)', [(await inquiry()).id, await id('Sam')])
    await answer('Ann', 'available')
    await answer('Bob', 'unavailable')
    expect((await inquiry()).status).toBe('polling')
    await answer('Sam', 'available')
    expect((await inquiry()).status).toBe('ready_to_reply')
    await q(ADMIN, 'select confirm_inquiry($1)', [(await inquiry()).id])
    expect(await q(ADMIN, 'select m.name from gig_payouts p join members m on m.id = p.member_id where is_playing order by 1')).toEqual([{ name: 'Ann' }, { name: 'Sam' }])
  })

  it('leaves out a substitute who has not answered', async () => {
    await q(ADMIN, 'insert into inquiry_rsvps (inquiry_id, member_id) values ($1, $2)', [(await inquiry()).id, await id('Sam')])
    await q(ADMIN, 'select confirm_inquiry($1)', [(await inquiry()).id])
    expect(await q(ADMIN, `select is_playing from gig_payouts where member_id = '${await id('Sam')}'`)).toEqual([{ is_playing: false }])
  })

  it('keeps substitutes out of the band data, also when their account was linked before', async () => {
    expect((await q(STRANGER, 'select claim_membership() as id'))[0].id).toBeNull()
    expect(await q(STRANGER, 'select * from members')).toEqual([])
    expect(await q(STRANGER, 'select * from gig_inquiries')).toEqual([])
  })

  it('lets only admins choose who is essential', async () => {
    await expect(q(MEMBER, `update members set is_essential = true where name = 'Bob'`)).rejects.toThrow(/Only an admin/)
    await expect(q(ADMIN, `update members set is_essential = true where name = 'Sam'`)).rejects.toThrow(/essential_or_substitute/)
  })
})

describe('multi-step writes', () => {
  it('confirms an inquiry once, with the right lineup', async () => {
    await db.exec(`update inquiry_rsvps set response = case when member_id = (select id from members where name = 'Bob') then 'unavailable' else 'available' end`)
    const [{ id }] = await db.query('select id from gig_inquiries').then((r: { rows: { id: string }[] }) => r.rows)
    const [{ g }] = await q(ADMIN, 'select confirm_inquiry($1) g', [id])
    expect((await q(ADMIN, 'select confirm_inquiry($1) g', [id]))[0].g).toBe(g)
    expect(await q(ADMIN, 'select m.name, p.is_playing from gig_payouts p join members m on m.id = p.member_id order by 1')).toEqual([
      { name: 'Ann', is_playing: true }, { name: 'Bob', is_playing: false },
    ])
    await expect(q(STRANGER, 'select confirm_inquiry($1)', [id])).rejects.toThrow(/not found/)
    await expect(q(null, 'select confirm_inquiry($1)', [id])).rejects.toThrow(/permission denied/)
  })

  it('replaces setlist songs in order', async () => {
    const [{ id }] = await q(ADMIN, 'select id from setlists')
    await q(ADMIN, 'select save_setlist_items($1, $2)', [id, JSON.stringify([{ song_title: 'B', bpm: 90 }, { song_title: 'A' }])])
    expect(await q(ADMIN, 'select position, song_title, bpm from setlist_items order by position')).toEqual([
      { position: 1, song_title: 'B', bpm: 90 }, { position: 2, song_title: 'A', bpm: null },
    ])
  })
})

describe('wedding ceremonies', () => {
  const asked = async (id: string) => (await db.query('select m.name from inquiry_rsvps r join members m on m.id = r.member_id where inquiry_id = $1 order by m.name', [id])).rows.map((r: { name: string }) => r.name)
  const add = async (type: string | null) =>
    (await q(ADMIN, `insert into gig_inquiries (sender_name, sender_email, proposed_date, gig_type) values ('Lot', 'lot@test.dev', '2027-08-01', $1) returning id`, [type]))[0].id

  it('asks everyone until someone is marked, and then only them', async () => {
    expect(await asked(await add('wedding'))).toEqual(['Ann', 'Bob'])
    await q(ADMIN, `update members set plays_weddings = true where name = 'Ann'`)
    expect(await asked(await add('wedding'))).toEqual(['Ann'])
    expect(await asked(await add('event'))).toEqual(['Ann', 'Bob'])
    expect(await asked(await add(null))).toEqual(['Ann', 'Bob'])
  })

  it('follows a change of type, but keeps who already answered', async () => {
    await q(ADMIN, `update members set plays_weddings = true where name = 'Ann'`)
    const id = await add(null)
    await q(ADMIN, `update gig_inquiries set gig_type = 'wedding' where id = $1`, [id])
    expect(await asked(id)).toEqual(['Ann'])
    await q(ADMIN, `update gig_inquiries set gig_type = 'event' where id = $1`, [id])
    expect(await asked(id)).toEqual(['Ann', 'Bob'])
    await db.query(`update inquiry_rsvps set response = 'available' where inquiry_id = $1 and member_id = (select id from members where name = 'Bob')`, [id])
    await q(ADMIN, `update gig_inquiries set gig_type = 'wedding' where id = $1`, [id])
    expect(await asked(id)).toEqual(['Ann', 'Bob'])
  })

  it('lets only admins choose who plays weddings', async () => {
    await expect(q(MEMBER, `update members set plays_weddings = true where name = 'Bob'`)).rejects.toThrow('Only an admin')
  })
})

describe('original emails', () => {
  const original = (user: string) => q(user, 'select body from inquiry_messages')
  const set = (user: string, text: string | null) => q(user, `update gig_inquiries set raw_snippet = $1, notes = 'x' returning raw_snippet`, [text])

  it('are kept apart, where only admins can read them', async () => {
    expect(await set(ADMIN, 'Dear band')).toEqual([{ raw_snippet: null }])
    expect(await original(ADMIN)).toEqual([{ body: 'Dear band' }])
    expect(await original(MEMBER)).toEqual([])
    expect(await original(STRANGER)).toEqual([])
    await expect(q(null, 'select * from inquiry_messages')).rejects.toThrow(/permission denied/)
  })

  it('stay when the request is edited, and go when emptied or deleted', async () => {
    await set(ADMIN, 'Dear band')
    await set(ADMIN, null)
    expect(await set(MEMBER, 'overwritten')).toEqual([])
    expect(await original(ADMIN)).toEqual([{ body: 'Dear band' }])
    await expect(q(MEMBER, 'delete from inquiry_messages')).rejects.toThrow(/permission denied/)
    await set(ADMIN, '')
    expect(await original(ADMIN)).toEqual([])
  })
})

describe('moving a gig back to the requests', () => {
  const id = async () => (await db.query('select id from gig_inquiries')).rows[0].id
  const status = async () => (await db.query('select status from gig_inquiries')).rows[0].status

  it('removes the gig and keeps the answers', async () => {
    const i = await id()
    await db.exec(`update inquiry_rsvps set response = 'available' where member_id = (select id from members where name = 'Ann')`)
    await q(ADMIN, 'select confirm_inquiry($1)', [i])
    expect(await status()).toBe('accepted')
    await q(ADMIN, 'select reopen_inquiry($1)', [i])
    expect(await status()).toBe('polling')
    expect((await db.query('select id from gigs')).rows).toEqual([])
    expect((await db.query(`select response from inquiry_rsvps order by response`)).rows).toEqual([{ response: 'available' }, { response: 'pending' }])
    await q(ADMIN, 'select confirm_inquiry($1)', [i])
    expect(await status()).toBe('accepted')
  })

  it('refuses strangers, and gigs that were paid out', async () => {
    const i = await id()
    await q(ADMIN, 'select confirm_inquiry($1)', [i])
    await expect(q(null, 'select reopen_inquiry($1)', [i])).rejects.toThrow(/permission denied/)
    await expect(q(STRANGER, 'select reopen_inquiry($1)', [i])).rejects.toThrow('Inquiry not found')
    await db.exec('update gig_payouts set is_paid = true')
    await expect(q(ADMIN, 'select reopen_inquiry($1)', [i])).rejects.toThrow('marked as paid')
    expect((await db.query('select id from gigs')).rows).toHaveLength(1)
  })
})

it('keeps the song list for admins', async () => {
  await q(ADMIN, `insert into wedding_file (name, mime, data) values ('songs.pdf', 'application/pdf', 'AAAA')`)
  expect(await q(ADMIN, 'select name from wedding_file')).toHaveLength(1)
  expect(await q(MEMBER, 'select name from wedding_file')).toEqual([])
  await expect(q(null, 'select name from wedding_file')).rejects.toThrow(/permission denied/)
  await expect(q(ADMIN, `update wedding_file set data = repeat('A', 2900000)`)).rejects.toThrow(/check constraint/)
})

it('links setlists to songs, and keeps the title when a song is deleted', async () => {
  const song = (await q(ADMIN, 'select id from songs'))[0].id
  const list = (await q(ADMIN, 'select id from setlists'))[0].id
  await q(ADMIN, 'select save_setlist_items($1, $2)', [list, JSON.stringify([{ song_id: song, song_title: 'Song', bpm: 90 }, { song_id: null, song_title: 'Break' }])])
  expect(await q(ADMIN, 'select song_id, song_title, bpm from setlist_items order by position')).toEqual([{ song_id: song, song_title: 'Song', bpm: 90 }, { song_id: null, song_title: 'Break', bpm: null }])
  await q(ADMIN, 'delete from songs')
  expect(await q(ADMIN, 'select song_id, song_title from setlist_items order by position')).toEqual([{ song_id: null, song_title: 'Song' }, { song_id: null, song_title: 'Break' }])
})

describe('what members may do', () => {
  const inquiry = async () => (await db.query('select id from gig_inquiries')).rows[0].id
  const gig = () => q(MEMBER, 'select title, contact_name, contact_phone, contact_email, logistics_notes from band_gigs')

  it('see and answer only their own requests, without the organizer', async () => {
    const [{ r }] = await q(MEMBER, 'select my_requests() r')
    expect(r).toEqual([{ token: expect.any(String), response: 'pending', proposed_date: '2027-06-12', venue_name: 'De Zaal' }])
    const [{ d }] = await q(MEMBER, 'select get_rsvp_by_token($1) d', [r[0].token])
    expect(d.member_name).toBe('Bob')
    expect(JSON.stringify(d)).not.toContain('Org')
    expect((await q(STRANGER, 'select my_requests() r'))[0].r).toEqual([])
    await expect(q(null, 'select my_requests()')).rejects.toThrow(/permission denied/)
    await db.exec(`update gig_inquiries set status = 'declined'`)
    expect((await q(MEMBER, 'select my_requests() r'))[0].r).toEqual([])
  })

  it('cannot add, change, confirm or reopen requests', async () => {
    const id = await inquiry()
    await expect(q(MEMBER, `insert into gig_inquiries (sender_name, sender_email, proposed_date) values ('X', 'x@test.dev', '2027-08-01')`)).rejects.toThrow(/row-level security/)
    expect(await q(MEMBER, `update gig_inquiries set status = 'declined' returning id`)).toEqual([])
    expect(await q(MEMBER, 'delete from gig_inquiries returning id')).toEqual([])
    expect(await q(MEMBER, `update inquiry_rsvps set response = 'available' returning id`)).toEqual([])
    await expect(q(MEMBER, 'select confirm_inquiry($1)', [id])).rejects.toThrow('Inquiry not found')
    await expect(q(MEMBER, 'select reopen_inquiry($1)', [id])).rejects.toThrow('Inquiry not found')
    await expect(q(MEMBER, `select import_bookers('[{"name":"X"}]')`)).rejects.toThrow(/row-level security/)
  })

  it('see the contact of a gig only while it is active', async () => {
    await q(ADMIN, `update gig_inquiries set proposed_date = current_date, notes = 'Call Org', sender_phone = '04'`)
    expect(await gig()).toEqual([])
    await q(ADMIN, 'select confirm_inquiry($1)', [await inquiry()])
    const active = { title: 'De Zaal', contact_name: 'Org', contact_phone: '04', contact_email: 'org@test.dev', logistics_notes: 'Call Org' }
    const hidden = { title: 'De Zaal', contact_name: null, contact_phone: null, contact_email: null, logistics_notes: null }
    expect(await gig()).toEqual([active])
    for (const change of [`status = 'cancelled'`, `status = 'completed'`, `status = 'confirmed', gig_date = current_date - 8`]) {
      await db.exec(`update gigs set ${change}`)
      expect(await gig()).toEqual([hidden])
    }
    await db.exec('update gigs set gig_date = current_date - 7')
    expect(await gig()).toEqual([active])
    expect(await q(MEMBER, 'select * from gigs')).toEqual([])
    expect(await q(STRANGER, 'select * from band_gigs')).toEqual([])
    await expect(q(null, 'select * from band_gigs')).rejects.toThrow(/permission denied/)
  })

  it('read gigs, payouts and rehearsals, but do not change them', async () => {
    await q(ADMIN, 'select confirm_inquiry($1)', [await inquiry()])
    await expect(q(MEMBER, `update band_gigs set title = 'X'`)).rejects.toThrow(/cannot update view/)
    await expect(q(MEMBER, 'delete from band_gigs')).rejects.toThrow(/cannot delete from view/)
    await expect(q(MEMBER, `insert into gigs (title, gig_date, venue_name) values ('X', '2027-01-01', 'X')`)).rejects.toThrow(/row-level security/)
    expect(await q(MEMBER, 'select * from gig_payouts')).toHaveLength(2)
    expect(await q(MEMBER, 'update gig_payouts set is_paid = true returning id')).toEqual([])
    expect(await q(MEMBER, `update rehearsals set title = 'X' returning id`)).toEqual([])
    expect(await q(MEMBER, 'delete from rehearsals returning id')).toEqual([])
    await expect(q(MEMBER, `insert into rehearsals (rehearsal_date, start_time, location_name) values ('2027-01-01', '20:00', 'X')`)).rejects.toThrow(/row-level security/)
  })

  it('answer for rehearsals only for themselves', async () => {
    expect(await q(MEMBER, `update rehearsal_attendance set status = 'late' returning status`)).toEqual([{ status: 'late' }])
    await expect(q(MEMBER, `update rehearsal_attendance set member_id = (select id from members where name = 'Ann')`)).rejects.toThrow()
    await db.exec('delete from rehearsal_attendance')
    const add = (name: string) => q(MEMBER, `insert into rehearsal_attendance (rehearsal_id, member_id, status) select r.id, m.id, 'absent' from rehearsals r, members m where m.name = $1
      on conflict (rehearsal_id, member_id) do update set status = excluded.status returning status`, [name])
    await expect(add('Ann')).rejects.toThrow(/row-level security/)
    expect(await add('Bob')).toEqual([{ status: 'absent' }])
    expect(await q(ADMIN, `update rehearsal_attendance set status = 'attending' returning status`)).toHaveLength(1)
  })

  it('read songs and setlists, but do not change them', async () => {
    for (const t of ['songs', 'setlists', 'setlist_items']) {
      expect(await q(MEMBER, `select * from ${t}`)).toHaveLength(1)
      expect(await q(MEMBER, `delete from ${t} returning id`)).toEqual([])
    }
    expect(await q(MEMBER, `update songs set lyrics = 'X' returning id`)).toEqual([])
    await expect(q(MEMBER, `insert into songs (title) values ('X')`)).rejects.toThrow(/row-level security/)
    const [{ id }] = await q(MEMBER, 'select id from setlists')
    await expect(q(MEMBER, 'select save_setlist_items($1, $2)', [id, '[{"song_title":"X"}]'])).rejects.toThrow(/row-level security/)
    await q(MEMBER, 'select save_setlist_items($1, $2)', [id, '[]'])
    expect(await q(MEMBER, 'select song_title from setlist_items')).toEqual([{ song_title: 'Song' }])
  })

  it('keep their own version of a song, which nobody else sees or changes', async () => {
    const add = (user: string, name: string) => q(user, `insert into my_songs (song_id, member_id, lyrics) select s.id, m.id, 'Am' from songs s, members m where m.name = $1
      on conflict (member_id, song_id) do update set lyrics = excluded.lyrics returning lyrics`, [name])
    expect(await add(MEMBER, 'Bob')).toEqual([{ lyrics: 'Am' }])
    expect(await add(MEMBER, 'Bob')).toHaveLength(1)
    await expect(add(MEMBER, 'Ann')).rejects.toThrow(/row-level security/)
    await expect(add(ADMIN, 'Bob')).rejects.toThrow(/row-level security/)
    expect(await q(ADMIN, 'select * from my_songs')).toEqual([])
    expect(await q(STRANGER, 'select * from my_songs')).toEqual([])
    await expect(q(null, 'select * from my_songs')).rejects.toThrow(/permission denied/)
    expect(await q(MEMBER, 'select lyrics from songs')).toEqual([{ lyrics: null }])
  })
})

it('lets admins choose the colors of songs, and everyone in the band see them', async () => {
  const up = (user: string, color: string) => q(user, `insert into song_colors (kind, color) values ('own', $1) on conflict (kind) do update set color = excluded.color returning color`, [color])
  expect(await up(ADMIN, '#123abc')).toEqual([{ color: '#123abc' }])
  await expect(up(MEMBER, '#000000')).rejects.toThrow(/row-level security/)
  await expect(up(ADMIN, 'red')).rejects.toThrow(/check/)
  expect(await q(MEMBER, `select color from song_colors where kind = 'own'`)).toEqual([{ color: '#123abc' }])
  expect(await q(MEMBER, 'select is_cover from songs')).toEqual([{ is_cover: null }])
})

it('keeps several recordings per song, as a list', async () => {
  const list = [{ label: 'Without drums', url: 'https://a.test/1.mp3' }]
  expect(await q(ADMIN, 'update songs set recordings = $1 returning recordings', [JSON.stringify(list)])).toEqual([{ recordings: list }])
  await expect(q(ADMIN, `update songs set recordings = '{}'`)).rejects.toThrow(/check/)
})

describe('creation days', () => {
  const ids = async () => Object.fromEntries((await q(ADMIN, 'select id, name from members')).map((m: { id: string; name: string }) => [m.name, m.id]))
  const make = (user: string, onlyFor: string[]) => q(user, `insert into rehearsals (title, kind, only_for, rehearsal_date, location_name) values ('Creatiedag', 'creation', $1, '2027-02-01', '') returning id`, [onlyFor])

  it('are seen only by the members they are for, with their attendance and comments', async () => {
    const { Ann, Bob } = await ids()
    const [{ id }] = await make(ADMIN, [Ann])
    await q(ADMIN, `insert into rehearsal_attendance (rehearsal_id, member_id) values ($1, $2)`, [id, Ann])
    await q(ADMIN, `insert into event_comments (rehearsal_id, member_id, body) values ($1, $2, 'Bring the laptop')`, [id, Ann])
    expect(await q(MEMBER, `select * from rehearsals where id = $1`, [id])).toEqual([])
    expect(await q(MEMBER, `select * from rehearsal_attendance where rehearsal_id = $1`, [id])).toEqual([])
    expect(await q(MEMBER, `select * from event_comments where rehearsal_id = $1`, [id])).toEqual([])
    await expect(q(MEMBER, `insert into event_comments (rehearsal_id, member_id, body) values ($1, $2, 'Hi')`, [id, Bob])).rejects.toThrow(/row-level security/)
    await expect(q(MEMBER, `insert into rehearsal_attendance (rehearsal_id, member_id) values ($1, $2)`, [id, Bob])).rejects.toThrow(/row-level security/)
    expect(await q(ADMIN, `select title from rehearsals where id = $1`, [id])).toEqual([{ title: 'Creatiedag' }])
    expect((await q(MEMBER, 'select * from rehearsals')).length).toBe(1) // the band rehearsal is still there
  })

  it('also work for a rehearsal: only the people on its list see it, and admins always do', async () => {
    const { Ann, Bob } = await ids()
    const [{ id }] = await q(ADMIN, `insert into rehearsals (only_for, rehearsal_date, location_name) values ($1, '2027-03-01', 'Shed') returning id`, [[Bob]])
    expect(await q(MEMBER, `select id from rehearsals where id = $1`, [id])).toHaveLength(1)
    expect(await q(ADMIN, `update rehearsals set only_for = $2 where id = $1 returning id`, [id, [Ann]])).toHaveLength(1)
    expect(await q(MEMBER, `select id from rehearsals where id = $1`, [id])).toEqual([])
    expect(await q(ADMIN, `update rehearsals set only_for = $2 where id = $1 returning id`, [id, [Bob]])).toHaveLength(1)
    expect(await q(ADMIN, `select id from rehearsals where id = $1`, [id])).toHaveLength(1)
  })

  it('stay hidden from an admin they are not for, who also cannot make one without themselves', async () => {
    const { Bob } = await ids()
    await expect(make(ADMIN, [Bob])).rejects.toThrow(/row-level security/)
    await db.query(`insert into rehearsals (kind, only_for, rehearsal_date, location_name) values ('creation', $1, '2027-02-02', '')`, [[Bob]])
    expect(await q(ADMIN, `select * from rehearsals where kind = 'creation'`)).toEqual([])
    expect(await q(ADMIN, `update rehearsals set title = 'x' where kind = 'creation' returning id`)).toEqual([])
    expect(await q(MEMBER, `select kind from rehearsals where kind = 'creation'`)).toEqual([{ kind: 'creation' }])
    await expect(q(ADMIN, `insert into rehearsals (kind, rehearsal_date, location_name) values ('creation', '2027-02-03', '')`)).rejects.toThrow(/check/)
  })
})

describe('comments', () => {
  it('lets members comment on gigs and rehearsals for themselves, and remove only their own', async () => {
    const [{ id: gig }] = (await db.query(`insert into gigs (title, venue_name, gig_date) values ('Fest', 'Park', '2027-07-01') returning id`)).rows
    const say = (user: string, name: string, body: string) => q(user, `insert into event_comments (gig_id, member_id, body) select $3, m.id, $2 from members m where m.name = $1 returning id`, [name, body, gig])
    const [{ id }] = await say(MEMBER, 'Bob', 'I bring the PA')
    await expect(say(MEMBER, 'Ann', 'Not me')).rejects.toThrow(/row-level security/)
    await expect(say(MEMBER, 'Bob', '   ')).rejects.toThrow(/check/)
    const [{ id: ann }] = await say(ADMIN, 'Ann', 'Thanks!')
    expect((await q(MEMBER, 'select body from event_comments order by created_at')).map((c: { body: string }) => c.body)).toEqual(['I bring the PA', 'Thanks!'])
    expect(await q(MEMBER, 'delete from event_comments where id = $1 returning id', [ann])).toEqual([])
    expect(await q(ADMIN, 'delete from event_comments where id = $1 returning id', [id])).toHaveLength(1)
    expect(await q(STRANGER, 'select * from event_comments')).toEqual([])
    await expect(q(null, 'select * from event_comments')).rejects.toThrow(/permission denied/)
  })

  it('move along when an admin merges two events, but not between events they cannot see', async () => {
    const make = (onlyFor: string[] | null) => db.query(`insert into rehearsals (title, kind, only_for, rehearsal_date, location_name) values ('C', $2, $1, '2027-04-01', '') returning id`, [onlyFor, onlyFor ? 'creation' : 'rehearsal']).then((r) => (r.rows[0] as { id: string }).id)
    const { Ann, Bob } = Object.fromEntries((await q(ADMIN, 'select id, name from members')).map((m: { id: string; name: string }) => [m.name, m.id]))
    const [a, b, hidden] = [await make([Ann]), await make([Ann, Bob]), await make([Bob])]
    await db.query(`insert into event_comments (rehearsal_id, member_id, body) values ($1, $2, 'Mine'), ($3, $2, 'Hidden')`, [b, Bob, hidden])
    await expect(q(MEMBER, 'select move_comments($1, $2)', [b, a])).rejects.toThrow(/Only admins/)
    await expect(q(ADMIN, 'select move_comments($1, $2)', [hidden, a])).rejects.toThrow(/can't be merged/)
    await q(ADMIN, 'select move_comments($1, $2)', [b, a])
    expect(await q(ADMIN, 'select body from event_comments where rehearsal_id = $1', [a])).toEqual([{ body: 'Mine' }])
    expect((await db.query('select body from event_comments where rehearsal_id = $1', [hidden])).rows).toEqual([{ body: 'Hidden' }])
  })
})

describe('open requests', () => {
  it('keep their possible dates, are not asked to members, and become a gig only once a date is chosen', async () => {
    const [{ id }] = await q(ADMIN, `update gig_inquiries set open_dates = '{2027-03-03,2027-03-05}', offered_dates = '{2027-03-05}', proposed_date = '2027-03-05' returning id`)
    expect((await q(MEMBER, 'select my_requests() r'))[0].r).toEqual([])
    await expect(q(ADMIN, 'select confirm_inquiry($1)', [id])).rejects.toThrow(/open_requests_have_no_gig/)
    await expect(q(ADMIN, `update gig_inquiries set open_dates = '{}'`)).rejects.toThrow(/check/)
    await q(ADMIN, `update gig_inquiries set open_dates = null, offered_dates = null where id = $1`, [id])
    expect((await q(MEMBER, 'select my_requests() r'))[0].r).toHaveLength(1)
    expect(await q(ADMIN, 'select confirm_inquiry($1) g', [id])).toHaveLength(1)
  })
})
