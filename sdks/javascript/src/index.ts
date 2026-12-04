import * as ed25519 from "@noble/ed25519";
import { sha512 } from "@noble/hashes/sha2.js";
import { blake3 } from "@noble/hashes/blake3.js";

ed25519.hashes.sha512Async = async (message) => Uint8Array.from(sha512(message));

export const SUPPORTED_PROTOCOL_VERSION = "vector-network/2.0.0";
export type EntityType = "PERSONAL" | "ORGANIZATION" | "BUSINESS" | "DAO" | "PROJECT" | "GROUP" | "INSTITUTION" | "OTHER";
export type JsonObject = Record<string, unknown>;
export interface NetworkInfo { network_id: string; protocol_version: string; web4_enabled?: boolean; profile?: string; height?: number }
export interface NetworkSigner { public_key_hex: string; sign(message: Uint8Array): string | Promise<string> }
export interface NonceProvider { reserve(networkId: string, actorPublicKey: string, minimumNextNonce?: number): Promise<number> }
export interface CreateEntityInput {
  name: string; entityType: EntityType; signer: NetworkSigner;
  entityId?: string; parentEntityId?: string | null; metadata?: Record<string, string>;
}
export interface ClientOptions { baseUrl: string; expectedNetworkId?: string; fetcher?: typeof fetch; nonceProvider?: NonceProvider }

export class EvechainApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message); this.name = "EvechainApiError";
  }
}
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function randomBytes(length: number): Uint8Array {
  if (!globalThis.crypto?.getRandomValues) throw new Error("A platform cryptographic random-number generator is required");
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}
function makeId(prefix: string): string { return prefix + "_" + bytesToHex(randomBytes(16)); }
function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value !== null && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) if (input[key] !== undefined) output[key] = sortJson(input[key]);
    return output;
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Canonical JSON cannot contain a non-finite number");
  return value;
}
export function canonicalJsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(sortJson(value)));
}
export function blake3Hex(value: Uint8Array): string { return bytesToHex(blake3(value)); }

export class InMemoryNonceProvider implements NonceProvider {
  private readonly next = new Map<string, number>();
  async reserve(networkId: string, actorPublicKey: string, minimumNextNonce = 1): Promise<number> {
    if (!Number.isSafeInteger(minimumNextNonce) || minimumNextNonce < 1) throw new RangeError("minimum nonce must be a positive safe integer");
    const key = networkId + ":" + actorPublicKey.toLowerCase();
    const nonce = Math.max(minimumNextNonce, this.next.get(key) ?? 1);
    if (nonce >= Number.MAX_SAFE_INTEGER) throw new Error("Nonce space exhausted");
    this.next.set(key, nonce + 1);
    return nonce;
  }
}
export interface Ed25519Keypair extends NetworkSigner { private_key_hex: string }
export async function createEd25519Keypair(): Promise<Ed25519Keypair> {
  const seed = randomBytes(32);
  const publicKey = await ed25519.getPublicKeyAsync(seed);
  return {
    public_key_hex: bytesToHex(publicKey), private_key_hex: bytesToHex(seed),
    async sign(message: Uint8Array): Promise<string> { return bytesToHex(await ed25519.signAsync(message, seed)); },
  };
}
export async function signerFromPrivateHex(privateKeyHex: string): Promise<Ed25519Keypair> {
  if (!/^(?:[0-9a-f]{2}){32}$/i.test(privateKeyHex)) throw new Error("Ed25519 private seed must be exactly 32 bytes of hexadecimal");
  const seed = new Uint8Array(privateKeyHex.match(/.{2}/g)!.map((part) => Number.parseInt(part, 16)));
  const publicKey = await ed25519.getPublicKeyAsync(seed);
  return {
    public_key_hex: bytesToHex(publicKey), private_key_hex: bytesToHex(seed),
    async sign(message: Uint8Array): Promise<string> { return bytesToHex(await ed25519.signAsync(message, seed)); },
  };
}
export function buildEntityBotMetadata(input: {
  provider: string; modelId: string; scope?: "NETWORK" | "SPACE" | "REGION" | "GHOST";
  directoryVisibility?: "PUBLIC" | "PRIVATE"; spaceId?: string; regionId?: string;
  ghost?: boolean; policyProfile?: string;
}): Record<string, string> {
  if (!input.provider.trim() || !input.modelId.trim()) throw new Error("Entity model provider and model ID are required");
  const scope = input.scope ?? "NETWORK";
  if (scope === "SPACE" && !input.spaceId) throw new Error("SPACE scope requires spaceId");
  if (scope === "REGION" && !input.regionId) throw new Error("REGION scope requires regionId");
  const metadata: Record<string, string> = {
    "bots.schema": "1", "bots.directory_visibility": input.directoryVisibility ?? "PRIVATE",
    "bots.scope.kind": scope, "bots.ghost": String(input.ghost === true || scope === "GHOST"),
    "bots.model.provider": input.provider, "bots.model.id": input.modelId,
    "bots.model.profile": "entity-adaptation-v1", "bots.agent_policy": input.policyProfile ?? "default-v1",
  };
  if (input.spaceId) metadata["bots.scope.space_id"] = input.spaceId;
  if (input.regionId) metadata["bots.scope.region_id"] = input.regionId;
  return metadata;
}

export class EvechainClient {
  readonly baseUrl: string;
  private readonly expectedNetworkId: string | undefined;
  private readonly fetcher: typeof fetch;
  private readonly nonceProvider: NonceProvider;
  private connectedInfo: NetworkInfo | null = null;

  constructor(options: ClientOptions) {
    if (!/^https?:\/\//i.test(options.baseUrl)) throw new Error("Evechain API URL must use http or https");
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.expectedNetworkId = options.expectedNetworkId;
    this.fetcher = options.fetcher ?? fetch;
    this.nonceProvider = options.nonceProvider ?? new InMemoryNonceProvider();
  }
  private async request<T>(route: string, init?: RequestInit): Promise<T> {
    const response = await this.fetcher(this.baseUrl + route, {
      ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
    const raw = await response.text();
    let body: unknown = null;
    if (raw) { try { body = JSON.parse(raw) as unknown; } catch { body = { message: raw }; } }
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
    if (info.protocol_version !== SUPPORTED_PROTOCOL_VERSION) throw new Error("Unsupported Evechain protocol version: " + info.protocol_version);
    if (this.expectedNetworkId && info.network_id !== this.expectedNetworkId) throw new Error("Connected network ID differs from configured network");
    if (info.web4_enabled === false) throw new Error("Web4 is disabled on this network");
    this.connectedInfo = info;
    return info;
  }
  async networkInfo(): Promise<NetworkInfo> { return this.connectedInfo ?? this.connect(); }
  async web4Summary(): Promise<JsonObject> { return this.request<JsonObject>("/v1/web4/summary"); }
  async submitOperation(operation: { op: string; payload: JsonObject }, signer: NetworkSigner): Promise<JsonObject> {
    const info = await this.networkInfo();
    const actor = signer.public_key_hex.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(actor)) throw new Error("Signer must expose a 32-byte Ed25519 public key");
    const requestId = makeId("req");
    const nonce = await this.nonceProvider.reserve(info.network_id, actor, 1);
    const timestamp = Date.now();
    const payloadHash = blake3Hex(canonicalJsonBytes(operation));
    const signingBytes = canonicalJsonBytes({
      actor_pubkey: actor, network_id: info.network_id, nonce, payload_hash: payloadHash,
      request_id: requestId, timestamp_ms: timestamp,
    });
    const signature = await signer.sign(signingBytes);
    return this.request<JsonObject>("/v1/transactions", {
      method: "POST",
      body: JSON.stringify({
        request_id: requestId, network_id: info.network_id, actor_pubkey: actor,
        nonce, timestamp_ms: timestamp, signature, operation,
      }),
    });
  }
  createEntity(input: CreateEntityInput): Promise<JsonObject> {
    if (!input.name.trim()) throw new Error("Entity name is required");
    return this.submitOperation({
      op: "CreateEntity",
      payload: {
        entity_id: input.entityId ?? makeId("ent"),
        entity_type: input.entityType,
        name: input.name.trim(),
        parent_entity_id: input.parentEntityId ?? null,
        metadata: input.metadata ?? {},
      },
    }, input.signer);
  }
}
