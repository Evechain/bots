import * as ExpoCrypto from "expo-crypto";
import * as ed25519 from "@noble/ed25519";
import { sha512 } from "@noble/hashes/sha2.js";
import { canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { NetworkSigner } from "../../shared/src/types.js";

ed25519.hashes.sha512 = (message) => Uint8Array.from(sha512(message));
ed25519.hashes.sha512Async = async (message) => Uint8Array.from(sha512(message));

export interface DeviceKeypair extends NetworkSigner { private_key_hex: string }
export interface NonceProvider {
  reserve(networkId: string, actorPublicKey: string, minimumNextNonce?: number): Promise<number>;
}
function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function fromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("Private key must be even-length hexadecimal");
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Uses the native OS CSPRNG. Never use Math.random for key material. */
export async function createEd25519Keypair(): Promise<DeviceKeypair> {
  const seed = await ExpoCrypto.getRandomBytesAsync(32);
  if (seed.length !== 32) throw new Error("Native CSPRNG did not return a 32-byte Ed25519 seed");
  const publicKey = await ed25519.getPublicKeyAsync(seed);
  return {
    private_key_hex: toHex(seed),
    public_key_hex: toHex(publicKey),
    async sign(message: Uint8Array): Promise<string> {
      return toHex(await ed25519.signAsync(message, seed));
    },
  };
}
export async function signerFromPrivateHex(privateKeyHex: string): Promise<DeviceKeypair> {
  const seed = fromHex(privateKeyHex.trim());
  if (seed.length !== 32) throw new Error("Ed25519 private seed must be exactly 32 bytes");
  const publicKey = await ed25519.getPublicKeyAsync(seed);
  return {
    private_key_hex: toHex(seed),
    public_key_hex: toHex(publicKey),
    async sign(message: Uint8Array): Promise<string> {
      return toHex(await ed25519.signAsync(message, seed));
    },
  };
}
export function agentEnrollmentBytes(
  networkId: string, agentId: string, publicKeyHex: string, keyVersion: number, nonce: string,
): Uint8Array {
  return canonicalJsonBytes({
    agent_id: agentId,
    domain: "vnetwork/agent-key-enrollment/v1",
    key_version: keyVersion,
    network_id: networkId,
    pop_nonce: nonce,
    public_key_hex: publicKeyHex,
  });
}
export class MemoryNonceProvider implements NonceProvider {
  private readonly next = new Map<string, number>();
  async reserve(networkId: string, actorPublicKey: string, minimumNextNonce = 1): Promise<number> {
    const key = networkId + ":" + actorPublicKey.toLowerCase();
    const value = Math.max(minimumNextNonce, this.next.get(key) ?? 1);
    this.next.set(key, value + 1);
    return value;
  }
}
