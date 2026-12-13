import { NavLink } from 'react-router-dom'

export function SetlistTabs() {
  return (
    <nav className="mb-6 flex gap-1" aria-label="Setlists and songs">
      {[['/setlists', 'Setlists'], ['/setlists/songs', 'Songs']].map(([to, label]) => (
        <NavLink key={to} to={to} end className={({ isActive }) => `btn ${isActive ? 'bg-bear-bg4' : 'text-bear-muted'}`}>{label}</NavLink>
      ))}
    </nav>
  )
}
