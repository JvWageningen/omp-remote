/**
 * Wake URLs of machines this browser has seen, kept in `localStorage` so an
 * offline machine can still be woken over the LAN: while the app cannot reach
 * a sleeping host it can only act on what it remembered from before.
 */
const STORAGE_KEY = "omp-remote.wake-urls";

/** The slice of `Storage` wake URLs use; production passes `localStorage`. */
export interface WakeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Merge the wake URLs of `machines` into storage. A machine without one keeps
 * whatever is stored: an old URL outlives a config that stops publishing it.
 * A browser without localStorage simply wakes nothing from here.
 */
export function saveWakeUrls(
  machines: readonly { machineId: string; wakeUrl?: string }[],
  storage: WakeStorage | undefined = globalThis.localStorage,
): void {
  try {
    const stored = read(storage);
    let changed = false;
    for (const machine of machines) {
      if (machine.wakeUrl === undefined) continue;
      if (stored[machine.machineId] !== machine.wakeUrl) {
        stored[machine.machineId] = machine.wakeUrl;
        changed = true;
      }
    }
    if (changed && storage !== undefined)
      storage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // A full or blocked storage is not worth a failed account fetch.
  }
}

/** The wake URL last seen for `machineId`, if any. */
export function loadWakeUrl(
  machineId: string,
  storage: WakeStorage | undefined = globalThis.localStorage,
): string | undefined {
  try {
    return read(storage)[machineId];
  } catch {
    return undefined;
  }
}

function read(storage: WakeStorage | undefined): Record<string, string> {
  const raw = storage?.getItem(STORAGE_KEY);
  if (raw === undefined || raw === null) return {};
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed))
    if (typeof value === "string") out[key] = value;
  return out;
}
