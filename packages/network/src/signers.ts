import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink, chmod } from "node:fs/promises";
import path from "node:path";
import { canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { NetworkSigner } from "../../shared/src/types.js";
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
export interface DeviceKeypair extends NetworkSigner { private_key_hex: string }
export function createEd25519Keypair(): DeviceKeypair {
  const pair = generateKeyPairSync("ed25519");
  const privateDer = pair.privateKey.export({ format: "der", type: "pkcs8" });
  const publicDer = pair.publicKey.export({ format: "der", type: "spki" });
  return {
    private_key_hex: privateDer.subarray(privateDer.length - 32).toString("hex"),
    public_key_hex: publicDer.subarray(publicDer.length - 32).toString("hex"),
    sign(message) { return sign(null, Buffer.from(message), pair.privateKey).toString("hex"); },
  };
}
export function signerFromPrivateHex(privateKeyHex: string): DeviceKeypair {
  const seed = Buffer.from(privateKeyHex.trim(), "hex");
  if (seed.length !== 32) throw new Error("Ed25519 private seed must be exactly 32 bytes");
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
  const publicDer = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  return {
    private_key_hex: seed.toString("hex"),
    public_key_hex: publicDer.subarray(publicDer.length - 32).toString("hex"),
    sign(message) { return sign(null, Buffer.from(message), privateKey).toString("hex"); },
  };
}
export function agentEnrollmentBytes(
  networkId: string, agentId: string, publicKeyHex: string, keyVersion: number, nonce: string,
): Uint8Array {
  return canonicalJsonBytes({
    agent_id: agentId, domain: "vnetwork/agent-key-enrollment/v1",
    key_version: keyVersion, network_id: networkId, pop_nonce: nonce,
    public_key_hex: publicKeyHex,
  });
}
export interface NonceProvider {
  reserve(networkId: string, actorPublicKey: string, minimumNextNonce?: number): Promise<number>;
}
/** In-memory nonce reservation is for deterministic tests only. */
export class MemoryNonceProvider implements NonceProvider {
  private readonly next = new Map<string, number>();
  async reserve(networkId: string, actorPublicKey: string, minimumNextNonce = 1): Promise<number> {
    const key = networkId + ":" + actorPublicKey.toLowerCase();
    const value = Math.max(minimumNextNonce, this.next.get(key) ?? 1);
    this.next.set(key, value + 1);
    return value;
  }
}
/** Crash-safe local nonce reservation, isolated for each network and actor key. */
export class FileNonceProvider implements NonceProvider {
  constructor(private readonly directory: string) {}
  async reserve(networkId: string, actorPublicKey: string, minimumNextNonce = 1): Promise<number> {
    if (!Number.isSafeInteger(minimumNextNonce) || minimumNextNonce < 1) throw new RangeError("minimum nonce must be a positive safe integer");
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const safeKey = Buffer.from(networkId + ":" + actorPublicKey.toLowerCase()).toString("hex");
    const file = path.join(this.directory, safeKey + ".json");
    const lock = file + ".lock";
    let handle: Awaited<ReturnType<typeof open>> | null = null;
    for (let attempt = 0; attempt < 300; attempt += 1) {
      try {
        handle = await open(lock, "wx", 0o600);
        await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
        await handle.sync();
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        try {
          const info = await stat(lock);
          if (Date.now() - info.mtimeMs > 120_000) {
            let ownerPid: number | null = null;
            try {
              const owner = JSON.parse(await readFile(lock, "utf8")) as { pid?: number };
              ownerPid = Number.isSafeInteger(owner.pid) ? owner.pid! : null;
            } catch { ownerPid = null; }
            let alive = false;
            if (ownerPid !== null) {
              try { process.kill(ownerPid, 0); alive = true; }
              catch (probeError) { alive = (probeError as NodeJS.ErrnoException).code !== "ESRCH"; }
            }
            if (!alive) await unlink(lock).catch(() => undefined);
          }
        } catch (probe) {
          if ((probe as NodeJS.ErrnoException).code === "ENOENT") continue;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    if (!handle) throw new Error("Could not reserve a durable network nonce");
    try {
      let next = minimumNextNonce;
      try {
        const state = JSON.parse(await readFile(file, "utf8")) as {
          version?: number; network_id?: string; actor_pubkey?: string; next_nonce?: number;
        };
        if (
          state.version !== 1 || state.network_id !== networkId ||
          state.actor_pubkey !== actorPublicKey.toLowerCase() ||
          !Number.isSafeInteger(state.next_nonce) || (state.next_nonce ?? 0) < 1
        ) throw new Error("Nonce state is corrupt or belongs to a different actor/network");
        next = Math.max(next, state.next_nonce!);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (next >= Number.MAX_SAFE_INTEGER) throw new Error("Nonce space exhausted");
      const temporary = file + ".tmp-" + process.pid + "-" + Date.now();
      const tempHandle = await open(temporary, "wx", 0o600);
      try {
        await tempHandle.writeFile(JSON.stringify({
          version: 1, network_id: networkId,
          actor_pubkey: actorPublicKey.toLowerCase(), next_nonce: next + 1,
        }) + "\n");
        await tempHandle.sync();
      } finally { await tempHandle.close(); }
      await rename(temporary, file);
      await chmod(file, 0o600).catch(() => undefined);
      return next;
    } finally {
      await handle.close();
      await unlink(lock).catch(() => undefined);
    }
  }
}
