import { callFunction } from './supabase'
import { cleanExtraction } from '../utils/extraction'

/** Lets the AI read a message and return the gig details in it. */
export async function readMessage(message: { text: string; sent_on: string; from?: string; subject?: string }) {
  return cleanExtraction(await callFunction<Record<string, unknown>>('extract', message, 'The AI email reader is not set up yet (see the README)'))
}
