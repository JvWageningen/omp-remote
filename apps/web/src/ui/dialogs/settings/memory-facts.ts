import { type MemoryFact, normaliseFact } from "../../../core/phone-memory";

/** The facts whose text holds every word of `query`, newest first; all of
 *  them for a blank query. */
export function matchingFacts(
  facts: readonly MemoryFact[],
  query: string,
): MemoryFact[] {
  const words = normaliseFact(query).split(" ").filter(Boolean);
  return facts
    .filter((fact) => {
      const text = normaliseFact(fact.text);
      return words.every((word) => text.includes(word));
    })
    .reverse();
}
