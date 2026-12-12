import { BookUser, CalendarDays, Guitar, Home, Inbox, ListMusic, Settings } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { useSettings } from '../lib/hooks'

const NAV = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/inquiries', label: 'Requests', icon: Inbox },
  { to: '/gigs', label: 'Gigs', icon: Guitar },
  { to: '/bookers', label: 'Bookers', icon: BookUser },
  { to: '/rehearsals', label: 'Rehearsals', icon: CalendarDays },
  { to: '/setlists', label: 'Setlists', icon: ListMusic },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function Layout() {
  const bandName = useSettings()?.band_name
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden w-56 shrink-0 border-r border-bear-border p-4 md:block">
        <p className="px-3 pt-2 pb-6 text-lg font-semibold text-bear-amber">{bandName}</p>
        <nav className="sticky top-4 grid gap-1">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-bear-bg4 text-bear-amber' : 'text-bear-muted hover:text-bear-text'}`}>
              <Icon size={18} aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-4xl min-w-0 px-4 pt-6 pb-28 md:px-8 md:pb-12">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-7 border-t border-bear-border bg-bear-bg2 pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'}
            className={({ isActive }) => `flex flex-col items-center gap-1 py-2.5 text-[10px] ${isActive ? 'text-bear-amber' : 'text-bear-muted'}`}>
            <Icon size={20} aria-hidden /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
