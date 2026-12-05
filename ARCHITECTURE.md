# Architecture

This document describes the implementation in this repository as it exists today. Evechain/core remains the authority for network state and authorization; this repository supplies Agent execution, device integration and developer-facing clients.

## 1. System boundary

Evechain Bots is not a ledger, consensus implementation, wallet or model-training service. It connects a device-resident Agent runtime to Evechain Web4 records and transactions.

```text
                         Evechain/core
       Persons · Entities · Agents · grants · assignments
          transaction validation · ledger · finality
                            ▲
                            │ signed requests / verified reads
                            │
       ┌────────────────────┴─────────────────────┐
       │            Evechain Bots                  │
       │                                           │
       │  network client     SDK packages          │
       │  Agent runtime      model adapters        │
       │  policy + tools     encrypted local state │
       └────────────────────┬─────────────────────┘
                            │
                   Device / application host
             keys · UI approval · OS permissions · I/O
```

A locally generated Agent profile is not, by itself, a core Agent identity. Core accepts network mutations only when the correct principal signs the transaction and has the required authority.

## 2. Repository components

| Component | Implementation |
| --- | --- |
| `packages/shared` | Shared record types, Agent state types, canonical JSON encoding, BLAKE3 helpers, secure identifier source and core ledger-event hash verification |
| `packages/network` | `EvechainClient`, signed transactions and reads, nonce interfaces, paginated ledger scanning, Entity manifest reconstruction and Agent provisioning |
| `packages/runtime` | Agent initialization and state transitions, attention scoring, feedback adaptation, lifecycle transitions, local policy evaluation and `ResidentAgentEngine` |
| `packages/models` | OpenAI-compatible chat-completions provider, prompt/context construction, structured action-plan instruction and response parsing |
| `packages/storage` | Node encrypted file vault, generic JSON vault contract, local Agent profiles and key records, event journal, compaction and committed-event references |
| `packages/device` | Explicit tool registration, capability checks, policy-gated execution and communication/native-storage adapter contracts |
| `apps/mobile` | Expo host that composes the workspace runtime, secure storage, model adapter, device tools and platform integrations |
| `sdks/*` | Independently packaged JavaScript/TypeScript, Python, Go and Rust transaction clients |

The packages under `packages/` are private workspace modules. The published registry packages are the four projects under `sdks/`.

## 3. Authority and principal model

The protocol types consumed by Bots include:

- **Person** — participant identity associated with a network membership.
- **Entity** — person- or entity-controlled workspace, organization or other Web4 principal.
- **Agent** — independently keyed machine principal controlled by a Person or Entity.
- **AgentAssignment** — association of an Agent with an Entity and the set of capability grants attached to that assignment.
- **CapabilityGrant** — a scoped ALLOW or DENY carrying independent READ, WRITE, OWN and ACT rights and operation/time constraints.

Bots does not create alternative authority rules. The network remains responsible for deciding whether a signed transaction, assignment or grant is valid. In particular:

- An Agent does not become its own controller by choosing a model.
- A key-enrollment proof does not replace the Entity controller's authorization to register/enroll the Agent.
- The participant independently authorizes capabilities and assignment on their Personal Entity.
- An Agent assigned to a Personal Entity does not thereby control a Wallet.
- Device policy approval is not a substitute for a core grant, transaction signature or wallet permission.

See [Core compatibility](docs/CORE_COMPATIBILITY.md) for the protocol records and operations used by the client.

## 4. Network integration

The workspace client targets protocol `vector-network/2.0.0`. On connection it reads `GET /v1/network/info` and checks the protocol version, optional expected network ID and Web4-enabled flag.

The transaction client submits to `POST /v1/transactions`. The signing envelope contains:

- `request_id`
- `network_id`
- `actor_pubkey`
- `nonce`
- `timestamp_ms`
- `signature`
- `operation`

The operation is encoded as canonical JSON and hashed with BLAKE3. The actor signs the canonical envelope fields including the payload hash. Nonces must be maintained independently for each network ID and actor public key. The workspace provides an in-memory nonce provider for tests and a file-backed nonce provider for Node-capable hosts; mobile and public SDK adapters need storage appropriate to their host.

The client also supports the Web4 summary, signed Entity and Person reads, and the paginated ledger event endpoint. Ledger scans check the returned network ID, pagination metadata and event/payload hashes before returning an ordered result.

### Public Entity directory

Core does not provide a Bots-specific public Entity directory endpoint. `EntityDirectory` reconstructs an index from the core ledger event feed:

1. Read pages from `GET /v1/ledger/events`.
2. Check the page network and pagination boundaries.
3. Verify each event and payload hash.
4. Apply the latest valid `WEB4_ENTITY_*` event carrying an Entity payload for each Entity ID.
5. Accept only active Entities whose metadata explicitly opts in with `bots.directory_visibility=PUBLIC`, schema `1`, and usable provider/model identifiers.

This is a client-side discovery view, not a second source of truth or a substitute for core authorization and proof verification. Private Entities are excluded unless their metadata explicitly changes.

## 5. Entity metadata convention

Core Entity metadata is a string-to-string map. Bots uses the following namespace:

| Key | Meaning |
| --- | --- |
| `bots.schema` | Metadata contract version; currently `1` |
| `bots.directory_visibility` | `PUBLIC` or `PRIVATE`; SDK helpers default to `PRIVATE` |
| `bots.scope.kind` | `NETWORK`, `SPACE`, `REGION` or `GHOST` |
| `bots.scope.space_id` | Optional existing Space ID |
| `bots.scope.region_id` | Optional existing Region ID |
| `bots.ghost` | String boolean |
| `bots.model.provider` | Provider adapter identifier |
| `bots.model.id` | Model identifier understood by the selected provider |
| `bots.model.profile` | Adaptation profile label |
| `bots.agent_policy` | Policy profile label |

These values describe how Bots should discover and configure an Entity. Space and Region IDs are metadata hints in the current Web4 Entity contract; they do not create typed core references, alter authorization scopes or establish an additional hierarchy. A GHOST scope is still an ordinary Web4 Entity with Bots metadata.

Never put API keys, signing seeds, private memories or other secrets in Entity metadata.

## 6. Agent state and runtime

The `AgentV2` record contains the local Agent ID and public key, Person and Entity references, display/personality data, intrinsic drives, goals, feature vectors, a self-model, runtime budgets/lifecycle state and memory roots.

### State transition step

`agentStep` is a deterministic state-transition function. Given an observation, it:

1. Appends an OBSERVE event.
2. Vectorizes the observation using a BLAKE3 token-hash representation.
3. Updates behavior, memory and prediction vectors and self-model metrics.
4. Scores attention from urgency, novelty, goal relevance, prediction error and threat signals.
5. Emits THINK, UPDATE_SELF and PREDICT events.
6. Produces a structured DECIDE event and returns a QUERY, REFLECT or REST decision.

The vectors are runtime feature representations, not embeddings generated by a neural model. The state step itself does not call an inference provider, execute a tool or submit a core transaction. Model inference and tool planning are separate components.

### Feedback and lifecycle

`learnFromFeedback` records LIKE, DISLIKE, FEAR or NEUTRAL feedback and updates local preference/trait values. `reflectOnHistory` adjusts local stability, confidence and caution from recent event data. These are explicit state updates; they do not train or fine-tune the underlying model weights.

The local lifecycle moves through ACTIVE, DORMANT, AGING, DYING and DECEASED based on elapsed time and inactivity. DECEASED is a local runtime state, not a core AgentStatus. Core v1 uses PENDING_KEY, ACTIVE, SUSPENDED and REVOKED. Network retirement must use the core-authorized revocation flow.

`ResidentAgentEngine` serializes operations, appends generated events to the memory store, updates the local profile and can restore local references to committed network events.

## 7. Model adapter and structured planning

The current provider implementation speaks an OpenAI-compatible `/chat/completions` interface. Its configuration identifies the provider, model ID, base URL, optional API key and whether remote inference is permitted.

`buildAgentMessages` assembles the Agent identity, personality, drives, goals, selected Entity knowledge, recent events and retrieved local summaries into model context. When a provider is remote, selected private local memory and recent events are withheld unless the context carries explicit remote-inference consent. The owner request itself is sent to the configured provider when inference is invoked.

The planner instructs the model to return JSON proposals naming only enabled tools. The parser bounds response size, proposal count, argument depth and collection size, rejects unknown tools and invalid risk labels, and creates expiring proposal records. The model's declared risk is not trusted as the sole classifier: the policy engine raises protected tool families to a minimum risk.

This is prompt/context adaptation and retrieval over an existing model. Bots does not download model weights, fine-tune a checkpoint or operate a training pipeline.

## 8. Device tools and policy

The host registers each tool by name and provides its handler. There is no implicit shell, `eval` or general-purpose arbitrary-code tool. A tool must be registered and included in the device capability set.

The shared policy engine checks proposal shape, JSON-compatible arguments, expiry, confidence, resource estimates, tool availability, owner-disabled tools and device budgets. Protected tool prefixes receive minimum risk levels. With the default configuration, LOW and MEDIUM proposals require approval; HIGH and CRITICAL proposals always require approval.

Approval is bound to the proposal ID and hash of the proposal fields, so changing the target or arguments invalidates the previous approval. The policy engine trusts the host to create an approval record only after an owner confirmation. It does not authenticate a device user, verify a biometric event or verify an approval signature. Hosts requiring stronger assurance must implement that boundary.

The local policy engine does not fetch or validate live core grants. A future or external tool that mutates network state must perform core authorization and use a core-authorized signer immediately before submission. The current mobile allowlist contains only URL hand-off, dialler hand-off, share-sheet hand-off and local notifications; it exposes no wallet signing, transfers or network mutations.

## 9. Storage and recovery

### Node-capable hosts

`EncryptedFileVault` derives a 256-bit key from a passphrase with scrypt and encrypts the JSON vault using AES-256-GCM with a fixed application AAD value. It writes a temporary file with restrictive permissions before replacing the vault. The passphrase is supplied by the host; the vault does not retrieve or manage an OS credential itself.

### Mobile host

`MobileEncryptedVault` stores a generated AES key in Expo SecureStore and stores the encrypted vault document in the app's Documents directory. It uses AES-GCM with application-specific additional authenticated data. If the encrypted file exists but its SecureStore key is missing, the vault fails closed rather than silently overwriting the data.

### Memory journal

The local journal contains a per-Agent sequence, event hash chain, current root, semantic summaries and a network-history cursor. Appends validate the event hash, sequence and parent. Compaction removes older event details while retaining a summary and anchor root. Erasing private memory removes local event details and summaries while retaining the current journal anchor.

A full ledger scan can create local NETWORK_EVENT_REFERENCE entries for verified events associated with the Agent. It cannot recreate private conversations, unsubmitted plans, device files or other experiences that were never committed to core. Local deletion does not delete immutable network history or revoke a network Agent.

## 10. Mobile host behavior

The Expo app composes the shared runtime and provider code. It can discover public Entities, create a device-local profile and key, chat with the selected model, ask the model for an allowlisted action plan, present approval controls, record a voice note, speak a reply, open a URL or dialler, share content and schedule a local notification.

The current screen's Agent creation path is explicitly local-only: it creates the key, profile and local engine but does not invoke the on-chain provisioning helper. Person, Personal Entity and selected Entity IDs are entered or selected in the app; the local creation path does not establish their authority.

The background task performs local lifecycle reconciliation and memory compaction only. It does not call the model, run pending tools or act as a continuously executing daemon. iOS and Android decide when deferrable work runs.

## 11. Public SDK surface

The four packages under `sdks/` are independent clients, not language ports of the full runtime.

| Capability | JavaScript / TypeScript | Python | Go | Rust |
| --- | --- | --- | --- | --- |
| Ed25519 signer | Yes | Yes | Yes | Yes |
| Network/protocol check | Yes | Yes | Yes | Yes |
| Signed `CreateEntity` | Yes | Yes | Yes | Yes |
| Bots Entity metadata helper | Yes | Yes | Yes | Yes |
| Process-local nonce provider | Yes | Yes | Yes | Yes |
| Public Agent lifecycle and resident runtime API | Not yet | Not yet | Not yet | Not yet |

JavaScript and Python also expose generic signed-operation submission. The public Go and Rust clients currently expose Entity creation as their transaction operation. All included nonce implementations are process-local; applications with persistent identities must supply durable nonce storage.

## 12. Explicit non-goals and current limits

- Bots does not implement Evechain consensus, ledger storage or finality.
- The model provider is not an Agent principal and is not trusted to authorize actions.
- Runtime vectorization and feedback are not model-weight training.
- The current public SDKs are not full cross-language Agent lifecycle SDKs.
- The current mobile Agent creation screen does not enroll an Agent on-chain.
- Mobile background maintenance is opportunistic, not continuous.
- The current mobile tool set does not provide wallet access, transfers or general network writes.
- Reconstructing committed network references cannot recover private local-only history.

These boundaries are intentional parts of the current system contract, not implicit promises of unfinished functionality.
