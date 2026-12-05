# Multi-language Evechain Bots SDKs

The repository provides native SDK packages for developers who want to create and manage Evechain Entities from their own language and toolchain. Python, Go and Rust do not shell out to Node.js.

## Install commands

Version `0.0.2` is the next SDK release target. The package manifests, examples and release workflow are aligned to this version. Install it after the `v0.0.2` release workflow completes successfully.

| Language | Install |
| --- | --- |
| JavaScript / TypeScript | `npm install @evechain/bots-sdk@0.0.2` |
| Python | `python -m pip install evechainbots==0.0.2` |
| Go | `go get github.com/Evechain/bots/sdks/go@v0.0.2` |
| Rust | `cargo add evechainbots@0.0.2` |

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

The one-time npm bootstrap for `@evechain/bots-sdk@0.0.1` has completed. The historical bootstrap workflow is retired and cannot publish new packages. Version `0.0.2` and later use `.github/workflows/publish-sdks.yml` from a `v*` Git tag.

### npm

1. Open the npm package settings for `@evechain/bots-sdk` and configure **Trusted Publisher** with provider **GitHub Actions**, organization/owner `Evechain`, repository `bots`, workflow filename `publish-sdks.yml`, and no environment. The npm job does not use a GitHub environment.
2. Configure the trusted publisher immediately before the `v0.0.2` release. npm requires the first successful OIDC publication soon after the trusted publisher is created.
3. The release workflow uses Node 24/npm with `id-token: write` and publishes with provenance. It automatically skips an exact package version that already exists.
4. After a successful OIDC publish from `publish-sdks.yml` is confirmed, revoke the temporary npm bootstrap token and delete the `NPM_TOKEN` repository secret. Do not remove the secret before OIDC publishing has been verified.

### PyPI

At [PyPI pending publishers](https://pypi.org/manage/account/publishing/), register project `evechainbots`, owner `Evechain`, repository `bots`, workflow filename `publish-sdks.yml`, and GitHub environment `pypi`. Create the `pypi` environment in [Evechain/bots repository settings](https://github.com/Evechain/bots/settings/environments) if it does not exist. The environment name must match the workflow exactly. The PyPI job uses OIDC and does not need a PyPI API token.

### crates.io

If the `evechainbots` crate has not yet been published, create a crates.io API token and add it as the repository Actions secret `CARGO_REGISTRY_TOKEN`. Keep it private. The release workflow checks for the exact version and only requires this secret when it must publish a new version.

### Go and GitHub Release

The Go SDK is a nested Go module. The release workflow tests it and creates `sdks/go/v0.0.2` from the same commit as the `v0.0.2` release tag. The GitHub Release is finalized only after the npm, PyPI and crates.io jobs and Go verification all succeed.

Before pushing `v0.0.2`, ensure the multi-OS CI matrix passes and all required publisher settings are ready. The tag workflow first checks that the tag matches the version in all four SDK manifests. A tag executes the workflow definition at the tagged commit, so make corrections before creating the release tag. Registry permissions and trusted-publisher registrations are account-side settings and cannot be created by editing repository files.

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
