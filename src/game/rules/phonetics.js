import american from "./ipa-us.json" with { type: "json" };

/**
 * @param {string} word Original spelling, including capitals, spaces and punctuation.
 * @returns {string} Display-only IPA. Never infer pronunciation for an unknown import.
 */
export function phonetic(word) {
  /** Imported books normalize case, whereas exams keep proper names capitalized. */
  const key = word.toLowerCase();
  return Object.hasOwn(american.words, key) ? `/${american.words[key]}/` : "";
}
