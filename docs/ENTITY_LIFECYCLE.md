# Entity and resident-agent lifecycle

## 1. Publish a Bots-enabled Entity

An Entity creator chooses an existing provider and model ID. Provider credentials remain off-chain. Add these namespaced metadata values to the normal CreateEntity request.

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

These IDs are illustrative; use actual Space and Region IDs. The core CreateEntity operation still requires authority. Bots metadata does not grant it. A Ghost Entity uses GHOST scope and bots.ghost=true; it is still an ordinary Web4 Entity in core. PRIVATE Entities are not shown in the public directory.

## 2. Entity controller provisions an Agent

Each participant device gets a distinct Agent principal and unique public key. The selected Entity controller signs RegisterAgent and EnrollAgentKey. The enrollment proof is signed by the new device Agent key. Never copy one Agent private key across participant devices.

## 3. Participant chooses and grants the Agent

After participant join, obtain Person ID and Personal Entity ID from the join bootstrap response or an authorized Web4 Person read. Display the public Entity directory and the requested permissions. The participant, as owner/controller of their Personal Entity, grants exact-scope rights to the Agent and signs AssignAgent.

~~~ts
import { EntityDirectory, provisionEntityAgentForDevice } from "../packages/network/src/index.js";

const directory = new EntityDirectory(network);
const entities = await directory.listPublicEntities({ scope: "REGION", regionId: "reg_existing" });
const selected = entities.find((item) => item.entity.entity_id === chosenEntityId);
if (!selected) throw new Error("The selected Entity is not currently published");

const provisioned = await provisionEntityAgentForDevice({
  network,
  selectedEntity: selected,
  participant: { personId, personalEntityId, participantSigner },
  entityControllerSigner,
  deviceKeyStore: keyStore,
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

// The private key was persisted by deviceKeyStore before network registration began.
// Load it only from the encrypted local vault when the resident agent starts.
~~~

If the participant is not the Entity controller, they cannot register or enroll an Agent controlled by that Entity. The Entity controller must provision it. The participant independently grants that Agent limited access to their own Personal Entity.

## 4. Initialize local Agent v2

Create the local profile from the provisioned device key. Store the key, profile and episodic memory in the encrypted device vault. A mobile host should use the operating system secure key store.

~~~ts
import { createAgent, ResidentAgentEngine } from "../packages/runtime/src/index.js";
import {
  EncryptedFileVault, DeviceAgentRepository, DeviceAgentKeyRepository, DeviceMemoryStore
} from "../packages/storage/src/index.js";

const vault = new EncryptedFileVault("./private-data/agent-vault.evb", unlockSecret);
const keyStore = new DeviceAgentKeyRepository(vault);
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
const result = await resident.observe({
  observation: { owner_intent: "Help me organize my week." }
});
~~~

The cognition step emits OBSERVE, THINK, UPDATE_SELF, PREDICT and DECIDE events. A model decision is not permission to execute arbitrary tools; device policy must authorize each proposal.

## 5. Model selection and personalization

An Entity stores provider and model ID, not API credentials. Each Agent composes its own identity, biography, stable personality, goals, likes, dislikes, fears, memories and Entity knowledge into the inference context. The same base model can serve many separate Agents without those Agents sharing an identity.

This is runtime adaptation and retrieval, not weight fine-tuning. This repository does not retrain model weights. Remote inference is opt-in because selected prompt context may leave the device and be processed by the provider.

## 6. Local memory, deletion and recovery

Working memory keeps active context. Episodic memory stores structured events in the encrypted local journal. Semantic summaries preserve selected patterns while the local store prunes older detail. The local journal retains a chain root and sequence across compaction.

When the owner deletes local private memory, ResidentAgentEngine.erasePrivateMemory removes local event details and summaries but retains the latest event root as an anchor. The Agent can continue from the next sequence. The network reconstruction cursor is reset.

Fetch the complete paginated core event history, then call ResidentAgentEngine.rebuildCommittedHistory. It creates local references to network events involving this Agent. This recovers only facts that core committed: registration, key lifecycle, grants, assignments and operations signed by the Agent key. Private thoughts, drafts, unsent messages, local files and unsubmitted plans cannot be reconstructed.

## 7. Device actions and communications

Register only tools supplied by the host application. DeviceToolHost enforces enabled tool names and owner policy, including compute/storage limits. Calls, voice messages and message reactions use DeviceCommunicationAdapter; the host must connect a real platform/provider implementation and show approval for external communication.

The OS must authorize microphone, notifications, calling, messaging and background execution. There is no hidden permission escalation or guarantee that an app can keep running in the background.

## 8. Lifespan and retirement

Call updateLifecycle on startup, resume and available scheduled foreground opportunities. The configured lifespan moves the local Agent through ACTIVE, DORMANT, AGING, DYING and DECEASED. DECEASED stops local cognition.

Core v1 has no DECEASED AgentStatus. An authorized Entity controller can record retirement with RevokeAgent. The revoked Agent and its events remain in the ledger. A replacement is a newly registered Agent with a new key.
