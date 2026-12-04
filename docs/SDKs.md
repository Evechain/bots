# Multi-language Evechain Bots SDKs

The repository provides native SDK packages for developers who want to create and manage Evechain Entities from their own language and toolchain. Python, Go and Rust do not shell out to Node.js.

## Install commands

Version `0.0.1` is the first public SDK release target. These install commands work after the `v0.0.1` tag workflow successfully publishes npm, PyPI and crates.io packages and creates the matching Go module tag.

| Language | Install |
| --- | --- |
| JavaScript / TypeScript | `npm install @evechain/bots-sdk@0.0.1` |
| Python | `python -m pip install evechainbots==0.0.1` |
| Go | `go get github.com/Evechain/bots/sdks/go@v0.0.1` |
| Rust | `cargo add evechainbots@0.0.1` |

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
5. Push the `v0.0.1` release tag after the multi-OS CI matrix passes; the release workflow publishes the three registry packages, creates the Go submodule tag `sdks/go/v0.0.1`, and then creates the GitHub Release.

The Go SDK is a nested Go module, so its module version uses the nested tag `sdks/go/v0.0.1`, which the release workflow creates from the release commit. npm trusted publishing, PyPI Trusted Publishing, and the `CARGO_REGISTRY_TOKEN` are prerequisites; the release job will fail visibly if registry ownership or publishing authorization has not been configured.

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
