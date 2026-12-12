import type { LocalChat } from "../../core/local-chats";
import type { MachineNode } from "../../core/session-tree";

/** One row of the rail's Local chats. */
export interface LocalChatRow {
  chatId: string;
  title: string;
  /** Where the chat is now: live on a machine, or on this phone only. */
  meta: string;
  selected: boolean;
}

/**
 * The live session a local chat runs in now: its latest session, while a
 * machine that is online lists it in a live list. Undefined once that session
 * ended, or while its machine is offline or still syncing: the phone's stored
 * copy shows then.
 */
export function liveChatSession(
  chat: LocalChat,
  tree: readonly MachineNode[],
): string | undefined {
  const latest = chat.sessions.at(-1);
  if (latest === undefined) return undefined;
  const machine = tree.find((item) => item.machineId === latest.machineId);
  // A machine that is offline, or whose rows are only its last known list
  // (cached, or waiting on a link that may never come back), runs nothing the
  // phone can show: the stored copy does, until a live list names the session.
  if (
    machine === undefined ||
    machine.offline === true ||
    machine.stale === true ||
    machine.syncing === true ||
    machine.unpaired === true
  )
    return undefined;
  return machine.projects.some((project) =>
    project.sessions.some((session) => session.id === latest.sessionId),
  )
    ? latest.sessionId
    : undefined;
}

/** The rail's rows for the phone's chats (already newest first). `openChat`
 *  is the stored chat on screen, `openSession` the open live session. */
export function localChatRows(
  chats: readonly LocalChat[],
  tree: readonly MachineNode[],
  open: { chat?: string | undefined; session?: string | undefined },
): LocalChatRow[] {
  return chats.map((chat) => {
    const live = liveChatSession(chat, tree);
    const machineId = chat.sessions.at(-1)?.machineId;
    const machine = tree.find((item) => item.machineId === machineId)?.label;
    return {
      chatId: chat.chatId,
      title: chat.title,
      meta:
        live === undefined
          ? "On this phone"
          : `Live on ${machine ?? "a machine"}`,
      selected:
        chat.chatId === open.chat ||
        (open.chat === undefined &&
          open.session !== undefined &&
          live === open.session),
    };
  });
}
