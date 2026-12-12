<script lang="ts">
  // New chat: the kind (Local or Remote), the machine and the model, then
  // Start. `NewChatState` holds the sheet and does what each control asks;
  // this draws it. Opened from a stored local chat it continues that chat.
  // Props: `chat`, the sheet, which `WorkspaceDialogs` opens and hands every
  // draw.
  import { Button, Dialog, NativeSelect, RadioGroup, delayed } from "@mystravil/hardpoint";
  import type { DialogActionsSnippetProps } from "@mystravil/hardpoint";
  import { untrack } from "svelte";
  import ModelPicker from "./ModelPicker.svelte";
  import type { ModelPick, ModelPickerControls, PickerCatalog } from "./model-pick";
  import { KIND_HINTS } from "./new-chat";
  import type { NewChatState } from "./new-chat-state.svelte";

  let { chat }: { chat: NewChatState } = $props();

  const uid = $props.id();
  let modelPicker = $state<ModelPickerControls | null>(null);

  const KINDS = [
    { value: "local", label: "Local", hint: KIND_HINTS.local },
    { value: "remote", label: "Remote", hint: KIND_HINTS.remote },
  ];
  const machineOptions = $derived(
    chat.machines.map((machine) => ({
      value: machine.machineId,
      label: machine.available ? machine.label : `${machine.label} · Offline`,
      disabled: !machine.available,
    })),
  );
  const machineHint = $derived(
    chat.machines.length === 0
      ? "No machine here can start chats."
      : chat.plan === undefined
        ? "No machine that can chat is online. A chat starts once one reconnects."
        : "",
  );
  const plan = $derived(chat.plan);
  const catalogState = $derived(chat.node?.catalog);
  const catalog = $derived(catalogState?.state === "ready" ? catalogState.value : undefined);
  const catalogPending = $derived(catalogState?.state === "pending");
  const catalogLate = delayed(() => catalogPending, {
    schedule: untrack(() => chat.schedule),
    now: untrack(() => chat.now),
  });
  const catalogWaiting = $derived(catalogPending || catalogLate.current);
  const pickerCatalog: PickerCatalog = $derived({
    models: catalog?.models ?? [],
    roles: catalog?.roles ?? [],
    currentId: chat.model || undefined,
  });

  // A new catalog redraws the list on screen (see SpawnDialog).
  $effect(() => modelPicker?.render());

  function pickModel(pick: ModelPick): void {
    chat.pickModel(pick);
    modelPicker?.reset();
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    void chat.start();
  }
</script>

{#snippet actions({ close }: DialogActionsSnippetProps)}
  <p class="status" role="status">{chat.status}</p>
  <Button variant="secondary" onclick={close}>Cancel</Button>
  <Button variant="primary" type="submit" form="{uid}-form" disabled={!chat.canStart}
    >{chat.continues === undefined ? "Start chat" : "Continue chat"}</Button
  >
{/snippet}

<Dialog
  bind:open={chat.dialog.open}
  title={chat.continues === undefined ? "New chat" : "Continue chat"}
  description="Chat with a model on one of your machines."
  closeLabel="Close new chat"
  fullscreen
  {actions}
>
  <form id="{uid}-form" class="form" aria-busy={chat.starting || undefined} onsubmit={submit}>
    {#if chat.continues !== undefined}
      <p class="continues">Continues “{chat.continues.title}”, a local chat. {KIND_HINTS.local}</p>
    {:else if chat.localOffered}
      <RadioGroup
        label="Kind"
        items={KINDS}
        disabled={chat.starting}
        bind:value={() => chat.kind, (value) => chat.setKind(value)}
      />
    {/if}

    <div>
      <NativeSelect
        label="Machine"
        items={machineOptions}
        value={chat.machineId}
        disabled={chat.starting || chat.machines.length === 0}
        aria-describedby="{uid}-machine-hint"
        onchange={(event) => chat.selectMachine(event.currentTarget.value)}
      />
      <p class="hint hp-caption" id="{uid}-machine-hint" role="status">{machineHint}</p>
    </div>

    {#if plan?.mode === "resume"}
      <p class="hint hp-caption">It goes on in its session on this machine, with the model it had.</p>
    {:else}
      <fieldset class="model" aria-labelledby="{uid}-model" disabled={chat.starting}>
        <legend class="hp-label" id="{uid}-model">Model</legend>
        <!-- Another machine starts the picker at its root list. -->
        {#key chat.machineId}
          <ModelPicker
            bind:this={modelPicker}
            heading="h3"
            rootTitle="Model"
            effort={false}
            defaultLabel="Machine default"
            catalog={pickerCatalog}
            pending={catalogWaiting}
            schedule={chat.schedule}
            now={chat.now}
            inline
            onPick={pickModel}
          />
        {/key}
      </fieldset>
    {/if}

    {#each plan?.notices ?? [] as notice (notice)}
      <p class="notice" role="note">{notice}</p>
    {/each}
  </form>
</Dialog>

<style>
  .form {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }
  fieldset {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-3);
  }
  .continues {
    margin: 0;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .hint {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .hint:empty {
    display: none;
  }
  .notice {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-left: 2px solid var(--text);
    background: var(--surface-hover);
    font-size: var(--type-caption);
    overflow-wrap: anywhere;
  }
  .status {
    flex: 1 0 100%;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-left: 2px solid var(--text);
    background: var(--surface-hover);
    font-size: var(--type-caption);
    overflow-wrap: anywhere;
  }
  .status:empty {
    display: none;
  }
</style>
