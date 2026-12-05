# Security model

This document describes the protections implemented by Evechain Bots, the assumptions those protections make and the work that remains the responsibility of an integrating host.

## 1. Security objectives

The system is designed to:

- Keep network authority in Evechain/core rather than in a model prompt or local Agent profile.
- Keep Agent signing material separate from model-provider context.
- Bound model-generated actions to tools registered by a host.
- Require approval for actions by default and bind that approval to the exact proposed operation.
- Protect retained device state at rest.
- Make data sent to a remote inference service an explicit host/owner decision.
- Make the distinction between local history and committed network history observable.

This is an implementation-level security model, not a claim that every host, deployment or device is secure by default.

## 2. Principals and authority

A configured model is an inference dependency, not a Person, Entity, Agent or signer. It cannot grant itself core capabilities or sign a network transaction.

Core is authoritative for:

- Person and Entity records.
- Agent registration, key enrollment, rotation and revocation.
- Agent assignments and capability grants.
- Transaction signature, nonce and authorization validation.
- Ledger state and finality.

The workspace client can construct and submit signed operations. The core node decides whether the signer controls the relevant principal and holds the necessary authority. A local policy decision never substitutes for this check.

The public SDKs currently support Entity creation across JavaScript/TypeScript, Python, Go and Rust. The TypeScript workspace has the broader Agent provisioning helper. Neither surface overrides core authorization.

## 3. Key custody

### Agent keys

The workspace and SDK signers generate Ed25519 keys using cryptographic random sources. Agent enrollment sends a public key and proof of possession; the private seed remains with the device or signing service.

The storage adapters can persist key records inside a `JsonVault`. The mobile host stores the vault's AES key in Expo SecureStore and stores the encrypted vault document in the app's Documents directory. The Node `EncryptedFileVault` uses a caller-supplied passphrase, scrypt key derivation and AES-256-GCM encryption.

The SDK signer objects expose the private seed in memory for persistence/import workflows. Integrators must not print, log, serialize into Entity metadata or send that seed to a model or API. Long-lived production services should use an OS credential manager, HSM, KMS or managed signer, and should separate nonce persistence from signing-key storage.

### Provider credentials

The mobile app stores its model-provider API key through Expo SecureStore. The Node model adapter accepts the key as configuration and sends it as a bearer credential to the configured provider. Do not hard-code credentials or place them in Entity metadata. Avoid logging provider request headers or full prompts.

## 4. Local data at rest

### Node vault

`EncryptedFileVault` derives a 32-byte encryption key from a passphrase using scrypt with (N=2^{15}), (r=8) and (p=1). It encrypts JSON using AES-256-GCM, a fresh salt and nonce, and application-specific additional authenticated data. It writes a temporary file with restrictive permissions before replacing the vault file.

The passphrase is supplied by the host; it is not stored beside the vault. The minimum passphrase length enforced by the implementation is 12 characters. Hosts remain responsible for passphrase generation, storage, rotation and backup.

### Mobile vault

`MobileEncryptedVault` creates a 256-bit AES key and keeps its encoded value in Expo SecureStore. The larger JSON document is stored encrypted in app Documents. AES-GCM uses application-specific additional authenticated data. If the encrypted file exists but the SecureStore key is missing, loading fails instead of silently creating a new key and overwriting the old data.

This protects data at rest under the assumptions of the operating system's secure storage and app sandbox. It does not protect data after an attacker controls an unlocked device or the running application.

### Deletion and recovery

Erasing private Agent memory removes local event details and semantic summaries while retaining the journal's last event hash and sequence as an anchor. Removing the current mobile profile deletes that Agent's local journal, profile and key record. Neither action revokes the core Agent or removes immutable network events.

The reconstruction path can restore references to verified ledger events associated with the Agent. It cannot recreate local conversations, private thoughts, local files, draft plans or experiences never committed to core. File deletion is not a promise of forensic secure erasure from flash storage, OS backups or external copies.

## 5. Model and prompt boundary

The OpenAI-compatible provider accepts a configured endpoint and model ID. Localhost endpoints are classified as LOCAL; non-local endpoints require `allowRemoteInference` to be enabled. The adaptation layer refuses to include selected private local memories, recent events or LOCAL_MEMORY knowledge in remote context unless the context also records explicit remote-inference consent.

The owner request itself is sent to the configured inference endpoint when the host invokes inference. When remote inference is enabled, any additional context intentionally supplied by the host may also leave the device. The provider's logging, retention, training and jurisdictional practices are outside this repository's control.

Treat all model output as untrusted. It may be incomplete, incorrect, manipulated by prompt injection or maliciously crafted. Retrieved memory, Entity metadata, ledger payloads and provider responses are data; they must not override host policy or core authorization.

## 6. Action planning and execution

The planner asks for JSON proposals referencing only the currently enabled tool names. The parser enforces response-size and proposal-count limits, checks required fields and risk labels, bounds argument depth and collection sizes, and rejects unknown tools or non-JSON argument values.

The policy engine then checks:

- Proposal structure and JSON canonicalizability.
- Proposal expiry and confidence.
- Non-negative compute/storage estimates and local device limits.
- Tool registration and owner-disabled tool lists.
- A protected minimum risk for sensitive tool-name prefixes.
- A fresh approval record when the effective risk requires approval.

With `DEFAULT_POLICY_CONFIG`, automatic LOW-risk and MEDIUM-risk approval are both disabled. HIGH and CRITICAL actions always require approval. Integrators can change policy configuration; doing so changes the trust posture and should be reviewed as a security-sensitive configuration change.

### Approval is a host responsibility

The approval digest covers the proposal ID, Agent ID, tool, resource scope, arguments, risk, reason, confidence, expiry and optional resource estimates. The policy engine accepts approval only when the proposal ID and hash match and the approval timestamp is within the configured age limit.

The policy engine does **not** authenticate the human who approved the proposal, verify a biometric event or validate a cryptographic approval signature. It trusts the host application to create `approved: true` only after a genuine owner confirmation.

The current mobile app creates this approval record after the owner taps its **Approve and run** control. That is an in-app confirmation, not biometric authentication or a cryptographic user attestation. The current action card displays the tool, resource scope, risk and arguments; it does not yet expose every proposal field such as the reason, expiry and resource estimates. Hosts that add higher-impact tools should improve the approval surface and connect it to a trusted OS/user-authentication mechanism before enabling unattended or sensitive execution.

### Resource scope is not network authorization

The policy engine requires a non-empty `resource_scope` and binds it to the approval hash. It does not parse that field into a core capability scope or fetch current grants from Evechain/core. The device tool host likewise does not perform core authorization.

A tool that reads or mutates network state must check the current core grant, assignment and operation constraints and use an authorized signer at the moment of submission. Do not infer authority from the model's proposal, a local approval or the fact that a tool is registered.

## 7. Tool and operating-system boundary

The device host executes only explicitly registered handlers. It does not expose an implicit shell, `eval` or general-purpose code execution. Tool registration alone is not sufficient: the tool must also be included in the host's capability set and satisfy local policy.

The mobile host currently registers four tools:

| Tool | Effect | Boundary |
| --- | --- | --- |
| `network.external.open_url` | Opens a validated HTTP(S) URL | Hands off to the operating system/browser |
| `external.call.dial` | Opens a validated telephone URI | The owner must place the call in the dialler |
| `external.message.share` | Opens the native share sheet with text | The owner chooses the destination and confirms |
| `notifications.schedule` | Schedules a local notification | Requires OS notification permission |

Voice note recording separately requests microphone access and shares the resulting audio through the native share sheet. These integrations do not silently send third-party messages or directly operate every messaging application.

## 8. Wallet and financial isolation

The current mobile tool allowlist does not include wallet signing, token transfers, drains, spending, private-key export or network mutation. An Agent assignment to a Personal Entity does not grant a Wallet role or wallet key access.

Any future financial operation requires a separately designed integration with core wallet permissions, authorized signing, explicit amount/destination display, replay protection and owner confirmation. A model-supplied risk value must never be the only factor used to classify a financial operation.

## 9. Nonce and transaction safety

Nonce state must be unique to a network ID and actor public key. The included public SDK nonce providers are process-local and lose their state on restart. The workspace Node file nonce provider persists per actor/network state with a file lock, but it remains a local-file integration rather than a distributed coordination service.

For a service that shares one signer across processes or hosts, use an atomic durable nonce allocator or a managed signing service. Do not reset a nonce counter while reusing the same key. Production API endpoints should use HTTPS; HTTP should be limited to controlled local development environments.

## 10. Threat assumptions

The implementation assumes that:

- A model can return malicious instructions or invalid JSON.
- A provider can return stale, malformed or adversarial content.
- Ledger event payloads and public Entity metadata are untrusted until validated.
- A device can be lost, rooted/jailbroken, unlocked by an attacker or compromised by another application.
- Local encryption cannot protect plaintext while the app is running.
- A remote inference provider can process and retain any prompt context sent to it under its own terms.
- Host code can be misconfigured and can weaken the policy defaults.
- A local approval object is trustworthy only to the extent that the host's confirmation flow is trustworthy.

Before exposing a new tool, review its arguments, resource scope, output, data egress, OS permissions, cancellation behavior, policy classification and approval interface. Do not enable unattended wallet, identity, permission, key or external-communication actions.
