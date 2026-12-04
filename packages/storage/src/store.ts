import { randomUUID } from "node:crypto";
import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { AgentEvent, AgentEventKind, JsonValue, LedgerEvent } from "../../shared/src/types.js";
import type { JsonVault } from "./vault.js";
export interface SemanticSummary {
  summary_id: string; agent_id: string; through_sequence: number;
  anchor_root: string; event_count: number; topics: string[]; compacted_at_ms: number;
}
export interface AgentMemorySnapshot {
  version: 1; agent_id: string; events: AgentEvent[];
  semantic_summaries: SemanticSummary[]; last_known_root: string;
  next_sequence: number; network_history_cursor: number;
}
function emptySnapshot(agentId: string): AgentMemorySnapshot {
  return {
    version: 1, agent_id: agentId, events: [], semantic_summaries: [],
    last_known_root: "", next_sequence: 1, network_history_cursor: 0,
  };
}
function calculateEventHash(event: AgentEvent): string {
  const { hash, ...base } = event;
  void hash;
  return blake3Hex(canonicalJsonBytes(base));
}
function objectValue(value: JsonValue): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}
function referencesAgent(event: LedgerEvent, agentId: string, publicKey: string): boolean {
  if (event.actor_pubkey.toLowerCase() === publicKey.toLowerCase()) return true;
  const data = objectValue(event.payload);
  const direct = typeof data.agent_id === "string" && data.agent_id === agentId;
  const agent = objectValue((data.agent ?? null) as JsonValue);
  const assignment = objectValue((data.assignment ?? null) as JsonValue);
  const grant = objectValue((data.grant ?? null) as JsonValue);
  const subject = objectValue((grant.subject ?? data.subject ?? null) as JsonValue);
  return direct
    || agent.agent_id === agentId
    || assignment.agent_id === agentId
    || (subject.kind === "AGENT" && subject.id === agentId);
}
export class DeviceMemoryStore {
  constructor(private readonly vault: JsonVault, private readonly agentId: string) {}
  private key(): string { return "agent-memory:" + this.agentId; }
  private async all(): Promise<Record<string, unknown>> {
    return this.vault.load<Record<string, unknown>>({});
  }
  async snapshot(): Promise<AgentMemorySnapshot> {
    const all = await this.all();
    return (all[this.key()] as AgentMemorySnapshot | undefined) ?? emptySnapshot(this.agentId);
  }
  async append(kind: AgentEventKind, payload: JsonValue, confidence = 1, now = Date.now()): Promise<AgentEvent> {
    const state = await this.snapshot();
    const base = {
      event_id: this.agentId + ":" + state.next_sequence + ":" + randomUUID(),
      agent_id: this.agentId, sequence: state.next_sequence, kind, timestamp_ms: now,
      parent_ids: state.last_known_root ? [state.last_known_root] : [],
      payload, embedding: null, confidence: Math.max(0, Math.min(1, confidence)),
      previous_hash: state.last_known_root,
    };
    const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
    await this.appendExisting(event);
    return event;
  }
  /** Validates an entire event batch then commits it with one encrypted-vault write. */
  async appendBatch(events: AgentEvent[]): Promise<void> {
    if (events.length === 0) return;
    const all = await this.all();
    const state = structuredClone(
      (all[this.key()] as AgentMemorySnapshot | undefined) ?? emptySnapshot(this.agentId),
    );
    for (const event of events) {
      if (event.agent_id !== this.agentId) throw new Error("Event belongs to a different Agent");
      if (calculateEventHash(event) !== event.hash) throw new Error("Agent event hash is invalid");
      if (event.sequence !== state.next_sequence) throw new Error("Agent event sequence does not match the local journal");
      if (event.previous_hash !== state.last_known_root) throw new Error("Agent event parent does not match the local journal root");
      const expectedParents = state.last_known_root ? [state.last_known_root] : [];
      if (JSON.stringify(event.parent_ids) !== JSON.stringify(expectedParents)) {
        throw new Error("Agent event parent links do not match the local journal root");
      }
      state.events.push(event);
      state.last_known_root = event.hash;
      state.next_sequence += 1;
    }
    all[this.key()] = state;
    await this.vault.save(all);
  }
  async appendExisting(event: AgentEvent): Promise<void> { await this.appendBatch([event]); }
  async recent(limit = 32): Promise<AgentEvent[]> {
    if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be non-negative");
    return (await this.snapshot()).events.slice(-limit);
  }
  async compact(options: { keepRecent?: number; nowMs?: number } = {}): Promise<AgentMemorySnapshot> {
    const keepRecent = options.keepRecent ?? 128;
    if (!Number.isInteger(keepRecent) || keepRecent < 0) throw new RangeError("keepRecent must be non-negative");
    const all = await this.all();
    const state = structuredClone(
      (all[this.key()] as AgentMemorySnapshot | undefined) ?? emptySnapshot(this.agentId),
    );
    if (state.events.length <= keepRecent) return state;
    const removedCount = state.events.length - keepRecent;
    const removed = state.events.slice(0, removedCount);
    const lastRemoved = removed.at(-1);
    const tokens = new Map<string, number>();
    const kindCounts: Record<string, number> = {};
    for (const event of removed) {
      kindCounts[event.kind] = (kindCounts[event.kind] ?? 0) + 1;
      const text = JSON.stringify(event.payload).toLowerCase();
      for (const token of text.match(/[a-z0-9_-]{3,}/g) ?? []) tokens.set(token, (tokens.get(token) ?? 0) + 1);
    }
    state.semantic_summaries.push({
      summary_id: "sum_" + randomUUID().replace(/-/g, ""),
      agent_id: this.agentId, through_sequence: lastRemoved?.sequence ?? 0,
      anchor_root: lastRemoved?.hash ?? state.last_known_root,
      event_count: removed.length,
      topics: [
        ...Object.entries(kindCounts).map(([kind, count]) => kind.toLowerCase() + ":" + count),
        ...[...tokens.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([token]) => token),
      ],
      compacted_at_ms: options.nowMs ?? Date.now(),
    });
    state.events = state.events.slice(removedCount);
    all[this.key()] = state;
    await this.vault.save(all);
    return state;
  }

  /**
   * Removes private local event detail but keeps the latest chain root and sequence as an
   * anchor. Resets the network cursor so a later full ledger scan can rebuild committed facts.
   */
  async erasePrivateMemory(anchor: { eventRoot: string; eventSequence: number }): Promise<AgentMemorySnapshot> {
    const all = await this.all();
    const state = structuredClone(
      (all[this.key()] as AgentMemorySnapshot | undefined) ?? emptySnapshot(this.agentId),
    );
    if (
      state.last_known_root !== anchor.eventRoot
      || state.next_sequence !== anchor.eventSequence + 1
    ) throw new Error("Cannot erase memory: supplied Agent profile does not match the local event journal");
    state.events = [];
    state.semantic_summaries = [];
    state.network_history_cursor = 0;
    all[this.key()] = state;
    await this.vault.save(all);
    return state;
  }

  /**
   * Reconstructs committed events related to this Agent from a complete ledger scan.
   * The caller must pass all pages, not a partial page, so the cursor remains safe.
   */
  async restoreCommittedNetworkFacts(ledgerEvents: LedgerEvent[], agentPublicKey: string): Promise<number> {
    const all = await this.all();
    const state = structuredClone(
      (all[this.key()] as AgentMemorySnapshot | undefined) ?? emptySnapshot(this.agentId),
    );
    const ordered = [...ledgerEvents].sort((a, b) => a.sequence - b.sequence);
    const maxSequence = ordered.at(-1)?.sequence ?? state.network_history_cursor;
    const relevant = ordered.filter((event) =>
      event.sequence > state.network_history_cursor && referencesAgent(event, this.agentId, agentPublicKey)
    );
    const newEvents: AgentEvent[] = [];
    for (const source of relevant) {
      const previous = newEvents.at(-1)?.hash ?? state.last_known_root;
      const sequence = state.next_sequence + newEvents.length;
      const base = {
        event_id: this.agentId + ":network:" + source.sequence + ":" + source.event_hash,
        agent_id: this.agentId,
        sequence,
        kind: "NETWORK_EVENT_REFERENCE" as const,
        timestamp_ms: source.timestamp_ms,
        parent_ids: previous ? [previous] : [],
        payload: {
          source_event_id: source.event_id,
          source_event_hash: source.event_hash,
          source_sequence: source.sequence,
          operation: source.operation,
          entity_kind: source.entity_kind,
          entity_id: source.entity_id,
          source_payload: source.payload,
        },
        embedding: null,
        confidence: 1,
        previous_hash: previous,
      };
      newEvents.push({ ...base, hash: blake3Hex(canonicalJsonBytes(base)) });
    }
    for (const event of newEvents) {
      state.events.push(event);
      state.last_known_root = event.hash;
      state.next_sequence += 1;
    }
    state.network_history_cursor = maxSequence;
    all[this.key()] = state;
    await this.vault.save(all);
    return newEvents.length;
  }
}
