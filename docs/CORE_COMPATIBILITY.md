# Evechain/core compatibility

This document records the protocol contracts Bots currently targets. Evechain/core remains the source of truth; re-check this document whenever the core protocol version changes.

## Web4 identities

A participant is a membership principal. On canonical Web4 networks, a successful participant join creates a Person identity, a Personal Entity and a pending-key Personal Agent. The pending-key Personal Agent does not become an active signer until an independent Ed25519 public key is enrolled with proof of possession.

An Entity is a Person- or Entity-controlled organization, business, DAO, project, group, institution or other workspace. A Web4 Agent is an independently keyed machine principal controlled by a Person or Entity. An Agent cannot own an Entity and cannot self-grant permissions.

Core v1 Agent statuses are PENDING_KEY, ACTIVE, SUSPENDED and REVOKED. Bots' local DECEASED lifecycle state is not a core status.

## Assignments and capabilities

Core AgentAssignment contains assignment_id, entity_id, agent_id, grantor, capability_grant_ids, status, timestamps and version. There is no wallet_id field. Bots therefore assigns an Entity-sponsored Agent to a participant's Personal Entity. A wallet link is only local metadata until a distinct wallet authorization is granted by core.

Capabilities use exact ENTITY resource scopes and four independent rights:

- READ: read the exact Entity scope.
- WRITE: update explicitly permitted Entity metadata/state.
- OWN: manage ownership/lifecycle/delegation subject to current authority.
- ACT: invoke operations allowed by grant constraints.

Core authorization is deny-by-default. An explicit DENY overrides matching ALLOW. An Agent ALLOW grant must be active, scoped to the exact assigned Entity and included in that active AgentAssignment's grant ID set. Grants do not imply each other. An Entity controller cannot create capabilities for itself merely by being the selected model provider.

## Signed operations

Bots sends network mutations through POST /v1/transactions with the same envelope used by the TypeScript SDK:

- request_id
- network_id
- actor_pubkey
- nonce
- timestamp_ms
- signature
- operation

The payload hash is BLAKE3 over canonical JSON bytes of the operation. The actor signs canonical JSON containing actor_pubkey, network_id, nonce, payload_hash, request_id and timestamp_ms. Every actor/network pair needs a durable nonce source. Do not share nonce state across keys.

The operations used by Bots are CreateEntity, RegisterAgent, EnrollAgentKey, GrantCapability, AssignAgent, and, where authorized, RevokeAgent and RevokeAgentAssignment.

The Agent enrollment proof signs canonical JSON with domain vnetwork/agent-key-enrollment/v1 and fields agent_id, key_version, network_id, pop_nonce and public_key_hex. It is a proof made by the new device Agent key. The outer RegisterAgent/EnrollAgentKey operations are signed by the Entity controller.

## Public Entity discovery

Core currently exposes GET /v1/web4/summary as aggregate counts, signed reads at POST /v1/web4/read/entities/{entity_id} and POST /v1/web4/read/persons/{person_id}, plus paginated GET /v1/ledger/events?limit=100&offset=0. It does not expose a public GET /v1/entities directory.

Bots scans bounded ledger pages, reconstructs the latest Entity payload from WEB4_ENTITY_* events and filters for explicit bots.directory_visibility=PUBLIC. A private Entity should not opt into the public directory. Event payloads are network-visible data; never put private data into public Entity metadata.

For strong independent verification, clients should use core ledger proof and replay endpoints. A client-side directory is a convenience index, not a second authority.

## Space, Region and Ghost metadata

Core's non-Web4 SpaceEntity and RegionEntity contain ghost flags and hierarchy fields. Web4 EntityRecord does not currently contain a typed Space ID, Region ID or ghost field. Until a typed Web4 relationship exists, Bots uses bots.scope.kind, bots.scope.space_id, bots.scope.region_id and bots.ghost as directory metadata only. These fields do not alter core authorization, ownership or resource scope.

## Wallet isolation

WalletEntity has its own owner, authorized keys, roles and permissions. Web4 AgentAssignment does not bind an Agent to a Wallet. Creating an Entity Agent or assigning it to a Personal Entity does not grant access to wallet keys, token transfers, drains, signing or key administration.

Any later wallet integration must use the core wallet authorization operations and permissions, preserve key separation, and require user approval for financial operations.

## Core source references

- Evechain/core README and architecture
- docs/web4/WEB4_PROTOCOL_FOUNDATION.md
- docs/final-product/PARTICIPANT_JOINING.md
- crates/vnetwork-types/src/web4.rs
- crates/vnetwork-types/src/operation.rs
- crates/vnetwork-core/src/web4.rs
- crates/vnetwork-api/src/routes/web4.rs
- crates/vnetwork-api/src/routes/ledgers.rs
- sdks/typescript/src/client.ts
- sdks/typescript/src/canonical.ts
