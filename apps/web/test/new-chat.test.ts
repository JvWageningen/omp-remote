import { expect, test } from "bun:test";
import {
  CHAT_HISTORY_CHARS,
  ChatContext,
  type SessionMeta,
} from "@omp-remote/protocol";
import type { LocalChat } from "../src/core/local-chats";
import { type MachineNode, assembleTree } from "../src/core/session-tree";
import { spawnFrame } from "../src/core/spawn-frame";
import {
  type ChatMachine,
  NO_CHAT_SEED,
  NO_PHONE_MEMORY,
  RECENT_PART_ONLY,
  chatMachines,
  chatStart,
  chosenChatMachine,
  suggestChatMachine,
} from "../src/ui/dialogs/new-chat";

function session(id: string): SessionMeta {
  return {
    id,
    cwd: "/p/app",
    project: "app",
    model: "m",
    title: id,
    pid: 1,
    startedAt: 1,
  };
}

/** Four machines: two that chat and are online (one without `chatContext`),
 *  one that chats but is offline, and one whose agent cannot chat. */
function tree(): MachineNode[] {
  const features: Record<string, string[]> = {
    desk: ["chat", "chatContext"],
    laptop: ["chat"],
    nas: ["chat", "chatContext"],
    old: [],
  };
  return assembleTree(
    Object.keys(features).map((machineId) => ({
      machineId,
      label: machineId,
      sessions: [session(`${machineId}-s`)],
      features: new Set(features[machineId]),
      ...(machineId === "nas" ? { offline: true as const } : {}),
    })),
  );
}

function machine(machineId: string): ChatMachine {
  const found = chatMachines(tree()).find(
    (item) => item.machineId === machineId,
  );
  if (!found) throw new Error(`no chat machine ${machineId}`);
  return found;
}

test("the sheet lists every machine that can chat, offline ones not offered", () => {
  expect(chatMachines(tree())).toEqual([
    { machineId: "desk", label: "desk", available: true, context: true },
    { machineId: "laptop", label: "laptop", available: true, context: false },
    { machineId: "nas", label: "nas", available: false, context: true },
  ]);
});

test("the suggestion: the open session's machine, else the last one chatted on, else the first online", () => {
  const machines = chatMachines(tree());
  expect(suggestChatMachine(machines, { open: "laptop", last: "desk" })).toBe(
    "laptop",
  );
  // The open session's machine cannot chat, or is offline: the last one used.
  expect(suggestChatMachine(machines, { open: "old", last: "laptop" })).toBe(
    "laptop",
  );
  expect(suggestChatMachine(machines, { open: "nas", last: "laptop" })).toBe(
    "laptop",
  );
  // The last one is offline too: the first online one.
  expect(suggestChatMachine(machines, { last: "nas" })).toBe("desk");
  expect(suggestChatMachine(machines, {})).toBe("desk");
  expect(
    suggestChatMachine(
      machines.filter((item) => !item.available),
      { last: "nas" },
    ),
  ).toBeUndefined();
});

test("a suggestion never overrides the machine the user picked", () => {
  const machines = chatMachines(tree());
  expect(chosenChatMachine(machines, undefined, "desk")).toBe("desk");
  expect(chosenChatMachine(machines, "laptop", "desk")).toBe("laptop");
  // Even an offline pick stays the user's.
  expect(chosenChatMachine(machines, "nas", "desk")).toBe("nas");
  // A pick that left the list gives way.
  expect(chosenChatMachine(machines, "gone", "desk")).toBe("desk");
});

test("Remote starts a plain chat and never carries the phone's memory", () => {
  const start = chatStart({
    kind: "remote",
    machine: machine("desk"),
    model: " qwen/coder ",
    memories: ["Lives in Utrecht"],
  });
  expect(start).toEqual({
    options: {
      cwd: "Chats",
      approvalMode: "write",
      model: "qwen/coder",
      chat: true,
    },
    mode: "new",
    notices: [],
    droppedTurns: 0,
  });
});

test("Local hands over the phone's memory, only to an agent that takes it", () => {
  const withContext = chatStart({
    kind: "local",
    machine: machine("desk"),
    model: "",
    memories: ["Lives in Utrecht", "  "],
    chatId: "chat-1",
  });
  expect(withContext.options).toEqual({
    cwd: "Chats",
    approvalMode: "write",
    chat: { memories: ["Lives in Utrecht"] },
    localChat: "chat-1",
  });
  expect(withContext.notices).toEqual([]);
  // The phone-only chat id never reaches the frame.
  const frame = spawnFrame("desk", withContext.options, "sp1");
  expect(frame).toEqual({
    t: "spawn",
    machineId: "desk",
    cwd: "Chats",
    approvalMode: "write",
    spawnId: "sp1",
    chat: { memories: ["Lives in Utrecht"] },
  });

  // No `chatContext`: a plain chat, and the sheet says the memory stays.
  const without = chatStart({
    kind: "local",
    machine: machine("laptop"),
    model: "",
    memories: ["Lives in Utrecht"],
    chatId: "chat-2",
  });
  expect(without.options.chat).toBe(true);
  expect(without.options.localChat).toBe("chat-2");
  expect(without.notices).toEqual([NO_PHONE_MEMORY]);
});

function stored(turns: number, size = 10): LocalChat {
  return {
    chatId: "chat-1",
    title: "Trip",
    createdAt: 1,
    updatedAt: 2,
    sessions: [
      { machineId: "desk", sessionId: "0123abcd-0000", cwd: "/home/me/Chats" },
    ],
    rows: [
      ...Array.from({ length: turns }, (_, i) => ({
        key: `s:m:${i}`,
        kind: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
        text: `${i}`.padEnd(size, "x"),
      })),
      { key: "s:t:c", kind: "tool" as const, text: "recall", name: "recall" },
    ],
    expected: [],
  };
}

test("continuing on the same machine resumes the chat's session with the memory alone", () => {
  const start = chatStart({
    kind: "local",
    machine: machine("desk"),
    // A resume keeps the stored session's own model.
    model: "qwen/coder",
    memories: ["Lives in Utrecht"],
    chatId: "chat-1",
    continues: stored(4),
  });
  expect(start).toEqual({
    options: {
      cwd: "/home/me/Chats",
      approvalMode: "write",
      resume: "0123abcd-0000",
      chat: { memories: ["Lives in Utrecht"] },
      localChat: "chat-1",
    },
    mode: "resume",
    notices: [],
    droppedTurns: 0,
  });
  // The resume frame carries the context, and no history.
  const frame = spawnFrame("desk", start.options, "sp1");
  expect(frame.resume).toBe("0123abcd-0000");
  expect(frame.chat).toEqual({ memories: ["Lives in Utrecht"] });
  expect(frame.model).toBeUndefined();
});

test("continuing on another machine starts a session seeded with the conversation", () => {
  const start = chatStart({
    kind: "local",
    machine: { ...machine("laptop"), context: true },
    model: "",
    memories: ["Lives in Utrecht"],
    chatId: "chat-1",
    continues: stored(4),
  });
  expect(start.mode).toBe("seed");
  expect(start.options.resume).toBeUndefined();
  expect(start.options.cwd).toBe("Chats");
  expect(start.options.localChat).toBe("chat-1");
  // Text turns only: the tool row is left out.
  expect(start.options.chat).toEqual({
    memories: ["Lives in Utrecht"],
    history: [
      { role: "user", text: "0xxxxxxxxx" },
      { role: "assistant", text: "1xxxxxxxxx" },
      { role: "user", text: "2xxxxxxxxx" },
      { role: "assistant", text: "3xxxxxxxxx" },
    ],
  });
  expect(start.droppedTurns).toBe(0);
  expect(start.notices).toEqual([]);

  // An agent without `chatContext` cannot be seeded: a plain chat, said so.
  const plain = chatStart({
    kind: "local",
    machine: machine("laptop"),
    model: "",
    memories: [],
    chatId: "chat-1",
    continues: stored(4),
  });
  expect(plain.options.chat).toBe(true);
  expect(plain.notices).toEqual([NO_CHAT_SEED]);
});

test("a long chat continues elsewhere with its most recent part, and says so", () => {
  const size = 6000;
  const turns = Math.ceil(CHAT_HISTORY_CHARS / size) + 4;
  const start = chatStart({
    kind: "local",
    machine: { ...machine("laptop"), context: true },
    model: "",
    memories: [],
    chatId: "chat-1",
    continues: stored(turns, size),
  });
  expect(start.droppedTurns).toBeGreaterThan(0);
  expect(start.notices).toEqual([RECENT_PART_ONLY]);
  const context = ChatContext.parse(start.options.chat);
  const history = context.history ?? [];
  expect(history.length).toBe(turns - start.droppedTurns);
  // The newest turn is kept.
  expect(history.at(-1)?.text.startsWith(`${turns - 1}`)).toBe(true);
});
