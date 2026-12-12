<script lang="ts">
  // A local chat as this phone keeps it, read-only: what was said, and each
  // tool call as one line. It shows while the chat has no live session (its
  // machine is off, or the session ended). Continue goes on with it on a
  // machine; Delete removes the phone's copy after a confirm.
  import { Button } from "@mystravil/hardpoint";
  import type { LocalChat } from "../../core/local-chats";
  import ConfirmDialog from "../dialogs/ConfirmDialog.svelte";
  import { ConfirmQuestion } from "../dialogs/confirm-question.svelte";
  import type { OverlayOpener } from "../dialogs/dialog-state.svelte";
  import Markdown from "./Markdown.svelte";

  interface Props {
    chat: LocalChat;
    /** Off while no machine that can chat is listed. */
    canContinue: boolean;
    onback(): void;
    oncontinue(): void;
    ondelete(): void;
    onOverlay: OverlayOpener;
  }

  let { chat, canContinue, onback, oncontinue, ondelete, onOverlay }: Props = $props();
  const uid = $props.id();
  const question = new ConfirmQuestion((close) => onOverlay(close));

  async function remove(): Promise<void> {
    const confirmed = await question.ask(
      "This removes the copy on this phone. The copies on your machines stay, and this phone's memory keeps what it learned.",
    );
    if (confirmed) ondelete();
  }
</script>

<section class="local-chat-view" aria-labelledby="{uid}-title">
  <header class="head">
    <Button icon variant="tertiary" class="back" aria-label="Sessions" onclick={onback}>
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
        ><path d="m14 5-7 7 7 7" /></svg
      >
    </Button>
    <div class="heading">
      <p class="eyebrow">Local chat · on this phone</p>
      <h1 class="title" id="{uid}-title">{chat.title}</h1>
    </div>
    <div class="actions">
      <Button variant="secondary" onclick={() => void remove()}>Delete</Button>
      <Button
        variant="primary"
        disabled={!canContinue}
        title={canContinue ? undefined : "No machine that can chat is paired."}
        onclick={oncontinue}>Continue</Button
      >
    </div>
  </header>
  <div class="feed" aria-label="Stored conversation">
    {#each chat.rows as row (row.key)}
      {#if row.kind === "user"}
        <article class="row user" aria-label="You">
          <p class="bubble">{row.text}</p>
        </article>
      {:else if row.kind === "assistant"}
        <article class="row assistant hp-prose" aria-label="Assistant">
          <Markdown text={row.text} />
        </article>
      {:else}
        <p class="row tool">
          <span class="tool-name">{row.name ?? "tool"}</span>
          {#if row.text !== row.name}<span class="tool-title">{row.text}</span>{/if}
          {#if row.status}<span class="tool-status">{row.status}</span>{/if}
        </p>
      {/if}
    {:else}
      <p class="empty">Nothing was said in this chat yet.</p>
    {/each}
  </div>
</section>
<ConfirmDialog
  dialog={question.dialog}
  title="Delete this chat from the phone?"
  action="Delete"
  detail={question.detail}
  onconfirm={question.confirm}
/>

<style>
  .local-chat-view {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    min-height: 0;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) 0;
    background: var(--canvas);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border);
  }
  .head :global(.back .icon) {
    width: 20px;
    height: 20px;
  }
  .heading {
    flex: 1 1 160px;
    min-width: 0;
  }
  .eyebrow {
    margin: 0;
    color: var(--muted);
    font-family: var(--mono);
    font-size: var(--type-label);
  }
  .title {
    margin: 0;
    overflow: hidden;
    font-size: var(--type-body);
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
  }
  .feed {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-4);
  }
  .row {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .user {
    align-self: flex-end;
    max-width: 85%;
  }
  .bubble {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border);
    background: var(--surface);
    white-space: pre-wrap;
  }
  .tool {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    color: var(--muted);
    font-family: var(--mono);
    font-size: var(--type-caption);
  }
  .tool-name {
    color: var(--text);
  }
  .empty {
    margin: 0;
    color: var(--muted);
  }
  @media (min-width: 900px) {
    .head :global(.back) {
      display: none;
    }
  }
</style>
