// Google Gemini. Secret needed: GEMINI_API_KEY.
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/interactions'

interface Options {
  system: string
  input: string
  thinking: 'low' | 'medium'
  schema?: Record<string, unknown> // ask for JSON in this shape
}

export async function gemini({ system, input, thinking, schema }: Options): Promise<{ text: string } | { error: string }> {
  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) return { error: 'The AI is not set up yet: GEMINI_API_KEY is missing in Supabase' }
  const res = await fetch(GEMINI, {
    method: 'POST',
    headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({
      model: 'gemini-4-hydrogen',
      system_instruction: system,
      input,
      generation_config: { thinking_level: thinking },
      ...(schema && { response_format: { type: 'text', mime_type: 'application/json', schema } }),
      store: false, // Google otherwise keeps the organizer's email for weeks
    }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    console.error('Gemini', res.status, data?.error)
    if (res.status === 401 || res.status === 403) return { error: 'Google does not accept the Gemini key in Supabase' }
    if (res.status === 402) return { error: 'The Gemini credit is used up. Add credit in Google AI Studio.' }
    if (res.status === 429) return { error: 'The Gemini limit is reached. Try again in a minute, or tomorrow.' }
    if (res.status >= 500) return { error: 'Gemini is busy. Try again in a minute.' }
    return { error: `Gemini refused the request: ${data?.error?.message ?? res.status}` }
  }
  // The steps also contain the model's thoughts; only model_output is the answer
  const steps: { type: string; content?: { type: string; text?: string }[] }[] = data?.steps ?? []
  const text = steps
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
    .join('')
    .trim()
  if (data?.status !== 'completed' || !text) {
    console.error('Gemini gave no complete answer', data?.status)
    return { error: 'The AI gave no usable answer. Try again.' }
  }
  return { text }
}
