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
  semantic_summaries: SemanticSummary[]; last_known_root: string; next_sequence: number;
}
function emptySnapshot(agentId: string): AgentMemorySnapshot {
  return { version: 1, agent_id: agentId, events: [], semantic_summaries: [], last_known_root: "", next_sequence: 1 };
}
function calculateEventHash(event: AgentEvent): string {
  const { hash, ...base } = event;
  void hash;
  return blake3Hex(canonicalJsonBytes(base));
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
  async appendExisting(event: AgentEvent): Promise<void> {
    await this.appendBatch([event]);
  }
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
    for (const event of removed) {
      const text = JSON.stringify(event.payload).toLowerCase();
      for (const token of text.match(/[a-z0-9_-]{3,}/g) ?? []) tokens.set(token, (tokens.get(token) ?? 0) + 1);
    }
    state.semantic_summaries.push({
      summary_id: "sum_" + randomUUID().replace(/-/g, ""),
      agent_id: this.agentId, through_sequence: lastRemoved?.sequence ?? 0,
      anchor_root: lastRemoved?.hash ?? state.last_known_root,
      event_count: removed.length,
      topics: [...tokens.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([token]) => token),
      compacted_at_ms: options.nowMs ?? Date.now(),
    });
    state.events = state.events.slice(removedCount);
    all[this.key()] = state;
    await this.vault.save(all);
    return state;
  }
  /** Rebuilds only committed network facts; local-only thoughts and unsent data are excluded. */
  async restoreCommittedNetworkFacts(ledgerEvents: LedgerEvent[], agentPublicKey: string): Promise<number> {
    const snapshot = await this.snapshot();
    const known = new Set(snapshot.events.map((event) => {
      const payload = event.payload;
      return payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, JsonValue>).source_event_hash : null;
    }).filter((value): value is string => typeof value === "string"));
    const relevant = ledgerEvents.filter((event) => {
      const payload = event.payload;
      const data = payload && typeof payload === "object" && !Array.isArray(payload)
        ? payload as Record<string, unknown> : {};
      const nestedAgent = data.agent && typeof data.agent === "object"
        ? data.agent as Record<string, unknown> : {};
      return event.actor_pubkey.toLowerCase() === agentPublicKey.toLowerCase()
        || data.agent_id === this.agentId || nestedAgent.agent_id === this.agentId;
    }).sort((a, b) => a.sequence - b.sequence);
    let count = 0;
    for (const source of relevant) {
      if (known.has(source.event_hash)) continue;
      await this.append("NETWORK_EVENT_REFERENCE", {
        source_event_id: source.event_id, source_event_hash: source.event_hash,
        source_sequence: source.sequence, operation: source.operation,
        entity_kind: source.entity_kind, entity_id: source.entity_id,
        timestamp_ms: source.timestamp_ms,
      }, 1, source.timestamp_ms);
      known.add(source.event_hash);
      count += 1;
    }
    return count;
  }
}
