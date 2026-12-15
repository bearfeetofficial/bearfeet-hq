import { useMe } from '../lib/auth'
import type { Member } from '../lib/types'

/** Who a creation day is for. You are always in it: the database lets nobody make one for others only. */
export function WhoFor({ members, value, onChange }: { members: Member[]; value: string[]; onChange: (ids: string[]) => void }) {
  const me = useMe()
  return (
    <fieldset>
      <legend className="mb-1 text-sm text-bear-muted">Only these people see it</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {members.filter((m) => (m.is_active && !m.is_substitute) || value.includes(m.id)).map((m) => (
          <label key={m.id} className="flex min-h-10 items-center gap-2">
            <input type="checkbox" className="size-5 accent-bear-amber" disabled={m.id === me.id} checked={m.id === me.id || value.includes(m.id)}
              onChange={(e) => onChange([...new Set([me.id, ...value.filter((id) => id !== m.id), ...(e.target.checked ? [m.id] : [])])])} />
            {m.name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
