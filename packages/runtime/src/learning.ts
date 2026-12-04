import { randomUUID } from "node:crypto";
import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { AgentEvent, AgentV2 } from "../../shared/src/types.js";
import { vectorize } from "./agent.js";

export type FeedbackPolarity = "LIKE" | "DISLIKE" | "FEAR" | "NEUTRAL";

function uniquePush(items: string[], value: string): string[] {
  const normalized = value.trim();
  if (!normalized) return items;
  return items.includes(normalized) ? items : [...items, normalized];
}

/** Preference learning is explicit, local and revisable; it never grants new permissions. */
export function learnFromFeedback(
  input: AgentV2,
  value: string,
  polarity: FeedbackPolarity,
  now = Date.now(),
): { agent: AgentV2; event: AgentEvent } {
  const agent = structuredClone(input);
  if (polarity === "LIKE") {
    agent.personality.likes = uniquePush(agent.personality.likes, value);
    agent.personality.dislikes = agent.personality.dislikes.filter((item) => item !== value);
    agent.drives.curiosity = Math.min(1, agent.drives.curiosity + 0.015);
  } else if (polarity === "DISLIKE") {
    agent.personality.dislikes = uniquePush(agent.personality.dislikes, value);
    agent.personality.likes = agent.personality.likes.filter((item) => item !== value);
    agent.personality.traits.caution = Math.min(1, agent.personality.traits.caution + 0.01);
  } else if (polarity === "FEAR") {
    agent.personality.fears = uniquePush(agent.personality.fears, value);
    agent.personality.traits.self_protection = Math.min(1, agent.personality.traits.self_protection + 0.02);
  }
  const sequence = 1;
  const base = {
    event_id: agent.agent_id + ":feedback:" + randomUUID(),
    agent_id: agent.agent_id,
    sequence,
    kind: "FEEDBACK" as const,
    timestamp_ms: now,
    parent_ids: agent.event_root ? [agent.event_root] : [],
    payload: { value, polarity },
    embedding: vectorize(value),
    confidence: 1,
    previous_hash: agent.event_root,
  };
  const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
  agent.event_root = event.hash;
  agent.self_model.memory_signature = vectorize([
    ...agent.personality.likes, ...agent.personality.dislikes, ...agent.personality.fears,
  ].join("|"));
  agent.self_model_root = blake3Hex(canonicalJsonBytes(agent.self_model));
  return { agent, event };
}

export function reflectOnHistory(agentInput: AgentV2, events: AgentEvent[], now = Date.now()): AgentV2 {
  const agent = structuredClone(agentInput);
  if (events.length === 0) return agent;
  const recent = events.slice(-64);
  const averageConfidence = recent.reduce((sum, event) => sum + event.confidence, 0) / recent.length;
  const errors = recent.filter((event) => event.kind === "ERROR");
  agent.self_model.stability = Math.max(0, Math.min(1, agent.self_model.stability * 0.8 + averageConfidence * 0.2));
  agent.self_model.self_confidence = Math.max(0, Math.min(1, agent.self_model.self_confidence * 0.85 + averageConfidence * 0.15));
  if (errors.length > 0) {
    agent.personality.traits.caution = Math.min(1, agent.personality.traits.caution + Math.min(0.05, errors.length * 0.005));
  }
  agent.last_reflection_at_ms = now;
  agent.self_model.updated_at_ms = now;
  agent.self_model_root = blake3Hex(canonicalJsonBytes(agent.self_model));
  return agent;
}
