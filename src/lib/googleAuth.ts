// Google Identity Services token popup. The token stays in memory: it is never
// stored, and reloading the page forgets it.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.freebusy',
]

// Only asked for once an admin links the band calendar. It reaches calendars the account owns, not shared ones.
const CALENDAR = 'https://www.googleapis.com/auth/calendar.events.owned'

interface TokenResponse {
  access_token?: string
  expires_in?: number | string
  scope?: string
  error?: string
  error_description?: string
}
interface Google {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string
        scope: string
        include_granted_scopes?: boolean
        callback: (r: TokenResponse) => void
        error_callback: (e: { type: string; message?: string }) => void
      }): { requestAccessToken(): void }
    }
  }
}
declare global {
  interface Window {
    google?: Google
  }
}

export const isGoogleConfigured = Boolean(CLIENT_ID)

let token: { value: string; expiresAt: number; calendar: boolean } | null = null
let calendar = false
let script: Promise<void> | null = null

export function loadScript(src: string, failed: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src
    el.onload = () => resolve()
    el.onerror = () => {
      el.remove()
      reject(new Error(failed))
    }
    document.head.append(el)
  })
}

/** Call when a page with Google buttons opens, so the popup isn't delayed (and blocked) by loading. */
export function preloadGoogle(): Promise<void> {
  script ??= loadScript('https://accounts.google.com/gsi/client', 'Could not load Google sign-in. Check your connection or ad blocker.').catch((e: unknown) => {
    script = null
    throw e
  })
  return script
}

/** Opens Google's popup. With `only`, the token can do nothing but these scopes, whatever was allowed before. */
export async function askGoogle(scopes: string[], refused: string, only = false): Promise<{ value: string; expiresAt: number }> {
  if (!CLIENT_ID) throw new Error('VITE_GOOGLE_CLIENT_ID is not set. See the README.')
  await preloadGoogle()
  return new Promise((resolve, reject) => {
    window.google!.accounts.oauth2
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: scopes.join(' '),
        include_granted_scopes: !only,
        callback: (r) => {
          if (!r.access_token) return reject(new Error(r.error_description ?? r.error ?? 'Google sign-in failed'))
          const granted = r.scope?.split(' ') ?? []
          if (!scopes.every((s) => granted.includes(s))) return reject(new Error(refused))
          resolve({ value: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) - 60) * 1000 })
        },
        error_callback: (e) =>
          reject(new Error(e.type === 'popup_failed_to_open' ? 'Your browser blocked the Google popup. Allow popups and try again.' : 'Google sign-in was cancelled')),
      })
      .requestAccessToken()
  })
}

async function getToken(): Promise<string> {
  if (!token || token.expiresAt <= Date.now()) {
    const withCalendar = calendar
    token = { ...(await askGoogle(withCalendar ? [...SCOPES, CALENDAR] : SCOPES, 'Please tick all the Gmail and Calendar permissions in the Google popup.')), calendar: withCalendar }
  }
  return token.value
}

/** Asks for access when there is none. Call it right after a click, or the popup is blocked. */
export const connectGoogle = () => getToken()
/** From the next connection on, also ask to write in the calendar (or not). */
export const wantCalendar = (on: boolean) => {
  calendar = on
}
/** Connects with access to the band calendar. Call it right after a click. */
export async function connectCalendar() {
  calendar = true
  if (!token?.calendar) token = null
  await getToken()
}
export const hasCalendar = () => isConnected() && Boolean(token?.calendar)
export const isConnected = () => Boolean(token && token.expiresAt > Date.now())

export class GoogleError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function googleFetch<T>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (res.status === 401) token = null
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new GoogleError(res.status, `Google: ${body?.error?.message ?? res.statusText}`)
  }
  return (res.status === 204 ? null : await res.json()) as T
}
