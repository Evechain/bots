package evechainbots

import (
	"crypto/ed25519"
	"encoding/hex"
	"testing"
)

func TestEd25519Signer(t *testing.T) {
	signer, err := NewEd25519Signer()
	if err != nil { t.Fatal(err) }
	message := []byte("Evechain Bots SDK")
	signature := signer.Sign(message)
	publicBytes, err := hex.DecodeString(signer.PublicKeyHex())
	if err != nil { t.Fatal(err) }
	if !ed25519.Verify(ed25519.PublicKey(publicBytes), message, signature) { t.Fatal("signature did not verify") }
	seed, _ := hex.DecodeString(signer.PrivateSeedHex())
	restored, err := Ed25519SignerFromSeed(seed)
	if err != nil { t.Fatal(err) }
	if restored.PublicKeyHex() != signer.PublicKeyHex() { t.Fatal("restored public key differs") }
}

func TestCanonicalJSONAndMetadata(t *testing.T) {
	value := map[string]any{"z": 1, "a": map[string]any{"y": 2, "b": 1}}
	data, err := canonicalJSON(value)
	if err != nil { t.Fatal(err) }
	if string(data) != `{"a":{"b":1,"y":2},"z":1}` { t.Fatalf("unexpected canonical JSON: %s", data) }
	metadata, err := BuildEntityBotMetadata("openai-compatible", "deepseek-9b")
	if err != nil { t.Fatal(err) }
	if metadata["bots.directory_visibility"] != "PRIVATE" { t.Fatal("metadata should default to PRIVATE") }
}

func TestInMemoryNoncesAreScoped(t *testing.T) {
	provider := NewInMemoryNonceProvider()
	first, _ := provider.Reserve("live", "aa", 1)
	second, _ := provider.Reserve("live", "aa", 1)
	other, _ := provider.Reserve("beta", "aa", 1)
	if first != 1 || second != 2 || other != 1 { t.Fatalf("unexpected nonces: %d %d %d", first, second, other) }
}
