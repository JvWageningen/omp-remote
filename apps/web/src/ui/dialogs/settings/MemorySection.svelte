<script lang="ts">
  // Settings > Memory: what this phone remembers about its user. Facts are
  // learned in local chats and handed to the machine with each one; they
  // stay on this phone. A search box narrows the list, each fact has its
  // Delete, and Delete all asks first.
  import { Button, TextField } from "@mystravil/hardpoint";
  import { flushSync } from "svelte";
  import type { PhoneMemory } from "../../../core/phone-memory";
  import { tracker } from "../../tracker.svelte";
  import ConfirmDialog from "../ConfirmDialog.svelte";
  import { ConfirmQuestion } from "../confirm-question.svelte";
  import type { OverlayOpener } from "../dialog-state.svelte";
  import { matchingFacts } from "./memory-facts";

  interface Props {
    memory: PhoneMemory;
    onOverlay: OverlayOpener;
  }

  let { memory, onOverlay }: Props = $props();

  const uid = $props.id();
  const track = $derived(tracker(memory));
  let query = $state("");
  let status = $state("");
  let list = $state<HTMLElement | null>(null);
  let heading = $state<HTMLElement | null>(null);
  const question = new ConfirmQuestion((close) => onOverlay(close));

  const facts = $derived.by(() => {
    track();
    return memory.facts();
  });
  const shown = $derived(matchingFacts(facts, query));

  function remove(id: string, index: number): void {
    memory.remove(id);
    status = "Deleted from this phone's memory.";
    // The row is gone: focus the next Delete, or the heading once none are left.
    flushSync();
    const rest = list?.querySelectorAll<HTMLButtonElement>("button") ?? [];
    (rest[Math.min(index, rest.length - 1)] ?? heading)?.focus();
  }

  async function removeAll(): Promise<void> {
    const count = facts.length;
    const confirmed = await question.ask(
      `This phone forgets ${count === 1 ? "the 1 fact" : `all ${count} facts`} it remembers. What your machines remember stays. This cannot be undone.`,
    );
    if (!confirmed) return;
    memory.clear();
    query = "";
    status = "This phone's memory is empty.";
  }
</script>

<p class="section-copy">
  What this phone has learned about you in local chats. It is handed to the machine with every local chat
  and stays on this phone otherwise.
</p>
<!-- Focus lands here once the last fact is deleted. -->
<h4 id="{uid}-facts" class="settings-subtitle" tabindex="-1" bind:this={heading}>Remembered facts</h4>
{#if facts.length > 0}
  <TextField label="Search memory" type="search" bind:value={query} autocomplete="off" spellcheck={false} />
  <ul class="facts" aria-labelledby="{uid}-facts" bind:this={list}>
    {#each shown as fact, index (fact.id)}
      <li>
        <span class="fact">{fact.text}</span>
        <Button variant="secondary" aria-label="Delete: {fact.text}" onclick={() => remove(fact.id, index)}
          >Delete</Button
        >
      </li>
    {:else}
      <li class="none">No fact matches “{query.trim()}”.</li>
    {/each}
  </ul>
  <div class="all">
    <Button variant="secondary" onclick={() => void removeAll()}>Delete all</Button>
  </div>
{:else}
  <p class="field-hint">Nothing yet. Facts the assistant stores during a local chat appear here.</p>
{/if}
<p class="field-hint preference-status" role="status">{status}</p>
<ConfirmDialog
  dialog={question.dialog}
  title="Delete all memory?"
  action="Delete all"
  detail={question.detail}
  onconfirm={question.confirm}
/>

<style>
  .facts {
    display: grid;
    gap: var(--space-3);
    margin: var(--space-4) 0;
    padding: 0;
    list-style: none;
  }
  .facts li {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding-bottom: var(--space-3);
    border-bottom: 1px solid var(--border);
  }
  .fact {
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .none {
    color: var(--muted);
  }
  .all {
    display: flex;
    justify-content: flex-end;
  }
</style>
