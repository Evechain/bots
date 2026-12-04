# Entity and resident-agent lifecycle

## 1. Publish a Bots-enabled Entity

An Entity creator chooses an existing provider and model ID. The provider credentials remain off-chain. Add these namespaced metadata values to the Entity's normal CreateEntity request.

~~~ts
import { EvechainClient, buildEntityBotMetadata } from "../packages/network/src/index.js";

const metadata = buildEntityBotMetadata({
  provider: "openai-compatible",
  modelId: "deepseek-local-9b",
  scope: "REGION",
  directoryVisibility: "PUBLIC",
  spaceId: "spc_existing",
  regionId: "reg_existing",
  policyProfile: "default-v1"
});

await network.createEntity(
  "ent_" + crypto.randomUUID().replaceAll("-", ""),
  "ORGANIZATION",
  "Example Entity",
  null,
  metadata,
  entityControllerSigner
);
~~~

The example values are illustrative. Use real Space and Region IDs returned by the target network. When using REGION scope, include the Region ID. The core Entity creation operation still requires the caller to have the core authority to create an Entity; bots metadata does not grant authority.

A Ghost Entity uses scope GHOST and bots.ghost=true. It remains an ordinary Web4 Entity at the core layer. Directory visibility is opt-in. PRIVATE Entities are not shown in the public selector.

## 2. Entity creator provisions an Agent

Each participant device gets a distinct Agent principal and unique public key. The selected Entity controller must sign RegisterAgent and EnrollAgentKey. The enrollment proof-of-possession is signed by the newly generated device Agent key.

Never create one Entity Agent key and copy the private key onto every participant device. That would make every participant share the same signer identity.

## 3. Participant chooses and grants the Agent

After join, obtain the Person ID and Personal Entity ID from the participant join bootstrap response (or the participant's authorized Web4 Person read). Display the public Entity directory and the permissions requested by the selected Entity.

The participant, as the owner/controller of their Personal Entity, grants exact-scope rights to the Entity Agent and signs AssignAgent. Keep the grant minimal. READ does not imply ACT; ACT does not imply OWN; a grant cannot escape the participant's Personal Entity scope.

~~~ts
import {
  EntityDirectory,
  provisionEntityAgentForDevice
} from "../packages/network/src/index.js";

const directory = new EntityDirectory(network);
const entities = await directory.listPublicEntities({ scope: "REGION", regionId: "reg_existing" });
const selected = entities.find((item) => item.entity.entity_id === chosenEntityId);
if (!selected) throw new Error("The selected Entity is not currently published");

const provisioned = await provisionEntityAgentForDevice({
  network,
  selectedEntity: selected,
  participant: {
    personId,
    personalEntityId,
    participantSigner
  },
  entityControllerSigner,
  profile: {
    displayName: "Mira",
    genderPresentation: "FEMININE",
    pronouns: ["she", "her"],
    biography: "Curious, patient and careful. Learns from the owner's feedback.",
    expectedLifespanMs: 1000 * 60 * 60 * 24 * 365,
    requestedRights: ["READ"],
    allowedEntityActions: []
  }
});

// Save provisioned.privateKeyHex immediately into the encrypted device vault.
// Do not send it to the Entity controller, the model provider or Evechain.
~~~

If the participant is not the Entity controller, they cannot register or enroll an Agent controlled by that Entity. The Entity controller must provision it. The participant only grants the new Agent limited access to the participant's Personal Entity.

## 4. Initialize local Agent v2

Create the local profile from the provisioned device key. The host must store the private key, profile and episodic memory in its encrypted device vault. A mobile host should wrap the storage interface with the operating system's secure key store.

~~~ts
import { createAgent, ResidentAgentEngine } from "../packages/runtime/src/index.js";
import { EncryptedFileVault, DeviceAgentRepository, DeviceMemoryStore } from "../packages/storage/src/index.js";

const vault = new EncryptedFileVault("./private-data/agent-vault.evb", unlockSecret);
const profileStore = new DeviceAgentRepository(vault);
const memoryStore = new DeviceMemoryStore(vault, provisioned.agentId);

const agent = createAgent({
  agentId: provisioned.agentId,
  publicKeyHex: provisioned.publicKeyHex,
  personId,
  personalEntityId,
  selectedEntityId: provisioned.selectedEntityId,
  displayName: "Mira",
  genderPresentation: "FEMININE",
  pronouns: ["she", "her"],
  biography: "Curious, patient and careful.",
  expectedLifespanMs: 1000 * 60 * 60 * 24 * 365
});

const resident = await ResidentAgentEngine.create(agent, memoryStore, profileStore);
const result = await resident.observe({ owner_intent: "Help me organize my week." });
~~~

The step function emits OBSERVE, THINK, UPDATE_SELF, PREDICT and DECIDE events. The returned decision is not permission to execute an arbitrary tool. The device policy layer still validates each proposal.

## 5. Model selection and personalization

An Entity stores provider and model ID, not API credentials. Each local Agent composes its own identity, biography, stable personality, goals, likes, dislikes, fears, local memories and Entity knowledge into the inference context. The same base model can therefore serve many separate Agents without those Agents sharing identity.

This is runtime adaptation and retrieval, not weight fine-tuning. No model checkpoint is retrained by this repository. Remote inference is opt-in because prompt context may leave the device and be processed by the provider.

## 6. Local memory, compaction and recovery

Working memory keeps the active context. Episodic memory stores structured events in the encrypted local journal. Semantic summaries preserve selected patterns while the local store prunes older events. The local event journal remains hash-linked through its last-known root and sequence.

To reconstruct network facts, retrieve the core ledger event pages and call DeviceMemoryStore.restoreCommittedNetworkFacts with the Agent ID and device Agent public key. Only events actually committed to Evechain can be recovered. Private thoughts, raw local messages, local files and unsubmitted plans are not present in core and cannot be reconstructed after deletion.

The runtime does not claim that a pruned local memory is losslessly recoverable. Compaction intentionally discards some local detail.

## 7. Device actions and communication

Register only tools supplied by the host application. DeviceToolHost enforces enabled tool names and the owner policy. Calls, voice messages and message reactions are exposed through DeviceCommunicationAdapter; the host must connect a real platform/provider implementation.

The OS must authorize microphone, notifications, call/telephony, message access and background execution. There is no hidden permission escalation or guarantee of background availability.

## 8. Lifespan and retirement

A host should call updateLifecycle on startup, resume and scheduled foreground opportunities. Lifecycle uses the configured local lifespan to move through ACTIVE, DORMANT, AGING, DYING and DECEASED. DECEASED prevents further cognition locally.

Core v1 has no DECEASED AgentStatus. When the Entity controller wants to retire the network identity, it may submit RevokeAgent under its existing core authority. The history remains in the immutable ledger; a replacement is a newly registered Agent with a new key.
