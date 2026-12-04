# Security and permission model

## Trust boundaries

The model provider is untrusted for authorization. Model output is a proposal, not an executable command. Core is authoritative for network principals, grants, assignments, operation validation and finality. The device is authoritative for local private memory and enabled hardware capabilities.

The Agent private key must be device-generated, encrypted at rest and never shared with the Entity creator or model provider. The outer network operations are signed by the principal who owns the relevant authority; the Agent enrollment proof is signed by the device Agent key.

## Risk levels

Bots policy raises sensitive tool names to at least their protected risk classification even if a model labels them LOW:

| Tool family | Minimum risk |
| --- | --- |
| wallet.*, identity.*, permissions.*, keys.*, network.sign | CRITICAL |
| external.call*, external.message*, private.export*, device.erase | CRITICAL |
| filesystem.delete* | CRITICAL |
| filesystem.write*, browser.submit* | HIGH |
| Other registered tools | The host's declared classification |

LOW risk may run unattended only when the owner enables it and the tool is registered. MEDIUM defaults to approval. HIGH and CRITICAL require a fresh owner approval bound to the exact proposal ID. Unknown tools are denied.

The device UI should show the tool, exact target/resource, arguments, why the Agent proposed it, estimated impact, expiry and whether it changes network state. Approval should not be reused for a modified proposal.

## Wallet and network authority

An Agent assigned to a participant Personal Entity does not gain authority over a Wallet. Network financial operations must pass through core signed transaction validation and the relevant wallet permissions. A model cannot sign. The Agent runtime must not store participant or wallet private keys in prompts.

The capability API is exact-scope and deny-by-default. Do not widen a grant to wildcard scope or assume that READ, WRITE, OWN and ACT imply each other. A capability grant must be active and attached to the Agent's active assignment for the matching Entity.

## Local privacy and remote inference

The encrypted file vault uses scrypt to derive an AES-256-GCM key and authenticates the encrypted payload. This protects data at rest while the device is locked; it cannot protect the runtime from a compromised or unlocked device. Mobile applications should use native keychain/keystore implementations behind the same vault interface.

Local memory must not be uploaded merely because the Entity selected a remote model. Remote inference requires explicit consent and should send only the context needed for the current task. The host must explain which provider receives prompts and apply that provider's retention terms.

## Memory deletion and ledger reconstruction

Local private thoughts and experiences are not replicated to the network by default. When local memory is deleted, only committed network events remain recoverable through the Evechain ledger. This includes verifiable network actions and identity/assignment/grant events; it does not include conversations, plans, preferences or device activity that were never committed.

## Lifecycle

The local Deceased stage stops further local Agent activity. An authorized Entity controller may revoke its core Agent identity. Deletion of local encrypted memory does not delete immutable core history, and revoking a core Agent does not erase private device data; the owner controls local deletion separately.
