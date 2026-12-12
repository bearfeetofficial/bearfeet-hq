export type Language = 'nl' | 'en' | 'fr'

const WORDS: Record<Language, string[]> = {
  nl: ['de', 'het', 'een', 'en', 'van', 'voor', 'wij', 'jullie', 'ik', 'zijn', 'met', 'op', 'is', 'niet', 'graag', 'naar', 'beste', 'groeten', 'ons', 'onze', 'zou', 'kunnen'],
  en: ['the', 'and', 'of', 'for', 'we', 'you', 'are', 'with', 'is', 'on', 'our', 'would', 'to', 'your', 'in', 'this', 'at', 'have', 'hi', 'dear', 'regards', 'be'],
  fr: ['le', 'la', 'les', 'et', 'de', 'un', 'une', 'pour', 'nous', 'vous', 'est', 'avec', 'sur', 'notre', 'votre', 'des', 'du', 'bonjour', 'merci', 'cordialement', 'je', 'serait'],
}

/** Counts common words. Dutch when there is nothing to go on, as most requests are Dutch. */
export function detectLanguage(text: string | null): Language {
  const words = (text ?? '').toLowerCase().match(/\p{L}+/gu) ?? []
  const score = (l: Language) => words.filter((w) => WORDS[l].includes(w)).length
  return (['nl', 'en', 'fr'] as const).reduce((best, l) => (score(l) > score(best) ? l : best))
}
