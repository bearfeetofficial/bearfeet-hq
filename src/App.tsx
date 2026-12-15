import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Session } from '@supabase/supabase-js'
import { CalendarProvider } from './components/CalendarProvider'
import { MailboxProvider } from './components/MailboxProvider'
import { Layout } from './components/Layout'
import { Centered, Loading } from './components/ui'
import { MemberContext } from './lib/auth'
import { db, isConfigured, supabase } from './lib/supabase'
import type { Member } from './lib/types'
import AddBookers from './pages/AddBookers'
import BookerDetail from './pages/BookerDetail'
import Bookers from './pages/Bookers'
import CalendarPage from './pages/CalendarPage'
import Dashboard from './pages/Dashboard'
import GigDetail from './pages/GigDetail'
import GigView from './pages/GigView'
import GigsList from './pages/GigsList'
import ImportCalendar from './pages/ImportCalendar'
import ImportSongs from './pages/ImportSongs'
import Matches from './pages/Matches'
import Inquiries from './pages/Inquiries'
import InquiryDetail from './pages/InquiryDetail'
import Login from './pages/Login'
import RehearsalDetail from './pages/RehearsalDetail'
import Rehearsals from './pages/Rehearsals'
import RsvpPublic from './pages/RsvpPublic'
import SetlistDetail from './pages/SetlistDetail'
import Setlists from './pages/Setlists'
import SongDetail from './pages/SongDetail'
import Songs from './pages/Songs'
import Settings from './pages/Settings'

export default function App({ authError }: { authError: string | null }) {
  if (!isConfigured) {
    return (
      <Centered title="Almost there">
        <p>Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local and restart. The README explains where to find them.</p>
      </Centered>
    )
  }
  return (
    <Routes>
      <Route path="/rsvp/:token" element={<RsvpPublic />} />
      <Route path="*" element={<PrivateApp authError={authError} />} />
    </Routes>
  )
}

function PrivateApp({ authError }: { authError: string | null }) {
  const client = useQueryClient()
  const [session, setSession] = useState<Session | null>()

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'SIGNED_OUT') client.clear()
    })
    return () => data.subscription.unsubscribe()
  }, [client])

  const userId = session?.user.id
  const me = useQuery({
    queryKey: ['me', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const id = await db.rpc<string | null>('claim_membership')
      return id ? (await db.list<Member>('members', { id }))[0] : null
    },
  })

  if (session === undefined) return <Loading />
  if (!session) return <Login authError={authError} />
  if (me.isPending) return <Loading />
  if (!me.data) {
    return (
      <Centered title={me.isError ? 'Could not connect' : 'Not on the list yet'}>
        <p>
          {me.isError
            ? me.error.message
            : `${session.user.email} isn't a member of this band. Ask your band admin to add this email address.`}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button className="btn-plain" onClick={() => me.refetch()}>Try again</button>
          <button className="btn-plain" onClick={() => supabase.auth.signOut()}>Log out</button>
        </div>
      </Centered>
    )
  }
  return (
    <MemberContext value={me.data}>
      <MailboxProvider>
        <CalendarProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            {/* The database refuses these to members as well */}
            {me.data.is_admin && (
              <>
                <Route path="inquiries" element={<Inquiries />} />
                <Route path="inquiries/:id" element={<InquiryDetail />} />
                <Route path="bookers" element={<Bookers />} />
                <Route path="bookers/add" element={<AddBookers />} />
                <Route path="bookers/:id" element={<BookerDetail />} />
                <Route path="calendar/import" element={<ImportCalendar />} />
                <Route path="setlists/import" element={<ImportSongs />} />
                <Route path="setlists/matches" element={<Matches />} />
              </>
            )}
            <Route path="gigs" element={<GigsList />} />
            <Route path="gigs/:id" element={me.data.is_admin ? <GigDetail /> : <GigView />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="rehearsals" element={<Rehearsals />} />
            <Route path="rehearsals/:id" element={<RehearsalDetail />} />
            <Route path="setlists" element={<Setlists />} />
            <Route path="setlists/songs" element={<Songs />} />
            <Route path="setlists/songs/:id" element={<SongDetail />} />
            <Route path="setlists/:id" element={<SetlistDetail />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        </CalendarProvider>
      </MailboxProvider>
    </MemberContext>
  )
}
