// Mirrors supabase/migrations
import type { BusyTime } from '../utils/availability'

export interface BandSettings {
  id: number
  band_name: string
  default_km_rate: number
  default_band_cut_pct: number
  gmail_query: string
  min_players: number
  reply_notes: string | null
  wedding_reply: string | null
  event_reply: string | null
  calendar_account: string | null
}

export interface Member {
  id: string
  auth_user_id: string | null
  name: string
  email: string
  role: string | null
  is_admin: boolean
  is_active: boolean
  is_essential: boolean
  is_substitute: boolean
  plays_weddings: boolean
  google_calendar_id: string | null
  home_address: string | null
  home_lat: number | null
  home_lng: number | null
  iban: string | null
}

/** Weekly busy times. Members only get their own, and the app never shows those of someone else. */
export interface MemberBusy {
  member_id: string
  times: BusyTime[]
}

export type InquiryStatus = 'new' | 'polling' | 'ready_to_reply' | 'accepted' | 'declined' | 'archived'

/** A wedding ceremony, or any other gig. Null: not sorted yet. */
export type GigType = 'wedding' | 'event'
/** What someone books the band for. */
export type BookerKind = 'wedding' | 'private' | 'company' | 'public'

export interface Inquiry {
  id: string
  gig_type: GigType | null
  gmail_account: string | null
  gmail_thread_id: string | null
  gmail_message_id: string | null
  sender_name: string
  sender_email: string
  sender_phone: string | null
  organization: string | null
  booker_id: string | null
  subject: string | null
  /** Only for saving: the database moves it to inquiry_messages, so reading gives null. */
  raw_snippet: string | null
  proposed_date: string
  /** An open request: the dates they could have us. Null when they asked for one date. */
  open_dates: string[] | null
  /** The dates we offer them, for an open request. */
  offered_dates: string[] | null
  start_time: string | null
  end_time: string | null
  venue_name: string | null
  venue_address: string | null
  offered_fee: number | null
  event_type: string | null
  occasion: BookerKind | null
  audience_size: number | null
  gig_size: 'small' | 'medium' | 'large' | null
  bring_pa: boolean | null
  status: InquiryStatus
  reply_draft_id: string | null
  last_sent_at: string | null
  last_received_at: string | null
  settled_at: string | null
  created_at: string
  notes: string | null
}

/** The original email, for admins only. */
export interface InquiryMessage {
  inquiry_id: string
  body: string
}

/** The song list that goes with wedding replies. */
export interface WeddingFile {
  id: number
  name: string
  mime: string
  data: string // base64
}

export interface Booker {
  id: string
  name: string
  email: string | null
  website: string | null
  address: string | null
  phone: string | null
  organization: string | null
  notes: string | null
  last_contacted_at: string | null
  no_contact: boolean
  kind: BookerKind | null
}

export type CalendarStatus = 'free' | 'busy' | 'unknown'
export type RsvpResponse = 'pending' | 'available' | 'unavailable' | 'tentative'

export interface Rsvp {
  id: string
  inquiry_id: string
  member_id: string
  rsvp_token: string
  calendar_status: CalendarStatus
  response: RsvpResponse
  responded_at: string | null
  comment: string | null
}

export interface PublicRsvp {
  band_name: string
  member_name: string
  response: RsvpResponse
  comment: string | null
  is_open: boolean
  proposed_date: string
  start_time: string | null
  end_time: string | null
  venue_name: string | null
  venue_address: string | null
  offered_fee: number | null
}

export interface Setlist {
  id: string
  title: string
  notes: string | null
}

export interface Recording {
  /** Such as "Without drums"; may be empty */
  label: string
  url: string
}

export interface Song {
  id: string
  title: string
  artist: string | null
  musical_key: string | null
  bpm: number | null
  duration_seconds: number | null
  structure: string | null
  lyrics: string | null
  recordings: Recording[]
  doc_url: string | null
  notes: string | null
  /** Null: not chosen yet */
  is_cover: boolean | null
}

/** Your own notes and version of the lyrics. Null lyrics: the band's version. */
export interface MySong {
  id: string
  song_id: string
  member_id: string
  notes: string | null
  lyrics: string | null
}

/** The song's own values win over the copies here, see utils/setlist. */
export interface SetlistItem {
  id: string
  setlist_id: string
  position: number
  song_id: string | null
  song_title: string
  musical_key: string | null
  bpm: number | null
  duration_seconds: number | null
  performance_notes: string | null
}

export interface Gig {
  id: string
  inquiry_id: string | null
  booker_id: string | null
  title: string
  gig_date: string
  load_in_time: string | null
  soundcheck_time: string | null
  doors_time: string | null
  set_start_time: string | null
  set_end_time: string | null
  venue_name: string
  venue_address: string | null
  venue_lat: number | null
  venue_lng: number | null
  contact_name: string | null
  contact_phone: string | null
  contact_email: string | null
  gross_fee: number
  km_rate: number
  band_cut_pct: number
  extra_expenses: number
  extra_expenses_note: string | null
  setlist_id: string | null
  logistics_notes: string | null
  /** An event made in Google itself. Null: the app makes one. */
  calendar_event_id: string | null
  status: 'confirmed' | 'completed' | 'cancelled'
}

/** The view members read: the contact and logistics are null unless the gig is active. */
export type BandGig = Omit<Gig, 'inquiry_id' | 'booker_id' | 'venue_lat' | 'venue_lng' | 'calendar_event_id'>

/** An open request you were asked for. */
export interface MyRequest {
  token: string
  response: RsvpResponse
  proposed_date: string
  venue_name: string | null
}

export interface GigPayout {
  id: string
  gig_id: string
  member_id: string
  is_playing: boolean
  carpool_with_member_id: string | null
  round_trip_km: number
  km_manually_overridden: boolean
  travel_compensation: number
  equal_pot_share: number
  total_payout: number
  is_paid: boolean
}

export interface Rehearsal {
  id: string
  title: string
  /** A creation day is for only some members, and only they see it. */
  kind: 'rehearsal' | 'creation'
  only_for: string[] | null
  rehearsal_date: string
  /** Null: all day. */
  start_time: string | null
  end_time: string | null
  calendar_event_id: string | null
  location_name: string
  location_address: string | null
  setlist_id: string | null
  rehearsal_plan: string | null
}

export interface Attendance {
  id: string
  rehearsal_id: string
  member_id: string
  status: 'attending' | 'absent' | 'late'
  note: string | null
}

export interface EventComment {
  id: string
  gig_id: string | null
  rehearsal_id: string | null
  member_id: string
  body: string
  created_at: string
}
