import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { AgentEvent, AgentV2, JsonValue } from "../../shared/src/types.js";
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

  static async create(
    agent: AgentV2, memory: DeviceMemoryStore, profiles: DeviceAgentRepository,
  ): Promise<ResidentAgentEngine> {
    const snapshot = await memory.snapshot();
    if (snapshot.next_sequence !== agent.event_sequence + 1 || snapshot.last_known_root !== agent.event_root) {
      throw new Error("Agent profile and encrypted event journal do not share the same history root");
    }
    await profiles.save(agent);
    return new ResidentAgentEngine(agent, memory, profiles);
  }

  static async resume(
    agentId: string, memory: DeviceMemoryStore, profiles: DeviceAgentRepository,
  ): Promise<ResidentAgentEngine> {
    const agent = await profiles.load(agentId);
    if (!agent) throw new Error("No local Agent profile exists for " + agentId);
    return ResidentAgentEngine.create(agent, memory, profiles);
  }

  private async serial<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async persistEvents(events: AgentEvent[]): Promise<void> {
    await this.memory.appendBatch(events);
    const snapshot = await this.memory.snapshot();
    if (
      snapshot.last_known_root !== this.agent.event_root
      || snapshot.next_sequence !== this.agent.event_sequence + 1
    ) throw new Error("Local Agent event journal failed post-append consistency check");
    await this.profiles.save(this.agent);
  }

  async observe(input: AgentStepInput): Promise<AgentStepResult> {
    return this.serial(async () => {
      const previous = this.agent;
      const result = agentStep(previous, input);
      await this.memory.appendBatch(result.events);
      this.agent = result.agent;
      await this.profiles.save(this.agent);
      return result;
    });
  }

  async feedback(value: string, polarity: FeedbackPolarity, now = Date.now()): Promise<AgentEvent> {
    return this.serial(async () => {
      const result = learnFromFeedback(this.agent, value, polarity, now);
      await this.memory.appendBatch([result.event]);
      this.agent = result.agent;
      await this.profiles.save(this.agent);
      return result.event;
    });
  }

  async updateLifecycle(now = Date.now()): Promise<LifecycleResult> {
    return this.serial(async () => {
      const result = advanceLifecycle(this.agent, now);
      if (result.event) await this.memory.appendBatch([result.event]);
      this.agent = result.agent;
      await this.profiles.save(this.agent);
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
        payload,
        embedding: null,
        confidence: Math.max(0, Math.min(1, confidence)),
        previous_hash: this.agent.event_root,
      };
      const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
      const next = structuredClone(this.agent);
      next.event_root = event.hash;
      next.event_sequence = event.sequence;
      await this.memory.appendBatch([event]);
      this.agent = next;
      await this.profiles.save(this.agent);
      return event;
    });
  }
}
