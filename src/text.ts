/**
 * Small, dependency-free text utilities shared by every classifier and by the
 * server. Kept deliberately explicit so the feature space is easy to audit.
 */

/** Words that carry no routing signal; dropping them keeps the vocabulary small. */
export const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "am", "to", "of",
  "for", "and", "or", "on", "in", "at", "it", "this", "that", "with", "please",
  "hi", "hello", "can", "could", "do", "does", "did", "have", "has", "had",
  "need", "want", "how", "what", "when", "where", "why", "who", "me", "us",
  "my", "our", "your", "we", "you", "i", "not", "no", "yes", "if", "so", "but",
  "from", "by", "about", "as", "there", "here", "any", "all", "this", "these",
]);

/** Lowercase, strip punctuation except digits, `%`, `$`, and internal `-`. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$%\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/**
 * Unigrams plus adjacent bigrams. The bigrams are what let naive Bayes learn
 * "charged twice", "reset password", or "data center" as one unit instead of
 * two tokens that also appear in unrelated tickets.
 */
export function features(tokens: string[]): string[] {
  const out = tokens.slice();
  for (let i = 0; i < tokens.length - 1; i++) out.push(tokens[i] + "_" + tokens[i + 1]);
  return out;
}

export function featuresOf(text: string): string[] {
  return features(tokenize(text));
}
