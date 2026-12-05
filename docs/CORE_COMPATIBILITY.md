# Evechain/core compatibility

Evechain/core is the authoritative implementation of the Web4 protocol. Bots consumes its records and APIs; it does not define an independent consensus, authorization system or network ledger.

The current workspace client targets protocol version `vector-network/2.0.0`. A core protocol change must be checked against the server implementation and the tests before updating this compatibility guide.

## 1. Network discovery and compatibility

The workspace client reads:

- `GET /v1/network/info` — network ID, protocol version, Web4-enabled status and optional height.
- `GET /v1/web4/summary` — aggregate Web4 summary.
- `GET /v1/ledger/events?limit=<n>&offset=<n>` — paginated ledger history.
- `POST /v1/web4/read/entities/{entity_id}` — signed, scoped Entity read.
- `POST /v1/web4/read/persons/{person_id}` — signed Person read using the corresponding Personal Entity scope.
- `POST /v1/transactions` — signed network operation submission.

The client rejects an unsupported protocol version, a mismatched configured network ID, and a response that explicitly reports Web4 disabled.

## 2. Principal records

The shared Typescript contracts in this repository model the following core records.

### Person

A participant-linked Person identity includes the participant ID, public key, display name, Personal Entity ID and Personal Agent ID.

### Entity

An Entity record includes its ID, type, name, creator, owner, controller, optional parent Entity, status, string metadata, timestamps and version. Bots-enabled behavior is declared through namespaced metadata; it is not a new core Entity type.

### Agent

The core Agent identity is controlled by a Person or Entity and includes an Agent ID, optional enrolled public key, status, key version and metadata. The core status values represented in the shared types are `PENDING_KEY`, `ACTIVE`, `SUSPENDED` and `REVOKED`.

A device-local lifecycle stage such as `DECEASED` is not a core Agent status and does not itself revoke a network Agent.

### AgentAssignment

An assignment binds an Agent to an Entity, records the grantor and names the capability grant IDs attached to that assignment. The current type has no `wallet_id` field.

### CapabilityGrant

A grant identifies issuer and subject, an exact resource scope, independent rights (`READ`, `WRITE`, `OWN`, `ACT`), an `ALLOW` or `DENY` effect, and operation/time/amount/delegation constraints.

Bots serializes and submits grant and assignment operations; the core implementation decides whether they are valid. Rights do not imply one another. A local tool registration or owner approval is not a core capability grant.

## 3. Signed transaction envelope

Network mutations are submitted to `POST /v1/transactions` using this envelope:

| Field | Purpose |
| --- | --- |
| `request_id` | Unique request identifier |
| `network_id` | Target Evechain network |
| `actor_pubkey` | Public key of the signing principal |
| `nonce` | Actor/network-scoped transaction nonce |
| `timestamp_ms` | Request timestamp in milliseconds |
| `signature` | Ed25519 signature over canonical signing fields |
| `operation` | Operation name and JSON payload |

The operation is encoded as canonical JSON and hashed with BLAKE3. The signing bytes contain `actor_pubkey`, `network_id`, `nonce`, `payload_hash`, `request_id` and `timestamp_ms`, also encoded as canonical JSON. The core validates the signature, nonce, authorization and operation.

The nonce allocator must be durable and atomic for the lifetime and deployment topology of a production signer. The in-memory providers in the SDKs are intended for short-lived use and tests.

## 4. Operations used by the TypeScript workspace

The workspace network client provides convenience methods for:

| Method | Operation | Signing principal |
| --- | --- | --- |
| `createEntity` | `CreateEntity` | Entity creator/controller with core authority |
| `registerAgent` | `RegisterAgent` | Selected Entity controller |
| `enrollAgentKey` | `EnrollAgentKey` | Selected Entity controller, with separate Agent-key proof of possession |
| `grantCapability` | `GrantCapability` | Person or Entity authorized to issue the grant |
| `assignAgent` | `AssignAgent` | Principal with OWN authority over the assignment target |

The TypeScript provisioning helper composes registration, key enrollment, participant capability grant and assignment. It uses the Entity controller signer for the controller-owned operations and the participant signer for the Personal Entity grant and assignment.

The helper persists the device key before submitting network mutations and reports the failed stage. The sequence is not atomic: if a later operation fails, earlier core operations may already have been committed. Integrators must inspect core state and reconcile the partially provisioned Agent rather than assume an automatic rollback.

The current public SDKs expose a narrower set of convenience methods. In v0.0.2 all four support signed Entity creation; Agent lifecycle convenience methods are not yet available with parity across the four language packages.

## 5. Agent key enrollment proof

The device Agent key signs canonical JSON containing:

- `domain`: `vnetwork/agent-key-enrollment/v1`
- `network_id`
- `agent_id`
- `public_key_hex`
- `key_version`
- `pop_nonce`

This proves possession of the new Agent key. It does not authorize the registering Entity controller or the participant grant; those are separate signed core operations.

## 6. Signed Web4 reads

For an Entity-scoped read, the client signs canonical JSON containing the domain `vnetwork/web4/read/v1`, network ID, actor public key, Entity resource scope and timestamp. The request body carries network ID, actor public key, timestamp and signature. Core remains responsible for validating the signature and read authority.

A Person read is authorized against the supplied Personal Entity scope.

## 7. Public Entity discovery

Core does not expose a dedicated Bots directory endpoint in this integration. `EntityDirectory` scans the paginated ledger feed and reconstructs the latest Entity payload from verified `WEB4_ENTITY_*` events. An Entity is listed only when:

- Its latest reconstructed status is `ACTIVE`.
- `bots.schema` is `1`.
- `bots.directory_visibility` is explicitly `PUBLIC`.
- Provider and model identifiers are present.
- The selected scope value is supported and has required Space/Region identifiers.

The scanner validates network ID, event hashes and pagination metadata, and has a bounded maximum event count. Directory output is a convenience index. It does not prove that a selected Entity remains authorized for a later operation; read and mutation authority must be rechecked with core.

## 8. Bots Entity metadata

Core Entity metadata is a string-to-string map. The current keys are:

| Key | Meaning |
| --- | --- |
| `bots.schema` | Metadata convention version; `1` |
| `bots.directory_visibility` | `PUBLIC` or `PRIVATE` |
| `bots.scope.kind` | `NETWORK`, `SPACE`, `REGION` or `GHOST` |
| `bots.scope.space_id` | Optional Space identifier |
| `bots.scope.region_id` | Optional Region identifier |
| `bots.ghost` | String boolean |
| `bots.model.provider` | Model provider identifier |
| `bots.model.id` | Existing model identifier |
| `bots.model.profile` | Agent adaptation profile |
| `bots.agent_policy` | Policy profile identifier |

SDK helpers default directory visibility to `PRIVATE`. A public listing is explicit opt-in. These values are discovery/configuration metadata, not credentials or permission grants.

The current Web4 Entity type does not contain typed Space ID, Region ID or ghost fields. Bots metadata for those values remains a directory hint and must not be treated as a core authorization relationship.

## 9. Wallet isolation

A Personal Entity assignment does not grant wallet ownership or wallet permissions. Wallet keys, authorized signers, balances and transfer rules belong to the separate core wallet system.

The current mobile action allowlist does not expose wallet signing, token transfer, drain, spend or private-key operations. Any future Wallet integration must use the core wallet authorization protocol and a separately reviewed signing/approval boundary.

## 10. Compatibility maintenance

When updating this document, verify the contracts against the matching Evechain/core revision, especially:

- Web4 record definitions and status transitions.
- Transaction operation payloads and signature encoding.
- Agent key enrollment proof domain and fields.
- Assignment/grant scope and authorization checks.
- Ledger pagination and event hash verification.
- Signed-read payloads and resource-scope rules.

Do not infer a core capability from a Bots type or helper alone.
