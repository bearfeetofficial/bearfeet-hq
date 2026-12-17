import { callFunction } from './supabase'
import { cleanContacts, inParts, unique, type Contact } from '../utils/contacts'
import { cleanExtraction } from '../utils/extraction'

const ask = (body: Record<string, unknown>) =>
  callFunction<Record<string, unknown>>('extract', body, 'The AI email reader is not set up yet (see the README)')

/** Lets the AI read a message, or a whole past conversation, and return the gig details in it. */
export async function readMessage(message: { text: string; sent_on: string; from?: string; subject?: string; kind?: 'past_gig' | 'calendar' }) {
  return cleanExtraction(await ask(message), message.kind ? undefined : message.sent_on.slice(0, 10))
}

/** Lets the AI sort out a contact list that isn't a neat table. */
export async function readContacts(list: string): Promise<Contact[]> {
  const found: Contact[] = []
  for (const part of inParts(list)) found.push(...cleanContacts((await ask({ kind: 'contacts', text: part })).contacts, part))
  return unique(found)
}
