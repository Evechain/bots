import { randomUUID } from "node:crypto";
import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { AgentEvent, AgentEventKind, JsonValue, LedgerEvent } from "../../shared/src/types.js";
import type { JsonVault } from "./vault.js";

export interface SemanticSummary {
  summary_id: string;
  agent_id: string;
  through_sequence: number;
  anchor_root: string;
  event_count: number;
  topics: string[];
  compacted_at_ms: number;
}

export interface AgentMemorySnapshot {
  version: 1;
  agent_id: string;
  events: AgentEvent[];
  semantic_summaries: SemanticSummary[];
  last_known_root: string;
  next_sequence: number;
}

function defaultSnapshot(agentId: string): AgentMemorySnapshot {
  return {
    version: 1, agent_id: agentId, events: [],
    semantic_summaries: [], last_known_root: "", next_sequence: 1,
  };
}

export class DeviceMemoryStore {
  constructor(private readonly vault: JsonVault, private readonly agentId: string) {}

  private key(): string { return "agent-memory:" + this.agentId; }

  private async all(): Promise<Record<string, AgentMemorySnapshot>> {
    return this.vault.load<Record<string, AgentMemorySnapshot>>({});
  }

  async snapshot(): Promise<AgentMemorySnapshot> {
    const all = await this.all();
    return all[this.key()] ?? defaultSnapshot(this.agentId);
  }

  async append(
    kind: AgentEventKind,
    payload: JsonValue,
    confidence = 1,
    now = Date.now(),
  ): Promise<AgentEvent> {
    const all = await this.all();
    const state = all[this.key()] ?? defaultSnapshot(this.agentId);
    const base = {
      event_id: this.agentId + ":" + state.next_sequence + ":" + randomUUID(),
      agent_id: this.agentId,
      sequence: state.next_sequence,
      kind,
      timestamp_ms: now,
      parent_ids: state.last_known_root ? [state.last_known_root] : [],
      payload,
      embedding: null,
      confidence: Math.max(0, Math.min(1, confidence)),
      previous_hash: state.last_known_root,
    };
    const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
    state.events.push(event);
    state.last_known_root = event.hash;
    state.next_sequence += 1;
    all[this.key()] = state;
    await this.vault.save(all);
    return event;
  }

  async recent(limit = 32): Promise<AgentEvent[]> {
    if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be non-negative");
    const state = await this.snapshot();
    return state.events.slice(-limit);
  }

  async compact(options: { keepRecent?: number; nowMs?: number } = {}): Promise<AgentMemorySnapshot> {
    const keepRecent = options.keepRecent ?? 128;
    if (!Number.isInteger(keepRecent) || keepRecent < 0) throw new RangeError("keepRecent must be non-negative");
    const all = await this.all();
    const state = all[this.key()] ?? defaultSnapshot(this.agentId);
    if (state.events.length <= keepRecent) return state;

    const removedCount = state.events.length - keepRecent;
    const removed = state.events.slice(0, removedCount);
    const lastRemoved = removed.at(-1);
    const words = new Map<string, number>();
    for (const event of removed) {
      const text = JSON.stringify(event.payload).toLowerCase();
      for (const word of text.match(/[a-z0-9_-]{3,}/g) ?? []) {
        words.set(word, (words.get(word) ?? 0) + 1);
      }
    }
    const topics = [...words.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([word]) => word);
    const summary: SemanticSummary = {
      summary_id: "sum_" + randomUUID().replace(/-/g, ""),
      agent_id: this.agentId,
      through_sequence: lastRemoved?.sequence ?? 0,
      anchor_root: lastRemoved?.hash ?? state.last_known_root,
      event_count: removed.length,
      topics,
      compacted_at_ms: options.nowMs ?? Date.now(),
    };
    state.semantic_summaries.push(summary);
    state.events = state.events.slice(removedCount);
    all[this.key()] = state;
    await this.vault.save(all);
    return state;
  }

  /** Rebuild only committed network facts. Private thoughts and local-only experiences are excluded. */
  async restoreCommittedNetworkFacts(
    ledgerEvents: LedgerEvent[],
    agentPublicKey: string,
  ): Promise<number> {
    const relevant = ledgerEvents.filter((event) => {
      if (event.actor_pubkey.toLowerCase() === agentPublicKey.toLowerCase()) return true;
      const payload = event.payload;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
      const record = payload as Record<string, unknown>;
      return record.agent_id === this.agentId
        || (record.agent && typeof record.agent === "object"
          && (record.agent as Record<string, unknown>).agent_id === this.agentId);
    }).sort((a, b) => a.sequence - b.sequence);

    let count = 0;
    for (const source of relevant) {
      await this.append("NETWORK_EVENT_REFERENCE", {
        source_event_id: source.event_id,
        source_event_hash: source.event_hash,
        source_sequence: source.sequence,
        operation: source.operation,
        entity_kind: source.entity_kind,
        entity_id: source.entity_id,
        timestamp_ms: source.timestamp_ms,
      }, 1, source.timestamp_ms);
      count += 1;
    }
    return count;
  }
}
