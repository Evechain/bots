import unittest

from evechainbots import (
    Ed25519Keypair,
    InMemoryNonceProvider,
    build_entity_bot_metadata,
    blake3_hex,
    canonical_json_bytes,
)


class EvechainBotsTests(unittest.TestCase):
    def test_canonical_json_and_blake3(self):
        self.assertEqual(
            canonical_json_bytes({"z": 1, "a": {"y": 2, "b": 1}}),
            b'{"a":{"b":1,"y":2},"z":1}',
        )
        self.assertEqual(len(blake3_hex(canonical_json_bytes({"a": 1}))), 64)

    def test_ed25519_signer_roundtrip(self):
        key = Ed25519Keypair.generate()
        restored = Ed25519Keypair.from_private_hex(key.private_key_hex)
        message = b"Evechain Bots SDK"
        self.assertEqual(key.public_key_hex, restored.public_key_hex)
        self.assertEqual(key.sign(message), restored.sign(message))

    def test_metadata_defaults_private_and_validates_scope(self):
        metadata = build_entity_bot_metadata("openai-compatible", "deepseek-9b")
        self.assertEqual(metadata["bots.directory_visibility"], "PRIVATE")
        with self.assertRaises(ValueError):
            build_entity_bot_metadata("provider", "model", scope="SPACE")

    def test_nonce_increments_per_network_and_actor(self):
        provider = InMemoryNonceProvider()
        self.assertEqual(provider.reserve("live", "aa"), 1)
        self.assertEqual(provider.reserve("live", "aa"), 2)
        self.assertEqual(provider.reserve("beta", "aa"), 1)


if __name__ == "__main__":
    unittest.main()
