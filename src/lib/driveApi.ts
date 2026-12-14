import { tabTexts, type DocTab } from '../utils/docTabs'
import { askGoogle, loadScript } from './googleAuth'

// "drive.file": Google gives access to the files picked in its own window, and refuses all the others.
const SCOPE = 'https://www.googleapis.com/auth/drive.file'

export interface DriveFile {
  id: string
  name: string
  mimeType: string
  /** Set when this is one tab of a document that has several. The id is then "document#tab". */
  tab?: { title: string; document: string; first: boolean }
}

interface View {
  setIncludeFolders(on: boolean): View
  setOwnedByMe(mine: boolean): View
  setParent(id: string): View
  setMode(mode: string): View
}
interface Builder {
  addView(view: View): Builder
  enableFeature(feature: string): Builder
  setAppId(id: string): Builder
  setOAuthToken(token: string): Builder
  setTitle(title: string): Builder
  setCallback(callback: (r: { action: string; docs?: DriveFile[] }) => void): Builder
  build(): { setVisible(on: boolean): void; dispose(): void }
}
interface Picker {
  PickerBuilder: new () => Builder
  DocsView: new () => View
  DocsViewMode: { LIST: string }
  Feature: { MULTISELECT_ENABLED: string }
}
interface PickerWindow {
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void }): void }
  google?: { picker?: Picker }
}

let token: { value: string; expiresAt: number } | null = null
let loading: Promise<Picker> | null = null

/** Call when the page opens, so the window appears right after the click. */
export function preloadPicker(): Promise<Picker> {
  const failed = 'Could not load the Google Drive window. Check your connection or ad blocker.'
  const w = window as unknown as PickerWindow
  loading ??= loadScript('https://apis.google.com/js/api.js', failed)
    .then(() => new Promise<void>((resolve, reject) => w.gapi!.load('picker', { callback: resolve, onerror: () => reject(new Error(failed)) })))
    .then(() => w.google!.picker!)
    .catch((e: unknown) => {
      loading = null
      throw e
    })
  return loading
}

/** Google's own file window. Returns nothing when it is closed without choosing. */
export async function pickFiles(): Promise<DriveFile[]> {
  if (!token || token.expiresAt <= Date.now()) token = await askGoogle([SCOPE], 'Please allow access to the files you choose in the Google popup.', true)
  const { value } = token
  const picker = await preloadPicker()
  const view = () => new picker.DocsView().setIncludeFolders(true).setMode(picker.DocsViewMode.LIST)
  return new Promise((resolve, reject) => {
    const dialog = new picker.PickerBuilder()
      .addView(view().setParent('root'))
      .addView(view().setOwnedByMe(false))
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      // The project number, which the client ID starts with: this ties the picked files to this app
      .setAppId(String(import.meta.env.VITE_GOOGLE_CLIENT_ID).split('-')[0])
      .setOAuthToken(value)
      .setTitle('Choose songs, recordings and setlists')
      .setCallback((r) => {
        if (r.action === 'picked') resolve((r.docs ?? []).map(({ id, name, mimeType }) => ({ id, name, mimeType })))
        else if (r.action === 'cancel') resolve([])
        else if (r.action === 'error') reject(new Error('The Google Drive window had a problem. Please try again.'))
        else return // still loading
        dialog.dispose()
      })
      .build()
    dialog.setVisible(true)
  })
}

const EXPORT: Record<string, string> = {
  'application/vnd.google-apps.document': 'text/plain',
  'application/vnd.google-apps.spreadsheet': 'text/csv',
}

export interface ReadFile {
  file: DriveFile
  text: string | null
}

/** Reads a file. A Google document with several tabs gives one result per tab. */
export async function readFile(file: DriveFile): Promise<{ parts: ReadFile[]; tabsUnknown: boolean }> {
  let tabsUnknown = false
  if (file.mimeType === 'application/vnd.google-apps.document') {
    const query = 'includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS&fields=tabs(tabProperties,documentTab/body,childTabs)'
    const res = await fetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(file.id)}?${query}`, { headers: { Authorization: `Bearer ${token?.value}` } }).catch(() => null)
    const all = res?.ok ? ((await res.json()) as { tabs?: DocTab[] }).tabs ?? [] : []
    tabsUnknown = !res?.ok
    if (all.length > 1 || all[0]?.childTabs?.length) {
      const tabs = tabTexts(all)
      if (tabs.length === 1) return { parts: [{ file, text: tabs[0].text }], tabsUnknown }
      if (tabs.length) return {
        tabsUnknown,
        parts: tabs.map((t, i) => ({
          text: t.text,
          file: { ...file, id: `${file.id}#${t.id}`, name: i ? `${file.name} - ${t.title}` : file.name, tab: { title: t.title, document: file.name, first: !i } },
        })),
      }
    }
  }
  return { parts: [{ file, text: await readText(file) }], tabsUnknown }
}

/** The text of a Google document, the first sheet of a spreadsheet, or a text file. Null for other kinds. */
async function readText(file: DriveFile): Promise<string | null> {
  const as = EXPORT[file.mimeType]
  if (!as && !file.mimeType.startsWith('text/')) return null
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`
  const res = await fetch(as ? `${url}/export?mimeType=${encodeURIComponent(as)}` : `${url}?alt=media`, { headers: { Authorization: `Bearer ${token?.value}` } })
  if (res.status === 401) token = null
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new Error(`Google: ${body?.error?.message ?? res.statusText}`)
  }
  return res.text()
}
