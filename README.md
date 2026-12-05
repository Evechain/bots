# Evechain Bots

[![Bots CI](https://github.com/Evechain/bots/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Evechain/bots/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-informational.svg)](LICENSE)

**A device-resident Agent runtime and developer integration layer for Evechain Web4.**

Evechain Bots brings together a TypeScript Agent runtime, signed Web4 network operations, encrypted device-local state, model-provider adapters, a controlled device-tool host, an Expo mobile application and language-specific SDKs.

The repository is designed around a strict separation of responsibilities: **Evechain/core owns network identity, authorization and ledger state; Bots owns local Agent execution, memory and host integration.** A model can propose work, but it cannot become a network principal or grant itself authority.

## What is in this repository

| Area | Location | Responsibility |
| --- | --- | --- |
| Shared contracts | `packages/shared` | Web4 records, Agent state, event types, canonical JSON, BLAKE3 and ledger-event verification |
| Network integration | `packages/network` | Evechain API client, signed transactions and reads, ledger scanning, public Entity manifests and Agent provisioning |
| Agent runtime | `packages/runtime` | Agent state transitions, attention, feedback, lifecycle and serialized resident execution |
| Model integration | `packages/models` | OpenAI-compatible inference, Agent context assembly and structured action planning |
| Local storage | `packages/storage` | Encrypted file vault, Agent profiles, device keys and hash-linked memory journal |
| Device host contracts | `packages/device` | Explicit tool registry, local capability checks, approvals and platform adapter interfaces |
| Mobile application | `apps/mobile` | Expo iOS/Android host for local Agent profiles, chat, action review, voice notes and device hand-offs |
| Public SDKs | `sdks/` | JavaScript/TypeScript, Python, Go and Rust clients for signed Entity operations |
| Tests and release tooling | `tests/`, `.github/workflows/`, `scripts/` | Regression coverage, cross-platform CI, version checks and package publishing |

## Current implementation

The codebase has two related but distinct integration surfaces.

### TypeScript workspace

The workspace packages implement the broader Agent system. They include a resident Agent state machine, encrypted local memory, OpenAI-compatible model inference, structured action planning, a registered device-tool host, ledger-backed public Entity discovery and a TypeScript provisioning helper that coordinates Entity-controller and participant signatures.

The provisioning helper supports the separate steps required to register and enroll an Entity-controlled Agent, then grant it capabilities on and assign it to a participant's Personal Entity. It persists the device key before network mutations and reports the stage at which provisioning fails. It does not make the sequence atomic or roll back operations already accepted by core.

### Published language SDKs

Version `0.0.2` is published for all four languages. The public SDKs currently provide Ed25519 signing, network/protocol checks, the signed `CreateEntity` transaction flow, and helpers for the Bots Entity metadata convention.

The public SDKs are not yet feature-parity Agent lifecycle clients. The richer Agent runtime, device storage, tool host and provisioning orchestration live in the TypeScript workspace; do not assume that the Python, Go or Rust packages can create, enroll, assign or run resident Agents.

| Language | Package | Install |
| --- | --- | --- |
| JavaScript / TypeScript | [`@evechain/bots-sdk`](https://www.npmjs.com/package/@evechain/bots-sdk) | `npm install @evechain/bots-sdk@0.0.2` |
| Python | [`evechainbots`](https://pypi.org/project/evechainbots/) | `python -m pip install evechainbots==0.0.2` |
| Go | [Go module](https://github.com/Evechain/bots/tree/main/sdks/go) | `go get github.com/Evechain/bots/sdks/go@v0.0.2` |
| Rust | [`evechainbots`](https://crates.io/crates/evechainbots) | `cargo add evechainbots@0.0.2` |

All packages are pre-1.0 software. Check the language-specific guides and changelog before upgrading.

## Quick start: create an Entity

The following example uses the published JavaScript SDK. It creates a normal Evechain Entity whose metadata opts it into the Bots convention. It does not create or enroll an Agent.

```sh
npm install @evechain/bots-sdk@0.0.2
```

```ts
import {
  EvechainClient,
  createEd25519Keypair,
  buildEntityBotMetadata,
} from "@evechain/bots-sdk";

const signer = await createEd25519Keypair();

const client = new EvechainClient({
  baseUrl: process.env.EVECHAIN_API_URL!,
  expectedNetworkId: process.env.EVECHAIN_NETWORK_ID,
});

await client.connect();

const result = await client.createEntity({
  name: "Example workspace",
  entityType: "ORGANIZATION",
  signer,
  metadata: buildEntityBotMetadata({
    provider: "openai-compatible",
    modelId: "your-configured-model-id",
    scope: "NETWORK",
    directoryVisibility: "PRIVATE",
  }),
});

console.log(result);
```

The signer must hold the authority required by Evechain/core. The generated private seed is returned by the SDK in memory; persist it only through a suitable OS credential store, HSM or KMS. The default nonce provider is process-local and must be replaced for a long-running or multi-process production service.

See the [JavaScript SDK guide](sdks/javascript/README.md) for the complete example and [SDK guide](docs/SDKs.md) for Python, Go and Rust.

## Mobile host

The Expo application in `apps/mobile` is a device host, not a cloud service or an always-running Agent daemon. It currently supports:

- An encrypted local Agent profile, key record and event journal.
- Public Entity discovery by scanning and verifying the core ledger event feed.
- Chat through an OpenAI-compatible local or explicitly enabled remote endpoint.
- Structured device-action proposals reviewed by the owner before execution.
- Local text-to-speech, voice-note recording, local reminders, URL hand-off, dialler hand-off and the native share sheet.
- Best-effort lifecycle maintenance and memory compaction when the operating system schedules background work.

**Creating a profile in the app does not enroll an Agent on-chain.** The current mobile flow creates a local device profile only. The Entity controller's Agent registration/key-enrollment signatures and the participant's Personal Entity capability grant/assignment are separate core-authorized operations. The app does not copy an Entity controller private key to a participant device.

The current mobile tool allowlist does not expose wallet signing, token transfers or network mutation. Background execution is OS-scheduled and may be delayed or skipped.

Start the host from the repository root:

```sh
npm install
cd apps/mobile
npx expo start
```

For device-specific setup, inference boundaries and background execution limits, read [Mobile host](docs/MOBILE_HOST.md).

## Architecture and trust model

The central boundaries are:

1. **Evechain/core is authoritative** for Persons, Entities, Agents, assignments, capability grants, transaction validation, nonces and ledger finality.
2. **The Agent key is the principal credential.** The configured model provider is not the Agent and never receives its private signing key.
3. **Local memory is not ledger history.** Private experiences remain in the device vault unless a host deliberately sends selected context to a model provider.
4. **Model output is a proposal.** It is parsed against an explicit tool allowlist and evaluated by device policy. Local approval does not replace core authorization or a signed transaction.
5. **A device host owns its integrations.** OS permissions, hardware access, secret storage and external communication are supplied by the host application.

The model adapter currently targets the OpenAI-compatible chat-completions interface. Runtime adaptation conditions an existing model with an Agent's profile, goals and selected context. Feedback updates local preference/self-model state; it does not fine-tune or train model weights.

Read [Architecture](ARCHITECTURE.md), [Security policy](SECURITY.md) and the [Security model](docs/SECURITY_MODEL.md) before connecting production credentials or enabling tools.

## Build and test

The repository root requires Node.js 22 or later and npm. Install the workspace dependencies once:

```sh
npm install
```

Useful workspace commands:

| Command | What it checks |
| --- | --- |
| `npm run check` | SDK version alignment, TypeScript checks, root tests, mobile typecheck/export and JavaScript SDK tests |
| `npm run typecheck` | Shared TypeScript packages and root tests compile |
| `npm test` | Core runtime, storage, network, policy, model and device regression tests |
| `npm run mobile:typecheck` | Expo application TypeScript |
| `npm run mobile:bundle` | Android and iOS Expo exports |
| `npm run sdk:javascript:test` | Build and test the published JavaScript SDK |

The full CI workflow also installs and tests the Python, Go and Rust SDKs on Windows, Ubuntu and macOS. See [Contributing](CONTRIBUTING.md) for the complete local matrix and [CI workflow](.github/workflows/ci.yml) for the authoritative automation.

## Documentation

- [Architecture](ARCHITECTURE.md) — components, state flow and authority boundaries.
- [Core compatibility](docs/CORE_COMPATIBILITY.md) — protocol version, endpoints, signed operations and metadata semantics.
- [Entity and Agent lifecycle](docs/ENTITY_LIFECYCLE.md) — what is implemented in the workspace and how provisioning is split between authorities.
- [SDK reference and release status](docs/SDKs.md) — current language support, nonce handling and package release process.
- [Mobile host](docs/MOBILE_HOST.md) — local storage, tools, permissions and platform restrictions.
- [Security model](docs/SECURITY_MODEL.md) — threat assumptions, policy enforcement and data handling.
- [Contributing](CONTRIBUTING.md) — development, tests and review expectations.
- [Code of Conduct](CODE_OF_CONDUCT.md) — participation and community expectations.
- [Security reporting](SECURITY.md) — responsible disclosure.

## Release

The latest published SDK version is `0.0.2`. The release workflow verifies that the JavaScript, Python, Go and Rust versions match the pushed `v*` tag, then publishes the registry packages, creates the nested Go module tag and updates the GitHub Release.

See [Release process](docs/RELEASING.md) for the required repository secrets, registry configuration and safe release sequence.

## License

MIT. See [LICENSE](LICENSE).
