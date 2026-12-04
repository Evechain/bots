import type { AgentEvent, AgentV2, JsonValue } from "../../shared/src/types.js";
import { DeviceMemoryStore } from "../../storage/src/store.js";
import { DeviceAgentRepository } from "../../storage/src/repository.js";
import { agentStep, type AgentStepInput, type AgentStepResult } from "./agent.js";
import { learnFromFeedback, type FeedbackPolarity } from "./learning.js";
import { advanceLifecycle, type LifecycleResult } from "./lifecycle.js";

export class ResidentAgentEngine {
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

  private async persistEvents(events: AgentEvent[]): Promise<void> {
    for (const event of events) await this.memory.appendExisting(event);
    const snapshot = await this.memory.snapshot();
    if (snapshot.last_known_root !== this.agent.event_root || snapshot.next_sequence !== this.agent.event_sequence + 1) {
      throw new Error("Local Agent event journal failed post-append consistency check");
    }
    await this.profiles.save(this.agent);
  }

  async observe(input: AgentStepInput): Promise<AgentStepResult> {
    const result = agentStep(this.agent, input);
    this.agent = result.agent;
    await this.persistEvents(result.events);
    return result;
  }

  async feedback(value: string, polarity: FeedbackPolarity, now = Date.now()): Promise<AgentEvent> {
    const result = learnFromFeedback(this.agent, value, polarity, now);
    this.agent = result.agent;
    await this.persistEvents([result.event]);
    return result.event;
  }

  async updateLifecycle(now = Date.now()): Promise<LifecycleResult> {
    const result = advanceLifecycle(this.agent, now);
    this.agent = result.agent;
    if (result.event) await this.persistEvents([result.event]);
    else await this.profiles.save(this.agent);
    return result;
  }

  async recordOutcome(payload: JsonValue, confidence = 1, now = Date.now()): Promise<AgentEvent> {
    const snapshot = await this.memory.snapshot();
    const base = {
      event_id: this.agent.agent_id + ":outcome:" + snapshot.next_sequence,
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
    const { blake3Hex, canonicalJsonBytes } = await import("../../shared/src/canonical.js");
    const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
    this.agent.event_root = event.hash;
    this.agent.event_sequence = event.sequence;
    await this.persistEvents([event]);
    return event;
  }
}
