import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { AgentEvent, AgentV2, JsonValue, LedgerEvent } from "../../shared/src/types.js";
import { DeviceMemoryStore } from "../../storage/src/store.js";
import { DeviceAgentRepository } from "../../storage/src/repository.js";
import { agentStep, type AgentStepInput, type AgentStepResult } from "./agent.js";
import { learnFromFeedback, type FeedbackPolarity } from "./learning.js";
import { advanceLifecycle, type LifecycleResult } from "./lifecycle.js";

export class ResidentAgentEngine {
  private queue: Promise<void> = Promise.resolve();
  private constructor(
    public agent: AgentV2,
    private readonly memory: DeviceMemoryStore,
    private readonly profiles: DeviceAgentRepository,
  ) {}
  static async create(agent: AgentV2, memory: DeviceMemoryStore, profiles: DeviceAgentRepository): Promise<ResidentAgentEngine> {
    const snapshot = await memory.snapshot();
    if (snapshot.next_sequence !== agent.event_sequence + 1 || snapshot.last_known_root !== agent.event_root) {
      throw new Error("Agent profile and encrypted event journal do not share the same history root");
    }
    await profiles.save(agent);
    return new ResidentAgentEngine(agent, memory, profiles);
  }
  static async resume(agentId: string, memory: DeviceMemoryStore, profiles: DeviceAgentRepository): Promise<ResidentAgentEngine> {
    const agent = await profiles.load(agentId);
    if (!agent) throw new Error("No local Agent profile exists for " + agentId);
    return ResidentAgentEngine.create(agent, memory, profiles);
  }
  private async serial<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
  private async saveProfileFromJournal(): Promise<void> {
    const snapshot = await this.memory.snapshot();
    this.agent.event_root = snapshot.last_known_root;
    this.agent.event_sequence = snapshot.next_sequence - 1;
    this.agent.memory_roots = [
      snapshot.last_known_root,
      ...snapshot.semantic_summaries.map((summary) => summary.anchor_root),
    ].filter(Boolean);
    await this.profiles.save(this.agent);
  }
  async observe(input: AgentStepInput): Promise<AgentStepResult> {
    return this.serial(async () => {
      const result = agentStep(this.agent, input);
      await this.memory.appendBatch(result.events);
      this.agent = result.agent;
      await this.saveProfileFromJournal();
      return result;
    });
  }
  async feedback(value: string, polarity: FeedbackPolarity, now = Date.now()): Promise<AgentEvent> {
    return this.serial(async () => {
      const result = learnFromFeedback(this.agent, value, polarity, now);
      await this.memory.appendBatch([result.event]);
      this.agent = result.agent;
      await this.saveProfileFromJournal();
      return result.event;
    });
  }
  async updateLifecycle(now = Date.now()): Promise<LifecycleResult> {
    return this.serial(async () => {
      const result = advanceLifecycle(this.agent, now);
      if (result.event) await this.memory.appendBatch([result.event]);
      this.agent = result.agent;
      await this.saveProfileFromJournal();
      return result;
    });
  }
  async recordOutcome(payload: JsonValue, confidence = 1, now = Date.now()): Promise<AgentEvent> {
    return this.serial(async () => {
      const base = {
        event_id: this.agent.agent_id + ":outcome:" + (this.agent.event_sequence + 1),
        agent_id: this.agent.agent_id,
        sequence: this.agent.event_sequence + 1,
        kind: "ACTION_RESULT" as const,
        timestamp_ms: now,
        parent_ids: this.agent.event_root ? [this.agent.event_root] : [],
        payload, embedding: null,
        confidence: Math.max(0, Math.min(1, confidence)),
        previous_hash: this.agent.event_root,
      };
      const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
      await this.memory.appendBatch([event]);
      await this.saveProfileFromJournal();
      return event;
    });
  }
  async erasePrivateMemory(): Promise<void> {
    return this.serial(async () => {
      await this.memory.erasePrivateMemory({
        eventRoot: this.agent.event_root,
        eventSequence: this.agent.event_sequence,
      });
      this.agent.memory_roots = [];
      await this.profiles.save(this.agent);
    });
  }
  async rebuildCommittedHistory(events: LedgerEvent[]): Promise<number> {
    return this.serial(async () => {
      const count = await this.memory.restoreCommittedNetworkFacts(events, this.agent.public_key_hex);
      await this.saveProfileFromJournal();
      return count;
    });
  }
}
