# Contributing

Thank you for helping improve Evechain Bots. Contributions should preserve the separation between network authority, local Agent execution and host-provided capabilities. Participation in the project is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before changing code

Read the documents that govern the area being changed:

- [Architecture](ARCHITECTURE.md) for package boundaries and runtime behavior.
- [Core compatibility](docs/CORE_COMPATIBILITY.md) for transaction and Web4 contracts.
- [Security model](docs/SECURITY_MODEL.md) for key custody, inference and tool execution.
- [Mobile host](docs/MOBILE_HOST.md) for native permissions and platform constraints.

For a security-sensitive issue, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Development environment

The repository root uses Node.js 22 or later and npm. Python SDK tests require Python 3.9 or later; the CI workflow currently runs Python 3.12. The Go module uses Go 1.22 or later; CI currently runs Go 1.23. The Rust crate uses edition 2021 and stable Rust.

Install the workspace:

```sh
npm install
```

## Local validation

Run the root checks:

```sh
npm run check
```

This runs SDK version alignment, TypeScript typechecking, core tests, mobile typechecking, Android/iOS Expo exports and JavaScript SDK tests.

Run the other SDK tests separately:

```sh
python -m pip install -e sdks/python
python -m unittest discover -s sdks/python/tests -v

cd sdks/go
go test ./...

cd ../../
cargo test --manifest-path sdks/rust/Cargo.toml
```

The GitHub Actions workflow is the authoritative full matrix. It builds/tests the SDKs on Windows, Ubuntu and macOS and separately typechecks/exports the Expo app on Ubuntu. Run the relevant checks before requesting review; do not remove, skip or weaken a failing CI job to make a change pass.

## Engineering expectations

- Keep Evechain/core authoritative for network identities, permissions, signed operations and finality.
- Never add a model-controlled path to signing, secret retrieval, permission grants or arbitrary code execution.
- Treat model output, ledger payloads, provider responses and retrieved memory as untrusted input.
- Preserve exact proposal-to-approval binding. Changes to a target or argument must require a new approval.
- Use cryptographically secure randomness for keys and security-sensitive identifiers. Never use `Math.random` for key material.
- Keep secrets out of Entity metadata, source files, logs, test fixtures and model prompts.
- Preserve network ID checks, nonce isolation, canonical serialization and ledger-event verification.
- Make host permissions explicit. Do not claim that a local policy approval is a core capability grant.
- Keep wallet signing, transfers and other financial operations outside the current mobile tool allowlist unless a separately reviewed core-authorized implementation is added.
- Maintain TypeScript strictness and test malformed, stale, cross-network and unauthorized inputs where relevant.

## Public SDK changes

The public packages are under `sdks/javascript`, `sdks/python`, `sdks/go` and `sdks/rust`. Update all language implementations when changing a shared wire-format contract. Add cross-language test vectors for canonical JSON, payload hashes, signing bytes and transaction envelopes before changing protocol serialization.

The release-version checker reads package metadata from all four SDKs. Keep their versions aligned when preparing a coordinated release:

```sh
npm run sdk:version:check
```

Do not describe a workspace-only method as part of the public npm, PyPI, Go or Rust SDK unless it is exported by that package and covered by its tests.

## Documentation changes

Documentation is part of the API contract. Update the README and the relevant architecture, security, core-compatibility, mobile or SDK guide when behavior changes. Describe implemented behavior separately from planned work. Include platform limitations, required permissions and authority boundaries. Examples must compile against the actual exported API.

## Pull requests

Use a focused branch and keep each change reviewable. A pull request should explain:

1. The behavior or defect being changed.
2. The affected packages and trust boundaries.
3. Tests run and any platform or integration coverage not available.
4. Any migration, protocol or documentation impact.

Do not include real private keys, API tokens, production personal data or unredacted device journals in commits or issue attachments.
