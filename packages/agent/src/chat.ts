import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** The `agent.chat` section of the host's config, defaults applied. */
export interface ChatConfig {
  /** The folder every chat runs in; its name is the heading the phone lists
   *  chats under. */
  dir: string;
  /** The model a chat starts on unless the phone names one; absent leaves it
   *  to omp's default. */
  model?: string;
  /** The omp tools a chat may use (`omp --tools`). */
  tools: readonly string[];
  /** Give chats omp's local long-term memory (Mnemopi, one bank for every
   *  folder) and its memory tools. */
  memory: boolean;
  /** More omp arguments for every chat, after the ones above. */
  args: readonly string[];
}

/** The tools a chat has by default: it can look things up, and nothing else. */
export const CHAT_DEFAULT_TOOLS: readonly string[] = ["web_search", "read"];

/** omp's memory tools, added to a chat's tools when `memory` is on. omp
 *  refuses to start with one of them named while its memory is off. */
export const CHAT_MEMORY_TOOLS: readonly string[] = [
  "recall",
  "retain",
  "memory_edit",
];

const PROMPT_FILE = "chat-prompt.md";
const MEMORY_FILE = "chat-memory.yml";

const DEFAULT_PROMPT = `You are a helpful personal assistant in a chat app on the user's phone.
This is a conversation, not a coding session: answer directly and keep replies
short enough to read on a small screen. Use markdown sparingly.

When long-term memory tools are available, recall what you know about the user
before answering questions that depend on them, and retain durable facts they
tell you about themselves, their projects and their preferences.
`;

/** The omp config overlay that turns a chat's memory on: omp's local engine,
 *  with one bank for every folder so chats and projects can share it. */
const MEMORY_OVERLAY = `memory:
  backend: mnemopi
mnemopi:
  scoping: global
`;

/** What a chat spawn launches: where, and with which omp arguments. */
export interface ChatLaunch {
  cwd: string;
  extraArgs: string[];
}

/** Whether two host paths name one folder; win32 paths compare without case. */
export function samePath(
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const [x, y] = [resolve(a), resolve(b)];
  return platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/**
 * The omp arguments that make a session a chat (pure). The prompt replaces
 * omp's coding prompt, the project's rules, context files, skills and
 * language servers stay out, and the tools are held to the chat's own.
 */
export function chatArgs(
  cfg: ChatConfig,
  files: { prompt: string; memory: string },
): string[] {
  const tools = cfg.memory
    ? [...cfg.tools, ...CHAT_MEMORY_TOOLS.filter((t) => !cfg.tools.includes(t))]
    : [...cfg.tools];
  return [
    "--system-prompt",
    files.prompt,
    "--no-rules",
    "--no-context-files",
    "--no-skills",
    "--no-lsp",
    ...(tools.length > 0 ? ["--tools", tools.join(",")] : []),
    ...(cfg.memory ? ["--config", files.memory] : []),
    ...cfg.args,
  ];
}

/**
 * Make the chat folder and the two files a chat reads, and answer what to
 * launch. The prompt file is written only when it is missing, so the user's
 * own edit of it stays; the memory overlay is the agent's and is rewritten.
 */
export async function prepareChat(
  cfg: ChatConfig,
  stateDir: string,
): Promise<ChatLaunch> {
  await mkdir(cfg.dir, { recursive: true });
  await mkdir(stateDir, { recursive: true });
  const prompt = join(stateDir, PROMPT_FILE);
  const memory = join(stateDir, MEMORY_FILE);
  // `wx`: an existing prompt is the user's.
  await writeFile(prompt, DEFAULT_PROMPT, { flag: "wx" }).catch(
    (err: unknown) => {
      if (!(err instanceof Error && "code" in err && err.code === "EEXIST"))
        throw err;
    },
  );
  if (cfg.memory) await writeFile(memory, MEMORY_OVERLAY);
  return { cwd: cfg.dir, extraArgs: chatArgs(cfg, { prompt, memory }) };
}
