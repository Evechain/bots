import type { EntityManifest, EntityRecord, EntityScopeKind, LedgerEvent } from "../../shared/src/types.js";
import { verifyLedgerEvent } from "../../shared/src/canonical.js";
import { EvechainClient } from "./client.js";

export const EntityMetadataKeys = {
  visibility: "bots.directory_visibility", scope: "bots.scope.kind",
  space: "bots.scope.space_id", region: "bots.scope.region_id",
  ghost: "bots.ghost", provider: "bots.model.provider", model: "bots.model.id",
  profile: "bots.model.profile", policy: "bots.agent_policy", schema: "bots.schema",
} as const;
function entityFromEvent(event: LedgerEvent): EntityRecord | null {
  const payload = event.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const entity = (payload as Record<string, unknown>).entity;
  if (!entity || typeof entity !== "object" || Array.isArray(entity)) return null;
  const record = entity as EntityRecord;
  if (typeof record.entity_id !== "string" || !record.metadata) return null;
  return record;
}
export function latestEntityRecords(events: LedgerEvent[]): Map<string, EntityRecord> {
  const records = new Map<string, EntityRecord>();
  for (const event of [...events].sort((a, b) => a.sequence - b.sequence)) {
    if (!verifyLedgerEvent(event) || !event.operation.startsWith("WEB4_ENTITY_")) continue;
    const record = entityFromEvent(event);
    if (record) records.set(record.entity_id, record);
  }
  return records;
}
export function toEntityManifest(entity: EntityRecord): EntityManifest | null {
  const metadata = entity.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  if (metadata[EntityMetadataKeys.visibility] !== "PUBLIC" || entity.status !== "ACTIVE") return null;
  if (metadata[EntityMetadataKeys.schema] !== "1") return null;
  const provider = metadata[EntityMetadataKeys.provider]?.trim();
  const modelId = metadata[EntityMetadataKeys.model]?.trim();
  if (!provider || !modelId) return null;

  const requestedScope = metadata[EntityMetadataKeys.scope] ?? "NETWORK";
  const kinds: readonly EntityScopeKind[] = ["NETWORK", "SPACE", "REGION", "GHOST"];
  if (!kinds.includes(requestedScope as EntityScopeKind)) return null;
  const scopeKind = requestedScope as EntityScopeKind;
  const spaceId = metadata[EntityMetadataKeys.space]?.trim();
  const regionId = metadata[EntityMetadataKeys.region]?.trim();
  const modelProfile = metadata[EntityMetadataKeys.profile]?.trim();
  if (scopeKind === "SPACE" && !spaceId) return null;
  if (scopeKind === "REGION" && !regionId) return null;

  const ghostValue = metadata[EntityMetadataKeys.ghost] ?? (scopeKind === "GHOST" ? "true" : "false");
  if (ghostValue !== "true" && ghostValue !== "false") return null;
  const ghost = ghostValue === "true" || scopeKind === "GHOST";
  return {
    schema: 1,
    entity,
    directory_visibility: "PUBLIC",
    scope: {
      kind: ghost ? "GHOST" : scopeKind,
      ...(spaceId ? { space_id: spaceId } : {}),
      ...(regionId ? { region_id: regionId } : {}),
      ghost,
    },
    model: {
      provider,
      model_id: modelId,
      ...(modelProfile ? { profile: modelProfile } : {}),
    },
    policy_profile: metadata[EntityMetadataKeys.policy]?.trim() || "default-v1",
  };
}
export class EntityDirectory {
  constructor(private readonly network: EvechainClient) {}
  async listPublicEntities(options: {
    scope?: EntityScopeKind; spaceId?: string; regionId?: string; maxEvents?: number;
  } = {}): Promise<EntityManifest[]> {
    const events = await this.network.allLedgerEvents(1000, options.maxEvents ?? 100_000);
    const manifests: EntityManifest[] = [];
    for (const entity of latestEntityRecords(events).values()) {
      const manifest = toEntityManifest(entity);
      if (!manifest) continue;
      if (options.scope && manifest.scope.kind !== options.scope) continue;
      if (options.spaceId && manifest.scope.space_id !== options.spaceId) continue;
      if (options.regionId && manifest.scope.region_id !== options.regionId) continue;
      manifests.push(manifest);
    }
    return manifests.sort((a, b) => a.entity.name.localeCompare(b.entity.name));
  }
  async getEntity(entityId: string): Promise<EntityRecord | null> {
    const events = await this.network.allLedgerEvents(1000);
    return latestEntityRecords(events).get(entityId) ?? null;
  }
}
