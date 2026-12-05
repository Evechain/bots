# Language SDKs

Evechain Bots publishes four language-specific clients for the signed Entity transaction flow. They are native packages: Python, Go and Rust do not invoke the Node.js implementation.

The current release is **0.0.2**. The package APIs are pre-1.0 and may change between releases.

## 1. Packages and requirements

| Language | Package | Runtime requirement | Install |
| --- | --- | --- | --- |
| JavaScript / TypeScript | `@evechain/bots-sdk` | Node.js 20+ or a compatible runtime with Web Crypto and Fetch | `npm install @evechain/bots-sdk@0.0.2` |
| Python | `evechainbots` | Python 3.9+ | `python -m pip install evechainbots==0.0.2` |
| Go | `github.com/Evechain/bots/sdks/go` | Go 1.22+ | `go get github.com/Evechain/bots/sdks/go@v0.0.2` |
| Rust | `evechainbots` | Stable Rust, edition 2021 | `cargo add evechainbots@0.0.2` |

For API details and runnable examples, use the language-specific README files:

- [JavaScript / TypeScript](../sdks/javascript/README.md)
- [Python](../sdks/python/README.md)
- [Go](../sdks/go/README.md)
- [Rust](../sdks/rust/README.md)

## 2. Feature availability in 0.0.2

The following table describes the published packages, not the broader private TypeScript workspace.

| Capability | JavaScript / TypeScript | Python | Go | Rust |
| --- | --- | --- | --- | --- |
| Ed25519 key generation and signing | Yes | Yes | Yes | Yes |
| Restore signer from a private seed | Yes | Yes | Yes | Yes |
| Connect and check protocol/network identity | Yes | Yes | Yes | Yes |
| Submit signed `CreateEntity` | Yes | Yes | Yes | Yes |
| Bots metadata helper | Yes | Yes | Yes | Yes |
| In-memory nonce provider | Yes | Yes | Yes | Yes |
| Generic signed-operation method | Yes | Yes | No public method | No public method |
| Public Entity directory reconstruction | No | No | No | No |
| Agent registration/key enrollment/assignment helpers | Not yet | Not yet | Not yet | Not yet |
| Resident Agent runtime, memory and device tools | Not included | Not included | Not included | Not included |

The TypeScript workspace under `packages/` contains the broader network, Agent and host implementation. It is not published as a set of public `@evechain/bots-*` packages.

## 3. What Entity creation does

Each SDK creates a `CreateEntity` operation containing an Entity ID, type, name, optional parent Entity ID and string metadata. It then:

1. Reads `/v1/network/info`.
2. Checks the core protocol version and optional expected network ID.
3. Reserves a nonce for the network and actor public key.
4. Encodes the operation as canonical JSON and calculates its BLAKE3 hash.
5. Signs the transaction envelope with Ed25519.
6. Submits the envelope to `POST /v1/transactions`.

Core decides whether the signing principal is authorized to create the requested Entity. Creating an Entity with Bots metadata does not register an Agent, enroll an Agent key, grant capabilities or assign an Agent.

JavaScript and Python also expose generic signed-operation submission. The caller remains responsible for constructing a valid core operation and using a signer that has the exact required authority. Go and Rust currently expose the Entity-creation convenience operation only.

## 4. Entity metadata

The metadata helper writes the `bots.*` string keys described in [Core compatibility](CORE_COMPATIBILITY.md). The SDK helpers default directory visibility to `PRIVATE`. Public directory discovery is opt-in.

JavaScript and Python helpers accept scope and visibility options, including Space and Region identifiers. The Go and Rust helpers currently provide the standard NETWORK/PRIVATE metadata set; callers can supply a custom string map to `CreateEntity` when they need other supported metadata values.

Space and Region identifiers are metadata hints in the current Web4 Entity contract. They do not create typed core relationships or grant rights.

## 5. Key custody and nonces

The included Ed25519 signers are convenience implementations. They expose private seed material in memory so an application can persist or restore it. Treat that seed as a root credential:

- Do not commit it, print it, send it to a provider or place it in Entity metadata.
- Use the OS credential manager, HSM, KMS or a managed signer for long-lived production identities.
- Keep test keys separate from Beta and Live keys.
- Rotate keys only through the core-supported key lifecycle.

All included nonce providers are process-local. They are suitable for short-lived programs, tests and examples, not for a service that must preserve actor nonces across restarts or share one key across multiple processes. Production applications must inject an atomic, durable nonce provider scoped by network ID and actor public key. Never reset a nonce counter while reusing the same signing key.

## 6. Protocol and transport

The clients target `vector-network/2.0.0`. They reject a different protocol version and can be configured with an expected network ID so an application does not silently sign for an unintended network.

The SDK constructors accept HTTP or HTTPS URLs. Use HTTPS for network traffic outside a controlled local development environment. The client does not provide a proxy for core authority: signatures, nonces, permissions and finality are validated by Evechain/core.

## 7. Test coverage and platform matrix

The repository CI workflow builds and tests all four SDKs on Windows, Ubuntu and macOS. The current tests cover the shared signing primitives, canonical JSON examples, metadata defaults/validation, signer import and process-local nonce scoping. The root TypeScript tests also exercise transaction-envelope signing and runtime/network security behavior.

This matrix is package build and unit-test coverage. It is not a claim that all four SDKs have equivalent Agent lifecycle APIs or that every package has been tested against a live Beta/Live network.

Run the local language checks from the repository root:

```sh
npm run sdk:javascript:test

python -m pip install -e sdks/python
python -m unittest discover -s sdks/python/tests -v

cd sdks/go
go test ./...

cd ../../
cargo test --manifest-path sdks/rust/Cargo.toml
```

## 8. Publishing and release

The coordinated SDK version is read from the JavaScript package manifest, Python project metadata, Rust Cargo manifest and Go `Version` constant. All four must match the release tag.

Release automation is defined in `.github/workflows/publish-sdks.yml`. Registry credentials and OIDC publishers are account/repository configuration and cannot be created by changing package source. See [Releasing](RELEASING.md) for the current npm token, PyPI publisher, crates.io token and Go tagging requirements.
