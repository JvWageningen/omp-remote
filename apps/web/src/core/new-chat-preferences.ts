import { z } from "zod";

const KIND_KEY = "omp-remote.chat.kind";
const MACHINE_KEY = "omp-remote.chat.last-machine";

/** Where a chat is kept: on this phone and its host, or on the host only. */
export const ChatKind = z.enum(["local", "remote"]);
export type ChatKind = z.infer<typeof ChatKind>;

/**
 * New chat's remembered choices on this device: the kind chosen last and the
 * machine a chat was last started on. Denied or malformed storage reads as
 * the defaults (Local, no machine), and a choice then lasts this page load.
 */
export class NewChatPreferences {
  #kind: ChatKind = load(KIND_KEY, ChatKind) ?? "local";
  #lastMachine = load(MACHINE_KEY, z.string().min(1));

  get kind(): ChatKind {
    return this.#kind;
  }

  setKind(kind: ChatKind): boolean {
    this.#kind = kind;
    return save(KIND_KEY, kind);
  }

  /** The machine a chat was last started on; undefined before the first. */
  get lastMachine(): string | undefined {
    return this.#lastMachine;
  }

  setLastMachine(machineId: string): boolean {
    this.#lastMachine = machineId;
    return save(MACHINE_KEY, machineId);
  }
}

function load<T>(key: string, schema: z.ZodType<T>): T | undefined {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return undefined;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function save(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
