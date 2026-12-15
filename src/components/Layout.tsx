import { useEffect } from 'react'
import { BookUser, CalendarDays, Guitar, Home, Inbox, ListMusic, Settings } from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useMe } from '../lib/auth'
import { useRows, useSettings } from '../lib/hooks'
import { useMailbox } from '../lib/mailbox'
import type { Inquiry } from '../lib/types'
import { withReply } from '../utils/conversation'

const NAV = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/inquiries', label: 'Requests', icon: Inbox, admin: true },
  { to: '/gigs', label: 'Gigs', icon: Guitar },
  { to: '/bookers', label: 'Bookers', icon: BookUser, admin: true },
  { to: '/calendar', label: 'Calendar', also: '/rehearsals', icon: CalendarDays },
  { to: '/setlists', label: 'Setlists', icon: ListMusic },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function Layout() {
  const bandName = useSettings()?.band_name ?? 'Bearfeet HQ' // members can't read the settings
  const me = useMe()
  const { pathname } = useLocation()
  const { found } = useMailbox()
  const nav = NAV.filter((n) => me.is_admin || !n.admin)
  const inquiries = useRows<Inquiry>('gig_inquiries', {}, 'proposed_date').data ?? []
  const news = me.is_admin ? found.length + withReply(inquiries).length : 0
  useEffect(() => {
    document.title = `${news ? `(${news}) ` : ''}Bearfeet HQ`
  }, [news])
  const dot = (to: string) => to === '/inquiries' && news > 0 && (
    <span className="block rounded-full bg-bear-amber px-1.5 text-xs leading-4 whitespace-nowrap font-semibold text-bear-on-amber tabular-nums">{news}<span className="sr-only"> new in your email</span></span>
  )
  return (
    <div className="min-h-dvh md:flex print:block">
      <aside className="hidden w-56 shrink-0 border-r border-bear-border p-4 md:block print:hidden">
        <p className="px-3 pt-2 pb-6 text-lg font-semibold text-bear-gold">{bandName}</p>
        <nav className="sticky top-4 grid gap-1">
          {nav.map(({ to, label, also, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive || (also && pathname.startsWith(also)) ? 'bg-bear-bg4 text-bear-gold' : 'text-bear-muted hover:text-bear-text'}`}>
              <Icon size={18} aria-hidden /> {label} {dot(to)}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-4xl min-w-0 px-4 pt-6 pb-28 md:px-8 md:pb-12 print:max-w-none print:p-0">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 grid auto-cols-fr grid-flow-col border-t border-bear-border bg-bear-bg2 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        {nav.map(({ to, label, also, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'}
            className={({ isActive }) => `flex flex-col items-center gap-1 py-2.5 text-[10px] ${isActive || (also && pathname.startsWith(also)) ? 'text-bear-gold' : 'text-bear-muted'}`}>
            <span className="relative"><Icon size={20} aria-hidden /><span className="absolute -top-1.5 left-3">{dot(to)}</span></span> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
