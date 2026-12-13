// Google Identity Services token popup. The token stays in memory: it is never
// stored, and reloading the page forgets it.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.freebusy',
]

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

let token: { value: string; expiresAt: number } | null = null
let script: Promise<void> | null = null

/** Call when a page with Google buttons opens, so the popup isn't delayed (and blocked) by loading. */
export function preloadGoogle(): Promise<void> {
  script ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = 'https://accounts.google.com/gsi/client'
    el.onload = () => resolve()
    el.onerror = () => {
      script = null
      el.remove()
      reject(new Error('Could not load Google sign-in. Check your connection or ad blocker.'))
    }
    document.head.append(el)
  })
  return script
}

async function getToken(): Promise<string> {
  if (token && token.expiresAt > Date.now()) return token.value
  if (!CLIENT_ID) throw new Error('VITE_GOOGLE_CLIENT_ID is not set. See the README.')
  await preloadGoogle()
  return new Promise((resolve, reject) => {
    window.google!.accounts.oauth2
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES.join(' '),
        callback: (r) => {
          if (!r.access_token) return reject(new Error(r.error_description ?? r.error ?? 'Google sign-in failed'))
          const granted = r.scope?.split(' ') ?? []
          if (!SCOPES.every((s) => granted.includes(s)))
            return reject(new Error('Please tick all the Gmail and Calendar permissions in the Google popup.'))
          token = { value: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) - 60) * 1000 }
          resolve(token.value)
        },
        error_callback: (e) =>
          reject(new Error(e.type === 'popup_failed_to_open' ? 'Your browser blocked the Google popup. Allow popups and try again.' : 'Google sign-in was cancelled')),
      })
      .requestAccessToken()
  })
}

/** Asks for access when there is none. Call it right after a click, or the popup is blocked. */
export const connectGoogle = () => getToken()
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
  return res.json() as Promise<T>
}
