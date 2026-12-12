<script lang="ts">
  // The rail's "Local chats": the chats this phone keeps a copy of, newest
  // first, whether or not a machine is online. A row opens the chat: its
  // live session when one runs, else the phone's stored copy. Nothing shows
  // while the phone keeps none.
  import type { LocalChatRow } from "./local-chat-view";

  interface Props {
    rows: readonly LocalChatRow[];
    /** A write to this phone failed: what is listed may not survive a reload. */
    saveFailed: boolean;
    onopen(chatId: string): void;
  }

  let { rows, saveFailed, onopen }: Props = $props();
  const uid = $props.id();
</script>

{#if rows.length > 0}
  <section class="local-chats" aria-labelledby="{uid}-title">
    <h2 class="title" id="{uid}-title">Local chats</h2>
    {#if saveFailed}
      <p class="warning" role="alert">
        This phone could not save its copy. Chats here may be gone after a reload; the machines keep theirs.
      </p>
    {/if}
    <ul>
      {#each rows as row (row.chatId)}
        <li>
          <button
            type="button"
            class={["local-chat", row.selected && "is-selected"]}
            aria-current={row.selected ? "true" : undefined}
            onclick={() => onopen(row.chatId)}
          >
            <span class="name">{row.title}</span>
            <span class="meta">{row.meta}</span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .local-chats {
    padding: var(--space-4) var(--space-3) var(--space-4);
    border-top: 1px solid var(--border);
  }
  .title {
    margin: 0;
    padding: 0 var(--space-2) 6px;
    color: var(--muted);
    font-family: var(--mono);
    font-size: var(--type-label);
    font-weight: 400;
    line-height: 16px;
  }
  .warning {
    margin: 0 var(--space-2) var(--space-2);
    color: var(--text);
    font-size: var(--type-caption);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .local-chat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: calc(56px * var(--density));
    margin: 0;
    padding: calc(var(--space-2) * var(--density)) var(--space-3) calc(var(--space-2) * var(--density))
      var(--space-4);
    border: 0;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .local-chat.is-selected {
    background: var(--surface-selected);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .local-chat:focus-visible {
    outline-offset: -2px;
  }
  .name {
    overflow: hidden;
    font-weight: 500;
    line-height: 22px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    color: var(--muted);
    font-size: var(--type-caption);
  }
</style>
