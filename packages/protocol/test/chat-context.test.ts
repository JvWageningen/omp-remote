import { expect, test } from "bun:test";
import {
  CHAT_HISTORY_CHARS,
  CHAT_MEMORIES_MAX,
  ChatContext,
  SpawnFrame,
  ToolFrame,
  chatContextPrompt,
  fitChatContext,
  retainedFacts,
} from "../src";

test("fitChatContext keeps the newest turns inside the budget and drops blanks", () => {
  const big = "x".repeat(7000);
  const history = Array.from({ length: 10 }, (_, i) => ({
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    text: `${i}${big}`,
  }));
  const fit = fitChatContext(
    [" a ", "", "b"],
    [...history, { role: "user", text: "  " }],
  );
  expect(fit.context.memories).toEqual(["a", "b"]);
  const kept = fit.context.history ?? [];
  expect(kept.at(-1)?.text.startsWith("9")).toBe(true);
  expect(kept.reduce((n, turn) => n + turn.text.length, 0)).toBeLessThanOrEqual(
    CHAT_HISTORY_CHARS,
  );
  expect(fit.droppedTurns).toBe(10 - kept.length);
  expect(ChatContext.safeParse(fit.context).success).toBe(true);
});

test("fitChatContext cuts a long fact, caps the count and leaves empty parts out", () => {
  const many = Array.from({ length: CHAT_MEMORIES_MAX + 5 }, (_, i) => `f${i}`);
  const fit = fitChatContext([...many], []);
  expect(fit.context.memories).toHaveLength(CHAT_MEMORIES_MAX);
  expect(fit.droppedMemories).toBe(5);
  expect(fit.context.history).toBeUndefined();
  expect(
    fitChatContext(["y".repeat(900)], []).context.memories?.[0],
  ).toHaveLength(500);
  expect(fitChatContext([], []).context).toEqual({});
});

test("retainedFacts reads omp's retain arguments and answers none for anything else", () => {
  expect(
    retainedFacts({
      items: [
        { content: " likes tea ", context: "c", scope: "global" },
        { content: "" },
      ],
    }),
  ).toEqual(["likes tea"]);
  expect(retainedFacts({ content: "x" })).toEqual([]);
  expect(retainedFacts(undefined)).toEqual([]);
});

test("the context prompt names the facts and the conversation, or nothing", () => {
  const text = chatContextPrompt({
    memories: ["likes\ntea"],
    history: [
      { role: "user", text: "hi" },
      { role: "assistant", text: "hello" },
    ],
  });
  expect(text).toContain("- likes tea");
  expect(text).toContain("User: hi");
  expect(text).toContain("Assistant: hello");
  expect(chatContextPrompt({})).toBe("");
});

test("a spawn's chat is true or a context, and a tool frame may carry retained facts", () => {
  const spawn = {
    t: "spawn",
    machineId: "m",
    cwd: "",
    approvalMode: "write",
    spawnId: "s",
  };
  expect(SpawnFrame.safeParse({ ...spawn, chat: true }).success).toBe(true);
  expect(
    SpawnFrame.safeParse({ ...spawn, chat: { memories: ["a"] } }).success,
  ).toBe(true);
  expect(
    SpawnFrame.safeParse({ ...spawn, chat: { memories: [""] } }).success,
  ).toBe(false);
  expect(SpawnFrame.safeParse({ ...spawn, chat: false }).success).toBe(false);
  expect(
    ToolFrame.safeParse({
      t: "tool",
      sessionId: "s",
      phase: "end",
      callId: "c",
      name: "retain",
      status: "done",
      preview: "",
      retained: ["a"],
    }).success,
  ).toBe(true);
});
