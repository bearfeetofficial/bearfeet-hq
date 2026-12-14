import { useEffect, useState } from 'react'
import { MailSearch } from 'lucide-react'
import { conversationsWith, type Conversation } from '../lib/gmailApi'
import { connectGoogle, isGoogleConfigured, preloadGoogle } from '../lib/googleAuth'
import { shortDate } from '../utils/format'
import { GmailLink } from './inquiry'
import { Section } from './ui'

/** The emails with a booker, read from Gmail when you look at them. The app doesn't store them. */
export function BookerEmails({ email }: { email: string }) {
  const [found, setFound] = useState<Conversation[] | null>(null)
  const [seen, setSeen] = useState<string[]>([])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    setBusy(true)
    setError(null)
    try {
      await connectGoogle() // first, because browsers only allow the popup right after a click
      const next = await conversationsWith(email, seen)
      setFound([...(found ?? []), ...next.conversations])
      setSeen([...seen, ...next.skipped, ...next.conversations.map((c) => c.thread_id)])
      setMore(next.more)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (isGoogleConfigured) preloadGoogle().catch(() => {}) // reported when the button is used
  }, [])

  if (!isGoogleConfigured) return null
  return (
    <Section title="Emails">
      {found?.length === 0 && !more && <p className="text-sm text-bear-muted">No emails with {email} in this mailbox.</p>}
      {found && found.length > 0 && (
        <ul className="divide-y divide-bear-border">
          {found.map((c) => (
            <li key={c.thread_id} className="py-3 first:pt-0">
              <p className="font-medium break-words">{c.subject || 'No subject'}</p>
              <p className="mb-1 text-sm text-bear-muted">Started {shortDate(c.sent_on)}</p>
              <details className="mb-1 text-sm">
                <summary className="cursor-pointer text-bear-muted">Read the emails</summary>
                <p className="mt-2 max-h-72 overflow-y-auto break-words whitespace-pre-wrap">{c.text}</p>
              </details>
              <GmailLink threadId={c.thread_id} account={c.account} />
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mb-3 text-sm text-bear-muted" role="alert">{error}</p>}
      {(!found || more || error) && (
        <button className="btn-plain" disabled={busy} onClick={load}>
          <MailSearch size={16} aria-hidden /> {busy ? 'Looking…' : found ? 'Show older emails' : 'Show our emails'}
        </button>
      )}
    </Section>
  )
}
