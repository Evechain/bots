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

The initial npm publication was bootstrapped as `@evechain/bots-sdk@0.0.1`; the one-time bootstrap workflow is now retired. Release `0.0.2` and later versions through the normal tag-triggered workflow and registry trusted-publisher settings:

1. **Create an npm granular access token:** Sign in to the npm account that owns or can publish to the `@evechain` organization. Create a granular access token with package read/write access scoped as narrowly as npm allows for the Evechain scope. Direct publishing requires account 2FA or a token permitted to bypass 2FA under npm's publishing policy.
2. **Add the GitHub secret:** In [Evechain/bots Actions secrets](https://github.com/Evechain/bots/settings/secrets/actions), create a repository secret named `NPM_TOKEN` and paste the token as its value. Never put the token in source code, workflow YAML, issues, pull requests, or chat.
3. **Run the bootstrap workflow:** After this workflow is merged into `main`, open the repository's Actions tab, choose **Bootstrap Evechain Bots npm Package**, select **Run workflow**, set `confirm_publish` to `yes`, and run it. It installs dependencies, builds and tests the JavaScript SDK, verifies the package is exactly `@evechain/bots-sdk@0.0.2`, and publishes it publicly. It skips publication if that exact version already exists.
4. **Configure npm Trusted Publishing:** Once the package appears on npm, open its package Settings → Trusted Publisher. Choose GitHub Actions and set organization `Evechain`, repository `bots`, workflow filename `publish-sdks.yml`, and leave Environment blank. Complete the first successful OIDC publication within two days of creating the publisher configuration; create the configuration only when the next release is ready if the next release will not happen immediately.
5. **Remove the bootstrap credential:** After verifying a successful OIDC publication from `publish-sdks.yml`, revoke the temporary npm access token and remove the `NPM_TOKEN` repository secret. Future npm releases should use Trusted Publishing rather than a long-lived write token.

For the other registries:

1. **PyPI:** At [PyPI pending publishers](https://pypi.org/manage/account/publishing/), register project `evechainbots`, owner `Evechain`, repository `bots`, workflow `publish-sdks.yml`, and GitHub environment `pypi`. The environment name must match the workflow exactly.
2. **crates.io:** For the first publication, create a crates.io API token and save it as the repository Actions secret `CARGO_REGISTRY_TOKEN`. Do not paste the token into source code, workflow files, issues, or chat.
3. **Go:** The Go SDK is a nested Go module; the release workflow creates the version tag `sdks/go/v0.0.2` from the same release commit. The release workflow tests the module and creates that tag from the release commit.
4. Push the `v0.0.2` release tag only after the multi-OS CI matrix passes and all registry-side publisher settings are ready. The GitHub Release finalization job intentionally waits for all three registry publications and Go verification to succeed.

A release tag triggers the workflow version stored at that tag. If the workflow needs a code correction after a tag was already created, update the tag to the corrected release commit before retrying; simply re-running an old tag uses the old workflow. Registry permissions and trusted-publisher registrations are account-side settings and cannot be created by editing repository source files.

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
