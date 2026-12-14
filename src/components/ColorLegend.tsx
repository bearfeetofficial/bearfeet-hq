import { COLOR_LABELS, tint, type ColorKind, type Colors } from '../utils/colors'

/** Says what the colors mean. */
export function ColorLegend({ colors, kinds }: { colors: Colors; kinds: ColorKind[] }) {
  if (!kinds.length) return null
  return (
    <ul className="mb-3 flex flex-wrap gap-2 text-xs" aria-label="Colors">
      {kinds.map((k) => <li key={k} className="rounded-md border px-2 py-1" style={tint(colors[k])}>{COLOR_LABELS[k]}</li>)}
    </ul>
  )
}
