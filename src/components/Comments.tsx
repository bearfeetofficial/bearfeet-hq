import { useState } from 'react'
import { formatDistanceToNow, parseISO } from 'date-fns'
import { Send, Trash2 } from 'lucide-react'
import { useMe } from '../lib/auth'
import { useMembers, useRows, useRun } from '../lib/hooks'
import { db } from '../lib/supabase'
import type { EventComment } from '../lib/types'
import { Section } from './ui'

/** Short notes from the band on a gig or rehearsal: "I'll be half an hour late", "I'll bring the PA". */
export function Comments({ gigId, rehearsalId }: { gigId?: string; rehearsalId?: string }) {
  const me = useMe()
  const members = useMembers().data ?? []
  const comments = useRows<EventComment>('event_comments', gigId ? { gig_id: gigId } : { rehearsal_id: rehearsalId! }, 'created_at')
  const { run, busy } = useRun()
  const [text, setText] = useState('')
  const nameOf = (id: string) => (id === me.id ? 'You' : members.find((m) => m.id === id)?.name ?? '?')
  return (
    <Section title="Comments">
      {(comments.data ?? []).length > 0 && (
        <ul className="mb-4 grid gap-3">
          {comments.data!.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm"><span className="font-medium">{nameOf(c.member_id)}</span> <span className="text-bear-muted">· {formatDistanceToNow(parseISO(c.created_at), { addSuffix: true })}</span></p>
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
              </div>
              {(c.member_id === me.id || me.is_admin) && (
                <button className="grid size-9 shrink-0 place-items-center rounded-lg text-bear-muted hover:bg-bear-bg3 hover:text-bear-red" disabled={busy}
                  aria-label="Remove this comment" onClick={() => window.confirm('Remove this comment?') && run(() => db.remove('event_comments', c.id))}>
                  <Trash2 size={16} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="flex items-end gap-2" onSubmit={async (e) => {
        e.preventDefault()
        const body = text.trim()
        if (body && (await run(() => db.insert<EventComment>('event_comments', { gig_id: gigId ?? null, rehearsal_id: rehearsalId ?? null, member_id: me.id, body })))) setText('')
      }}>
        <label className="min-w-0 flex-1 text-sm">
          <span className="sr-only">Your comment</span>
          <textarea className="input min-h-11" rows={text.includes('\n') ? 3 : 1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Write a comment…" />
        </label>
        <button className="btn-primary" disabled={busy || !text.trim()} aria-label="Post comment"><Send size={16} aria-hidden /></button>
      </form>
    </Section>
  )
}
