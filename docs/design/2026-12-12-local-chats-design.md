# Local and remote chats, phone memory and machine choice

Design for the fork `JvWageningen/omp-remote`, on top of branch
`feature/background-chat-memory` (New chat, background sessions, host chat
memory).

## Intent

The owner chats from a phone with models that run on their own machines: a
Linux machine (cloud models and local llama-swap models) and a Windows machine
(cloud models only). Either may be off. A chat should belong to the person, not
to one machine: readable when both machines are off, and able to go on with
whichever machine is on. What the assistant has learned about the owner should
follow them across machines too.

## Goals

- Starting a chat, the user picks **Local** or **Remote** and a machine. The
  choice is theirs; the app only suggests.
- A **local chat** is saved on the host that runs it and on the phone, and uses
  both the phone's memory and that host's memory.
- A **remote chat** is what New chat makes today: saved on the host only, host
  memory only.
- Local chats can be read on the phone with no machine online.
- A local chat can be continued on another machine than the one it started on.
- The user can see and delete what the phone remembers.

## Non-goals

- Running a model on the phone. A local chat needs one machine online to get a
  reply.
- Syncing a host's memory bank to another host, or host memory to the phone
  beyond facts stored during local chats.
- Changing coding sessions (New session). They stay host-only.
- Backup or sync of the phone's copies between devices.
- Waking a sleeping machine (separate work, reusing the owner's router script).

## Anti-goals

- The app choosing a machine by itself with no way to override it.
- A local chat that silently stops being saved on the phone.
- Phone memory text appearing as chat messages, or being sent to a machine for
  a remote chat or a coding session.
- Any plaintext of chats or memories reaching the content-blind server. Both
  travel only inside the existing sealed phone-to-agent channel.

## Constraints

- Follow the repo's rules (`CLAUDE.md`): one frame contract in
  `@omp-remote/protocol`, every inbound frame Zod-parsed, no `any`, Svelte 5 on
  Hardpoint, the bridge never crashes an omp session, Windows and Unix both
  work.
- The web app keeps state in `localStorage` today. Chat copies are too large
  for it, so they need IndexedDB.
- A machine advertises what it supports in `replayStart.features`; the phone
  must not send new fields to an agent that does not list the feature.

## Approaches

1. **Host chat plus a phone mirror (chosen).** A local chat is the existing
   host chat session. The phone stores every row of it as it arrives, hands its
   memories to the host when the chat starts, and collects the facts the model
   stores. Reuses the chat launch, the transcript feed and host memory as built.
2. **Stateless host.** The phone holds the only copy and sends the whole
   conversation with each message; the machine computes a reply and saves
   nothing. Dropped: the owner wants the host to keep local chats and its
   memory to take part, and it needs a second way to run a model beside omp
   sessions.
3. **Phone talks to a model API directly.** Dropped: Windows has no llama-swap,
   cloud keys would have to live on the phone, and it bypasses omp, which is
   what the owner means by a provider.

The owner picked approach 1 in conversation on 2026-12-12.

## Design

### Machine and kind choice

New chat opens a small sheet in place of starting at once:

- **Kind:** Local or Remote. The last choice is remembered on the device.
- **Machine:** every paired machine whose agent lists the `chat` feature.
  Offline ones are shown disabled. The suggestion is: the machine of the open
  session if it can chat, else the last machine a chat was started on if it is
  online, else the first online one. The user may pick any online machine.
- **Model:** the machine's model picker (the existing `ModelPicker` on that
  machine's catalog), starting at "machine default" (`agent.chat.model`).
  Linux therefore offers llama-swap models and Windows does not, with no extra
  logic: each machine lists its own.
- **Start.**

### Local chat lifecycle

- The phone gives each local chat its own id (`chatId`), independent of any
  host session id, and records which host sessions belong to it
  (`machineId` + `sessionId`, in order).
- While a session that belongs to a local chat is live, the phone writes its
  transcript rows (user and assistant messages, tool cards as shown) to the
  phone's chat store as they settle. Streaming partials are not stored.
- The rail lists local chats in their own group, "Local chats", from the phone
  store, whether or not a machine is online. Opening one shows the stored
  transcript. If its latest host session is live, the normal live view opens
  instead (it is the same conversation).
- **Continue** on a stored local chat:
  - Its latest session's machine is online: resume that session there (the
    existing resume spawn in the chat folder).
  - The user picks another machine (or the first is offline): start a new chat
    session there, seeded with the conversation so far, and add it to the
    chat's session list.
- **Delete** on a local chat removes the phone copy only, after a confirm that
  says the host copies stay.

### Seeding and phone memory hand-over

A chat spawn may carry context for the host, used only for that session:

- `memories`: the phone's facts, as short strings.
- `history`: the conversation so far, as role + text pairs (text only; tool
  cards and images are left out), newest kept when a size limit is hit.

The agent writes both into a per-session file and passes it to omp with
`--append-system-prompt`, so neither shows as a chat message. Limits are part
of the frame contract (a count and a total size for each); the phone trims to
them, oldest first, and tells the user when a continued chat was seeded with
only its recent part. The file lives in the state dir and is removed when the
session ends or the agent starts.

### Phone memory

- Facts are short strings with the time they were learned and the chat they
  came from, stored on the phone.
- **Learning:** when the model calls omp's `retain` tool in a session that
  belongs to a local chat, the bridge reports the stored facts in a dedicated
  frame and the phone adds them (deduplicated by normalised text). Sessions
  that are not local chats never add to phone memory.
- **Using:** every local chat start or continue sends the phone's facts as
  `memories` (above). Host memory keeps working as built, through the chat's
  own recall and retain tools.
- **Managing:** Settings gets a "Memory" page listing the phone's facts with
  search, delete one, and delete all.

### Remote chats

Unchanged from the current branch, except that they are started through the
same sheet, so the user picks the machine and model.

### Protocol and feature gating

- `SpawnFrame.chat` grows from `true` to also accept an object carrying
  `memories` and `history`; `true` keeps meaning a chat with no context.
- New agent feature `chatContext`; the phone sends context only to an agent
  that lists it, and otherwise starts the chat without it and says so.
- New bridge-to-phone frame for retained facts, behind a bridge capability.

## Calls made by the designer (not decisions the owner stated)

- The phone copy is the complete one; each host holds the part it handled.
- Phone memory is fed only by `retain` calls in local chats, not by a separate
  fact-extraction model call.
- Seeding uses text only and goes into the system prompt, not the transcript.
- Deleting a local chat on the phone leaves host copies in place.
- Local chats get the same tools as remote chats (`agent.chat.tools`).
- Storage is IndexedDB on the device, unencrypted at rest like the app's other
  device state.

## Left to the builder

- The IndexedDB schema and module layout in `apps/web/src/core/`.
- Exact size limits for `memories` and `history`.
- How the bridge reads the facts of a `retain` call (its arguments on the tool
  event), and the frame's exact shape.
- Whether the "Local chats" group reuses `SessionTree` rows or its own
  component.
- Build order. Suggested: (1) the sheet with kind, machine and model;
  (2) phone copy and the Local chats group; (3) phone memory and its Settings
  page; (4) continue on another machine.

## Testing

- Unit and component tests per the repo's conventions for each part.
- Live on Windows omp through the agent's dev client, as for the current
  branch: start a local chat with memories, check they reach the model and are
  not in the transcript; retain a fact and check the frame arrives; seed a new
  session with history and check the model can answer from it.
- The Linux tmux route and a real phone remain untested until the owner
  installs the fork on the Linux machine.
