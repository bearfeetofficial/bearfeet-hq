import type { Song } from '../lib/types'
import { lineKind, tint, type Colors } from '../utils/colors'
import { duration } from '../utils/format'
import { facts, numbers, type Line } from '../utils/setlist'

/** The setlist on paper: hidden on screen, the only thing visible when printing. */
export function PrintSheet({ title, notes, lines, withLyrics, colors }: { colors: Colors | null; title: string; notes: string | null; lines: (Line & { song?: Song })[]; withLyrics: boolean }) {
  const total = duration(lines.reduce((sum, l) => sum + (l.duration_seconds ?? 0), 0))
  const number = numbers(lines)
  // Readable from the floor, and still on one page
  const size = lines.length <= 14 ? 'text-[20pt]' : lines.length <= 22 ? 'text-[15pt]' : 'text-[11pt]'
  return (
    <div className="hidden bg-white text-black print:block">
      <header className="mb-4 flex items-baseline justify-between border-b-2 border-black pb-2">
        <h1 className="text-[22pt] font-bold">{title}</h1>
        {total && <span className="text-[11pt]">{total}</span>}
      </header>
      {notes && <p className="mb-4 text-[11pt] whitespace-pre-wrap">{notes}</p>}
      <ol className={size} style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
        {lines.map((l, i) => (
          <li key={l.id} className={`flex break-inside-avoid items-baseline gap-3 py-[0.2em] ${l.song_id ? '' : 'italic'} ${colors ? 'my-[0.15em] rounded-md border border-black/20 px-2' : l.song_id ? '' : 'my-[0.2em] border-y border-black/40'}`} style={colors ? tint(colors[lineKind(l)!]) : undefined}>
            <span className="w-[1.6em] shrink-0 text-right tabular-nums">{number[i]}</span>
            <span className="flex-1 font-semibold">
              {l.song_title}
              {l.performance_notes && <span className="block text-[0.6em] font-normal">{l.performance_notes}</span>}
            </span>
            <span className="shrink-0 text-[0.65em]">{[l.musical_key, l.bpm && `${l.bpm} bpm`].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
      </ol>
      {withLyrics && lines.filter((l) => l.song?.lyrics || l.song?.structure).map((l) => (
        <section key={l.id} className="break-before-page">
          <h2 className="text-[16pt] font-bold">{l.song_title}</h2>
          <p className="mb-3 text-[10pt]">{[l.song!.artist, facts(l)].filter(Boolean).join(' · ')}</p>
          {l.performance_notes && <p className="mb-3 text-[10pt] font-semibold">{l.performance_notes}</p>}
          {l.song!.structure && <p className="mb-3 text-[10pt] whitespace-pre-wrap">{l.song!.structure}</p>}
          {l.song!.lyrics && <pre className="font-mono text-[10pt] leading-snug whitespace-pre-wrap">{l.song!.lyrics}</pre>}
        </section>
      ))}
    </div>
  )
}
