import type { ChatTurn, SealedFrame, SessionMeta } from "@omp-remote/protocol";
import { z } from "zod";
import type { TranscriptEntry, TranscriptState } from "./transcript";

/** One host session a local chat ran in. */
const StoredSession = z.object({
  machineId: z.string().min(1),
  sessionId: z.string().min(1),
  /** The session's directory on its host, which a resume names again. */
  cwd: z.string(),
});
export type LocalChatSession = z.infer<typeof StoredSession>;

/**
 * One settled row of a local chat as this phone keeps it: what the user or
 * the assistant said, or a tool call as its title, name and status. `key`
 * names the row by its session and its own stable id, so a replay that sends
 * it again changes nothing.
 */
const StoredRow = z.object({
  key: z.string().min(1),
  kind: z.enum(["user", "assistant", "tool"]),
  /** The message's text; for a tool call its title, else its name. */
  text: z.string(),
  /** A tool call's name and how it ended. */
  name: z.string().optional(),
  status: z.string().optional(),
  /** Host epoch ms of the row, when its host said one. */
  at: z.number().optional(),
});
export type LocalChatRow = z.infer<typeof StoredRow>;

/**
 * A local chat: the phone's own copy of a conversation that runs in host
 * sessions. `chatId` is the phone's, independent of any session id;
 * `sessions` are the host sessions it ran in, oldest first; `expected` are
 * starts sent for it whose session no host has reported yet.
 */
const StoredChat = z.object({
  chatId: z.string().min(1),
  title: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  sessions: z.array(StoredSession),
  rows: z.array(StoredRow),
  expected: z.array(
    z.object({ spawnId: z.string().min(1), machineId: z.string().min(1) }),
  ),
});
export type LocalChat = z.infer<typeof StoredChat>;

/**
 * Where the chats are kept. Production passes IndexedDB
 * (`IdbChatStorage`); a test, or a browser without it, `MemoryChatStorage`.
 */
export interface LocalChatStorage {
  /** Every stored record, as stored: `LocalChats` parses each. */
  loadAll(): Promise<unknown[]>;
  put(chat: LocalChat): Promise<void>;
  remove(chatId: string): Promise<void>;
}

/** Chats kept for this page load only. */
export class MemoryChatStorage implements LocalChatStorage {
  readonly records = new Map<string, LocalChat>();

  async loadAll(): Promise<unknown[]> {
    return [...this.records.values()];
  }

  async put(chat: LocalChat): Promise<void> {
    this.records.set(chat.chatId, structuredClone(chat));
  }

  async remove(chatId: string): Promise<void> {
    this.records.delete(chatId);
  }
}

/** What a chat is called before its first message. */
export const UNTITLED_CHAT = "New chat";
const TITLE_MAX = 60;
/** A start no host answered within this long is forgotten at the next load. */
const EXPECTED_MS = 10 * 60_000;

/** The session list the store draws, as far as a resync reads it. */
export type ChatSessionTree = readonly {
  machineId: string;
  projects: readonly { sessions: readonly SessionMeta[] }[];
}[];

/** The row this phone keeps for a transcript entry, once it has settled:
 *  a delivered user or assistant message with text, or an ended tool call.
 *  Streaming partials, unconfirmed echoes, notices and images give none. */
export function storedRow(
  sessionId: string,
  entry: TranscriptEntry,
): LocalChatRow | undefined {
  if (entry.kind === "tool") {
    if (!entry.done) return undefined;
    return {
      key: `${sessionId}:t:${entry.callId}`,
      kind: "tool",
      text: entry.title || entry.name,
      name: entry.name,
      status: entry.status,
      ...(entry.at === undefined ? {} : { at: entry.at }),
    };
  }
  if (entry.role !== "user" && entry.role !== "assistant") return undefined;
  if (entry.streaming || entry.pending !== undefined || entry.failed === true)
    return undefined;
  if (entry.text.trim() === "") return undefined;
  return {
    key: `${sessionId}:m:${entry.msgId}`,
    kind: entry.role,
    text: entry.text,
    ...(entry.at === undefined ? {} : { at: entry.at }),
  };
}

/** A chat's conversation as text turns, for a host that goes on with it. */
export function chatTurns(rows: readonly LocalChatRow[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const row of rows)
    if (row.kind !== "tool" && row.text.trim() !== "")
      turns.push({ role: row.kind, text: row.text });
  return turns;
}

function sameRow(a: LocalChatRow, b: LocalChatRow): boolean {
  return a.text === b.text && a.status === b.status && a.name === b.name;
}

function titleFrom(rows: readonly LocalChatRow[]): string | undefined {
  const first = rows.find((row) => row.kind === "user");
  if (!first) return undefined;
  const line = first.text.trim().replace(/\s+/g, " ");
  return line.length <= TITLE_MAX ? line : `${line.slice(0, TITLE_MAX - 1)}…`;
}

/**
 * The phone's copies of its local chats. A chat is recorded when its start is
 * sent (`expect`), takes the session a host reports for that start (matched
 * by `SessionMeta.spawnId`), and from then on keeps every settled row of its
 * sessions (`observeFrame`, `mirror`). Facts a `retain` call stored in one of
 * its sessions go to `learn`; no other session's do. Every change is written
 * to `storage`; `saveFailed` says when a write did not land.
 */
export class LocalChats {
  readonly #storage: LocalChatStorage;
  readonly #now: () => number;
  readonly #learn: (facts: readonly string[], chatId: string) => void;
  readonly #chats = new Map<string, LocalChat>();
  /** sessionId → chatId. */
  readonly #bySession = new Map<string, string>();
  /** spawnId → chatId, for starts no host has answered yet. */
  readonly #bySpawn = new Map<string, string>();
  readonly #listeners = new Set<() => void>();
  /** Chats with a write waiting in `#writes`. */
  readonly #queued = new Set<string>();
  #writes: Promise<void> = Promise.resolve();
  #saveFailed = false;
  #listed: readonly LocalChat[] | undefined;
  /** Settles once the stored chats are loaded. */
  readonly ready: Promise<void>;

  constructor(
    storage: LocalChatStorage,
    options: {
      now?: () => number;
      learn?: (facts: readonly string[], chatId: string) => void;
    } = {},
  ) {
    this.#storage = storage;
    this.#now = options.now ?? Date.now;
    this.#learn = options.learn ?? (() => {});
    this.ready = this.#load();
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** A write to the device failed: what shows now may not survive a reload. */
  get saveFailed(): boolean {
    return this.#saveFailed;
  }

  /** Settles once every change so far is written (or has failed). */
  saved(): Promise<void> {
    return this.#writes;
  }

  /** Every chat a host session has run for, newest change first. The same
   *  array until a chat changes. */
  list(): readonly LocalChat[] {
    this.#listed ??= [...this.#chats.values()]
      .filter((chat) => chat.sessions.length > 0)
      .sort(
        (a, b) => b.updatedAt - a.updatedAt || a.chatId.localeCompare(b.chatId),
      );
    return this.#listed;
  }

  get(chatId: string): LocalChat | undefined {
    return this.#chats.get(chatId);
  }

  /** The local chat a session belongs to, if any. */
  chatForSession(sessionId: string): LocalChat | undefined {
    const chatId = this.#bySession.get(sessionId);
    return chatId === undefined ? undefined : this.#chats.get(chatId);
  }

  /**
   * A start was sent for chat `chatId` (a new one is recorded): the session
   * `machineId` reports with `spawnId` joins it.
   */
  expect(chatId: string, spawnId: string, machineId: string): void {
    const now = this.#now();
    const chat = this.#chats.get(chatId) ?? {
      chatId,
      title: UNTITLED_CHAT,
      createdAt: now,
      updatedAt: now,
      sessions: [],
      rows: [],
      expected: [],
    };
    this.#bySpawn.set(spawnId, chatId);
    this.#set({
      ...chat,
      expected: [...chat.expected, { spawnId, machineId }],
    });
  }

  /** Remove the phone's copy; the hosts keep theirs. */
  remove(chatId: string): void {
    const chat = this.#chats.get(chatId);
    if (!chat) return;
    this.#chats.delete(chatId);
    for (const session of chat.sessions)
      this.#bySession.delete(session.sessionId);
    for (const { spawnId } of chat.expected) this.#bySpawn.delete(spawnId);
    this.#listed = undefined;
    this.#queued.delete(chatId);
    this.#write(() => this.#storage.remove(chatId));
    this.#emit();
  }

  /**
   * A frame the store just took from `machineId`. A session list links the
   * sessions of expected starts; a settled row, a footer, a page of older
   * rows or a goodbye of a linked session mirrors its transcript
   * (`transcriptFor` reads the store's); an ended `retain` call of a linked
   * session hands its facts to `learn`. Frames of other sessions do nothing.
   */
  observeFrame(
    machineId: string,
    frame: SealedFrame,
    transcriptFor: (sessionId: string) => TranscriptState | undefined,
  ): void {
    if (frame.t === "sessions") {
      if (this.#bySpawn.size > 0) this.#link(machineId, frame.sessions);
      return;
    }
    if (!("sessionId" in frame)) return;
    const chatId = this.#bySession.get(frame.sessionId);
    if (chatId === undefined) return;
    if (
      frame.t === "tool" &&
      frame.phase === "end" &&
      frame.retained !== undefined &&
      frame.retained.length > 0
    )
      this.#learn(frame.retained, chatId);
    const settles =
      ((frame.t === "msg" || frame.t === "tool") && frame.phase === "end") ||
      frame.t === "state" ||
      frame.t === "transcriptPage" ||
      frame.t === "bye";
    if (!settles) return;
    const transcript = transcriptFor(frame.sessionId);
    if (transcript) this.mirror(frame.sessionId, transcript);
  }

  /**
   * Catch up with the store after the stored chats loaded: link the listed
   * sessions of expected starts and mirror every linked session's transcript.
   */
  resync(
    tree: ChatSessionTree,
    transcriptFor: (sessionId: string) => TranscriptState | undefined,
  ): void {
    for (const machine of tree)
      for (const project of machine.projects) {
        if (this.#bySpawn.size > 0)
          this.#link(machine.machineId, project.sessions);
        for (const session of project.sessions) {
          const transcript = transcriptFor(session.id);
          if (transcript) this.mirror(session.id, transcript);
        }
      }
  }

  /**
   * Copy the settled rows of a linked session's transcript into its chat:
   * a row already kept is updated in place, a new one goes after the row
   * before it in the transcript. Answers whether anything changed, so the
   * same transcript mirrored twice writes once.
   */
  mirror(sessionId: string, transcript: TranscriptState): boolean {
    const chat = this.chatForSession(sessionId);
    if (!chat) return false;
    const rows = [...chat.rows];
    let places = new Map(rows.map((row, i) => [row.key, i]));
    /** Where the last row seen sits; -1 before the first kept one. */
    let cursor = -1;
    /** New rows met before any kept one: they go before the first kept. */
    let lead: LocalChatRow[] = [];
    let changed = false;
    for (const entry of transcript.entries) {
      const row = storedRow(sessionId, entry);
      if (!row) continue;
      const at = places.get(row.key);
      if (at !== undefined) {
        const kept = rows[at];
        if (kept !== undefined && !sameRow(kept, row)) {
          rows[at] = row;
          changed = true;
        }
        cursor = at;
        if (lead.length > 0) {
          rows.splice(at, 0, ...lead);
          cursor = at + lead.length;
          lead = [];
          places = new Map(rows.map((item, i) => [item.key, i]));
        }
        continue;
      }
      changed = true;
      if (cursor === -1) {
        lead.push(row);
      } else if (cursor === rows.length - 1) {
        rows.push(row);
        cursor = rows.length - 1;
        places.set(row.key, cursor);
      } else {
        cursor += 1;
        rows.splice(cursor, 0, row);
        places = new Map(rows.map((item, i) => [item.key, i]));
      }
    }
    if (!changed) return false;
    rows.push(...lead);
    this.#set({
      ...chat,
      rows,
      title:
        chat.title === UNTITLED_CHAT
          ? (titleFrom(rows) ?? chat.title)
          : chat.title,
      updatedAt: this.#now(),
    });
    return true;
  }

  /** Give expected starts the sessions `machineId` reports for them. */
  #link(machineId: string, sessions: readonly SessionMeta[]): void {
    for (const session of sessions) {
      if (session.spawnId === undefined) continue;
      const chatId = this.#bySpawn.get(session.spawnId);
      const chat = chatId === undefined ? undefined : this.#chats.get(chatId);
      if (!chat) continue;
      const { spawnId } = session;
      if (
        !chat.expected.some(
          (item) => item.spawnId === spawnId && item.machineId === machineId,
        )
      )
        continue;
      this.#bySpawn.delete(spawnId);
      this.#bySession.set(session.id, chat.chatId);
      const listed = chat.sessions.some(
        (item) => item.sessionId === session.id,
      );
      this.#set({
        ...chat,
        expected: chat.expected.filter((item) => item.spawnId !== spawnId),
        // A resume runs in the session the chat already lists.
        sessions: listed
          ? chat.sessions
          : [
              ...chat.sessions,
              { machineId, sessionId: session.id, cwd: session.cwd },
            ],
        updatedAt: this.#now(),
      });
    }
  }

  async #load(): Promise<void> {
    let records: unknown[];
    try {
      records = await this.#storage.loadAll();
    } catch {
      this.#saveFailed = true;
      this.#emit();
      return;
    }
    const now = this.#now();
    for (const record of records) {
      const parsed = StoredChat.safeParse(record);
      // A chat recorded since the page opened is the newer copy.
      if (!parsed.success || this.#chats.has(parsed.data.chatId)) continue;
      let chat = parsed.data;
      if (chat.expected.length > 0 && now - chat.updatedAt > EXPECTED_MS) {
        // No host answered those starts; a chat that never ran goes.
        if (chat.sessions.length === 0) {
          this.#write(() => this.#storage.remove(parsed.data.chatId));
          continue;
        }
        chat = { ...chat, expected: [] };
      }
      this.#chats.set(chat.chatId, chat);
      for (const session of chat.sessions)
        this.#bySession.set(session.sessionId, chat.chatId);
      for (const { spawnId } of chat.expected)
        this.#bySpawn.set(spawnId, chat.chatId);
    }
    this.#listed = undefined;
    this.#emit();
  }

  #set(chat: LocalChat): void {
    this.#chats.set(chat.chatId, chat);
    this.#listed = undefined;
    if (!this.#queued.has(chat.chatId)) {
      this.#queued.add(chat.chatId);
      // Written as it is when its turn comes: changes meanwhile share a write.
      this.#write(() => {
        if (!this.#queued.delete(chat.chatId)) return Promise.resolve();
        const current = this.#chats.get(chat.chatId);
        return current ? this.#storage.put(current) : Promise.resolve();
      });
    }
    this.#emit();
  }

  #write(run: () => Promise<void>): void {
    this.#writes = this.#writes.then(run).catch(() => {
      if (this.#saveFailed) return;
      this.#saveFailed = true;
      this.#emit();
    });
  }

  #emit(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}
