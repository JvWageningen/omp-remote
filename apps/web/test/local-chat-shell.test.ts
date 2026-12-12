import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { SealedFrame, SessionMeta } from "@omp-remote/protocol";
import { flushSync, tick } from "svelte";
import { installSessionHistory } from "../src/core/history-nav";
import { LocalChats, MemoryChatStorage } from "../src/core/local-chats";
import { PhoneMemory } from "../src/core/phone-memory";
import type { SpawnOptions } from "../src/core/spawn-frame";
import { AppStore } from "../src/core/store";
import type { ControlHandlers } from "../src/ui/handlers";
import { unregisterDom } from "./fixtures/dom";
import { FakeHistory } from "./fixtures/fake-history";
import { openSettingsPage } from "./fixtures/settings";
import {
  buttonNamed,
  mountWorkspace,
  unmountApps,
  workspaceContent,
  workspaceRail,
} from "./fixtures/workspace";

beforeAll(() => {
  GlobalRegistrator.register({ width: 400, height: 800 });
  // happy-dom has no FontFaceSet; the composer only awaits it to re-measure.
  if (!Reflect.has(document, "fonts"))
    Object.defineProperty(document, "fonts", {
      value: { ready: Promise.resolve() },
      configurable: true,
    });
});
afterAll(unregisterDom);
afterEach(() => {
  unmountApps();
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
});

function session(id: string, spawnId?: string): SessionMeta {
  return {
    id,
    cwd: "/home/me/Chats",
    project: "Chats",
    model: "host/model",
    title: `Session ${id}`,
    pid: 1,
    startedAt: 1,
    controls: [],
    ...(spawnId === undefined ? {} : { spawnId }),
  };
}

/** One machine's replay: its agent's features and its sessions. */
function replay(
  store: AppStore,
  machineId: string,
  features: string[],
  sessions: SessionMeta[],
): void {
  store.applyFrame(machineId, { t: "replayStart", features });
  store.applyFrame(machineId, { t: "sessions", sessions });
  store.applyFrame(machineId, { t: "replayEnd" });
}

/**
 * A phone with two machines: "desk" takes chats with context, "laptop" takes
 * plain chats only. Every spawn it sends is recorded.
 */
function phone(options: { localChats?: boolean; open?: string } = {}) {
  const store = new AppStore(Date.now);
  const memory = new PhoneMemory(localStorage);
  const chats = new LocalChats(new MemoryChatStorage(), {
    learn: (facts, chatId) => memory.add(facts, chatId),
  });
  store.observeFrames((machineId, frame) =>
    chats.observeFrame(machineId, frame, (id) => store.transcriptFor(id)),
  );
  store.setMachineList(["desk", "laptop"]);
  replay(store, "desk", ["chat", "chatContext"], [session("d1")]);
  replay(store, "laptop", ["chat"], [session("l1")]);
  const history = new FakeHistory();
  const nav = installSessionHistory({
    history,
    select: (id) => store.select(id),
    onPopState: (handler) => history.onPop(handler),
  });
  if (options.open !== undefined) nav.open(options.open);
  const asked: [string, SpawnOptions][] = [];
  const handlers: ControlHandlers = {
    onSelect: (id) => nav.open(id),
    onBack: () => nav.back(),
    onOverlay: (close) => nav.overlay(close),
    onPrompt: async () => true,
    onInterrupt: async () => true,
    onServiceTier: async () => true,
    onSetModel: async () => true,
    onSetThinkingLevel: async () => true,
    onCompact: async () => true,
    onCloseSession: async () => true,
    onUpload: async () => "resource",
    onSpawn: async (machineId, opts) => {
      asked.push([machineId, opts]);
      return true;
    },
    onCancelSpawn: () => {},
    onInteractionReply: async () => true,
    onRenameMachine: () => true,
    ...(options.localChats === false ? {} : { localChats: { chats, memory } }),
  };
  const { root } = mountWorkspace(store, handlers);
  return { root, store, history, chats, memory, asked };
}

/** Let an opening or closing dialog settle (see ARCHITECTURE, Tests). */
async function settle(): Promise<void> {
  flushSync();
  await tick();
  flushSync();
  await tick();
  flushSync();
}

/** The open dialog titled `title`. */
function dialogTitled(title: string): HTMLElement {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
  ].find(
    (node) =>
      node.querySelector("h1, h2")?.textContent?.trim() === title &&
      node.closest("[hidden], [inert]") === null,
  );
  if (!found) throw new Error(`no open dialog titled "${title}"`);
  return found;
}

async function openNewChat(root: HTMLElement): Promise<HTMLElement> {
  buttonNamed(workspaceRail(root), "New chat").click();
  await settle();
  return dialogTitled("New chat");
}

function machineSelect(sheet: HTMLElement): HTMLSelectElement {
  const node = sheet.querySelector("select");
  if (!node) throw new Error("no Machine select");
  return node;
}

function pickMachine(sheet: HTMLElement, machineId: string): void {
  const node = machineSelect(sheet);
  node.value = machineId;
  node.dispatchEvent(new Event("change", { bubbles: true }));
  flushSync();
}

function pickKind(sheet: HTMLElement, kind: "Local" | "Remote"): void {
  const radios = [...sheet.querySelectorAll<HTMLElement>('[role="radio"]')];
  const radio = radios[kind === "Local" ? 0 : 1];
  if (radios.length !== 2 || !radio) throw new Error("no Kind choice");
  radio.click();
  flushSync();
}

function kindChosen(sheet: HTMLElement): string[] {
  return [...sheet.querySelectorAll<HTMLElement>('[role="radio"]')].map(
    (node) => node.getAttribute("aria-checked") ?? "",
  );
}

async function start(sheet: HTMLElement, name = "Start chat"): Promise<void> {
  const form = sheet.querySelector("form");
  if (!form) throw new Error("no form");
  expect(buttonNamed(sheet, name).disabled).toBe(false);
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
}

/** Record a local chat that ran in session `sessionId` on desk. */
async function recordChat(
  app: { store: AppStore; chats: LocalChats },
  sessionId: string,
  listed: boolean,
): Promise<void> {
  await app.chats.ready;
  app.chats.expect("chat-1", "spawn-1", "desk");
  const frames: SealedFrame[] = [
    {
      t: "msg",
      sessionId,
      phase: "end",
      msgId: "u1",
      role: "user",
      text: "Plan my trip",
    },
    {
      t: "msg",
      sessionId,
      phase: "end",
      msgId: "a1",
      role: "assistant",
      text: "Where would you **like** to go?",
    },
  ];
  app.store.applyFrame("desk", {
    t: "sessions",
    sessions: [session("d1"), session(sessionId, "spawn-1")],
  });
  for (const frame of frames) app.store.applyFrame("desk", frame);
  // Ended on the host: the desk no longer lists it.
  if (!listed)
    app.store.applyFrame("desk", { t: "sessions", sessions: [session("d1")] });
  await settle();
}

/** The rail's one Local chats row, which says `meta` under its title. */
function chatRow(root: HTMLElement, meta: string): HTMLButtonElement {
  const row =
    workspaceRail(root).querySelector<HTMLButtonElement>(".local-chat");
  if (!row) throw new Error("no local chat row");
  expect(row.querySelector(".name")?.textContent).toBe("Plan my trip");
  expect(row.querySelector(".meta")?.textContent).toBe(meta);
  return row;
}

test("New chat opens a sheet instead of starting, and Remote sends a plain chat to the suggested machine", async () => {
  const app = phone({ open: "l1" });
  const sheet = await openNewChat(app.root);
  expect(app.asked).toEqual([]);
  // The open session's machine is suggested; Local is the first default.
  expect(machineSelect(sheet).value).toBe("laptop");
  expect(kindChosen(sheet)).toEqual(["true", "false"]);
  expect(sheet.textContent).toContain(
    "Saved on this phone and on the machine. Uses this phone's memory and the machine's.",
  );
  expect(sheet.textContent).toContain(
    "Saved on the machine only. Uses the machine's memory.",
  );
  expect(sheet.textContent).toContain("Machine default");

  pickKind(sheet, "Remote");
  await start(sheet);
  expect(app.asked).toEqual([
    ["laptop", { cwd: "Chats", approvalMode: "write", chat: true }],
  ]);

  // The kind and the machine are remembered for the next chat.
  const again = await openNewChat(app.root);
  expect(kindChosen(again)).toEqual(["false", "true"]);
  expect(machineSelect(again).value).toBe("laptop");
});

test("a machine the user picked stays chosen through redraws, and offline ones cannot be picked", async () => {
  const app = phone({ open: "l1" });
  // A third machine that can chat but is offline now.
  app.store.setMachineList(["desk", "laptop", "nas"]);
  replay(app.store, "nas", ["chat", "chatContext"], []);
  app.store.setMachineList(["desk", "laptop"]);
  const sheet = await openNewChat(app.root);
  const options = [...machineSelect(sheet).options];
  expect(options.map((option) => option.textContent?.trim())).toEqual([
    "desk",
    "laptop",
    "nas · Offline",
  ]);
  expect(options.map((option) => option.disabled)).toEqual([
    false,
    false,
    true,
  ]);
  expect(machineSelect(sheet).value).toBe("laptop");

  pickMachine(sheet, "desk");
  // The store changes and the workspace redraws: the pick is not replaced
  // by the suggestion (the open session's machine).
  replay(app.store, "laptop", ["chat"], [session("l1"), session("l2")]);
  await settle();
  expect(machineSelect(sheet).value).toBe("desk");
});

test("Local hands the phone's memory to an agent that takes it, and says when one cannot", async () => {
  const app = phone({ open: "d1" });
  app.memory.add(["Lives in Utrecht"]);
  const sheet = await openNewChat(app.root);
  expect(machineSelect(sheet).value).toBe("desk");
  expect(sheet.querySelector('[role="note"]')).toBeNull();
  await start(sheet);
  const [first] = app.asked;
  expect(first?.[0]).toBe("desk");
  expect(first?.[1].chat).toEqual({ memories: ["Lives in Utrecht"] });
  expect(first?.[1].localChat).toMatch(/^[0-9a-f]{32}$/);

  // The laptop's agent lists no `chatContext`: a plain chat, and a notice.
  const again = await openNewChat(app.root);
  pickMachine(again, "laptop");
  expect(again.querySelector('[role="note"]')?.textContent).toContain(
    "cannot take the phone's memory yet",
  );
  await start(again);
  const second = app.asked[1];
  expect(second?.[0]).toBe("laptop");
  expect(second?.[1].chat).toBe(true);
  expect(second?.[1].localChat).toMatch(/^[0-9a-f]{32}$/);
  expect(second?.[1].localChat).not.toBe(first?.[1].localChat);
});

test("without a phone store every chat is a remote one", async () => {
  const app = phone({ localChats: false });
  const sheet = await openNewChat(app.root);
  expect(sheet.querySelector('[role="radio"]')).toBeNull();
  await start(sheet);
  expect(app.asked).toEqual([
    ["desk", { cwd: "Chats", approvalMode: "write", chat: true }],
  ]);
});

test("a local chat with a live session opens that session", async () => {
  const app = phone();
  expect(app.root.textContent).not.toContain("Local chats");
  await recordChat(app, "c1", true);
  expect(workspaceRail(app.root).textContent).toContain("Local chats");
  chatRow(app.root, "Live on desk").click();
  await settle();
  expect(app.store.selectedSession()?.id).toBe("c1");
  expect(
    workspaceContent(app.root).querySelector(".local-chat-view"),
  ).toBeNull();
});

test("a local chat with no live session shows the phone's copy, which Continue resumes on its machine", async () => {
  const app = phone();
  await recordChat(app, "0123abcd-0000", false);
  app.memory.add(["Likes trains"]);
  chatRow(app.root, "On this phone").click();
  await settle();
  const view = workspaceContent(app.root).querySelector(".local-chat-view");
  if (!view) throw new Error("no stored chat view");
  expect(view.querySelector("h1")?.textContent).toBe("Plan my trip");
  expect(view.textContent).toContain("Plan my trip");
  // The assistant's markdown is drawn, not shown as source.
  expect(view.querySelector("strong")?.textContent).toBe("like");
  expect(view.querySelector("textarea")).toBeNull();

  buttonNamed(view, "Continue").click();
  await settle();
  const sheet = dialogTitled("Continue chat");
  // Its latest session's machine, fixed to Local.
  expect(machineSelect(sheet).value).toBe("desk");
  expect(sheet.querySelector('[role="radio"]')).toBeNull();
  await start(sheet, "Continue chat");
  expect(app.asked).toEqual([
    [
      "desk",
      {
        cwd: "/home/me/Chats",
        approvalMode: "write",
        resume: "0123abcd-0000",
        chat: { memories: ["Likes trains"] },
        localChat: "chat-1",
      },
    ],
  ]);

  // On another machine: a new session there, joined to the same chat.
  buttonNamed(view, "Continue").click();
  await settle();
  const other = dialogTitled("Continue chat");
  pickMachine(other, "laptop");
  await start(other, "Continue chat");
  const [machineId, opts] = app.asked[1] ?? [];
  expect(machineId).toBe("laptop");
  expect(opts?.resume).toBeUndefined();
  expect(opts?.localChat).toBe("chat-1");
});

test("back leaves a stored chat, and Delete removes the phone's copy after a confirm", async () => {
  const app = phone();
  await recordChat(app, "c1", false);
  const open = async (): Promise<Element> => {
    chatRow(app.root, "On this phone").click();
    await settle();
    const view = workspaceContent(app.root).querySelector(".local-chat-view");
    if (!view) throw new Error("no stored chat view");
    return view;
  };
  let view = await open();
  expect(app.history.position()).toBe(1);
  buttonNamed(view, "Sessions").click();
  app.history.flush();
  await settle();
  expect(
    workspaceContent(app.root).querySelector(".local-chat-view"),
  ).toBeNull();
  expect(app.history.position()).toBe(0);

  view = await open();
  buttonNamed(view, "Delete").click();
  await settle();
  const confirm = dialogTitled("Delete this chat from the phone?");
  expect(confirm.textContent).toContain("The copies on your machines stay");
  buttonNamed(confirm, "Delete").click();
  app.history.flush();
  await settle();
  app.history.flush();
  await settle();
  expect(app.chats.list()).toEqual([]);
  expect(app.root.textContent).not.toContain("Local chats");
  expect(
    workspaceContent(app.root).querySelector(".local-chat-view"),
  ).toBeNull();
});

test("Settings > Memory lists the phone's facts, searches them and deletes them", async () => {
  const app = phone();
  app.memory.add(["Lives in Utrecht", "Has a dog named Bo", "Is vegan"]);
  buttonNamed(workspaceRail(app.root), "Settings").click();
  await settle();
  const settings = dialogTitled("Settings");
  const page = openSettingsPage(settings, "Memory");
  const facts = (): string[] =>
    [...page.querySelectorAll(".fact")].map((node) => node.textContent ?? "");
  // Newest first.
  expect(facts()).toEqual([
    "Is vegan",
    "Has a dog named Bo",
    "Lives in Utrecht",
  ]);

  const search = page.querySelector<HTMLInputElement>('input[type="search"]');
  if (!search) throw new Error("no search box");
  search.value = "DOG bo";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  expect(facts()).toEqual(["Has a dog named Bo"]);
  buttonNamed(page, "Delete: Has a dog named Bo").click();
  flushSync();
  expect(app.memory.texts()).toEqual(["Lives in Utrecht", "Is vegan"]);

  search.value = "";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  buttonNamed(page, "Delete all").click();
  await settle();
  const confirm = dialogTitled("Delete all memory?");
  expect(confirm.textContent).toContain("all 2 facts");
  buttonNamed(confirm, "Delete all").click();
  await settle();
  expect(app.memory.facts()).toEqual([]);
  expect(page.textContent).toContain("Nothing yet.");
});
