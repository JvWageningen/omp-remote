import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ChatConfig,
  chatArgs,
  clearChatContexts,
  prepareChat,
  samePath,
} from "../src/chat";

const base: ChatConfig = {
  dir: "/home/me/Chats",
  tools: ["web_search", "read"],
  memory: true,
  args: [],
};
const files = {
  prompt: "/state/chat-prompt.md",
  memory: "/state/chat-memory.yml",
};

test("a chat gets its own prompt, no project context, its tools and memory", () => {
  expect(chatArgs(base, files)).toEqual([
    "--system-prompt",
    "/state/chat-prompt.md",
    "--no-rules",
    "--no-context-files",
    "--no-skills",
    "--no-lsp",
    "--tools",
    "web_search,read,recall,retain,memory_edit",
    "--config",
    "/state/chat-memory.yml",
  ]);
});

test("a chat without memory names no memory tool and no overlay", () => {
  const args = chatArgs(
    { ...base, memory: false, args: ["--no-title"] },
    files,
  );
  expect(args).toContain("web_search,read");
  expect(args).not.toContain("--config");
  expect(args.at(-1)).toBe("--no-title");
});

test("a memory tool the config already names is not listed twice", () => {
  const args = chatArgs({ ...base, tools: ["recall"] }, files);
  expect(args[args.indexOf("--tools") + 1]).toBe("recall,retain,memory_edit");
});

test("samePath compares win32 paths without case and others with it", () => {
  expect(
    samePath("C:\\Users\\Me\\Chats", "c:\\users\\me\\chats\\", "win32"),
  ).toBe(process.platform === "win32");
  expect(samePath("/a/Chats", "/a/chats", "linux")).toBe(false);
  expect(samePath("/a/Chats", "/a/Chats/", "linux")).toBe(true);
});

test("prepareChat makes the folder, keeps an edited prompt and writes the memory overlay", async () => {
  const root = await mkdtemp(join(tmpdir(), "omp-remote-chat-"));
  try {
    const cfg = { ...base, dir: join(root, "Chats") };
    const state = join(root, "state");
    const first = await prepareChat(cfg, state);
    expect(first.cwd).toBe(cfg.dir);
    expect(first.extraArgs).toContain(join(state, "chat-prompt.md"));
    expect(await readFile(join(state, "chat-memory.yml"), "utf8")).toContain(
      "backend: mnemopi",
    );
    await writeFile(join(state, "chat-prompt.md"), "mine");
    await prepareChat(cfg, state);
    expect(await readFile(join(state, "chat-prompt.md"), "utf8")).toBe("mine");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("prepareChat writes what the phone handed over to a file omp appends to the prompt, and nothing for an empty context", async () => {
  const root = await mkdtemp(join(tmpdir(), "omp-remote-chat-"));
  try {
    const cfg = { ...base, dir: join(root, "Chats") };
    const state = join(root, "state");
    const launch = await prepareChat(cfg, state, {
      context: {
        memories: ["likes tea"],
        history: [{ role: "user", text: "hi" }],
      },
      name: "../sp:awn-1",
    });
    const at = launch.extraArgs.indexOf("--append-system-prompt");
    const file = launch.extraArgs[at + 1] ?? "";
    expect(file).toBe(join(state, "chat-context", "spawn1.md"));
    const text = await readFile(file, "utf8");
    expect(text).toContain("- likes tea");
    expect(text).toContain("User: hi");

    const bare = await prepareChat(cfg, state, { context: {}, name: "s2" });
    expect(bare.extraArgs).not.toContain("--append-system-prompt");

    await clearChatContexts(state);
    expect(await readFile(file, "utf8").catch(() => "gone")).toBe("gone");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
