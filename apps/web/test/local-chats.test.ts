import { expect, test } from "bun:test";
import type { SealedFrame, SessionMeta } from "@omp-remote/protocol";
import {
  LocalChats,
  MemoryChatStorage,
  UNTITLED_CHAT,
  chatTurns,
} from "../src/core/local-chats";
import {
  PHONE_MEMORY_KEY,
  PhoneMemory,
  normaliseFact,
} from "../src/core/phone-memory";
import { AppStore } from "../src/core/store";

/** A Map-backed `localStorage` stand-in. */
function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

function session(id: string, spawnId?: string): SessionMeta {
  return {
    id,
    cwd: "/home/me/Chats",
    project: "Chats",
    model: "host/model",
    title: id,
    pid: 1,
    startedAt: 1,
    ...(spawnId === undefined ? {} : { spawnId }),
  };
}

/** A store whose frames the phone's chats hear, as main.ts wires them. */
function phone(storage = new MemoryChatStorage()) {
  let clock = 1000;
  const memory = new PhoneMemory(fakeStorage(), () => clock);
  const chats = new LocalChats(storage, {
    now: () => {
      clock += 1;
      return clock;
    },
    learn: (facts, chatId) => memory.add(facts, chatId),
  });
  const store = new AppStore(() => clock);
  store.observeFrames((machineId, frame) =>
    chats.observeFrame(machineId, frame, (id) => store.transcriptFor(id)),
  );
  const apply = (machineId: string, frames: SealedFrame[]): void => {
    for (const frame of frames) store.applyFrame(machineId, frame);
  };
  return { storage, memory, chats, store, apply };
}

/** One turn of session `id`: a prompt, a tool call and the reply. */
function turn(id: string): SealedFrame[] {
  return [
    {
      t: "msg",
      sessionId: id,
      phase: "end",
      msgId: "u1",
      role: "user",
      text: "Where do I live?",
      at: 10,
    },
    {
      t: "tool",
      sessionId: id,
      phase: "start",
      callId: "c1",
      name: "recall",
      status: "running",
      preview: "home",
      title: "recall home",
    },
    {
      t: "msg",
      sessionId: id,
      phase: "update",
      msgId: "a1",
      role: "assistant",
      text: "You live",
    },
    {
      t: "tool",
      sessionId: id,
      phase: "end",
      callId: "c1",
      name: "recall",
      status: "done",
      preview: "home: Utrecht",
      title: "recall home",
    },
    {
      t: "msg",
      sessionId: id,
      phase: "end",
      msgId: "a1",
      role: "assistant",
      text: "You live in Utrecht.",
    },
  ];
}

test("a local chat takes the session its start is answered with, and no other", async () => {
  const { chats, apply } = phone();
  await chats.ready;
  chats.expect("chat-1", "spawn-1", "desk");
  // Recorded at once, listed once a session runs for it.
  expect(chats.get("chat-1")?.title).toBe(UNTITLED_CHAT);
  expect(chats.list()).toEqual([]);

  // Another machine echoing the same nonce is not the start's machine.
  apply("laptop", [{ t: "sessions", sessions: [session("x", "spawn-1")] }]);
  expect(chats.chatForSession("x")).toBeUndefined();

  apply("desk", [
    { t: "sessions", sessions: [session("other"), session("s1", "spawn-1")] },
  ]);
  expect(chats.chatForSession("s1")?.chatId).toBe("chat-1");
  expect(chats.chatForSession("other")).toBeUndefined();
  expect(chats.list().map((chat) => chat.sessions)).toEqual([
    [{ machineId: "desk", sessionId: "s1", cwd: "/home/me/Chats" }],
  ]);
});

test("settled rows are mirrored once, in order, however often they are replayed", async () => {
  const { chats, storage, apply } = phone();
  await chats.ready;
  chats.expect("chat-1", "spawn-1", "desk");
  apply("desk", [{ t: "sessions", sessions: [session("s1", "spawn-1")] }]);
  const frames = turn("s1");
  // Mid-turn: the streaming reply and the running tool are not stored.
  apply("desk", frames.slice(0, 3));
  expect(chats.get("chat-1")?.rows.map((row) => row.kind)).toEqual(["user"]);

  apply("desk", frames.slice(3));
  const rows = chats.get("chat-1")?.rows;
  expect(rows).toEqual([
    { key: "s1:m:u1", kind: "user", text: "Where do I live?", at: 10 },
    {
      key: "s1:t:c1",
      kind: "tool",
      text: "recall home",
      name: "recall",
      status: "done",
    },
    { key: "s1:m:a1", kind: "assistant", text: "You live in Utrecht." },
  ]);
  expect(chats.get("chat-1")?.title).toBe("Where do I live?");

  // A replay sends every row again: the stored copy stays the same object.
  const before = chats.get("chat-1");
  apply("desk", [{ t: "replayStart" }, ...frames, { t: "replayEnd" }]);
  apply("desk", frames);
  expect(chats.get("chat-1")).toBe(before);

  // Sessions that are not local chats are never mirrored.
  apply("desk", turn("other"));
  expect(chats.list()).toHaveLength(1);

  await chats.saved();
  expect(storage.records.get("chat-1")?.rows).toEqual(rows);
  expect(chats.saveFailed).toBe(false);
});

test("the stored chats come back after a reload, and go on mirroring", async () => {
  const first = phone();
  await first.chats.ready;
  first.chats.expect("chat-1", "spawn-1", "desk");
  first.apply("desk", [
    { t: "sessions", sessions: [session("s1", "spawn-1")] },
    ...turn("s1"),
  ]);
  await first.chats.saved();

  const second = phone(first.storage);
  await second.chats.ready;
  expect(second.chats.list().map((chat) => chat.title)).toEqual([
    "Where do I live?",
  ]);
  expect(chatTurns(second.chats.get("chat-1")?.rows ?? [])).toEqual([
    { role: "user", text: "Where do I live?" },
    { role: "assistant", text: "You live in Utrecht." },
  ]);
  // The linked session is known again: a new row lands after the old ones.
  second.apply("desk", [
    {
      t: "msg",
      sessionId: "s1",
      phase: "end",
      msgId: "u2",
      role: "user",
      text: "Thanks",
    },
  ]);
  expect(second.chats.get("chat-1")?.rows.map((row) => row.key)).toEqual([
    "s1:m:u1",
    "s1:t:c1",
    "s1:m:a1",
    "s1:m:u2",
  ]);
});

test("frames that landed before the stored chats loaded are caught up", async () => {
  const first = phone();
  await first.chats.ready;
  first.chats.expect("chat-1", "spawn-1", "desk");
  await first.chats.saved();

  const second = phone(first.storage);
  // The session registers and speaks before the load has finished.
  second.apply("desk", [
    { t: "sessions", sessions: [session("s1", "spawn-1")] },
    ...turn("s1"),
  ]);
  await second.chats.ready;
  expect(second.chats.list()).toEqual([]);
  second.chats.resync(second.store.tree(), (id) =>
    second.store.transcriptFor(id),
  );
  expect(second.chats.get("chat-1")?.rows).toHaveLength(3);
});

test("a write the device refuses is said, not hidden", async () => {
  const storage = new MemoryChatStorage();
  storage.put = () => Promise.reject(new Error("quota"));
  const { chats } = phone(storage);
  await chats.ready;
  let notices = 0;
  chats.subscribe(() => {
    notices += 1;
  });
  chats.expect("chat-1", "spawn-1", "desk");
  await chats.saved();
  expect(chats.saveFailed).toBe(true);
  expect(notices).toBeGreaterThan(1);
});

test("removing a chat drops the phone's copy and stops mirroring its sessions", async () => {
  const { chats, storage, apply } = phone();
  await chats.ready;
  chats.expect("chat-1", "spawn-1", "desk");
  apply("desk", [
    { t: "sessions", sessions: [session("s1", "spawn-1")] },
    ...turn("s1"),
  ]);
  chats.remove("chat-1");
  await chats.saved();
  expect(chats.list()).toEqual([]);
  expect(storage.records.size).toBe(0);
  apply("desk", turn("s1"));
  expect(chats.chatForSession("s1")).toBeUndefined();
});

test("only a local chat's retain calls teach the phone, each fact once", async () => {
  const { chats, memory, apply } = phone();
  await chats.ready;
  chats.expect("chat-1", "spawn-1", "desk");
  apply("desk", [
    { t: "sessions", sessions: [session("s1", "spawn-1"), session("code")] },
  ]);
  const retain = (sessionId: string, retained: string[]): SealedFrame => ({
    t: "tool",
    sessionId,
    phase: "end",
    callId: `r-${sessionId}-${retained.length}`,
    name: "retain",
    status: "done",
    preview: "",
    retained,
  });
  // A coding session's retain never reaches the phone's memory.
  apply("desk", [retain("code", ["Works at Acme"])]);
  expect(memory.facts()).toEqual([]);

  apply("desk", [retain("s1", ["Lives in Utrecht", "Has a dog  named Bo"])]);
  // The same facts again, spaced and cased differently, and one new.
  apply("desk", [
    retain("s1", ["  lives in   UTRECHT ", "Has a dog named Bo", "Is vegan"]),
  ]);
  expect(memory.texts()).toEqual([
    "Lives in Utrecht",
    "Has a dog  named Bo",
    "Is vegan",
  ]);
  expect(memory.facts().every((fact) => fact.chatId === "chat-1")).toBe(true);
});

test("phone memory dedupes by normalised text and persists what it keeps", () => {
  const storage = fakeStorage();
  const memory = new PhoneMemory(storage, () => 5);
  expect(normaliseFact("  Likes\n TEA ")).toBe("likes tea");
  expect(memory.add(["Likes tea", "likes  Tea", " ", "Runs"])).toBe(2);
  expect(memory.add(["LIKES TEA"])).toBe(0);
  const [tea, runs] = memory.facts();
  expect(tea).toMatchObject({ text: "Likes tea", learnedAt: 5 });

  // A reload reads the same facts back.
  expect(new PhoneMemory(storage).texts()).toEqual(["Likes tea", "Runs"]);

  // A deleted fact can be learned again; Delete all empties the store.
  if (!tea || !runs) throw new Error("facts missing");
  memory.remove(tea.id);
  expect(memory.texts()).toEqual(["Runs"]);
  expect(memory.add(["likes tea"])).toBe(1);
  memory.clear();
  expect(memory.facts()).toEqual([]);
  expect(storage.map.get(PHONE_MEMORY_KEY)).toBe("[]");

  // Malformed storage reads as nothing remembered.
  storage.map.set(PHONE_MEMORY_KEY, "{not json");
  expect(new PhoneMemory(storage).facts()).toEqual([]);
});
