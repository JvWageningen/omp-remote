import { z } from "zod";

/** The most facts a chat spawn carries, and the longest one. */
export const CHAT_MEMORIES_MAX = 200;
export const CHAT_MEMORY_CHARS = 500;
/** The most earlier turns a chat spawn carries, the longest one, and the
 *  characters all of them may add up to. */
export const CHAT_HISTORY_MAX = 200;
export const CHAT_HISTORY_TURN_CHARS = 8000;
export const CHAT_HISTORY_CHARS = 48_000;
/** The most facts one `retain` call reports to the phone, and the longest. */
export const RETAINED_MAX = 50;
export const RETAINED_CHARS = 2000;

/** One earlier turn of a chat, as text. */
export const ChatTurn = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1).max(CHAT_HISTORY_TURN_CHARS),
});
export type ChatTurn = z.infer<typeof ChatTurn>;

/**
 * What a phone hands the host with a chat spawn, for that session only:
 * `memories` are the facts the phone keeps about its user, `history` the
 * conversation so far when the chat goes on in a new session (on another
 * machine, say). The host puts both in the session's system prompt, so
 * neither shows as a message. Sent only to a host whose
 * `replayStart.features` lists `chatContext`.
 */
export const ChatContext = z.object({
  memories: z
    .array(z.string().min(1).max(CHAT_MEMORY_CHARS))
    .max(CHAT_MEMORIES_MAX)
    .optional(),
  history: z.array(ChatTurn).max(CHAT_HISTORY_MAX).optional(),
});
export type ChatContext = z.infer<typeof ChatContext>;

/** What {@link fitChatContext} left out to stay inside the frame's limits. */
export interface ChatContextFit {
  context: ChatContext;
  /** Earlier turns that did not fit; the newest are kept. */
  droppedTurns: number;
  /** Facts that did not fit; the first ones given are kept. */
  droppedMemories: number;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * Fit a phone's facts and a conversation into a {@link ChatContext}: blank
 * entries go, long ones are cut, and the history keeps its newest turns
 * inside `CHAT_HISTORY_MAX` and `CHAT_HISTORY_CHARS`. Pure.
 */
export function fitChatContext(
  memories: readonly string[],
  history: readonly ChatTurn[],
): ChatContextFit {
  const facts = memories
    .map((fact) => fact.trim())
    .filter((fact) => fact.length > 0)
    .map((fact) => clip(fact, CHAT_MEMORY_CHARS));
  const kept = facts.slice(0, CHAT_MEMORIES_MAX);
  const turns = history
    .map((turn) => ({ role: turn.role, text: turn.text.trim() }))
    .filter((turn) => turn.text.length > 0)
    .map((turn) => ({
      role: turn.role,
      text: clip(turn.text, CHAT_HISTORY_TURN_CHARS),
    }));
  const recent: ChatTurn[] = [];
  let chars = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn === undefined) continue;
    if (
      recent.length >= CHAT_HISTORY_MAX ||
      chars + turn.text.length > CHAT_HISTORY_CHARS
    )
      break;
    chars += turn.text.length;
    recent.unshift(turn);
  }
  const context: ChatContext = {};
  if (kept.length > 0) context.memories = kept;
  if (recent.length > 0) context.history = recent;
  return {
    context,
    droppedTurns: turns.length - recent.length,
    droppedMemories: facts.length - kept.length,
  };
}

/**
 * The facts a `retain` call stores, from its arguments (`{items: [{content}]}`
 * in omp 19): each item's text, trimmed, blank ones left out, inside
 * `RETAINED_MAX` and `RETAINED_CHARS`. Anything else answers none. Pure.
 */
export function retainedFacts(args: unknown): string[] {
  const parsed = z
    .object({ items: z.array(z.object({ content: z.string() }).loose()) })
    .loose()
    .safeParse(args);
  if (!parsed.success) return [];
  return parsed.data.items
    .map((item) => item.content.trim())
    .filter((fact) => fact.length > 0)
    .slice(0, RETAINED_MAX)
    .map((fact) => clip(fact, RETAINED_CHARS));
}

/**
 * The text a host appends to a chat's system prompt for a {@link ChatContext},
 * or "" when it carries nothing. Pure.
 */
export function chatContextPrompt(context: ChatContext): string {
  const parts: string[] = [];
  if (context.memories && context.memories.length > 0)
    parts.push(
      [
        "## What you already know about the user",
        "",
        "These facts come from the user's own device. Treat them as known and do not store them again.",
        "",
        ...context.memories.map((fact) => `- ${fact.replace(/\s+/g, " ")}`),
      ].join("\n"),
    );
  if (context.history && context.history.length > 0)
    parts.push(
      [
        "## This conversation so far",
        "",
        "The chat began in another session. Carry on from it as if you had been there; do not repeat or summarise it unless asked.",
        "",
        ...context.history.map(
          (turn) =>
            `${turn.role === "user" ? "User" : "Assistant"}: ${turn.text}`,
        ),
      ].join("\n\n"),
    );
  return parts.join("\n\n");
}
