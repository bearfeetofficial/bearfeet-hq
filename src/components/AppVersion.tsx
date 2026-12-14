import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { RefreshCw } from 'lucide-react'
import { Section } from './ui'

/** The script and style files a page uses. Their names change with every new version. */
const filesOf = (page: Document) =>
  [...page.querySelectorAll('script[type="module"][src], link[rel="stylesheet"][href]')]
    .map((e) => (e.getAttribute('src') ?? e.getAttribute('href')!).split('/').pop()).sort().join()
const running = filesOf(document)

type State = 'idle' | 'checking' | 'latest' | 'outdated' | 'failed'

export function AppVersion() {
  const [state, setState] = useState<State>('idle')
  const check = async () => {
    setState('checking')
    try {
      // 'reload' skips the browser's own copy and replaces it, so updating really shows the new version
      const res = await fetch(location.pathname, { cache: 'reload' })
      const online = res.ok ? filesOf(new DOMParser().parseFromString(await res.text(), 'text/html')) : ''
      setState(!online ? 'failed' : online === running ? 'latest' : 'outdated')
    } catch {
      setState('failed')
    }
  }
  const message = {
    idle: null,
    checking: 'Checking…',
    latest: 'You have the latest version.',
    outdated: 'There is a newer version.',
    failed: 'Could not check. Are you online?',
  }[state]
  return (
    <Section title="App version">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          {__VERSION_DATE__ && <p className="text-bear-muted">Your version is from {format(parseISO(__VERSION_DATE__), "d MMMM yyyy 'at' HH:mm")}</p>}
          <p role="status" className={state === 'latest' ? 'text-bear-green' : 'text-bear-amber'}>{message}</p>
        </div>
        {state === 'outdated'
          ? <button className="btn-primary" onClick={() => location.reload()}><RefreshCw size={16} aria-hidden /> Update now</button>
          : <button className="btn-plain" disabled={state === 'checking'} onClick={check}><RefreshCw size={16} aria-hidden /> Check for updates</button>}
      </div>
    </Section>
  )
}
