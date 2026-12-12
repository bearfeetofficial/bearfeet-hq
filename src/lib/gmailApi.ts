import { googleFetch, GoogleError } from './googleAuth'
import { parseInquiry } from '../utils/inquiryParser'
import type { Inquiry } from './types'

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'

export interface GmailPart {
  mimeType?: string
  headers?: { name: string; value: string }[]
  body?: { data?: string }
  parts?: GmailPart[]
}
interface GmailMessage {
  id: string
  threadId: string
  internalDate: string
  labelIds?: string[]
  payload: GmailPart
}

export type InquiryCandidate = Omit<Inquiry, 'id' | 'status' | 'reply_draft_id' | 'booker_id' | 'proposed_date'> & {
  proposed_date: string | null
  sent_on: string
}

/** How many emails one click reads, to keep it quick and the AI bill predictable. */
export const BATCH = 20

/** The next emails matching the query that the app hasn't seen, with whatever simple rules could read. */
export async function findInquiries(query: string, seenThreads: Set<string>): Promise<{ candidates: InquiryCandidate[]; more: boolean }> {
  const fresh = new Set<string>()
  let pageToken: string | undefined
  do {
    const params = new URLSearchParams({ q: query, maxResults: '100', ...(pageToken && { pageToken }) })
    const page = await googleFetch<{ messages?: { threadId: string }[]; nextPageToken?: string }>(`${API}/messages?${params}`)
    for (const m of page.messages ?? []) if (!seenThreads.has(m.threadId)) fresh.add(m.threadId)
    pageToken = page.nextPageToken
  } while (pageToken && fresh.size <= BATCH)

  const threads = await Promise.all(
    [...fresh].slice(0, BATCH).map((id) => googleFetch<{ messages: GmailMessage[] }>(`${API}/threads/${id}?format=full`)),
  )
  // The request is the first message that isn't your own
  const requests = threads.flatMap((t) => t.messages.find((m) => !m.labelIds?.some((l) => l === 'SENT' || l === 'DRAFT')) ?? [])
  return { candidates: requests.map(toCandidate), more: fresh.size > BATCH }
}

function toCandidate(message: GmailMessage): InquiryCandidate {
  const subject = header(message.payload, 'Subject')
  const body = messageText(message.payload)
  const from = parseSender(header(message.payload, 'Reply-To') || header(message.payload, 'From'))
  const sent = new Date(Number(message.internalDate))
  const parsed = parseInquiry(`${subject}\n${body}`, sent)
  return {
    gmail_thread_id: message.threadId,
    gmail_message_id: message.id,
    sent_on: sent.toISOString().slice(0, 10),
    sender_name: from.name,
    sender_email: from.email,
    sender_phone: null,
    organization: null,
    subject: subject || null,
    raw_snippet: body.slice(0, 6000),
    proposed_date: parsed.date,
    start_time: parsed.startTime,
    end_time: parsed.endTime,
    venue_name: null,
    venue_address: null,
    offered_fee: parsed.fee,
    event_type: null,
    audience_size: null,
    gig_size: null,
    bring_pa: null,
    notes: null,
  }
}

/** Creates the reply in the organiser's thread, or updates the draft made earlier. Returns the draft id. */
export async function saveReplyDraft(inquiry: Inquiry, body: string): Promise<string> {
  let messageId = ''
  let references = ''
  let subject = inquiry.subject ?? 'Your gig request'
  if (inquiry.gmail_message_id) {
    const params = new URLSearchParams({ format: 'metadata' })
    for (const h of ['Message-ID', 'References', 'Subject']) params.append('metadataHeaders', h)
    const original = await googleFetch<GmailMessage>(`${API}/messages/${inquiry.gmail_message_id}?${params}`)
    messageId = header(original.payload, 'Message-ID')
    references = header(original.payload, 'References')
    subject = header(original.payload, 'Subject') || subject
  }
  const message = {
    raw: buildReply({ to: inquiry.sender_email, subject, body, messageId, references }),
    ...(inquiry.gmail_thread_id ? { threadId: inquiry.gmail_thread_id } : {}),
  }
  if (inquiry.reply_draft_id) {
    try {
      return (await googleFetch<{ id: string }>(`${API}/drafts/${inquiry.reply_draft_id}`, { method: 'PUT', body: { message } })).id
    } catch (e) {
      // Sent or deleted in Gmail since: make a new one
      if (!(e instanceof GoogleError && e.status === 404)) throw e
    }
  }
  return (await googleFetch<{ id: string }>(`${API}/drafts`, { method: 'POST', body: { message } })).id
}

/** RFC 822 message, base64url-encoded as Gmail expects. */
export function buildReply(m: { to: string; subject: string; body: string; messageId: string; references: string }): string {
  const subject = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`
  const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
  const headers = [
    `To: ${oneLine(m.to)}`,
    `Subject: ${encodeHeader(oneLine(subject))}`,
    ...(m.messageId
      ? [`In-Reply-To: ${oneLine(m.messageId)}`, `References: ${oneLine(`${m.references} ${m.messageId}`)}`]
      : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
  ]
  const body = toBase64(m.body.replace(/\r?\n/g, '\r\n')).replace(/.{76}/g, '$&\r\n')
  return toBase64(`${headers.join('\r\n')}\r\n\r\n${body}`).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// RFC 2047: encoded words may be at most 75 characters, so long subjects are split
function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value
  const chunks: string[] = []
  let chunk = ''
  for (const char of value) {
    if (new TextEncoder().encode(chunk + char).length > 45) {
      chunks.push(chunk)
      chunk = ''
    }
    chunk += char
  }
  return [...chunks, chunk].map((c) => `=?UTF-8?B?${toBase64(c)}?=`).join('\r\n ')
}

function toBase64(text: string): string {
  return btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''))
}

function fromBase64Url(data: string): string {
  const binary = atob(data.replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
}

function header(part: GmailPart, name: string): string {
  return part.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''
}

export function parseSender(value: string): { name: string; email: string } {
  const m = value.match(/^\s*"?(.*?)"?\s*<([^<>]+)>/)
  const email = (m?.[2] ?? value).trim()
  return { name: m?.[1] || email, email }
}

function findPart(part: GmailPart, type: string): string | null {
  if (part.mimeType === type && part.body?.data) return fromBase64Url(part.body.data)
  for (const p of part.parts ?? []) {
    const found = findPart(p, type)
    if (found) return found
  }
  return null
}

export function messageText(payload: GmailPart): string {
  const plain = findPart(payload, 'text/plain')
  if (plain) return plain.trim()
  const html = findPart(payload, 'text/html')
  if (!html) return ''
  // DOMParser documents are inert: no scripts run and no images load
  const doc = new DOMParser().parseFromString(html.replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '$&\n'), 'text/html')
  doc.querySelectorAll('style, script').forEach((el) => el.remove())
  return (doc.body.textContent ?? '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
}
