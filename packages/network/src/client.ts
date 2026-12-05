import { blake3Hex, canonicalJsonBytes, verifyLedgerEvent, createId } from "../../shared/src/canonical.js";
import type { CapabilityGrant, LedgerEvent, LedgerEventPage, NetworkInfo, NetworkSigner, PrincipalRef } from "../../shared/src/types.js";
import type { NonceProvider } from "./nonce.js";
export const SUPPORTED_PROTOCOL_VERSION = "vector-network/2.0.0";
export type NetworkOperation = { op: string; payload: Record<string, unknown> };
export interface Web4ReadRequest { network_id: string; actor_pubkey: string; timestamp_ms: number; signature: string }
export class EvechainApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message); this.name = "EvechainApiError";
  }
}
export class EvechainClient {
  private connectedInfo: NetworkInfo | null = null;
  constructor(
    readonly baseUrl: string, private readonly nonceProvider: NonceProvider,
    private readonly fetcher: typeof fetch = fetch, private readonly expectedNetworkId?: string,
  ) {
    if (!/^https?:\/\//i.test(baseUrl)) throw new Error("Evechain API URL must use http or https");
  }
  private url(route: string): string { return this.baseUrl.replace(/\/+$/, "") + route; }
  private async request<T>(route: string, init?: RequestInit): Promise<T> {
    const response = await this.fetcher(this.url(route), {
      ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
    const body = await response.json().catch(() => null) as unknown;
    if (!response.ok) {
      const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
      throw new EvechainApiError(
        typeof record.message === "string" ? record.message : "Evechain API request failed",
        response.status, typeof record.code === "string" ? record.code : undefined, body,
      );
    }
    return body as T;
  }
  async connect(): Promise<NetworkInfo> {
    const info = await this.request<NetworkInfo>("/v1/network/info");
    if (!info.network_id || !info.protocol_version) throw new Error("Core returned incomplete network identity");
    if (info.protocol_version !== SUPPORTED_PROTOCOL_VERSION) {
      throw new Error("Unsupported Evechain protocol version: " + info.protocol_version);
    }
    if (this.expectedNetworkId && info.network_id !== this.expectedNetworkId) {
      throw new Error("Connected network ID differs from the configured network");
    }
    if (info.web4_enabled === false) throw new Error("This network does not have Web4 enabled");
    this.connectedInfo = info;
    return info;
  }
  async networkInfo(): Promise<NetworkInfo> { return this.connectedInfo ?? this.connect(); }
  async web4Summary(): Promise<Record<string, unknown>> { return this.request<Record<string, unknown>>("/v1/web4/summary"); }
  async submitOperation(operation: NetworkOperation, signer: NetworkSigner): Promise<Record<string, unknown>> {
    const info = await this.networkInfo();
    const actor = signer.public_key_hex.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(actor)) throw new Error("Signer must expose a 32-byte Ed25519 public key");
    const requestId = createId("req");
    const nonce = await this.nonceProvider.reserve(info.network_id, actor, 1);
    const timestamp = Date.now();
    const payloadHash = blake3Hex(canonicalJsonBytes(operation));
    const signingBytes = canonicalJsonBytes({
      actor_pubkey: actor, network_id: info.network_id, nonce,
      payload_hash: payloadHash, request_id: requestId, timestamp_ms: timestamp,
    });
    const signature = await signer.sign(signingBytes);
    return this.request<Record<string, unknown>>("/v1/transactions", {
      method: "POST",
      body: JSON.stringify({
        request_id: requestId, network_id: info.network_id, actor_pubkey: actor,
        nonce, timestamp_ms: timestamp, signature, operation,
      }),
    });
  }
  createEntity(entityId: string, entityType: string, name: string, parentEntityId: string | null, metadata: Record<string, string>, signer: NetworkSigner): Promise<Record<string, unknown>> {
    return this.submitOperation({
      op: "CreateEntity",
      payload: { entity_id: entityId, entity_type: entityType, name, parent_entity_id: parentEntityId, metadata },
    }, signer);
  }
  registerAgent(agentId: string, controller: PrincipalRef, metadata: Record<string, string>, signer: NetworkSigner): Promise<Record<string, unknown>> {
    return this.submitOperation({ op: "RegisterAgent", payload: { agent_id: agentId, controller, metadata } }, signer);
  }
  enrollAgentKey(agentId: string, publicKeyHex: string, popNonce: string, popSignature: string, signer: NetworkSigner): Promise<Record<string, unknown>> {
    return this.submitOperation({
      op: "EnrollAgentKey",
      payload: { agent_id: agentId, public_key_hex: publicKeyHex, pop_nonce: popNonce, pop_signature: popSignature },
    }, signer);
  }
  grantCapability(grant: CapabilityGrant, signer: NetworkSigner): Promise<Record<string, unknown>> {
    const order: Record<CapabilityGrant["rights"][number], number> = { READ: 0, WRITE: 1, OWN: 2, ACT: 3 };
    const normalized: CapabilityGrant = {
      ...grant,
      rights: [...new Set(grant.rights)].sort((a, b) => order[a] - order[b]),
      constraints: { ...grant.constraints, allowed_operations: [...new Set(grant.constraints.allowed_operations)].sort() },
    };
    return this.submitOperation({ op: "GrantCapability", payload: { grant: normalized } }, signer);
  }
  assignAgent(assignmentId: string, entityId: string, agentId: string, grantIds: string[], signer: NetworkSigner, expiresAtMs: number | null = null): Promise<Record<string, unknown>> {
    return this.submitOperation({
      op: "AssignAgent",
      payload: {
        assignment_id: assignmentId, entity_id: entityId, agent_id: agentId,
        capability_grant_ids: [...new Set(grantIds)].sort(), expires_at_ms: expiresAtMs,
      },
    }, signer);
  }
  async ledgerEventsPage(limit = 500, offset = 0): Promise<LedgerEventPage> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RangeError("Ledger page size must be between 1 and 1000");
    if (!Number.isInteger(offset) || offset < 0) throw new RangeError("Ledger offset must be non-negative");
    return this.request<LedgerEventPage>("/v1/ledger/events?limit=" + limit + "&offset=" + offset);
  }
  async allLedgerEvents(pageSize = 1000, maxEvents = 100_000): Promise<LedgerEvent[]> {
    if (!Number.isSafeInteger(maxEvents) || maxEvents < 0) {
      throw new RangeError("maxEvents must be a non-negative safe integer");
    }
    const info = await this.networkInfo();
    const events: LedgerEvent[] = [];
    let offset = 0;
    for (;;) {
      const page = await this.ledgerEventsPage(pageSize, offset);
      if (page.network_id !== info.network_id) {
        throw new Error("Core returned a ledger page for a different network");
      }
      if (!Array.isArray(page.events)
        || !Number.isSafeInteger(page.offset) || page.offset !== offset
        || page.limit !== pageSize
        || !Number.isSafeInteger(page.total) || page.total < 0
        || !Number.isSafeInteger(page.count) || page.count !== page.events.length
        || page.events.length > pageSize) {
        throw new Error("Core returned inconsistent ledger pagination metadata");
      }
      if (page.events.some((event) => event.network_id !== info.network_id)) {
        throw new Error("Core returned an event belonging to a different network");
      }
      if (events.length + page.events.length > maxEvents) {
        throw new Error("Ledger scan exceeded configured maxEvents safety limit");
      }
      events.push(...page.events);

      if (page.has_more !== (page.next_offset !== null)) {
        throw new Error("Core returned inconsistent ledger continuation metadata");
      }
      if (!page.has_more) break;
      if (!Number.isSafeInteger(page.next_offset) || page.next_offset === null
        || page.next_offset <= offset || page.next_offset !== offset + page.count) {
        throw new Error("Core returned a non-advancing or inconsistent pagination cursor");
      }
      offset = page.next_offset;
    }
    events.sort((a, b) => a.sequence - b.sequence);
    for (const event of events) {
      if (!verifyLedgerEvent(event)) throw new Error("Core returned a ledger event with an invalid event or payload hash");
    }
    return events;
  }
  private async signedWeb4Read(resourceEntityId: string, signer: NetworkSigner): Promise<Web4ReadRequest> {
    const info = await this.networkInfo();
    const timestamp = Date.now();
    const actor = signer.public_key_hex.toLowerCase();
    const scope = { resource_kind: "ENTITY", resource_id: resourceEntityId };
    const signingBytes = canonicalJsonBytes({
      actor_pubkey: actor, domain: "vnetwork/web4/read/v1",
      network_id: info.network_id, resource_scope: scope, timestamp_ms: timestamp,
    });
    return {
      network_id: info.network_id, actor_pubkey: actor,
      timestamp_ms: timestamp, signature: await signer.sign(signingBytes),
    };
  }
  async readEntity(entityId: string, signer: NetworkSigner): Promise<Record<string, unknown>> {
    const authorization = await this.signedWeb4Read(entityId, signer);
    return this.request<Record<string, unknown>>("/v1/web4/read/entities/" + encodeURIComponent(entityId), {
      method: "POST", body: JSON.stringify(authorization),
    });
  }
  async readPerson(personId: string, personalEntityId: string, signer: NetworkSigner): Promise<Record<string, unknown>> {
    const authorization = await this.signedWeb4Read(personalEntityId, signer);
    return this.request<Record<string, unknown>>("/v1/web4/read/persons/" + encodeURIComponent(personId), {
      method: "POST", body: JSON.stringify(authorization),
    });
  }
}
