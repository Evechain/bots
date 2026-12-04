import { blake3 } from "@noble/hashes/blake3.js";
import type { LedgerEvent } from "./types.js";

export function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value !== null && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) {
      if (input[key] !== undefined) output[key] = sortJsonValue(input[key]);
    }
    return output;
  }
  return value;
}
export function canonicalJsonString(value: unknown): string {
  return JSON.stringify(sortJsonValue(value));
}
export function canonicalJsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalJsonString(value));
}
export function blake3Hex(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return Array.from(blake3(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Matches Evechain/core LedgerEvent::verify_hashes. */
export function verifyLedgerEvent(event: LedgerEvent): boolean {
  const expectedPayloadHash = blake3Hex(canonicalJsonBytes(event.payload));
  if (expectedPayloadHash !== event.payload_hash) return false;
  const hashInput = {
    after_hash: event.after_hash,
    actor_pubkey: event.actor_pubkey,
    before_hash: event.before_hash,
    entity_id: event.entity_id,
    entity_kind: event.entity_kind,
    event_id: event.event_id,
    logical_clock: event.logical_clock,
    network_id: event.network_id,
    operation: event.operation,
    parent_hashes: event.parent_hashes,
    payload_hash: event.payload_hash,
    sequence: event.sequence,
    timestamp_ms: event.timestamp_ms,
  };
  return blake3Hex(canonicalJsonBytes(hashInput)) === event.event_hash;
}


let identifierSource: (() => string) | undefined;
let fallbackCounter = 0;

/** The host may install a CSPRNG-backed UUID source (Expo Crypto on mobile). */
export function configureIdentifierSource(source: () => string): void {
  identifierSource = source;
}

/** IDs are identifiers, never secret material. Key material must use a platform CSPRNG. */
export function createId(prefix = "id"): string {
  const source = identifierSource?.()
    ?? (typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : Date.now().toString(36) + "-" + (++fallbackCounter).toString(36));
  return prefix + "_" + source.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}
