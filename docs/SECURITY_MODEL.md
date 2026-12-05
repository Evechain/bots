# Security and permission model

## Trust boundaries

The model provider is untrusted for authorization. Model output is a proposal, not an executable command. Core is authoritative for network principals, grants, assignments, transaction validation and finality. The device is authoritative for local private memory and enabled hardware capabilities.

The Agent private key is generated and retained on the participant device. Enrollment sends only its public key and proof of possession. The Entity controller signs Agent registration/key-enrollment operations; the Agent key signs only the enrollment proof and subsequent operations explicitly authorized by core.

## Risk levels

Sensitive tool names receive a protected minimum classification regardless of the risk label returned by the model:

| Tool family | Minimum risk |
| --- | --- |
| wallet.*, identity.*, permissions.*, keys.*, network.sign | CRITICAL |
| external.call*, external.message*, private.export*, device.erase | CRITICAL |
| filesystem.delete* | CRITICAL |
| filesystem.write*, browser.submit* | HIGH |
| Other registered tools | Host-declared classification |

All risk levels require owner approval by default. A host may explicitly enable unattended LOW-risk actions, but this is an opt-in policy setting; MEDIUM defaults to approval and HIGH/CRITICAL always require fresh approval bound to the exact proposal ID and proposal-content hash. Unknown or malformed risk labels are denied. Device compute and storage estimates are checked against local limits.

The device UI should show tool, exact target/resource, arguments, reason, estimated impact and expiry. Approval should never be reused for modified arguments.

### Approval trust boundary

The shared policy engine validates approval freshness and binds it to the complete action proposal, but it trusts the host application to create an approval record only after an authenticated owner confirmation. The library does not authenticate a device user or independently verify an approval signature. A host integration must connect its approval callback to a trusted OS/user-authentication flow and must never construct `approved: true` from model output, network data or a background process. This approval is not a substitute for Evechain/core transaction signatures.


## Wallet and network authority

An Agent assigned to a Personal Entity does not gain authority over a Wallet. Network financial operations must pass through core signed transaction validation and relevant wallet permissions. A model cannot sign. The Agent runtime must not place participant or wallet private keys in prompts.

Capabilities are exact-scope and deny-by-default. READ, WRITE, OWN and ACT do not imply each other. An active Agent ALLOW must be attached to its active assignment for the exact matching Entity scope. Explicit DENY always wins.

## Local privacy and remote inference

The Node file vault uses scrypt to derive an AES-256-GCM key and authenticates encrypted data. This protects data at rest while locked; it cannot protect a compromised or unlocked device. Mobile apps should use NativeSecureVault backed by iOS Keychain, Android Keystore or another secure OS service.

Local memory is not uploaded merely because an Entity selected a remote model. Remote inference requires explicit opt-in because prompt context may be processed off-device. The host should explain which provider receives prompts and apply its data-retention terms.

## Memory deletion and ledger reconstruction

Local private thoughts and experiences are not replicated to the network by default. When local memory is erased, the event root is retained as a chain anchor and private event details/summaries are removed. The reconstruction cursor resets. A full scan of Evechain ledger events then rebuilds local references to committed Agent-related events and actions.

Recovery includes only data actually committed: registration, key lifecycle, assignments, capabilities and transactions signed by the Agent. It cannot recover private thoughts, conversations, drafts, preferences or device activity that were never committed. Local deletion is not a network-history deletion.

## Lifecycle

The local DECEASED stage stops local cognition and tools. An authorized Entity controller may revoke the core Agent identity. Revocation preserves immutable ledger history and does not erase private device data; the participant controls local deletion separately.

## Mobile platform restrictions

NativeSecureVault, DevicePermissionBroker and DeviceBackgroundScheduler are host bridge contracts. The mobile application must implement them with native APIs and request user permission. The library cannot bypass iOS/Android permission prompts, app sandboxing, call controls or background execution restrictions. Voice calling and messaging also need a configured service adapter.
