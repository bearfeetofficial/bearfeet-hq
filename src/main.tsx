import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'react-hot-toast'
import './index.css'
import App from './App'
import { isConfigured, supabase } from './lib/supabase'
import { followDevice } from './lib/theme'

// A magic link comes back as /#access_token=… or /#error=…, the same place the
// router keeps its routes. Let Supabase read it before the router starts.
const authError = new URLSearchParams(window.location.hash.slice(1)).get('error_description')
if (isConfigured) await supabase.auth.getSession()
if (!window.location.hash.startsWith('#/')) window.history.replaceState(null, '', '#/')

followDevice()

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000 } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <App authError={authError} />
      </HashRouter>
      <Toaster containerClassName="print:hidden"
        position="top-center"
        toastOptions={{ style: { background: 'var(--color-bear-bg4)', color: 'var(--color-bear-text)' }, error: { duration: 6000 } }}
      />
    </QueryClientProvider>
  </StrictMode>,
)
