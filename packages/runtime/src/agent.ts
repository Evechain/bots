import { blake3Hex, canonicalJsonBytes, createId } from "../../shared/src/canonical.js";
import type { AgentEvent, AgentEventKind, AgentGoal, AgentPersonality, AgentSelfModel, AgentV2, IntrinsicDrives, JsonValue, Vector } from "../../shared/src/types.js";
import { scoreAttention } from "./attention.js";

export interface CreateAgentInput {
  agentId: string; publicKeyHex: string; personId: string; personalEntityId: string;
  selectedEntityId: string; displayName: string; genderPresentation?: AgentPersonality["gender_presentation"];
  pronouns?: string[]; biography?: string; expectedLifespanMs: number; nowMs?: number;
  walletId?: string; computeBudget?: number;
}
export interface AgentStepInput { observation: JsonValue; nowMs?: number; predictionError?: number }
export type AgentAction = "MOVE" | "QUERY" | "TRANSFER" | "PROJECT" | "ROTATE" | "MERGE" | "SPLIT" | "REFLECT" | "REST" | "NOTIFY";
export interface AgentDecision {
  action_type: AgentAction; target: string | null;
  parameters: Record<string, JsonValue>; confidence: number; reason: string;
}
export interface AgentStepResult {
  agent: AgentV2; events: AgentEvent[]; prediction: Vector;
  predictionError: number; attention: ReturnType<typeof scoreAttention>; decision: AgentDecision;
}
const clamp = (value: number, min = 0, max = 1): number => Math.max(min, Math.min(max, value));
const zeros = (size: number): number[] => Array.from({ length: size }, () => 0);
export function vectorize(value: string, dimensions = 32): Vector {
  if (!Number.isInteger(dimensions) || dimensions < 4 || dimensions > 512) throw new RangeError("Vector dimensions must be between 4 and 512");
  if (value.length > 32_768) throw new RangeError("Vector input exceeds 32 KB");
  const output = zeros(dimensions);
  const words = value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const word of words) {
    const blocks = Math.ceil(dimensions / 32);
    for (let block = 0; block < blocks; block += 1) {
      const digest = blake3Hex(block === 0 ? word : word + "|vector-block:" + block);
      const count = Math.min(32, dimensions - block * 32);
      for (let offset = 0; offset < count; offset += 1) {
        const slot = Number.parseInt(digest.slice(offset * 2, offset * 2 + 2), 16);
        const index = block * 32 + offset;
        output[index] = (output[index] ?? 0) + (slot / 127.5 - 1);
      }
    }
  }
  const norm = Math.sqrt(output.reduce((sum, item) => sum + item * item, 0)) || 1;
  return output.map((item) => item / norm);
}
function blend(a: Vector, b: Vector, rate: number): Vector {
  const length = Math.max(a.length, b.length);
  const result = zeros(length);
  for (let i = 0; i < length; i += 1) result[i] = (a[i] ?? 0) * (1 - rate) + (b[i] ?? 0) * rate;
  const norm = Math.sqrt(result.reduce((sum, item) => sum + item * item, 0)) || 1;
  return result.map((item) => item / norm);
}
function distance(a: Vector, b: Vector): number {
  const length = Math.max(a.length, b.length);
  if (length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += ((a[i] ?? 0) - (b[i] ?? 0)) ** 2;
  return clamp(Math.sqrt(sum / length) / Math.SQRT2);
}
function hashModel(model: AgentSelfModel): string { return blake3Hex(canonicalJsonBytes(model)); }
function pushEvent(agent: AgentV2, events: AgentEvent[], kind: AgentEventKind, payload: JsonValue, confidence: number, timestamp: number): AgentEvent {
  const previousHash = agent.event_root;
  const sequence = agent.event_sequence + 1;
  const base = {
    event_id: createId("evt"),
    agent_id: agent.agent_id, sequence, kind, timestamp_ms: timestamp,
    parent_ids: previousHash ? [previousHash] : [], payload, embedding: null,
    confidence: clamp(confidence), previous_hash: previousHash,
  };
  const event: AgentEvent = { ...base, hash: blake3Hex(canonicalJsonBytes(base)) };
  events.push(event); agent.event_root = event.hash; agent.event_sequence = sequence;
  return event;
}
function defaultPersonality(input: CreateAgentInput): AgentPersonality {
  // Each stable Agent ID produces a repeatable but distinct initial disposition.
  // The user/Entity may explicitly override presentation and pronouns.
  const seed = blake3Hex("evechain-agent-personality-v1:" + input.agentId);
  const trait = (offset: number): number => {
    const byte = Number.parseInt(seed.slice(offset * 2, offset * 2 + 2), 16);
    return Number((0.15 + (byte / 255) * 0.8).toFixed(3));
  };
  const genders: AgentPersonality["gender_presentation"][] = [
    "FEMININE", "MASCULINE", "ANDROGYNOUS",
  ];
  const defaultGender = genders[Number.parseInt(seed.slice(12, 14), 16) % genders.length] ?? "ANDROGYNOUS";
  const gender = input.genderPresentation ?? defaultGender;
  const pronouns = input.pronouns ?? (
    gender === "FEMININE" ? ["she", "her"]
      : gender === "MASCULINE" ? ["he", "him"]
        : ["they", "them"]
  );
  return {
    traits: {
      exploration: trait(0),
      caution: trait(1),
      persistence: trait(2),
      social_bias: trait(3),
      adaptability: trait(4),
      self_protection: trait(5),
    },
    likes: [],
    dislikes: [],
    fears: [],
    gender_presentation: gender,
    pronouns,
    biography: input.biography ?? "A distinct Evechain resident Agent, learning through experience.",
  };
}
const defaultDrives: IntrinsicDrives = { coherence: 0.7, stability: 0.7, curiosity: 0.5, goal_completion: 0.7, self_preservation: 0.7 };
export function createAgent(input: CreateAgentInput): AgentV2 {
  const now = input.nowMs ?? Date.now();
  if (!input.agentId.startsWith("agt_")) throw new Error("Agent ID must use the core agt_ prefix");
  if (!/^[0-9a-f]{64}$/i.test(input.publicKeyHex)) throw new Error("Agent public key must be 32-byte Ed25519 hex");
  if (!Number.isFinite(input.expectedLifespanMs) || input.expectedLifespanMs <= 0) throw new RangeError("Agent lifespan must be positive");
  const identity = vectorize(input.agentId + "|" + input.personId + "|" + input.displayName);
  const empty = zeros(identity.length);
  const selfModel: AgentSelfModel = {
    identity_vector: identity, behavior_style: vectorize(input.displayName + "|" + (input.biography ?? "new agent")),
    memory_signature: empty, prediction_profile: empty, goal_alignment: empty,
    drift: 0, stability: 1, self_confidence: 0.25, updated_at_ms: now,
  };
  return {
    agent_id: input.agentId, public_key_hex: input.publicKeyHex.toLowerCase(),
    person_id: input.personId, personal_entity_id: input.personalEntityId,
    selected_entity_id: input.selectedEntityId, ...(input.walletId ? { wallet_id: input.walletId } : {}),
    display_name: input.displayName, personality: defaultPersonality(input), drives: { ...defaultDrives },
    goals: [], goal_vector: empty, identity_vector: identity, self_model: selfModel,
    runtime_state: {
      attention_budget: 1, compute_budget: input.computeBudget ?? 100, mode: "IDLE",
      confidence: 0.25, last_active_at_ms: now, life_stage: "ACTIVE",
    },
    event_root: "", event_sequence: 0, self_model_root: hashModel(selfModel),
    memory_roots: [], created_at_ms: now, expected_lifespan_ms: input.expectedLifespanMs,
    last_reflection_at_ms: now,
  };
}
export function addGoal(agent: AgentV2, description: string, weight = 0.5, now = Date.now()): AgentGoal {
  const goal: AgentGoal = {
    goal_id: createId("goal"), description,
    weight: clamp(weight), progress: 0, status: "ACTIVE", created_at_ms: now,
  };
  agent.goals.push(goal);
  agent.goal_vector = blend(agent.goal_vector, vectorize(description), 0.25);
  return goal;
}
function numericField(value: JsonValue, key: string): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  const field = (value as Record<string, JsonValue>)[key];
  return typeof field === "number" ? clamp(field) : 0;
}
export function agentStep(agentInput: AgentV2, input: AgentStepInput): AgentStepResult {
  const agent = structuredClone(agentInput);
  const timestamp = input.nowMs ?? Date.now();
  const events: AgentEvent[] = [];
  const observationText = JSON.stringify(input.observation) ?? "null";
  if (observationText.length > 65_536) throw new RangeError("Agent observation exceeds 64 KB");
  if (!Number.isFinite(timestamp)) throw new RangeError("Agent observation timestamp must be finite");
  if (input.predictionError !== undefined && (!Number.isFinite(input.predictionError) || input.predictionError < 0 || input.predictionError > 1)) {
    throw new RangeError("Prediction error must be between 0 and 1");
  }
  const perception = vectorize(observationText, agent.identity_vector.length || 32);
  if (agent.runtime_state.life_stage === "DECEASED") {
    const attention = scoreAttention({ urgency: 0, novelty: 0, goalRelevance: 0, predictionError: 1, threatScore: 1 });
    return {
      agent, events, prediction: agent.self_model.prediction_profile, predictionError: 1, attention,
      decision: { action_type: "REST", target: null, parameters: {}, confidence: 1, reason: "Agent lifecycle is terminal; no actions are permitted." },
    };
  }
  agent.runtime_state.mode = "OBSERVING";
  pushEvent(agent, events, "OBSERVE", input.observation, 1, timestamp);
  const previousSelf = agent.self_model;
  const newBehavior = blend(previousSelf.behavior_style, perception, 0.08);
  const prediction = blend(
    previousSelf.prediction_profile.length ? previousSelf.prediction_profile : perception,
    blend(newBehavior, agent.goal_vector, 0.2), 0.15,
  );
  const predictionError = clamp(input.predictionError ?? distance(prediction, perception));
  const goalRelevance = agent.goals.some((goal) => goal.status === "ACTIVE")
    ? 1 - distance(perception, agent.goal_vector) : 0.5;
  const attention = scoreAttention({
    urgency: numericField(input.observation, "urgency"),
    novelty: distance(perception, previousSelf.memory_signature),
    goalRelevance,
    predictionError,
    threatScore: numericField(input.observation, "threat_score"),
  });
  const nextSelf: AgentSelfModel = {
    identity_vector: blend(previousSelf.identity_vector, agent.identity_vector, 0.02),
    behavior_style: newBehavior,
    memory_signature: blend(previousSelf.memory_signature, perception, 0.12),
    prediction_profile: prediction,
    goal_alignment: blend(previousSelf.goal_alignment, agent.goal_vector, 0.12),
    drift: clamp(previousSelf.drift * 0.85 + predictionError * 0.15),
    stability: clamp(previousSelf.stability * 0.92 + (1 - predictionError) * 0.08),
    self_confidence: clamp(previousSelf.self_confidence * 0.9 + (1 - predictionError) * 0.1),
    updated_at_ms: timestamp,
  };
  agent.self_model = nextSelf;
  agent.self_model_root = hashModel(nextSelf);
  agent.runtime_state.confidence = nextSelf.self_confidence;
  agent.runtime_state.last_active_at_ms = timestamp;
  agent.runtime_state.attention_budget = clamp(agent.runtime_state.attention_budget * 0.92 + attention.score * 0.08);
  agent.runtime_state.compute_budget = Math.max(0, agent.runtime_state.compute_budget - 1);
  pushEvent(agent, events, "THINK", {
    context_vector: perception, self_reference: nextSelf.identity_vector,
    prediction, prediction_error: predictionError, attention: {
      urgency: attention.signals.urgency,
      novelty: attention.signals.novelty,
      goalRelevance: attention.signals.goalRelevance,
      predictionError: attention.signals.predictionError,
      threatScore: attention.signals.threatScore,
    },
  }, nextSelf.self_confidence, timestamp);
  pushEvent(agent, events, "UPDATE_SELF", {
    previous_self_model_root: blake3Hex(canonicalJsonBytes(previousSelf)),
    self_model_root: agent.self_model_root, drift: nextSelf.drift, stability: nextSelf.stability,
  }, nextSelf.self_confidence, timestamp);
  pushEvent(agent, events, "PREDICT", {
    predicted_state: prediction, observed_state: perception, error: predictionError,
  }, 1 - predictionError, timestamp);
  const bestGoal = agent.goals.filter((goal) => goal.status === "ACTIVE")
    .sort((a, b) => (b.weight * (1 - b.progress)) - (a.weight * (1 - a.progress)))[0];
  let decision: AgentDecision;
  if (agent.runtime_state.compute_budget <= 0 || agent.runtime_state.attention_budget < 0.08) {
    agent.runtime_state.mode = "RESTING";
    decision = { action_type: "REST", target: null, parameters: {}, confidence: 1, reason: "Local compute or attention budget is exhausted." };
  } else if (predictionError > 0.55 || nextSelf.drift > 0.7) {
    decision = {
      action_type: "REFLECT", target: null,
      parameters: { prediction_error: predictionError, drift: nextSelf.drift, attention_priority: attention.priority },
      confidence: nextSelf.self_confidence, reason: "A large prediction error merits reflection before action.",
    };
  } else {
    agent.runtime_state.mode = "PLANNING";
    decision = {
      action_type: "QUERY", target: bestGoal?.goal_id ?? null,
      parameters: { observation: input.observation, goal: bestGoal?.description ?? "Understand the owner's current request" },
      confidence: nextSelf.self_confidence, reason: bestGoal ? "Select a useful next step toward the active goal." : "Interpret the current observation.",
    };
  }
  pushEvent(agent, events, "DECIDE", {
    action_type: decision.action_type, target: decision.target,
    confidence: decision.confidence, reason: decision.reason,
  }, decision.confidence, timestamp);
  agent.runtime_state.mode = decision.action_type === "QUERY" ? "PLANNING" : "IDLE";
  return { agent, events, prediction, predictionError, attention, decision };
}
export function validateAgentEvent(event: AgentEvent): boolean {
  const { hash, ...base } = event;
  return blake3Hex(canonicalJsonBytes(base)) === hash;
}
