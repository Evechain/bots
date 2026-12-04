import { randomUUID } from "node:crypto";
import type {
  CapabilityGrant, EntityManifest, NetworkSigner, PrincipalRef, Web4Right,
} from "../../shared/src/types.js";
import { EvechainClient } from "./client.js";
import { agentEnrollmentBytes, createEd25519Keypair, type DeviceKeypair } from "./signers.js";

export interface ParticipantBinding {
  personId: string;
  personalEntityId: string;
  participantSigner: NetworkSigner;
}
export interface EntityAgentProfile {
  displayName: string;
  genderPresentation: "FEMININE" | "MASCULINE" | "ANDROGYNOUS" | "UNSPECIFIED";
  pronouns: string[];
  biography: string;
  expectedLifespanMs: number;
  requestedRights: Web4Right[];
  allowedEntityActions?: string[];
  walletId?: string;
}
export interface DeviceAgentKeyStore {
  persist(agentId: string, record: { public_key_hex: string; private_key_hex: string }): Promise<void>;
}

export class EntityAgentProvisioningError extends Error {
  constructor(
    readonly agentId: string,
    readonly failedStage: string,
    readonly originalError: unknown,
  ) {
    const detail = originalError instanceof Error ? originalError.message : "unknown failure";
    super("Entity Agent provisioning failed at " + failedStage + " for " + agentId + ": " + detail);
    this.name = "EntityAgentProvisioningError";
  }
}

export interface ProvisionedDeviceAgent {
  agentId: string;
  publicKeyHex: string;
  assignmentId: string;
  grantIds: string[];
  selectedEntityId: string;
  personalEntityId: string;
  walletId?: string;
  keyCustody: "DEVICE_ONLY";
}
function makeId(prefix: string): string { return prefix + "_" + randomUUID().replace(/-/g, ""); }

/**
 * Entity controller registers and enrolls one independently keyed Agent per participant device.
 * Participant grants the Agent capabilities on their Personal Entity and assigns it there.
 */
export async function provisionEntityAgentForDevice(input: {
  network: EvechainClient;
  selectedEntity: EntityManifest;
  participant: ParticipantBinding;
  entityControllerSigner: NetworkSigner;
  profile: EntityAgentProfile;
  deviceKeyStore: DeviceAgentKeyStore;
  deviceKey?: DeviceKeypair;
}): Promise<ProvisionedDeviceAgent> {
  const { network, selectedEntity, participant, profile } = input;
  if (selectedEntity.entity.status !== "ACTIVE") throw new Error("Cannot join a suspended or revoked Entity");
  if (!profile.displayName.trim()) throw new Error("Agent display name is required");
  if (!Number.isFinite(profile.expectedLifespanMs) || profile.expectedLifespanMs <= 0) {
    throw new RangeError("Agent lifespan must be positive");
  }
  const rights = [...new Set(profile.requestedRights)];
  if (rights.length === 0) throw new Error("Participant must explicitly select at least one capability");
  const deviceKey = input.deviceKey ?? createEd25519Keypair();
  const agentId = makeId("agt");
  const createdAt = Date.now();
  let stage = "PERSIST_DEVICE_KEY";

  try {
    // Persist before the first network mutation so partial failures are resumable.
    await input.deviceKeyStore.persist(agentId, {
      public_key_hex: deviceKey.public_key_hex,
      private_key_hex: deviceKey.private_key_hex,
    });

    const controller: PrincipalRef = { kind: "ENTITY", id: selectedEntity.entity.entity_id };
    stage = "REGISTER_AGENT";
    await network.registerAgent(agentId, controller, {
      "bots.runtime": "agent-v2",
      "bots.identity.display_name": profile.displayName,
      "bots.identity.gender_presentation": profile.genderPresentation,
      "bots.identity.pronouns": profile.pronouns.join(","),
      "bots.identity.profile": "device-local",
      "bots.model.provider": selectedEntity.model.provider,
      "bots.model.id": selectedEntity.model.model_id,
      "bots.lifespan_ms": String(profile.expectedLifespanMs),
      "bots.device_resident": "true",
    }, input.entityControllerSigner);

    stage = "ENROLL_AGENT_KEY";
    const networkId = (await network.networkInfo()).network_id;
    const popNonce = randomUUID();
    const popBytes = agentEnrollmentBytes(networkId, agentId, deviceKey.public_key_hex, 1, popNonce);
    const popSignature = await deviceKey.sign(popBytes);
    await network.enrollAgentKey(
      agentId, deviceKey.public_key_hex, popNonce, popSignature, input.entityControllerSigner,
    );

    stage = "GRANT_CAPABILITY";
    const grantId = makeId("grt");
    const grant: CapabilityGrant = {
      grant_id: grantId,
      issuer: { kind: "PERSON", id: participant.personId },
      subject: { kind: "AGENT", id: agentId },
      scope: { resource_kind: "ENTITY", resource_id: participant.personalEntityId },
      rights,
      effect: "ALLOW",
      constraints: {
        allowed_operations: [...new Set(profile.allowedEntityActions ?? [])].sort(),
        not_before_ms: createdAt,
        expires_at_ms: null,
        max_amount_per_operation: null,
        allow_delegation: false,
      },
      parent_grant_id: null,
      delegation_depth: 0,
      created_at_ms: createdAt,
      revoked_at_ms: null,
    };
    await network.grantCapability(grant, participant.participantSigner);

    stage = "ASSIGN_AGENT";
    const assignmentId = makeId("asn");
    await network.assignAgent(
      assignmentId, participant.personalEntityId, agentId, [grantId], participant.participantSigner,
    );

    return {
      agentId,
      publicKeyHex: deviceKey.public_key_hex,
      assignmentId,
      grantIds: [grantId],
      selectedEntityId: selectedEntity.entity.entity_id,
      personalEntityId: participant.personalEntityId,
      ...(profile.walletId ? { walletId: profile.walletId } : {}),
      keyCustody: "DEVICE_ONLY",
    };
  } catch (error) {
    throw new EntityAgentProvisioningError(agentId, stage, error);
  }
}

/** Metadata to include when creating a Bots-enabled Entity with Evechain/core CreateEntity. */
export function buildEntityBotMetadata(input: {
  provider: string; modelId: string;
  scope: "NETWORK" | "SPACE" | "REGION" | "GHOST";
  directoryVisibility: "PUBLIC" | "PRIVATE";
  spaceId?: string; regionId?: string; ghost?: boolean; policyProfile?: string;
}): Record<string, string> {
  if (!input.provider.trim() || !input.modelId.trim()) {
    throw new Error("Entity must select an existing model provider and model ID");
  }
  if (input.scope === "SPACE" && !input.spaceId) throw new Error("SPACE scope requires spaceId");
  if (input.scope === "REGION" && !input.regionId) throw new Error("REGION scope requires regionId");
  const metadata: Record<string, string> = {
    "bots.schema": "1",
    "bots.directory_visibility": input.directoryVisibility,
    "bots.scope.kind": input.scope,
    "bots.ghost": String(input.ghost === true || input.scope === "GHOST"),
    "bots.model.provider": input.provider,
    "bots.model.id": input.modelId,
    "bots.model.profile": "entity-adaptation-v1",
    "bots.agent_policy": input.policyProfile ?? "default-v1",
  };
  if (input.spaceId) metadata["bots.scope.space_id"] = input.spaceId;
  if (input.regionId) metadata["bots.scope.region_id"] = input.regionId;
  return metadata;
}
