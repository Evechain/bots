import test from "node:test";
import assert from "node:assert/strict";
import { createEd25519Keypair, signerFromPrivateHex, canonicalJsonBytes, blake3Hex, buildEntityBotMetadata, InMemoryNonceProvider } from "../dist/index.js";

test("canonical JSON sorts recursively and BLAKE3 is 32 bytes", () => {
  assert.equal(new TextDecoder().decode(canonicalJsonBytes({ z: 1, a: { y: 2, b: 1 } })), '{"a":{"b":1,"y":2},"z":1}');
  assert.equal(blake3Hex(canonicalJsonBytes({ a: 1 })).length, 64);
});
test("Ed25519 keys sign and restore from a 32-byte seed", async () => {
  const key = await createEd25519Keypair();
  const restored = await signerFromPrivateHex(key.private_key_hex);
  const message = new TextEncoder().encode("Evechain Bots SDK");
  assert.equal(restored.public_key_hex, key.public_key_hex);
  assert.equal(await restored.sign(message), await key.sign(message));
});
test("Entity metadata defaults private and validates scope", () => {
  const metadata = buildEntityBotMetadata({ provider: "openai-compatible", modelId: "model-9b" });
  assert.equal(metadata["bots.directory_visibility"], "PRIVATE");
  assert.throws(() => buildEntityBotMetadata({ provider: "provider", modelId: "model", scope: "SPACE" }), /spaceId/);
});
test("nonce increments per actor and network", async () => {
  const nonces = new InMemoryNonceProvider();
  assert.equal(await nonces.reserve("live", "aa"), 1);
  assert.equal(await nonces.reserve("live", "aa"), 2);
  assert.equal(await nonces.reserve("beta", "aa"), 1);
});
