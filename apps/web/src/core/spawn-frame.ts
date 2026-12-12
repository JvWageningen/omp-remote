import type {
  ApprovalMode,
  ChatContext,
  SpawnFrame,
  SpawnTarget,
  SpawnThinkingLevel,
} from "@omp-remote/protocol";

/** What New session starts: a fresh session, or with `resume` a stored one of `cwd`. */
export interface SpawnOptions {
  cwd: string;
  model?: string;
  thinkingLevel?: SpawnThinkingLevel;
  approvalMode: ApprovalMode;
  /** A stored session of `cwd` to reopen (`omp --resume`); see `SpawnFrame`. */
  resume?: string;
  /** With `resume`: open it even though another omp on the host holds it,
   *  which forks it to a new id (Open a fork anyway); see `SpawnFrame`. */
  fork?: true;
  /** Where the host opens it. Set only for a machine whose agent listed
   *  `spawnTargets`; absent leaves it to the machine's default. */
  openIn?: SpawnTarget;
  /** Plan mode, or a goal, for a new session to start in. Set only for a
   *  machine whose agent lists the `spawnStart` feature; never with `resume`. */
  start?: SpawnStart;
  /** New chat: the host opens it in its own chat folder and ignores `cwd`,
   *  which only names the start on the waiting screen. Set only for a machine
   *  whose agent lists the `chat` feature. An object also hands the host
   *  this phone's memories and the conversation so far (a local chat), only
   *  for an agent that lists `chatContext`. A `resume` carries the object
   *  alone: the stored session is a chat already. */
  chat?: true | ChatContext;
  /** The local chat (`LocalChats`) this start belongs to. It stays on the
   *  phone: the session the host reports for the start joins that chat. */
  localChat?: string;
}

/** How a new session starts (`SpawnFrame.start`). */
export type SpawnStart = NonNullable<SpawnFrame["start"]>;

/**
 * The `spawn` frame for New session. A resume sends no model: omp restores the
 * stored session's own, and the host ignores one anyway.
 */
export function spawnFrame(
  machineId: string,
  opts: SpawnOptions,
  spawnId: string,
): SpawnFrame {
  const { cwd, thinkingLevel, approvalMode, resume, fork, openIn } = opts;
  const frame: SpawnFrame = {
    t: "spawn",
    machineId,
    cwd,
    approvalMode,
    spawnId,
  };
  if (thinkingLevel !== undefined) frame.thinkingLevel = thinkingLevel;
  if (openIn !== undefined) frame.openIn = openIn;
  if (resume !== undefined) {
    frame.resume = resume;
    if (fork) frame.fork = fork;
    if (typeof opts.chat === "object") frame.chat = opts.chat;
  } else {
    if (opts.model !== undefined) frame.model = opts.model;
    if (opts.start !== undefined) frame.start = opts.start;
    if (opts.chat !== undefined) frame.chat = opts.chat;
  }
  return frame;
}
