import { z } from "zod";
import { randomId } from "./ids";

/** `localStorage` key holding what this phone remembers about its user. */
export const PHONE_MEMORY_KEY = "omp-remote.phone-memory";

/** One fact this phone keeps: learned in a local chat, handed to the next. */
export interface MemoryFact {
  id: string;
  text: string;
  /** Epoch ms (this phone's clock) the fact was learned. */
  learnedAt: number;
  /** The local chat it was learned in. */
  chatId?: string;
}

const StoredFacts = z.array(
  z.object({
    id: z.string().min(1),
    text: z.string().min(1),
    learnedAt: z.number(),
    chatId: z.string().min(1).optional(),
  }),
);

/** The slice of `Storage` used here; production passes `localStorage`. */
export interface MemoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What two facts are compared by: trimmed, whitespace collapsed, lower case. */
export function normaliseFact(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * What this phone remembers about its user: short facts the model stored
 * (`retain`) during local chats, kept on this device only and handed to the
 * host with each local chat. A fact is kept once, whatever its spacing or
 * case. Missing or malformed storage reads as no facts.
 */
export class PhoneMemory {
  readonly #storage: MemoryStorage;
  readonly #now: () => number;
  #facts: MemoryFact[] = [];
  readonly #known = new Set<string>();
  readonly #listeners = new Set<() => void>();

  constructor(storage: MemoryStorage, now: () => number = Date.now) {
    this.#storage = storage;
    this.#now = now;
    try {
      const raw = storage.getItem(PHONE_MEMORY_KEY);
      if (raw === null) return;
      const parsed = StoredFacts.safeParse(JSON.parse(raw));
      if (!parsed.success) return;
      for (const fact of parsed.data) {
        const key = normaliseFact(fact.text);
        if (key === "" || this.#known.has(key)) continue;
        this.#known.add(key);
        this.#facts.push(fact);
      }
    } catch {
      // Denied storage or malformed JSON: nothing remembered.
    }
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Every fact, in the order learned. A new array after each change. */
  facts(): readonly MemoryFact[] {
    return this.#facts;
  }

  /** The facts' texts, in the order learned: what a local chat hands its host. */
  texts(): string[] {
    return this.#facts.map((fact) => fact.text);
  }

  /** Keep the facts not known yet; answers how many were new. */
  add(texts: readonly string[], chatId?: string): number {
    const learnedAt = this.#now();
    const next = [...this.#facts];
    for (const raw of texts) {
      const text = raw.trim();
      const key = normaliseFact(text);
      if (key === "" || this.#known.has(key)) continue;
      this.#known.add(key);
      next.push({
        id: randomId(),
        text,
        learnedAt,
        ...(chatId === undefined ? {} : { chatId }),
      });
    }
    const added = next.length - this.#facts.length;
    if (added > 0) this.#changed(next);
    return added;
  }

  remove(id: string): void {
    const fact = this.#facts.find((item) => item.id === id);
    if (!fact) return;
    this.#known.delete(normaliseFact(fact.text));
    this.#changed(this.#facts.filter((item) => item.id !== id));
  }

  clear(): void {
    if (this.#facts.length === 0) return;
    this.#known.clear();
    this.#changed([]);
  }

  #changed(facts: MemoryFact[]): void {
    this.#facts = facts;
    try {
      this.#storage.setItem(PHONE_MEMORY_KEY, JSON.stringify(facts));
    } catch {
      // Denied storage: the facts last until the page reloads.
    }
    for (const listener of [...this.#listeners]) listener();
  }
}
