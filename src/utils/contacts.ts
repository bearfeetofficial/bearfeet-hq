/** A contact as read from a list, before it becomes a booker. */
export interface Contact {
  name: string | null
  email: string | null
  phone: string | null
  organization: string | null
  website: string | null
  address: string | null
  notes: string | null
}

const EMAIL = /[^\s@<>,;:"'()[\]]+@[^\s@<>,;:"'()[\]]+\.[a-z]{2,}/i

/** Splits copied spreadsheet cells or a CSV file into rows, also with quoted cells. */
export function parseTable(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0]
  const separator = ['\t', ';', ','].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best))
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') cell += text[++i]
      else quoted = false
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === separator || ch === '\n') {
      rows.at(-1)!.push(cell.trim())
      cell = ''
      if (ch === '\n') rows.push([])
    } else cell += ch
  }
  rows.at(-1)!.push(cell.trim())
  return rows.filter((r) => r.some(Boolean))
}

type Column = keyof Contact | 'first' | 'last' | 'city' | null

// Dutch, English and French headers, and those of a Google Contacts export. Order matters.
const HEADERS: [RegExp, Column][] = [
  [/label|type$/, null],
  [/e-?mail|courriel/, 'email'],
  [/phone|telefoon|^tel|gsm|mobiel|mobile|telephone|portable/, 'phone'],
  [/website|^site|^url|^web/, 'website'],
  [/^(first|given) name|^voornaam|^prenom/, 'first'],
  [/^(last|family) name|^achternaam|^familienaam|^nom de famille/, 'last'],
  [/organi[sz]ati|company|bedrijf|vereniging|venue|zaal|^locatie|organisme|societe|salle|festival/, 'organization'],
  [/^(city|town|stad|gemeente|plaats|woonplaats|ville|commune|postcode|postal code|zip|code postal)/, 'city'],
  [/^adres|address|^straat|^street|^adresse|^rue/, 'address'],
  [/^(full ?|contact ?)?name?$|^naam|^nom$|^contact(persoon|person)?$/, 'name'],
  [/note|notitie|opmerking|comment|remarque|info/, 'notes'],
]
const columnOf = (header: string): Column => {
  const h = header.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  return HEADERS.find(([pattern]) => pattern.test(h))?.[1] ?? null
}

/** Reads a table whose first row names the columns. Null when the text isn't one: then the AI has to read it. */
export function contactsFromTable(text: string): Contact[] | null {
  const [header, ...rows] = parseTable(text.replace(/^\uFEFF/, ''))
  if (!header || header.length < 2 || !rows.length || header.some((h) => EMAIL.test(h))) return null
  const columns = header.map(columnOf)
  if (!columns.some((c) => c && ['name', 'organization', 'first'].includes(c)) || new Set(columns.filter(Boolean)).size < 2) return null

  const contacts = rows.map((row) => {
    const all = (column: Column) => row.filter((v, i) => v && columns[i] === column)
    const join = (separator: string, ...parts: Column[]) => parts.flatMap(all).join(separator) || null
    const emails = all('email').flatMap((v) => v.match(new RegExp(EMAIL, 'gi')) ?? [])
    const unknown = row.flatMap((v, i) => (v && columns[i] === null && header[i] && !/label|type$/i.test(header[i]) ? `${header[i]}: ${v}` : []))
    return clean({
      name: join(' ', 'name') ?? join(' ', 'first', 'last'),
      email: emails[0] ?? null,
      phone: join(' / ', 'phone'),
      organization: join(', ', 'organization'),
      website: all('website')[0] ?? null,
      address: join(', ', 'address', 'city'),
      // Nothing from the list gets lost
      notes: [...all('notes'), ...unknown, ...emails.slice(1)].join('\n') || null,
    })
  })
  return unique(contacts)
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() && !/^(null|unknown|n\/a|-)$/i.test(v.trim()) ? v.trim() : null)

function clean(raw: { [K in keyof Contact]?: unknown }): Contact {
  return {
    name: text(raw.name),
    email: text(raw.email)?.match(EMAIL)?.[0].toLowerCase() ?? null,
    phone: text(raw.phone),
    organization: text(raw.organization),
    website: text(raw.website),
    address: text(raw.address),
    notes: text(raw.notes),
  }
}

/** The AI's contacts, without email addresses or phone numbers that aren't in the text it read. */
export function cleanContacts(raw: unknown, source: string): Contact[] {
  if (!Array.isArray(raw)) return []
  const lower = source.toLowerCase()
  const digits = source.replace(/\D/g, '')
  return unique(
    raw.map((r) => {
      const c = clean((r ?? {}) as Record<string, unknown>)
      if (c.email && !lower.includes(c.email)) c.email = null
      // The last digits, so that +32 470 and 0470 count as the same number
      if (c.phone && !digits.includes(c.phone.replace(/\D/g, '').slice(-6))) c.phone = null
      return c
    }),
  )
}

export function unique(contacts: Contact[]): Contact[] {
  const seen = new Set<string>()
  return contacts.filter((c) => {
    const key = c.email ?? `${c.name ?? c.organization}|${c.organization}`.toLowerCase()
    if ((!c.name && !c.organization && !c.email) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Cuts a long list into parts the AI can read in one go, between lines. */
export function inParts(source: string, size = 5000): string[] {
  const parts: string[] = []
  let part = ''
  for (const line of source.split(/\r?\n/)) {
    if (part && part.length + line.length > size) {
      parts.push(part)
      part = ''
    }
    part += `${line}\n`
  }
  return [...parts, part].filter((p) => p.trim())
}
