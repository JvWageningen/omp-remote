import { fitChatContext } from "@omp-remote/protocol";
import { type LocalChat, chatTurns } from "../../core/local-chats";
import type { ChatKind } from "../../core/new-chat-preferences";
import type { MachineNode } from "../../core/session-tree";
import type { SpawnOptions } from "../../core/spawn-frame";

/** What a chat names its start on the waiting screen; the host's chat
 *  folder has the same name by default, so the session lists under it. */
export const CHAT_HEADING = "Chats";

/** What each kind means, as the sheet says it under the choice. */
export const KIND_HINTS: Record<ChatKind, string> = {
  local:
    "Saved on this phone and on the machine. Uses this phone's memory and the machine's.",
  remote: "Saved on the machine only. Uses the machine's memory.",
};

/** A machine New chat lists: one whose agent can start chats. */
export interface ChatMachine {
  machineId: string;
  label: string;
  /** Reachable now: online and paired. Others are listed but cannot be chosen. */
  available: boolean;
  /** Its agent takes the phone's memory and a conversation so far (`chatContext`). */
  context: boolean;
}

/** Every machine whose agent lists the `chat` feature, in the tree's order. */
export function chatMachines(tree: readonly MachineNode[]): ChatMachine[] {
  return tree
    .filter((machine) => machine.features?.has("chat") === true)
    .map((machine) => ({
      machineId: machine.machineId,
      label: machine.label,
      available: machine.offline !== true && machine.unpaired !== true,
      context: machine.features?.has("chatContext") === true,
    }));
}

/**
 * The machine the sheet suggests: the open session's when it can chat and is
 * online, else the one a chat was last started on when it is online, else
 * the first online one. Undefined when none is online.
 */
export function suggestChatMachine(
  machines: readonly ChatMachine[],
  hints: { open?: string | undefined; last?: string | undefined },
): string | undefined {
  const online = machines.filter((machine) => machine.available);
  return (
    online.find((machine) => machine.machineId === hints.open) ??
    online.find((machine) => machine.machineId === hints.last) ??
    online[0]
  )?.machineId;
}

/** The machine the sheet shows as chosen: the user's pick while it is
 *  listed, whatever the suggestion; else the suggestion. */
export function chosenChatMachine(
  machines: readonly ChatMachine[],
  pick: string | undefined,
  suggestion: string | undefined,
): string | undefined {
  return pick !== undefined &&
    machines.some((machine) => machine.machineId === pick)
    ? pick
    : suggestion;
}

export const NO_PHONE_MEMORY =
  "This machine cannot take the phone's memory yet. Update omp-remote on it to use it.";
export const NO_CHAT_SEED =
  "This machine cannot take the conversation so far or the phone's memory yet. Update omp-remote on it first.";
export const RECENT_PART_ONLY =
  "The chat is long: it continues with its most recent part only.";

/** What Start sends, and what the sheet says about it before it is sent. */
export interface ChatStart {
  options: SpawnOptions;
  /** How the start goes on: a new session, or the chat's own resumed. */
  mode: "new" | "resume" | "seed";
  /** One line each: what this start cannot carry. */
  notices: string[];
  /** Earlier turns left out of a seeded start; the newest are kept. */
  droppedTurns: number;
}

/**
 * The spawn for a chat on `machine`. Remote: a plain chat. Local: the phone's
 * memory goes along as `ChatContext`, only to an agent that takes it; one
 * that does not gets a plain chat and the sheet says so. `continues` goes on
 * with a stored local chat: on its latest session's machine it resumes that
 * session with the memory alone (the session holds the conversation); on
 * another it starts a new session seeded with the stored conversation.
 */
export function chatStart(input: {
  kind: ChatKind;
  machine: ChatMachine;
  /** The picked model id; "" for the machine's default. */
  model: string;
  memories: readonly string[];
  /** The local chat the session joins; required for Local. */
  chatId?: string | undefined;
  continues?: LocalChat | undefined;
}): ChatStart {
  const { kind, machine, memories, continues } = input;
  const model = input.model.trim();
  const base: SpawnOptions = { cwd: CHAT_HEADING, approvalMode: "write" };
  if (model !== "") base.model = model;
  if (kind === "remote")
    return {
      options: { ...base, chat: true },
      mode: "new",
      notices: [],
      droppedTurns: 0,
    };
  const local: Pick<SpawnOptions, "localChat"> =
    input.chatId === undefined ? {} : { localChat: input.chatId };
  const latest = continues?.sessions.at(-1);
  if (latest !== undefined && latest.machineId === machine.machineId) {
    // omp restores the stored session's own model, so none is sent.
    const options: SpawnOptions = {
      cwd: latest.cwd,
      approvalMode: "write",
      resume: latest.sessionId,
      ...local,
    };
    if (machine.context) options.chat = fitChatContext(memories, []).context;
    return {
      options,
      mode: "resume",
      notices: machine.context ? [] : [NO_PHONE_MEMORY],
      droppedTurns: 0,
    };
  }
  const seeded = continues !== undefined;
  const fit = fitChatContext(memories, seeded ? chatTurns(continues.rows) : []);
  if (!machine.context)
    return {
      options: { ...base, chat: true, ...local },
      mode: seeded ? "seed" : "new",
      notices: [seeded ? NO_CHAT_SEED : NO_PHONE_MEMORY],
      droppedTurns: 0,
    };
  return {
    options: { ...base, chat: fit.context, ...local },
    mode: seeded ? "seed" : "new",
    notices: fit.droppedTurns > 0 ? [RECENT_PART_ONLY] : [],
    droppedTurns: fit.droppedTurns,
  };
}
