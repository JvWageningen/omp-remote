import { randomId } from "../../core/ids";
import type { LocalChat } from "../../core/local-chats";
import { ChatKind, NewChatPreferences } from "../../core/new-chat-preferences";
import type { MachineNode } from "../../core/session-tree";
import type { ControlHandlers } from "../handlers";
import { DialogState } from "./dialog-state.svelte";
import type { ModelPick } from "./model-pick";
import {
  type ChatMachine,
  type ChatStart,
  chatMachines,
  chatStart,
  chosenChatMachine,
  suggestChatMachine,
} from "./new-chat";

/**
 * New chat's sheet: what `NewChatDialog.svelte` draws and what Start sends.
 * It suggests a machine and never chooses one over the user: a pick made
 * while the sheet is open stays through every redraw. Opened from a stored
 * local chat (`openContinue`) it goes on with that chat, kind fixed to Local.
 * `WorkspaceDialogs` hands it every draw (`update`).
 */
export class NewChatState {
  readonly dialog = new DialogState((close) => this.#handlers.onOverlay(close));
  readonly #preferences = new NewChatPreferences();
  #handlers: ControlHandlers;
  #tree = $state.raw<readonly MachineNode[]>([]);
  #kind = $state<ChatKind>("local");
  /** The machine the user picked since the sheet opened. */
  #pick = $state<string | undefined>();
  /** The machine the sheet suggests while the user has picked none. */
  #suggestion = $state<string | undefined>();
  /** The session open behind the sheet's machine, as it opened. */
  #openMachine: string | undefined;
  #model = $state("");
  #continues = $state.raw<LocalChat | undefined>();
  #starting = $state(false);
  #status = $state("");
  /** Bumped by every draw: the phone's memory is read again on each. */
  #draws = $state(0);
  #machines = $derived(chatMachines(this.#tree));
  #machineId = $derived(
    chosenChatMachine(this.#machines, this.#pick, this.#suggestion),
  );
  #machine = $derived(
    this.#machines.find((machine) => machine.machineId === this.#machineId),
  );

  constructor(handlers: ControlHandlers) {
    this.#handlers = handlers;
  }

  /** Every machine that can chat; offline ones are listed but not offered. */
  get machines(): readonly ChatMachine[] {
    return this.#machines;
  }

  /** The chosen machine's id; "" when none is online and none was picked. */
  get machineId(): string {
    return this.#machineId ?? "";
  }

  get machine(): ChatMachine | undefined {
    return this.#machine;
  }

  /** The chosen machine as the tree has it, for its model catalog. */
  get node(): MachineNode | undefined {
    return this.#tree.find((machine) => machine.machineId === this.#machineId);
  }

  /** Local needs somewhere on this phone to keep the chat. */
  get localOffered(): boolean {
    return this.#handlers.localChats !== undefined;
  }

  get kind(): ChatKind {
    return this.localOffered ? this.#kind : "remote";
  }

  /** The stored local chat Start goes on with; undefined for a new chat. */
  get continues(): LocalChat | undefined {
    return this.#continues;
  }

  /** The picked model id; "" for the machine's default. */
  get model(): string {
    return this.#model;
  }

  get starting(): boolean {
    return this.#starting;
  }

  /** Why the last start did not go. */
  get status(): string {
    return this.#status;
  }

  get schedule(): ControlHandlers["schedule"] {
    return this.#handlers.schedule;
  }

  get now(): ControlHandlers["now"] {
    return this.#handlers.now;
  }

  /** What Start would send now; undefined while no machine can take it. */
  get plan(): ChatStart | undefined {
    void this.#draws;
    const machine = this.#machine;
    if (machine === undefined || !machine.available) return undefined;
    const kind = this.kind;
    return chatStart({
      kind,
      machine,
      model: this.#model,
      memories:
        kind === "local"
          ? (this.#handlers.localChats?.memory.texts() ?? [])
          : [],
      continues: this.#continues,
    });
  }

  get canStart(): boolean {
    return !this.#starting && this.plan !== undefined;
  }

  update(tree: readonly MachineNode[], handlers: ControlHandlers): void {
    this.#tree = tree;
    this.#handlers = handlers;
    this.#draws += 1;
    // The suggestion moves only when its machine can no longer take a chat.
    if (this.dialog.open && this.#pick === undefined) {
      const suggested = this.#machines.find(
        (machine) => machine.machineId === this.#suggestion,
      );
      if (suggested?.available !== true) this.#suggest();
    }
  }

  /** Open New chat; `openMachine` is the open session's machine. Opening it
   *  while it is open, or while a start is being sent, only shows it. */
  open(openMachine?: string): void {
    if (this.#shown()) return;
    this.#continues = undefined;
    this.#kind = this.#preferences.kind;
    this.#openMachine = openMachine;
    this.#reset();
  }

  /** Open the sheet to go on with a stored local chat: Local, on the machine
   *  of its latest session when that is online. */
  openContinue(chat: LocalChat): void {
    if (this.#shown()) return;
    this.#continues = chat;
    this.#kind = "local";
    this.#openMachine = chat.sessions.at(-1)?.machineId;
    this.#reset();
  }

  setKind(value: string): void {
    const kind = ChatKind.safeParse(value);
    if (this.#starting || this.#continues !== undefined || !kind.success)
      return;
    this.#kind = kind.data;
  }

  /** The user picked a machine: it stays chosen. Another machine's models
   *  are its own, so the model goes back to the default. */
  selectMachine(machineId: string): void {
    if (
      this.#starting ||
      !this.#machines.some((machine) => machine.machineId === machineId)
    )
      return;
    if (machineId !== this.#machineId) this.#model = "";
    this.#pick = machineId;
    this.#status = "";
  }

  pickModel(pick: ModelPick): void {
    if (this.#starting) return;
    if (pick.kind === "default") this.#model = "";
    else if (pick.kind === "role") this.#model = pick.role.modelId;
    else if (pick.kind === "model") this.#model = pick.model.id;
  }

  /** Send the start; on success the sheet closes, otherwise the status says why. */
  async start(): Promise<void> {
    const machineId = this.#machineId;
    const plan = this.plan;
    if (this.#starting || machineId === undefined || plan === undefined) return;
    const kind = this.kind;
    const options = { ...plan.options };
    // The session the host reports for this start joins the chat on the phone.
    if (kind === "local")
      options.localChat = this.#continues?.chatId ?? randomId();
    this.#starting = true;
    this.#status = "";
    try {
      const sent = await this.#handlers.onSpawn(machineId, options);
      if (sent) {
        if (this.#continues === undefined) this.#preferences.setKind(kind);
        this.#preferences.setLastMachine(machineId);
        this.dialog.close();
      } else {
        this.#status = "Not started. Check the connection and try again.";
      }
    } catch {
      this.#status = "Could not start the chat. Try again.";
    } finally {
      this.#starting = false;
    }
  }

  #shown(): boolean {
    if (!this.dialog.open && !this.#starting) return false;
    this.dialog.show();
    return true;
  }

  #reset(): void {
    this.#pick = undefined;
    this.#model = "";
    this.#status = "";
    this.#suggest();
    this.dialog.show();
  }

  #suggest(): void {
    this.#suggestion = suggestChatMachine(this.#machines, {
      open: this.#openMachine,
      last: this.#preferences.lastMachine,
    });
  }
}
