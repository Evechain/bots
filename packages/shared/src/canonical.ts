import { blake3 } from "@noble/hashes/blake3.js";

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
