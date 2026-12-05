# Architecture

## 1. Authority boundaries

Evechain/core is authoritative for Persons, Entities, Agents, assignments, capability grants, signed operations, nonces, finality and immutable network events. Bots consumes and submits the existing protocol. It does not emulate consensus or create a shadow ledger.

The core Web4 records relevant to this repository are:

- EntityRecord: entity ID, type, name, creator, owner, controller, optional parent Entity, status, string metadata, timestamps and version.
- AgentIdentity: Agent ID, controller, optional public key, status, key version, key-rotation history, timestamps and metadata.
- AgentAssignment: Agent ID assigned to one Entity, grantor, capability grant IDs, status, timestamps and version.
- CapabilityGrant: exact resource scope, subject, issuer, READ/WRITE/OWN/ACT rights, ALLOW/DENY effect and constraints.
- PersonIdentity: participant-linked Person with personal Entity and personal Agent references.

The Agent's on-chain principal identity is its independently enrolled public key and Agent ID. Its device-resident identity is reconstructed from its local identity seed, event history, self-model and retained memory roots. A model provider is never the Agent principal.

## 2. Entity metadata contract

Core EntityRecord metadata is a string-to-string map. Bots uses these namespaced keys:

| Key | Meaning |
| --- | --- |
| bots.schema | Metadata contract version, currently 1 |
| bots.directory_visibility | PUBLIC or PRIVATE; listing is opt-in |
| bots.scope.kind | NETWORK, SPACE, REGION or GHOST |
| bots.scope.space_id | Existing Space ID, if applicable |
| bots.scope.region_id | Existing Region ID, if applicable |
| bots.ghost | true for a ghost/dormant Entity |
| bots.model.provider | Provider adapter identifier |
| bots.model.id | Existing model ID |
| bots.model.profile | Entity adaptation profile |
| bots.agent_policy | Versioned policy profile |

Never store API keys, model credentials, device private keys, private user memory or sensitive participant data in Entity metadata. Core currently supports parent_entity_id between Entities; Space and Region IDs in Bots metadata are directory hints until core adds typed references.

## 3. Participant selection and binding

A canonical Web4 participant join creates the participant's Person, Personal Entity and pending-key Personal Agent. It does not automatically grant an Entity-sponsored Agent or make a personal agent active.

The selection flow is:

1. Fetch paginated ledger event pages from the core API.
2. Reconstruct the latest Entity state from WEB4_ENTITY_CREATE and later WEB4_ENTITY_* events carrying an Entity payload.
3. Display only active Entities whose metadata explicitly says bots.directory_visibility=PUBLIC.
4. The participant chooses an Entity and reviews its scope, model provider/model ID and requested permissions.
5. The device creates an independent Ed25519 Agent keypair and signs the core Agent key-enrollment proof.
6. The Entity controller registers an Agent controlled by that Entity and enrolls the participant device's public key. The private key never leaves the device.
7. The participant, as owner/controller of their Personal Entity, grants the Agent exact ENTITY-scoped capabilities and submits AssignAgent for their Personal Entity.

Core requires OWN authority over an Entity to create an assignment to it. The Entity controller authorizes agent creation and key enrollment. The participant independently controls grants on their Personal Entity. Neither side receives the other's private key.

Wallet boundary: the assignment target is person.personal_entity_id, not a wallet. The wallet subsystem has separate keys and permissions. A wallet ID can be associated locally for context, but transfers, drains, signing and wallet key management remain unavailable until a separate core wallet authorization flow explicitly grants them and the user approves the operation.

## 4. Agent v2 runtime

The small cognition loop is:

    OBSERVE -> COMPRESS -> UPDATE_SELF -> PREDICT -> SCORE_GOALS
      -> DECIDE -> POLICY_CHECK -> ACT_OR_REQUEST_APPROVAL -> RECORD_OUTCOME

The AgentV2 state includes identity vector, event root, self-model root, memory roots, personality, drives, goals, attention budget, compute budget, affect/preferences and lifecycle.

Thoughts are structured events. Natural-language text is an optional presentation from the model adapter; it is not the source of truth for identity, permission or network state. This is practical recursive state estimation and self-modeling, not a claim of subjective consciousness.

## 5. Memory and reconstruction

Three tiers are local:

- Working memory: bounded recent events and active context.
- Episodic memory: encrypted, hash-linked event history.
- Semantic memory: encrypted summaries and learned preference patterns.

Compaction records a checkpoint and prunes low-value local content according to the participant's retention policy. The local history is intentionally prunable.

After local deletion, the runtime can query core ledger events and rebuild committed facts such as Agent registration, key enrollment/rotation/revocation, assignments, capability grants/revocations and committed operations. It cannot rebuild private thoughts, unsubmitted plans, unsent messages, local files or unrecorded experiences. Event hashes and ledger proofs should be checked when authoritative verification is needed.

## 6. Model adaptation

An Entity selects provider and model ID. Every Agent then composes its own identity prompt, stable personality, local memory retrieval, learned preferences, active goals and Entity-specific knowledge around that provider.

This is runtime conditioning and retrieval, not parameter fine-tuning. Shared base weights can serve many differently identified agents without copying model weights to every device. A future actual LoRA/fine-tuning service would require a distinct consent, dataset provenance, compute and model-version system.

## 7. Device execution and safety

The host registers named tools explicitly. There is no ambient shell or arbitrary code execution. Before executing a proposal, the current local host checks tool registration, local device capability, the proposal's resource-scope field, device budgets, expiry, risk level and approval hash. This host does not independently query Evechain/core for live capability grants. Any future tool that mutates network state must verify the current core grant/assignment and use a core-authorized signing flow immediately before submitting the operation; the local policy decision alone is not network authorization.

All risk levels require owner approval by default. A host may explicitly opt in to unattended LOW-risk work. MEDIUM/HIGH/CRITICAL work is approval-gated according to policy, and sensitive operations remain approval-required regardless of a model-supplied risk label. Financial operations, identity/permission changes, signing, destructive device operations, outbound calls/messages and private-data exports require explicit owner approval. The current mobile allowlist does not expose wallet signing, transfers or network mutation tools.

Voice and messaging are adapters. The host must request microphone, notification, calling and messaging privileges using its platform APIs.

## 8. Lifecycle

Local lifespan can move an Agent through ACTIVE, DORMANT, AGING, DYING and DECEASED. A device that is offline cannot run a timer; the local lifecycle reconciles at the next unlock/start. DECEASED stops local cognition and tool calls.

Core v1 does not define a DECEASED AgentStatus. An authorized Entity controller can record final network retirement with RevokeAgent. The revoked Agent record and historical events remain in the ledger. A later agent is a new principal with a new key and identity, not a resurrection with copied credentials.
