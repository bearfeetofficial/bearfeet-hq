import { beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain JS helper
import { as, createDb } from '../dev/pglite.mjs'

const ADMIN = '00000000-0000-4000-8000-000000000001'
const MEMBER = '00000000-0000-4000-8000-000000000002'
const STRANGER = '00000000-0000-4000-8000-000000000003'
const TABLES = ['band_settings', 'members', 'gig_inquiries', 'inquiry_rsvps', 'setlists', 'setlist_items', 'gigs', 'gig_payouts', 'rehearsals', 'rehearsal_attendance']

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
    if (!t.startsWith('gig') || t === 'gig_inquiries') expect((await q(MEMBER, `select * from ${t}`)).length).toBeGreaterThan(0)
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
    const [{ g }] = await q(MEMBER, 'select confirm_inquiry($1) g', [id])
    expect((await q(MEMBER, 'select confirm_inquiry($1) g', [id]))[0].g).toBe(g)
    expect(await q(MEMBER, 'select m.name, p.is_playing from gig_payouts p join members m on m.id = p.member_id order by 1')).toEqual([
      { name: 'Ann', is_playing: true }, { name: 'Bob', is_playing: false },
    ])
    await expect(q(STRANGER, 'select confirm_inquiry($1)', [id])).rejects.toThrow(/not found/)
    await expect(q(null, 'select confirm_inquiry($1)', [id])).rejects.toThrow(/permission denied/)
  })

  it('replaces setlist songs in order', async () => {
    const [{ id }] = await q(MEMBER, 'select id from setlists')
    await q(MEMBER, 'select save_setlist_items($1, $2)', [id, JSON.stringify([{ song_title: 'B', bpm: 90 }, { song_title: 'A' }])])
    expect(await q(MEMBER, 'select position, song_title, bpm from setlist_items order by position')).toEqual([
      { position: 1, song_title: 'B', bpm: 90 }, { position: 2, song_title: 'A', bpm: null },
    ])
  })
})
