import test from "node:test";
import assert from "node:assert/strict";
import { verify, createPublicKey } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalJsonBytes, canonicalJsonString, blake3Hex, verifyLedgerEvent } from "../packages/shared/src/canonical.js";
import type { JsonVault } from "../packages/storage/src/vault.js";
import { EncryptedFileVault } from "../packages/storage/src/vault.js";
import { DeviceMemoryStore } from "../packages/storage/src/store.js";
import { DeviceAgentRepository, DeviceAgentKeyRepository } from "../packages/storage/src/repository.js";
import { createAgent, agentStep, validateAgentEvent, addGoal, vectorize } from "../packages/runtime/src/agent.js";
import { ResidentAgentEngine } from "../packages/runtime/src/engine.js";
import { advanceLifecycle } from "../packages/runtime/src/lifecycle.js";
import { actionProposalHash, evaluateProposal, DEFAULT_POLICY_CONFIG } from "../packages/runtime/src/policy.js";
import { DeviceToolHost } from "../packages/device/src/host.js";
import { scoreAttention } from "../packages/runtime/src/attention.js";
import { createEd25519Keypair, MemoryNonceProvider, agentEnrollmentBytes } from "../packages/network/src/signers.js";
import { buildEntityBotMetadata } from "../packages/network/src/onboarding.js";
import { toEntityManifest } from "../packages/network/src/directory.js";
import { EvechainClient, SUPPORTED_PROTOCOL_VERSION } from "../packages/network/src/client.js";
import { OpenAICompatibleProvider } from "../packages/models/src/provider.js";
import { parseActionPlan, planWithModel } from "../packages/models/src/planner.js";
import type { DeviceCapabilities, EntityRecord, LedgerEvent } from "../packages/shared/src/types.js";

class MemoryVault implements JsonVault {
  private value: unknown;
  async load<T>(fallback: T): Promise<T> {
    return this.value === undefined ? structuredClone(fallback) : structuredClone(this.value as T);
  }
  async save<T>(value: T): Promise<void> { this.value = structuredClone(value); }
}
function makeAgent(now = 1_000): ReturnType<typeof createAgent> {
  return createAgent({
    agentId: "agt_test_agent", publicKeyHex: "ab".repeat(32),
    personId: "per_test", personalEntityId: "ent_personal", selectedEntityId: "ent_org",
    displayName: "Mira", genderPresentation: "FEMININE", pronouns: ["she", "her"],
    biography: "A calm, curious assistant.", expectedLifespanMs: 10_000, nowMs: now,
  });
}
function makeLedgerEvent(): LedgerEvent {
  const payload = { agent: { agent_id: "agt_test_agent" } };
  const eventBase = {
    sequence: 10, event_id: "agent::agt_test_agent::WEB4_AGENT_REGISTER::1::10",
    parent_hashes: [], network_id: "eve-test", entity_kind: "agent",
    entity_id: "agt_test_agent", operation: "WEB4_AGENT_REGISTER",
    actor_pubkey: "cd".repeat(32), logical_clock: 10, timestamp_ms: 1_006,
    payload, before_hash: "0".repeat(64), after_hash: "1".repeat(64),
    payload_hash: blake3Hex(canonicalJsonBytes(payload)),
  };
  const hashInput = {
    after_hash: eventBase.after_hash, actor_pubkey: eventBase.actor_pubkey,
    before_hash: eventBase.before_hash, entity_id: eventBase.entity_id,
    entity_kind: eventBase.entity_kind, event_id: eventBase.event_id,
    logical_clock: eventBase.logical_clock, network_id: eventBase.network_id,
    operation: eventBase.operation, parent_hashes: eventBase.parent_hashes,
    payload_hash: eventBase.payload_hash, sequence: eventBase.sequence,
    timestamp_ms: eventBase.timestamp_ms,
  };
  return { ...eventBase, event_hash: blake3Hex(canonicalJsonBytes(hashInput)) };
}
test("canonical JSON recursively sorts object keys and verifies core events", () => {
  assert.equal(canonicalJsonString({ z: 1, a: { y: 2, b: 1 } }), '{"a":{"b":1,"y":2},"z":1}');
  assert.equal(blake3Hex(canonicalJsonBytes({ a: 1 })), blake3Hex(canonicalJsonBytes({ a: 1 })));
  assert.equal(verifyLedgerEvent(makeLedgerEvent()), true);
});
test("canonical JSON preserves a literal __proto__ data key without prototype mutation", () => {
  const value = JSON.parse('{"__proto__":{"polluted":true},"safe":1}') as Record<string, unknown>;
  assert.equal(canonicalJsonString(value), '{"__proto__":{"polluted":true},"safe":1}');
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted"), false);
});

test("canonical JSON rejects values that other SDKs cannot sign consistently", () => {
  assert.throws(() => canonicalJsonString(Number.NaN), /NaN or Infinity/);
  assert.throws(() => canonicalJsonBytes({ amount: Number.POSITIVE_INFINITY }), /NaN or Infinity/);
  assert.throws(() => canonicalJsonBytes([undefined]), /undefined/);
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => canonicalJsonBytes(circular), /circular/);
});

test("Agent vectorizer uses all 32 digest bytes and extends dimensions with new blocks", () => {
  const word = "evetest";
  const digest = blake3Hex(word);
  const raw = Array.from({ length: 32 }, (_, index) =>
    Number.parseInt(digest.slice(index * 2, index * 2 + 2), 16) / 127.5 - 1
  );
  const norm = Math.sqrt(raw.reduce((sum, value) => sum + value * value, 0)) || 1;
  const expected = raw.map((value) => value / norm);
  const actual = vectorize(word, 32);
  assert.equal(actual.length, 32);
  expected.forEach((value, index) => assert.ok(Math.abs(value - (actual[index] ?? 0)) < 1e-12));
  assert.equal(vectorize(word, 64).length, 64);
  assert.throws(() => vectorize("x".repeat(32_769)), /32 KB/);
});

test("device Agent key signs the core enrollment proof", async () => {
  const key = createEd25519Keypair();
  const bytes = agentEnrollmentBytes("eve-test", "agt_device", key.public_key_hex, 1, "nonce-v1");
  const prefix = Buffer.from("302a300506032b6570032100", "hex");
  const publicKey = createPublicKey({ key: Buffer.concat([prefix, Buffer.from(key.public_key_hex, "hex")]), format: "der", type: "spki" });
  const signature = await key.sign(bytes);
  assert.equal(verify(null, Buffer.from(bytes), publicKey, Buffer.from(signature, "hex")), true);
});
test("Agent identity seeds produce distinct starting personalities and usable gender profiles", () => {
  const first = createAgent({
    agentId: "agt_personality_alpha", publicKeyHex: "11".repeat(32),
    personId: "per_alpha", personalEntityId: "ent_alpha",
    selectedEntityId: "ent_entity", displayName: "Alpha", expectedLifespanMs: 60_000, nowMs: 1,
  });
  const second = createAgent({
    agentId: "agt_personality_beta", publicKeyHex: "22".repeat(32),
    personId: "per_beta", personalEntityId: "ent_beta",
    selectedEntityId: "ent_entity", displayName: "Beta", expectedLifespanMs: 60_000, nowMs: 1,
  });
  assert.notDeepEqual(first.personality.traits, second.personality.traits);
  assert.ok(["FEMININE", "MASCULINE", "ANDROGYNOUS"].includes(first.personality.gender_presentation));
  assert.ok(first.personality.pronouns.length > 0);
  const explicit = createAgent({
    agentId: "agt_personality_explicit", publicKeyHex: "33".repeat(32),
    personId: "per_explicit", personalEntityId: "ent_explicit",
    selectedEntityId: "ent_entity", displayName: "Explicit",
    genderPresentation: "MASCULINE", pronouns: ["he", "him"],
    expectedLifespanMs: 60_000, nowMs: 1,
  });
  assert.equal(explicit.personality.gender_presentation, "MASCULINE");
  assert.deepEqual(explicit.personality.pronouns, ["he", "him"]);
});

test("Agent v2 updates a self-model and emits a verifiable event chain", () => {
  const agent = makeAgent();
  addGoal(agent, "Help the owner organize important tasks", 0.8, 1_001);
  const first = agentStep(agent, { observation: { text: "The owner has a new planning request.", urgency: 0.7 }, nowMs: 1_002 });
  assert.equal(first.events.length, 5);
  assert.ok(first.events.every(validateAgentEvent));
  assert.equal(first.agent.event_sequence, 5);
  assert.equal(first.agent.event_root, first.events.at(-1)?.hash);
  assert.equal(first.attention.priority, "NORMAL");
  const second = agentStep(first.agent, { observation: { text: "The task has been completed." }, nowMs: 1_003 });
  assert.equal(second.agent.event_sequence, 10);
  assert.equal(second.events[0]?.previous_hash, first.agent.event_root);
});
test("resident engine persists, compacts, erases and reconstructs on-network history", async () => {
  const vault = new MemoryVault();
  const agent = makeAgent();
  const memory = new DeviceMemoryStore(vault, agent.agent_id);
  const profiles = new DeviceAgentRepository(vault);
  const runtime = await ResidentAgentEngine.create(agent, memory, profiles);
  await runtime.observe({ observation: { owner_intent: "Help me arrange tasks." }, nowMs: 1_003 });
  await runtime.feedback("careful planning", "LIKE", 1_004);
  assert.equal((await memory.snapshot()).next_sequence, 7);
  const resumed = await ResidentAgentEngine.resume(agent.agent_id, memory, profiles);
  assert.equal(resumed.agent.event_sequence, 6);
  assert.ok(resumed.agent.personality.likes.includes("careful planning"));
  await memory.compact({ keepRecent: 2, nowMs: 1_005 });
  const afterCompaction = await ResidentAgentEngine.resume(agent.agent_id, memory, profiles);
  assert.equal(afterCompaction.agent.event_root, resumed.agent.event_root);
  assert.equal(afterCompaction.agent.event_sequence, 6);
  assert.equal((await memory.snapshot()).events.length, 2);
  await afterCompaction.erasePrivateMemory();
  assert.equal((await memory.snapshot()).events.length, 0);
  const rebuilt = await afterCompaction.rebuildCommittedHistory([makeLedgerEvent()]);
  assert.equal(rebuilt, 1);
  const reconstructed = await memory.snapshot();
  assert.equal(reconstructed.events[0]?.kind, "NETWORK_EVENT_REFERENCE");
  const payload = reconstructed.events[0]?.payload as Record<string, unknown>;
  assert.equal(payload.source_event_hash, makeLedgerEvent().event_hash);
  const resumedAgain = await ResidentAgentEngine.resume(agent.agent_id, memory, profiles);
  assert.equal(resumedAgain.agent.event_sequence, 7);
  assert.equal(await resumedAgain.rebuildCommittedHistory([makeLedgerEvent()]), 0);
});
test("critical tools require fresh owner approval even when model labels them LOW", () => {
  const capabilities: DeviceCapabilities = {
    tools: new Set(["external.message.send", "notes.search"]),
    max_compute_units: 100, max_storage_bytes: 1_000_000,
    allow_background: false, allow_microphone: false, allow_notifications: false,
    allow_outbound_calls: true, allow_external_network: true,
  };
  const proposal = {
    proposal_id: "proposal-1", agent_id: "agt_test_agent", tool: "external.message.send",
    resource_scope: "conversation:1", arguments: { text: "Hello" },
    risk: "LOW" as const, reason: "Reply to a message", confidence: 0.9, expires_at_ms: 20_000,
  };
  const denied = evaluateProposal(proposal, capabilities, DEFAULT_POLICY_CONFIG, undefined, 10_000);
  assert.equal(denied.allowed, false);
  assert.equal(denied.effectiveRisk, "CRITICAL");
  const approval = {
    proposal_id: "proposal-1",
    proposal_hash: actionProposalHash(proposal),
    approved: true,
    approved_at_ms: 9_999,
    approver: "OWNER" as const,
  };
  const approved = evaluateProposal(proposal, capabilities, DEFAULT_POLICY_CONFIG, approval, 10_000);
  assert.equal(approved.allowed, true);
  const changedAfterApproval = { ...proposal, arguments: { text: "Changed after approval" } };
  const replayed = evaluateProposal(changedAfterApproval, capabilities, DEFAULT_POLICY_CONFIG, approval, 10_000);
  assert.equal(replayed.allowed, false);
  assert.match(replayed.reason, /exact proposal/);
  const invalidRisk = { ...proposal, risk: "URGENT" as "LOW" };
  assert.equal(evaluateProposal(invalidRisk, capabilities, DEFAULT_POLICY_CONFIG, undefined, 10_000).allowed, false);
});
test("device tool host refuses an execution context belonging to another Agent", async () => {
  const capabilities: DeviceCapabilities = {
    tools: new Set(["notes.read"]),
    max_compute_units: 10,
    max_storage_bytes: 1024,
    allow_background: false,
    allow_microphone: false,
    allow_notifications: false,
    allow_outbound_calls: false,
    allow_external_network: false,
  };
  let invoked = false;
  const host = new DeviceToolHost(capabilities, DEFAULT_POLICY_CONFIG);
  host.register("notes.read", () => {
    invoked = true;
    return { ok: true };
  });
  const proposal = {
    proposal_id: "agent-context-check",
    agent_id: "agt_expected",
    tool: "notes.read",
    resource_scope: "local.notes",
    arguments: {},
    risk: "LOW" as const,
    reason: "Read local notes",
    confidence: 1,
    expires_at_ms: Date.now() + 30_000,
  };
  const result = await host.execute(proposal, { agentId: "agt_other", ownerId: "per_owner" });
  assert.equal(result.executed, false);
  assert.equal(invoked, false);
  assert.match(result.decision.reason, /does not belong/);
});

test("low-risk actions require owner approval by default", () => {
  const capabilities: DeviceCapabilities = {
    tools: new Set(["notes.read"]),
    max_compute_units: 10,
    max_storage_bytes: 1024,
    allow_background: false,
    allow_microphone: false,
    allow_notifications: false,
    allow_outbound_calls: false,
    allow_external_network: false,
  };
  const proposal = {
    proposal_id: "low-risk-default",
    agent_id: "agt_test_agent",
    tool: "notes.read",
    resource_scope: "local.notes",
    arguments: { query: "latest note" },
    risk: "LOW" as const,
    reason: "Read a local note",
    confidence: 1,
    expires_at_ms: 20_000,
  };
  const denied = evaluateProposal(proposal, capabilities, DEFAULT_POLICY_CONFIG, undefined, 10_000);
  assert.equal(denied.allowed, false);
  assert.equal(denied.requiresApproval, true);
  const approval = {
    proposal_id: proposal.proposal_id,
    proposal_hash: actionProposalHash(proposal),
    approved: true,
    approved_at_ms: 9_999,
    approver: "OWNER" as const,
  };
  assert.equal(evaluateProposal(proposal, capabilities, DEFAULT_POLICY_CONFIG, approval, 10_000).allowed, true);
});

test("policy rejects non-canonical arguments even for an auto-approved low-risk tool", () => {
  const capabilities: DeviceCapabilities = {
    tools: new Set(["notes.read"]),
    max_compute_units: 10,
    max_storage_bytes: 1024,
    allow_background: false,
    allow_microphone: false,
    allow_notifications: false,
    allow_outbound_calls: false,
    allow_external_network: false,
  };
  const malformed = {
    proposal_id: "non-json-args",
    agent_id: "agt_test_agent",
    tool: "notes.read",
    resource_scope: "local.notes",
    arguments: new Date() as unknown as Record<string, import("../packages/shared/src/types.js").JsonValue>,
    risk: "LOW" as const,
    reason: "Read a local note",
    confidence: 1,
    expires_at_ms: 20_000,
  };
  const decision = evaluateProposal(malformed, capabilities, DEFAULT_POLICY_CONFIG, undefined, 10_000);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason, /canonicalized/);
});

test("device limits can deny an otherwise registered action", () => {
  const capabilities: DeviceCapabilities = {
    tools: new Set(["notes.search"]), max_compute_units: 2, max_storage_bytes: 100,
    allow_background: false, allow_microphone: false, allow_notifications: false,
    allow_outbound_calls: false, allow_external_network: false,
  };
  const decision = evaluateProposal({
    proposal_id: "too-large", agent_id: "agt_test_agent", tool: "notes.search",
    resource_scope: "local", arguments: {}, risk: "LOW", reason: "Search local notes",
    confidence: 0.9, expires_at_ms: 20_000, estimated_compute_units: 3,
  }, capabilities, DEFAULT_POLICY_CONFIG, undefined, 10_000);
  assert.equal(decision.allowed, false);
});
test("attention manager ranks urgency, novelty and threats", () => {
  const result = scoreAttention({ urgency: 1, novelty: 0.5, goalRelevance: 0.9, predictionError: 0.8, threatScore: 0.7 });
  assert.equal(result.priority, "URGENT");
  assert.equal(result.shouldInterrupt, true);
});
test("Entity directory only exposes explicit public active manifests", () => {
  const entity: EntityRecord = {
    entity_id: "ent_public", entity_type: "ORGANIZATION", name: "Open Entity",
    creator: { kind: "PERSON", id: "per_creator" }, owner: { kind: "PERSON", id: "per_creator" },
    controller: { kind: "PERSON", id: "per_creator" }, parent_entity_id: null, status: "ACTIVE",
    metadata: buildEntityBotMetadata({
      provider: "openai-compatible", modelId: "deepseek-local-9b",
      scope: "REGION", regionId: "reg_1", directoryVisibility: "PUBLIC",
    }),
    created_at_ms: 1, updated_at_ms: 1, version: 1,
  };
  assert.equal(toEntityManifest(entity)?.model.model_id, "deepseek-local-9b");
  assert.equal(toEntityManifest({ ...entity, metadata: { ...entity.metadata, "bots.directory_visibility": "PRIVATE" } }), null);
});
test("Entity directory rejects unsupported scopes and incomplete scope metadata", () => {
  const entity: EntityRecord = {
    entity_id: "ent_public", entity_type: "ORGANIZATION", name: "Open Entity",
    creator: { kind: "PERSON", id: "per_creator" },
    owner: { kind: "PERSON", id: "per_creator" },
    controller: { kind: "PERSON", id: "per_creator" },
    parent_entity_id: null,
    status: "ACTIVE",
    metadata: buildEntityBotMetadata({
      provider: "openai-compatible", modelId: "model-9b",
      scope: "NETWORK", directoryVisibility: "PUBLIC",
    }),
    created_at_ms: 1, updated_at_ms: 1, version: 1,
  };
  assert.equal(toEntityManifest({ ...entity, metadata: { ...entity.metadata, "bots.scope.kind": "ALIEN" } }), null);
  assert.equal(toEntityManifest({ ...entity, metadata: { ...entity.metadata, "bots.scope.kind": "SPACE" } }), null);
  assert.equal(toEntityManifest({ ...entity, metadata: { ...entity.metadata, "bots.schema": "99" } }), null);
});

test("model plans are limited to explicitly enabled tools and JSON arguments", () => {
  const plan = parseActionPlan(JSON.stringify({
    summary: "Search notes",
    proposals: [{
      tool: "notes.search", resource_scope: "local.notes",
      arguments: { query: "meeting notes" }, risk: "LOW",
      reason: "Find the owner's notes", confidence: 0.8,
      estimated_compute_units: 1, estimated_storage_bytes: 0,
    }],
  }), "agt_test_agent", ["notes.search"], 100);
  assert.equal(plan.proposals.length, 1);
  assert.equal(plan.proposals[0]?.expires_at_ms, 60_100);
  assert.throws(() => parseActionPlan(JSON.stringify({
    summary: "Run command",
    proposals: [{
      tool: "shell.exec", resource_scope: "device", arguments: { command: "rm -rf" },
      risk: "LOW", reason: "Do a thing", confidence: 1,
    }],
  }), "agt_test_agent", ["notes.search"]), /not enabled/);
});
test("planner instruction is merged into the first system message", async () => {
  const agent = makeAgent();
  let seen: Array<{ role: string; content: string }> = [];
  const provider = {
    providerId: "test",
    modelId: "test-model",
    dataBoundary: "LOCAL" as const,
    async complete(request: { messages: Array<{ role: string; content: string }> }) {
      seen = request.messages;
      return { content: JSON.stringify({ summary: "No action", proposals: [] }), model: "test-model" };
    },
  };
  await planWithModel(provider, agent, {
    ownerRequest: "Do nothing",
    relevantMemory: [],
    entityKnowledge: [],
    recentEvents: [],
    remoteInferenceConsent: false,
  }, []);
  assert.equal(seen.length, 2);
  assert.equal(seen[0]?.role, "system");
  assert.match(seen[0]?.content ?? "", /Return only one valid JSON object/);
  assert.equal(seen[1]?.role, "user");
});

test("signed network operation uses the core protocol envelope", async () => {
  const key = createEd25519Keypair();
  let envelope: Record<string, unknown> | null = null;
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/v1/network/info")) return new Response(JSON.stringify({
      network_id: "eve-test", protocol_version: SUPPORTED_PROTOCOL_VERSION, web4_enabled: true,
    }), { status: 200, headers: { "content-type": "application/json" } });
    envelope = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ accepted: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = new EvechainClient("http://localhost:8080", new MemoryNonceProvider(), fetcher, "eve-test");
  assert.deepEqual(await client.submitOperation({ op: "CreateEntity", payload: { name: "Test" } }, key), { accepted: true });
  assert.ok(envelope);
  const captured = envelope as Record<string, unknown>;
  const operation = captured.operation as Record<string, unknown>;
  const signingBytes = canonicalJsonBytes({
    actor_pubkey: captured.actor_pubkey, network_id: captured.network_id,
    nonce: captured.nonce, payload_hash: blake3Hex(canonicalJsonBytes(operation)),
    request_id: captured.request_id, timestamp_ms: captured.timestamp_ms,
  });
  const prefix = Buffer.from("302a300506032b6570032100", "hex");
  const publicKey = createPublicKey({ key: Buffer.concat([prefix, Buffer.from(key.public_key_hex, "hex")]), format: "der", type: "spki" });
  assert.equal(verify(null, Buffer.from(signingBytes), publicKey, Buffer.from(String(captured.signature), "hex")), true);
});
test("ledger scans reject pages served by a different network", async () => {
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/network/info")) {
      return new Response(JSON.stringify({
        network_id: "eve-test",
        protocol_version: SUPPORTED_PROTOCOL_VERSION,
        web4_enabled: true,
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({
      network_id: "eve-other",
      height: 0,
      count: 0,
      total: 0,
      offset: 0,
      limit: 1000,
      has_more: false,
      next_offset: null,
      event_history_root: "0".repeat(64),
      events: [],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = new EvechainClient("http://localhost:8080", new MemoryNonceProvider(), fetcher, "eve-test");
  await assert.rejects(() => client.allLedgerEvents(), /different network/);
});

test("local inference can use local memory while remote inference needs explicit memory consent", async () => {
  const local = new OpenAICompatibleProvider({
    providerId: "local", modelId: "local-model",
    baseUrl: "http://127.0.0.1:11434/v1", allowRemoteInference: false,
  });
  const agent = makeAgent();
  const context = {
    ownerRequest: "Help with my task",
    relevantMemory: ["private local note"],
    entityKnowledge: [{ id: "m1", text: "local fact", source: "LOCAL_MEMORY" as const, confidence: 1 }],
    recentEvents: [],
    remoteInferenceConsent: false,
  };
  const { buildAgentMessages } = await import("../packages/models/src/adaptation.js");
  assert.doesNotThrow(() => buildAgentMessages(agent, context, local.dataBoundary));
  assert.throws(() => new OpenAICompatibleProvider({
    providerId: "remote", modelId: "some-model",
    baseUrl: "https://model-provider.example/v1", allowRemoteInference: false,
  }), /Remote inference is disabled/);
  const remote = new OpenAICompatibleProvider({
    providerId: "remote", modelId: "some-model",
    baseUrl: "https://model-provider.example/v1", allowRemoteInference: true,
  });
  assert.throws(() => buildAgentMessages(agent, context, remote.dataBoundary), /explicit consent/);
  assert.doesNotThrow(() => buildAgentMessages(agent, { ...context, remoteInferenceConsent: true }, remote.dataBoundary));
});
test("Agent signing keys are persisted in the encrypted vault separately from profiles", async () => {
  const vault = new MemoryVault();
  const keys = new DeviceAgentKeyRepository(vault);
  const profiles = new DeviceAgentRepository(vault);
  const key = createEd25519Keypair();
  await keys.persist("agt_key_test", {
    public_key_hex: key.public_key_hex,
    private_key_hex: key.private_key_hex,
  });
  await profiles.save(makeAgent());
  assert.deepEqual(await keys.load("agt_key_test"), {
    public_key_hex: key.public_key_hex,
    private_key_hex: key.private_key_hex,
  });
  await keys.remove("agt_key_test");
  assert.equal(await keys.load("agt_key_test"), null);
});
test("removing an Agent deletes its private local journal entry", async () => {
  const vault = new MemoryVault();
  const agent = makeAgent();
  const memory = new DeviceMemoryStore(vault, agent.agent_id);
  const profiles = new DeviceAgentRepository(vault);
  const runtime = await ResidentAgentEngine.create(agent, memory, profiles);
  await runtime.observe({ observation: { text: "private owner note" }, nowMs: 1_002 });
  assert.ok((await memory.snapshot()).events.length > 0);
  await memory.removeLocalJournal();
  const after = await memory.snapshot();
  assert.equal(after.events.length, 0);
  assert.equal(after.semantic_summaries.length, 0);
  assert.equal(after.next_sequence, 1);
  assert.equal(after.last_known_root, "");
});

test("encrypted vault round-trips data and rejects a wrong passphrase", async () => {
  const directory = await mkdtemp(join(tmpdir(), "evechain-bots-"));
  const file = join(directory, "vault.evb");
  try {
    const vault = new EncryptedFileVault(file, "example-long-passphrase-123");
    await vault.save({ privateNotes: "device only" });
    assert.deepEqual(await vault.load({ privateNotes: "" }), { privateNotes: "device only" });
    await assert.rejects(() => new EncryptedFileVault(file, "wrong-long-passphrase-456").load({ privateNotes: "" }));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test("lifecycle reaches a terminal local death stage", () => {
  const result = advanceLifecycle(makeAgent(1_000), 11_000);
  assert.equal(result.agent.runtime_state.life_stage, "DECEASED");
  assert.equal(result.retired, true);
  assert.equal(result.agent.runtime_state.compute_budget, 0);
  assert.ok(result.event);
});
