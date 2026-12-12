import { expect, test } from "bun:test";
import type { LocalChat } from "../src/core/local-chats";
import type { MachineNode } from "../src/core/session-tree";
import {
  liveChatSession,
  localChatRows,
} from "../src/ui/shell/local-chat-view";

const chat: LocalChat = {
  chatId: "c1",
  title: "Kites",
  createdAt: 1,
  updatedAt: 2,
  sessions: [{ machineId: "linux", sessionId: "s1", cwd: "/home/me/Chats" }],
  rows: [],
  expected: [],
};

function machine(flags: Partial<MachineNode> = {}): MachineNode {
  return {
    machineId: "linux",
    label: "Linux",
    projects: [
      {
        project: "Chats",
        sessions: [
          {
            id: "s1",
            cwd: "/home/me/Chats",
            project: "Chats",
            model: "m",
            title: "Kites",
            pid: 1,
            startedAt: 1,
            controls: [],
          },
        ],
      },
    ],
    ...flags,
  };
}

test("a local chat is live only while a live list of an online machine names its latest session", () => {
  expect(liveChatSession(chat, [machine()])).toBe("s1");
  // Rows that are only the machine's last known list are not a live session.
  for (const flags of [
    { offline: true },
    { stale: true },
    { syncing: true },
    { unpaired: true },
  ] as const)
    expect(liveChatSession(chat, [machine(flags)])).toBeUndefined();
  expect(liveChatSession(chat, [])).toBeUndefined();
  expect(liveChatSession(chat, [machine({ projects: [] })])).toBeUndefined();
});

test("the rail says where a local chat is now", () => {
  expect(localChatRows([chat], [machine()], {})[0]?.meta).toBe("Live on Linux");
  expect(localChatRows([chat], [machine({ offline: true })], {})[0]?.meta).toBe(
    "On this phone",
  );
});
