# Multi-language Evechain Bots SDKs

The repository provides native SDK packages for developers who want to create and manage Evechain Entities from their own language and toolchain. Python, Go and Rust do not shell out to Node.js.

## Install commands

The source packages and CI validation are included in this repository. Registry installation commands become available after the corresponding first public release is published by the maintainers.

| Language | Install |
| --- | --- |
| JavaScript / TypeScript | `npm install @evechain/bots-sdk` |
| Python | `python -m pip install evechainbots` |
| Go | `go get github.com/Evechain/bots/sdks/go` |
| Rust | Add `evechainbots = "0.1"` to Cargo.toml |

Go modules are fetched directly from the tagged GitHub module path. npm, PyPI and crates.io packages require the initial registry publication; see Release setup below.

## Create an Entity

Each SDK exposes an Ed25519 signer, Evechain API client, CreateEntity method and helper for standard Bots Entity metadata. See the language-specific guides:

- [JavaScript / TypeScript](../sdks/javascript/README.md)
- [Python](../sdks/python/README.md)
- [Go](../sdks/go/README.md)
- [Rust](../sdks/rust/README.md)

The creation flow is protocol-aligned across SDKs:

1. Connect to `/v1/network/info` and verify the protocol version and expected network ID.
2. Build a `CreateEntity` operation with the caller's Entity type, name, parent reference and metadata.
3. Canonicalize the operation JSON and hash it with BLAKE3.
4. Sign the transaction envelope with the caller's Ed25519 private key.
5. Submit the signed envelope to `/v1/transactions`.

The signer must have the corresponding authority under Evechain/core rules. SDKs do not bypass on-chain authorization, create entities in a local shadow ledger, or grant themselves controller permissions.

## Platform support

The SDKs are designed as OS-independent libraries and CI builds/tests them on Windows Server, Ubuntu Linux and macOS runners.

- Python uses portable cryptography wheels where available.
- Go uses the standard cryptographic package plus BLAKE3.
- Rust uses rustls for HTTPS rather than a system OpenSSL dependency.
- JavaScript/TypeScript uses Fetch and Web Crypto.

This CI matrix validates SDK compilation/tests on the three operating-system families. It does not promise that every mobile OS API is available from every SDK. The Expo resident-agent application remains in `apps/mobile` and has its own Android/iOS bundle export check.

## Nonces and key custody

All SDK examples generate Ed25519 keys locally. Private keys must never be committed, placed in Entity metadata, or sent to the API. Use the platform credential manager, HSM, KMS or a managed signer in production.

The first SDK release includes process-local nonce providers for quickstarts and tests. They are not crash-safe and are not suitable for multiple processes sharing one signing key. Production applications must implement the SDK nonce-provider interface with an atomic, durable counter scoped to network ID and actor public key, or use an authorized nonce service. Do not reset a nonce counter while reusing the same signing key.

## Registry release setup

Before publishing the first version, maintainers should:

1. Confirm the package names are available and owned by the Evechain maintainers.
2. Configure npm trusted publishing for `@evechain/bots-sdk` from this repository's GitHub Actions release workflow.
3. Configure PyPI Trusted Publishing for project `evechainbots` and this repository/workflow.
4. Add a `CARGO_REGISTRY_TOKEN` repository secret for crates.io.
5. Create a release tag such as `v0.1.0` after the multi-OS CI matrix passes.

The Go SDK is versioned from the repository tag and can be installed from the Go module path. Registry publication cannot occur just by running CI: registry ownership and publishing authorization must first be configured by the maintainers.

## Local checks

From the repository root:

```sh
npm install
npm run sdk:javascript:test
python -m pip install -e sdks/python
python -m unittest discover -s sdks/python/tests -v
cd sdks/go && go test ./...
cd ../../sdks/rust && cargo test
```
