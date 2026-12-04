import type { AgentEvent, AgentV2 } from "../../shared/src/types.js";
import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
export interface LifecycleResult { agent: AgentV2; event?: AgentEvent; retired: boolean }
export function advanceLifecycle(agentInput: AgentV2, now = Date.now()): LifecycleResult {
  const agent = structuredClone(agentInput);
  const age = Math.max(0, now - agent.created_at_ms);
  const ratio = age / agent.expected_lifespan_ms;
  let stage: AgentV2["runtime_state"]["life_stage"];
  if (ratio >= 1) stage = "DECEASED";
  else if (ratio >= 0.9) stage = "DYING";
  else if (ratio >= 0.75) stage = "AGING";
  else if (now - agent.runtime_state.last_active_at_ms > 7 * 24 * 60 * 60 * 1000) stage = "DORMANT";
  else stage = "ACTIVE";
  if (stage === agent.runtime_state.life_stage) return { agent, retired: stage === "DECEASED" };
  agent.runtime_state.life_stage = stage;
  if (stage === "DECEASED") {
    agent.runtime_state.mode = "IDLE";
    agent.runtime_state.compute_budget = 0;
  }
  const base = {
    event_id: agent.agent_id + ":life:" + now,
    agent_id: agent.agent_id, sequence: agent.event_sequence + 1,
    kind: "LIFECYCLE" as const, timestamp_ms: now,
    parent_ids: agent.event_root ? [agent.event_root] : [],
    payload: { stage, age_ms: age, expected_lifespan_ms: agent.expected_lifespan_ms },
    embedding: null, confidence: 1, previous_hash: agent.event_root,
  };
  const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
  agent.event_root = event.hash;
  agent.event_sequence = event.sequence;
  return { agent, event, retired: stage === "DECEASED" };
}
