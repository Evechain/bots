# Entity setup and Agent lifecycle

This guide separates three operations that are often grouped together but have different owners and security requirements:

1. Creating a Web4 Entity.
2. Provisioning an Entity-controlled Agent and granting it limited access to a participant's Personal Entity.
3. Creating and running that Agent's device-local runtime.

Evechain/core remains authoritative for the network operations. The current mobile screen implements only the third operation's local-profile portion; it does not yet execute the complete on-chain provisioning sequence.

## 1. Create a Bots-enabled Entity

An Entity is a normal Web4 Entity. Bots behavior is described by string metadata. Use the published SDK for the signed `CreateEntity` operation, or the TypeScript workspace client when working inside this repository.

Example using the workspace helper:

```ts
import {
  EvechainClient,
  buildEntityBotMetadata,
} from "../packages/network/src/index.js";
import { MemoryNonceProvider } from "../packages/network/src/signers.js";

const network = new EvechainClient(
  process.env.EVECHAIN_API_URL!,
  new MemoryNonceProvider(),
  fetch,
  process.env.EVECHAIN_NETWORK_ID,
);

const metadata = buildEntityBotMetadata({
  provider: "openai-compatible",
  modelId: "your-existing-provider-model-id",
  scope: "REGION",
  spaceId: "spc_existing",
  regionId: "reg_existing",
  directoryVisibility: "PUBLIC",
  policyProfile: "default-v1",
});

await network.createEntity(
  "ent_" + crypto.randomUUID().replaceAll("-", ""),
  "ORGANIZATION",
  "Example Entity",
  null,
  metadata,
  entityControllerSigner,
);
```

Use actual existing Space and Region IDs. The Entity creator must hold the authority required by core. Provider credentials do not belong in metadata. Set directory visibility to `PUBLIC` only when the Entity is intended to appear in the public Bots directory.

The published SDKs also create ordinary Entities with Bots metadata; see [SDKs](SDKs.md).

## 2. Discover a public Entity

The TypeScript workspace's `EntityDirectory` reconstructs public manifests from verified core ledger events:

```ts
import { EntityDirectory } from "../packages/network/src/index.js";

const directory = new EntityDirectory(network);
const entities = await directory.listPublicEntities({
  scope: "REGION",
  regionId: "reg_existing",
});

const selectedEntity = entities.find(
  (item) => item.entity.entity_id === chosenEntityId,
);

if (!selectedEntity) {
  throw new Error("The selected Entity is not currently listed as public and active.");
}
```

This directory is a discovery index. It is not a grant, membership check or guarantee that a later operation will be authorized. Core must validate the relevant transaction at submission time.

## 3. Provision an Entity-controlled Agent

The workspace helper `provisionEntityAgentForDevice` coordinates the two authorities involved:

- The selected Entity controller signs Agent registration and key enrollment.
- The participant signs the capability grant and assignment on their own Personal Entity.
- The device creates and retains the Agent signing key.

A distinct Agent principal/key is generated for each device. Never copy the Entity controller's private key to a participant device.

```ts
import {
  provisionEntityAgentForDevice,
  type DeviceAgentKeyStore,
} from "../packages/network/src/index.js";
import { DeviceAgentKeyRepository } from "../packages/storage/src/index.js";

const deviceKeyStore: DeviceAgentKeyStore =
  new DeviceAgentKeyRepository(vault);

const provisioned = await provisionEntityAgentForDevice({
  network,
  selectedEntity,
  participant: {
    personId,
    personalEntityId,
    participantSigner,
  },
  entityControllerSigner,
  deviceKeyStore,
  profile: {
    displayName: "Mira",
    genderPresentation: "FEMININE",
    pronouns: ["she", "her"],
    biography: "Careful, curious and useful to the owner.",
    expectedLifespanMs: 1000 * 60 * 60 * 24 * 365,
    requestedRights: ["READ"],
    allowedEntityActions: [],
  },
});

console.log({
  agentId: provisioned.agentId,
  assignmentId: provisioned.assignmentId,
  keyCustody: provisioned.keyCustody,
});
```

The helper:

1. Validates the selected Entity is active and the profile is usable.
2. Generates or accepts a device Agent keypair and persists it before the first network mutation.
3. Has the Entity controller submit `RegisterAgent`.
4. Produces a proof-of-possession signature from the new Agent key and has the Entity controller submit `EnrollAgentKey`.
5. Has the participant submit an ALLOW capability grant for the Agent on the participant's Personal Entity.
6. Has the participant submit `AssignAgent` for that Personal Entity with the grant ID attached.

The participant is granting access to their Personal Entity, not to the selected Entity or a Wallet. The actual rights and operation constraints must be chosen deliberately. Request only the minimum authority required.

### Partial failure handling

This sequence contains multiple network transactions and is not atomic. The key is persisted first so it is available if a later stage fails. If the helper throws `EntityAgentProvisioningError`, inspect its `agentId`, `failedStage` and `originalError`, then read core state before retrying. Do not blindly re-run registration, key enrollment, grants or assignment; a preceding stage may already have committed.

The helper does not revoke or roll back already committed core operations.

## 4. Initialize the local Agent runtime

Once provisioning has returned a device Agent ID and public key, create the runtime profile and bind it to local encrypted memory:

```ts
import { createAgent, ResidentAgentEngine } from "../packages/runtime/src/index.js";
import {
  DeviceAgentRepository,
  DeviceMemoryStore,
  EncryptedFileVault,
} from "../packages/storage/src/index.js";

const vault = new EncryptedFileVault(
  "./private-data/agent-vault.evb",
  unlockSecret,
);
const profiles = new DeviceAgentRepository(vault);
const memory = new DeviceMemoryStore(vault, provisioned.agentId);

const agent = createAgent({
  agentId: provisioned.agentId,
  publicKeyHex: provisioned.publicKeyHex,
  personId,
  personalEntityId,
  selectedEntityId: provisioned.selectedEntityId,
  displayName: "Mira",
  genderPresentation: "FEMININE",
  pronouns: ["she", "her"],
  biography: "Careful, curious and useful to the owner.",
  expectedLifespanMs: 1000 * 60 * 60 * 24 * 365,
});

const resident = await ResidentAgentEngine.create(
  agent,
  memory,
  profiles,
);

const result = await resident.observe({
  observation: { type: "OWNER_REQUEST", text: "Help me organize my week." },
});
```

The device key repository and Agent profile repository can share the same vault. For mobile, use the OS-backed vault implementation supplied by the host rather than a Node passphrase file.

## 5. Runtime, inference and action planning

The runtime records structured OBSERVE, THINK, UPDATE_SELF, PREDICT and DECIDE events and updates local Agent state. The model adapter separately assembles identity, personality, goals and selected memory into an OpenAI-compatible request. The planner can turn a model response into structured action proposals for a host's registered tools.

A model decision is not a permission. The host must check its allowlist, local capabilities, budgets, expiry, policy and approval requirements. Network writes must also be authorized and signed by the relevant core principal immediately before submission.

## 6. Current mobile behavior

The Expo app can:

- Discover public Entities from the ledger.
- Generate and persist an Ed25519 key on the device.
- Create a local Agent profile and encrypted journal.
- Chat with the configured model, record local events and display structured action proposals.
- Hand off a URL, phone number or text to the operating system and schedule local reminders.

Its **Create a resident Agent** screen currently asks for Person, Personal Entity and selected Entity IDs and creates a local profile. It does not call `provisionEntityAgentForDevice`, does not sign `RegisterAgent` or `EnrollAgentKey`, and does not submit the participant's grant or assignment. The screen labels the profile local-only/pending. Do not describe this mobile path as completed on-chain enrollment.

## 7. Wallet and retirement boundaries

The selected Agent's optional `walletId` is local context only. Agent assignment does not grant Wallet ownership, signing, transfers, drains or spending authority.

Local lifecycle stages (ACTIVE, DORMANT, AGING, DYING and DECEASED) are runtime state. Core Agent statuses are separate. DECEASED does not revoke a core Agent; network retirement requires an authorized core revocation operation. Revoking a network Agent does not erase the participant's local private memory.
