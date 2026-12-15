import { NavLink } from 'react-router-dom'

export function CalendarTabs() {
  return (
    <nav className="mb-6 flex gap-1" aria-label="Calendar and rehearsals">
      {[['/calendar', 'Calendar'], ['/rehearsals', 'Rehearsals']].map(([to, label]) => (
        <NavLink key={to} to={to} end className={({ isActive }) => `btn ${isActive ? 'bg-bear-bg4' : 'text-bear-muted'}`}>{label}</NavLink>
      ))}
    </nav>
  )
}
