import { useState } from 'react'
import { Centered, Field } from '../components/ui'
import { supabase } from '../lib/supabase'

export default function Login({ authError }: { authError: string | null }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [usePassword, setUsePassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState(authError)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = usePassword
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: window.location.origin + window.location.pathname },
        })
    setBusy(false)
    if (error) setError(error.message)
    else if (!usePassword) setSent(true)
  }

  if (sent) {
    return (
      <Centered title="Check your email">
        <p>We sent a login link to {email}.</p>
        <button className="btn-plain mt-4" onClick={() => setSent(false)}>Use another address</button>
      </Centered>
    )
  }
  return (
    <Centered title="Bearfeet HQ">
      <form onSubmit={submit} className="card mt-6 grid gap-4 text-left">
        <Field label="Email" type="email" required autoComplete="email" value={email} onChange={setEmail} />
        {usePassword && <Field label="Password" type="password" required autoComplete="current-password" value={password} onChange={setPassword} />}
        {error && <p role="alert" className="text-sm text-bear-red">{error}</p>}
        <button className="btn-primary" disabled={busy}>{usePassword ? 'Log in' : 'Email me a login link'}</button>
        <button type="button" className="link text-sm" onClick={() => setUsePassword(!usePassword)}>
          {usePassword ? 'Email me a link instead' : 'Use a password instead'}
        </button>
      </form>
    </Centered>
  )
}
