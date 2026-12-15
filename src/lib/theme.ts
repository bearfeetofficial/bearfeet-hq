/** Light or dark, per device. "auto" follows the device. index.html sets it first, before anything is drawn. */
export type ThemeChoice = 'auto' | 'light' | 'dark'

const KEY = 'theme'
const lightDevice = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null

export function themeChoice(): ThemeChoice {
  const saved = localStorage.getItem(KEY)
  return saved === 'light' || saved === 'dark' ? saved : 'auto'
}

export function applyTheme() {
  const choice = themeChoice()
  const theme = choice === 'auto' ? (lightDevice?.matches ? 'light' : 'dark') : choice
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#f5f3ee' : '#0e0e10')
}

export function setTheme(choice: ThemeChoice) {
  if (choice === 'auto') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  applyTheme()
}

/** Follows the device when it switches, for example at sunset. */
export function followDevice() {
  applyTheme()
  lightDevice?.addEventListener('change', applyTheme)
}
