import { googleFetch, GoogleError } from './googleAuth'
import { maybeGigRequest } from '../utils/gigWords'
import { parseInquiry } from '../utils/inquiryParser'
import type { Inquiry, WeddingFile } from './types'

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

export type InquiryCandidate = Omit<Inquiry, 'id' | 'status' | 'reply_draft_id' | 'last_sent_at' | 'last_received_at' | 'settled_at' | 'created_at' | 'booker_id' | 'proposed_date'> & {
  proposed_date: string | null
  sent_on: string
}

/** How many emails one click gives to the AI, to keep it quick and the bill predictable. */
export const BATCH = 20
/** How many the browser itself looks through per click. That costs nothing but time. */
export const LOOK = 100

/** The next conversations matching the query that the app hasn't seen, newest first. */
async function nextIds(query: string, seenThreads: Set<string>, count: number): Promise<{ ids: string[]; more: boolean }> {
  const fresh = new Set<string>()
  let pageToken: string | undefined
  do {
    const params = new URLSearchParams({ q: query, maxResults: '100', ...(pageToken && { pageToken }) })
    const page = await googleFetch<{ messages?: { threadId: string }[]; nextPageToken?: string }>(`${API}/messages?${params}`)
    for (const m of page.messages ?? []) if (!seenThreads.has(m.threadId)) fresh.add(m.threadId)
    pageToken = page.nextPageToken
  } while (pageToken && fresh.size <= count)
  return { ids: [...fresh].slice(0, count), more: fresh.size > count }
}

async function readThreads(ids: string[]): Promise<GmailMessage[][]> {
  const threads = await Promise.all(
    ids.map((id) => googleFetch<{ messages: GmailMessage[] }>(`${API}/threads/${id}?format=full`)),
  )
  return threads.map((t) => t.messages.filter((m) => !m.labelIds?.includes('DRAFT')))
}

const isOwn = (m: GmailMessage) => Boolean(m.labelIds?.includes('SENT'))
const senderOf = (m: GmailMessage) => parseSender(header(m.payload, 'Reply-To') || header(m.payload, 'From'))
const sentOn = (m: GmailMessage) => new Date(Number(m.internalDate)).toISOString().slice(0, 10)

/** Opens a conversation in Gmail, in the right mailbox when you are signed in to several. */
export const gmailLink = (threadId: string, account: string | null) =>
  `https://mail.google.com/mail/${account ? `?authuser=${encodeURIComponent(account)}` : 'u/0/'}#all/${threadId}`

export const mailbox = async () => (await googleFetch<{ emailAddress: string }>(`${API}/profile`)).emailAddress

/** New emails, with whatever simple rules could read, split into possible requests and the rest. */
export async function findInquiries(query: string, seenThreads: Set<string>, bandName: string): Promise<{ candidates: InquiryCandidate[]; unlikely: InquiryCandidate[]; more: boolean }> {
  const account = await mailbox()
  const { ids, more } = await nextIds(query, seenThreads, LOOK)
  const candidates: InquiryCandidate[] = []
  const unlikely: InquiryCandidate[] = []
  let looked = 0
  for (; looked < ids.length && candidates.length < BATCH; looked += BATCH) {
    for (const messages of await readThreads(ids.slice(looked, looked + BATCH))) {
      const first = messages.find((m) => !isOwn(m)) // the request is the first message that isn't your own
      if (!first) continue
      const c = toCandidate(first, account)
      const list = maybeGigRequest(`${c.subject ?? ''}\n${c.raw_snippet ?? ''}`, bandName) ? candidates : unlikely
      list.push(c)
    }
  }
  return { candidates, unlikely, more: more || looked < ids.length }
}

/** When each side last wrote in a conversation, or null when it isn't in this mailbox (anymore). */
export async function lastMessages(threadId: string): Promise<{ sent: string | null; received: string | null } | null> {
  const thread = await googleFetch<{ messages?: GmailMessage[] }>(`${API}/threads/${threadId}?format=minimal`).catch((e: unknown) => {
    if (e instanceof GoogleError && e.status === 404) return null
    throw e
  })
  if (!thread) return null
  const messages = (thread.messages ?? []).filter((m) => !m.labelIds?.some((l) => ['DRAFT', 'TRASH', 'SPAM'].includes(l)))
  const last = (own: boolean) => {
    const times = messages.filter((m) => isOwn(m) === own).map((m) => Number(m.internalDate))
    return times.length ? new Date(Math.max(...times)).toISOString() : null
  }
  return { sent: last(true), received: last(false) }
}

export interface Conversation {
  thread_id: string
  account: string
  subject: string
  sender: { name: string; email: string }
  sent_on: string
  text: string
}

/** Whole conversations with someone else, for finding out what came of them. */
export async function findConversations(query: string, seenThreads: Set<string>, count = BATCH): Promise<{ conversations: Conversation[]; skipped: string[]; more: boolean }> {
  const account = await mailbox()
  const { ids, more } = await nextIds(query, seenThreads, count)
  const threads = await readThreads(ids)
  const conversations: Conversation[] = []
  const skipped: string[] = []
  for (const messages of threads) {
    if (!messages.length) continue
    const other = messages.find((m) => !isOwn(m))
    // You wrote first and nobody answered: the recipient is still the contact
    const sender = other ? senderOf(other) : parseSender(header(messages[0].payload, 'To').split(/,(?=[^"]*(?:"[^"]*"[^"]*)*$)/)[0])
    const text = conversationText(messages)
    if (!text || !sender.email.includes('@')) skipped.push(messages[0].threadId)
    else conversations.push({ thread_id: messages[0].threadId, account, subject: header(messages[0].payload, 'Subject'), sender, sent_on: sentOn(messages[0]), text })
  }
  return { conversations, skipped, more }
}

/** The latest conversations with someone, also those that came in through a contact form and only name their address. */
export const conversationsWith = (email: string, seenThreads: string[] = [], count = 10) =>
  findConversations(`"${email.replaceAll('"', '')}"`, new Set(seenThreads), count)

/** One conversation as text, for writing an answer to it. */
export async function readConversation(threadId: string): Promise<string> {
  const [messages] = await readThreads([threadId])
  return conversationText(messages)
}

/** The messages in order, without the older text each reply quotes, short enough for the AI. */
function conversationText(messages: GmailMessage[]): string {
  const seen = new Set<string>()
  const parts = messages.flatMap((m) => {
    const lines = messageText(m.payload).split(/\r?\n/).map((l) => l.replace(/^[\s>]+/, '').trim())
    const fresh = lines.filter((l) => l && !seen.has(l))
    fresh.forEach((l) => seen.add(l))
    const from = isOwn(m) ? 'the band' : `${senderOf(m).name} <${senderOf(m).email}>`
    return fresh.length ? [`--- ${sentOn(m)}, ${from}:\n${fresh.join('\n').slice(0, 2500)}`] : []
  })
  const all = parts.join('\n\n')
  // The start says who and what, the end what was agreed
  return all.length <= 11000 ? all : `${all.slice(0, 5000)}\n\n[...]\n\n${all.slice(-5900)}`
}

function toCandidate(message: GmailMessage, account: string): InquiryCandidate {
  const subject = header(message.payload, 'Subject')
  const body = messageText(message.payload)
  const from = senderOf(message)
  const sent = new Date(Number(message.internalDate))
  const parsed = parseInquiry(`${subject}\n${body}`, sent)
  return {
    gmail_thread_id: message.threadId,
    gmail_message_id: message.id,
    gmail_account: account,
    gig_type: null,
    sent_on: sentOn(message),
    sender_name: from.name,
    sender_email: from.email,
    sender_phone: null,
    organization: null,
    subject: subject || null,
    raw_snippet: body.slice(0, 6000),
    proposed_date: parsed.date,
    open_dates: null,
    offered_dates: null,
    start_time: parsed.startTime,
    end_time: parsed.endTime,
    venue_name: null,
    venue_address: null,
    offered_fee: parsed.fee,
    event_type: null,
    occasion: null,
    audience_size: null,
    gig_size: null,
    bring_pa: null,
    notes: null,
  }
}

/** Creates the reply in the organiser's thread, or updates the draft made earlier. Returns the draft id. */
export async function saveReplyDraft(inquiry: Inquiry, body: string, file?: WeddingFile): Promise<string> {
  let messageId = ''
  let references = ''
  let subject = inquiry.subject ?? 'Your gig request'
  if (inquiry.gmail_thread_id) {
    const params = new URLSearchParams({ format: 'metadata' })
    for (const h of ['Message-ID', 'References', 'Subject']) params.append('metadataHeaders', h)
    const { messages } = await googleFetch<{ messages: GmailMessage[] }>(`${API}/threads/${inquiry.gmail_thread_id}?${params}`)
    const original = messages.filter((m) => !m.labelIds?.includes('DRAFT')).at(-1)! // answer the latest message
    messageId = header(original.payload, 'Message-ID')
    references = header(original.payload, 'References')
    subject = header(original.payload, 'Subject') || subject
  }
  const message = {
    raw: buildReply({ to: inquiry.sender_email, subject, body, messageId, references, file }),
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
export function buildReply(m: { to: string; subject: string; body: string; messageId: string; references: string; file?: Pick<WeddingFile, 'name' | 'mime' | 'data'> }): string {
  const subject = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`
  const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
  const headers = [
    `To: ${oneLine(m.to)}`,
    `Subject: ${encodeHeader(oneLine(subject))}`,
    ...(m.messageId
      ? [`In-Reply-To: ${oneLine(m.messageId)}`, `References: ${oneLine(`${m.references} ${m.messageId}`)}`]
      : []),
    'MIME-Version: 1.0',
  ]
  const lines = (base64: string) => base64.replace(/.{76}/g, '$&\r\n')
  const text = `Content-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(toBase64(m.body.replace(/\r?\n/g, '\r\n')))}`
  const name = m.file && encodeURIComponent(m.file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const content = !m.file ? text : [
    'Content-Type: multipart/mixed; boundary="bearfeet-hq-part"\r\n',
    `--bearfeet-hq-part\r\n${text}`,
    `--bearfeet-hq-part\r\nContent-Type: ${oneLine(m.file.mime)}\r\nContent-Disposition: attachment; filename*=UTF-8''${name}\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(m.file.data)}`,
    '--bearfeet-hq-part--',
  ].join('\r\n')
  return toBase64(`${headers.join('\r\n')}\r\n${content}`).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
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
