import { blake3 } from "@noble/hashes/blake3.js";
import type { LedgerEvent } from "./types.js";

/**
 * Recursively normalize JSON for deterministic signing.
 * Undefined object properties are omitted (matching JSON object semantics);
 * unsupported values, sparse/undefined array entries and non-finite numbers fail closed.
 */
export function sortJsonValue(value: unknown, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical JSON cannot contain NaN or Infinity");
    return value;
  }
  if (value === undefined) throw new TypeError("Canonical JSON cannot contain undefined outside omitted object properties");
  if (typeof value !== "object") throw new TypeError("Canonical JSON accepts only JSON-compatible values");

  if (ancestors.has(value)) throw new TypeError("Canonical JSON cannot contain circular references");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const output: unknown[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!(index in value)) throw new TypeError("Canonical JSON cannot contain sparse arrays");
        output.push(sortJsonValue(value[index], ancestors));
      }
      return output;
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Canonical JSON accepts only plain objects");
    }
    if (Object.getOwnPropertySymbols(value).some((symbol) =>
      Object.prototype.propertyIsEnumerable.call(value, symbol)
    )) {
      throw new TypeError("Canonical JSON cannot contain enumerable symbol properties");
    }
    const input = value as Record<string, unknown>;
    const output = Object.create(null) as Record<string, unknown>;
    for (const key of Object.keys(input).sort()) {
      if (input[key] !== undefined) output[key] = sortJsonValue(input[key], ancestors);
    }
    return output;
  } finally {
    ancestors.delete(value);
  }
}

export function canonicalJsonString(value: unknown): string {
  const serialized = JSON.stringify(sortJsonValue(value));
  if (typeof serialized !== "string") {
    throw new TypeError("Canonical JSON value must serialize to a JSON string");
  }
  return serialized;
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
  try {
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
  } catch {
    return false;
  }
}

let identifierSource: (() => string) | undefined;

/** The host may install a CSPRNG-backed UUID source (Expo Crypto on mobile). */
export function configureIdentifierSource(source: () => string): void {
  identifierSource = source;
}

/** Identifiers use a cryptographic random source; predictable fallback IDs are never generated. */
export function createId(prefix = "id"): string {
  if (!/^[a-z][a-z0-9-]{0,31}$/i.test(prefix)) throw new TypeError("Identifier prefix is invalid");
  let source: string;
  if (identifierSource) {
    source = identifierSource();
  } else if (typeof globalThis.crypto?.randomUUID === "function") {
    source = globalThis.crypto.randomUUID();
  } else if (typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    source = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  } else {
    throw new Error("A cryptographically secure random source is required to create identifiers");
  }
  const normalized = source.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  if (!normalized) throw new Error("Identifier source returned an empty value");
  return prefix + "_" + normalized;
}
