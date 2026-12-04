# Evechain Bots — Entity Agents for Web4

Evechain Bots is the Entity-agent provisioning and device-resident runtime repository for the Evechain network. It connects the Entity, Person, Agent, assignment and capability model enforced by Evechain/core to persistent, personalized agents that run on participant devices.

Web4 is the whole Evechain network. Bots does not create a second identity system, ledger, consensus layer or parallel network.

## What this repository provides

- Entity creator workflows for publishing a Bots-enabled Entity and selecting an existing AI model/provider.
- Entity-scoped agent provisioning with a unique device-generated Ed25519 key per participant device.
- An opt-in Entity directory reconstructed from append-only core ledger events.
- Participant-side selection and binding of an Entity-sponsored Agent to the participant's Personal Entity.
- Agent v2: event-driven self-modeling, prediction, attention, goals, learned preferences and personality.
- Local encrypted memory with pruning and semantic compaction.
- Device capability adapters and deny-by-default action authorization.
- Replaceable OpenAI-compatible inference providers.
- Interfaces for voice calls, voice messages, notifications and message reactions.
- Local lifespan and retirement state.

The base model is an inference engine, not the agent's identity. An agent has its own Agent ID, key, name, personality, goals, memories and evolving self-model.

## Important protocol boundaries

1. Core is authoritative. Network mutations use signed operations through the existing transaction/consensus path. Bots never writes directly into ledger state.
2. Core v1 AgentAssignment binds an Agent to an Entity, not directly to a Wallet. The first implementation binds the selected Entity's Agent to the participant's Personal Entity. A wallet ID can be stored as a local reference, but this never grants wallet spending, signing, key-management or transfer authority.
3. Core Web4 EntityRecord has no typed Space, Region or Ghost field. Bots stores directory classification in namespaced Entity metadata. Those values are discoverability hints, not new core authorization relationships.
4. Core currently exposes a public summary and paginated ledger events, but no public Entity-list endpoint. The Entity directory derives opt-in public manifests from entity events and only lists active Entities that declare public visibility.
5. Memory pruning can remove local private history. Evechain ledger events can reconstruct committed network facts and actions, not private thoughts, drafts, local files, unsent messages or sensory experiences that were never committed.
6. Entity model adaptation in this runtime means identity conditioning, scoped retrieval, preference learning and prompt/context composition. It does not change the provider's model weights or perform LoRA/gradient fine-tuning.
7. Core v1 Agent status supports PENDING_KEY, ACTIVE, SUSPENDED and REVOKED. DECEASED is a local lifecycle state; a controller can record network retirement with the existing RevokeAgent operation.
8. Device calls, microphone, notifications, messaging, contacts and background execution depend on the host application and operating-system permissions. Bots exposes interfaces; it cannot bypass device sandboxing or permission prompts.

## Repository structure

- packages/shared — protocol types, canonical JSON, event and identity models.
- packages/network — core-compatible client, Entity directory, onboarding and device key handling.
- packages/runtime — Agent v2 cognition, self-model, learning, policy and lifespan.
- packages/storage — local encrypted vault and bounded/prunable memory.
- packages/models — model provider abstraction and Entity identity adaptation.
- packages/device — host capabilities, task execution and communication-channel interfaces.
- docs — core integration, Entity lifecycle and security model.
- tests — deterministic runtime and policy regression tests.

## Requirements and development

Use Node.js 22 or newer.

    npm install
    npm run check

Copy .env.example into a private local environment. Keep API credentials, participant keys, agent keys, vault passphrases and memory files outside Git.

The host must supply:
- an authorized participant signer for participant-side grant and assignment operations;
- an authorized Entity controller signer for Entity-controlled agent registration and key enrollment;
- a durable nonce provider per network and signing key;
- a local encrypted vault and user-controlled unlock secret;
- an inference provider;
- explicit device capabilities and user-approval UI.

## Typical lifecycle

1. The Entity creator creates an Entity in Evechain/core using CreateEntity. The metadata declares Bots directory visibility, classification, model provider/model ID and policy profile. No provider credential is stored on-chain.
2. The Entity controller registers a distinct Agent controlled by that Entity.
3. The participant device creates a fresh Agent keypair. The private key stays on the device.
4. The Entity controller enrolls the public key with a proof-of-possession signature from that device key.
5. The participant chooses the Entity, reviews its requested permissions, creates an exact-scope capability grant to that Agent, then assigns that Agent to the participant's Personal Entity.
6. The device stores the agent profile, encrypted private memory, self-model, local key and optional wallet reference.
7. The runtime observes, reflects, predicts and proposes work. The policy engine checks local device capabilities and on-chain capability constraints before actions run. Sensitive tasks wait for explicit approval.

See docs/ENTITY_LIFECYCLE.md and docs/CORE_COMPATIBILITY.md for exact contracts.

## Model identity and disclosure

An Entity may select DeepSeek, Llama, Qwen or another supported model through a local or remote OpenAI-compatible inference endpoint. The agent must not present the model vendor or checkpoint as its personal identity. It should introduce itself by its own agent identity and describe its configured model accurately when directly asked about technical provenance.

Remote inference is opt-in. When enabled, the prompt and selected context are sent to that inference provider. The provider's data-handling terms apply. Local device memory remains local unless the host explicitly exports it.

## Security

Read SECURITY.md and docs/SECURITY_MODEL.md before connecting tools or a public network. Never place private keys, vault secrets or model credentials in Entity metadata, prompts, logs, analytics or source control. Unknown tools and unlisted actions are denied by default.
