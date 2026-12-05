# `@evechain/bots-sdk`

JavaScript and TypeScript client for creating Evechain Web4 Entities through the signed transaction API.

- Package: [`@evechain/bots-sdk`](https://www.npmjs.com/package/@evechain/bots-sdk)
- Current version: `0.0.2`
- Runtime: Node.js 20+ or a compatible environment with Fetch, Web Crypto and `TextEncoder`

This package is a network SDK. It is not the full device-resident Agent runtime in the repository's private TypeScript workspace.

## Install

```sh
npm install @evechain/bots-sdk@0.0.2
```

## Configure and connect

Set the API endpoint and, preferably, the network ID expected by your application:

```sh
export EVECHAIN_API_URL="https://your-evechain-api"
export EVECHAIN_NETWORK_ID="your-network-id"
```

The client reads `/v1/network/info` and checks the supported protocol version (`vector-network/2.0.0`). Supplying `expectedNetworkId` makes it fail closed if the endpoint responds for a different network.

```ts
import {
  EvechainClient,
  InMemoryNonceProvider,
} from "@evechain/bots-sdk";

const client = new EvechainClient({
  baseUrl: process.env.EVECHAIN_API_URL!,
  expectedNetworkId: process.env.EVECHAIN_NETWORK_ID,
  nonceProvider: new InMemoryNonceProvider(),
});

const network = await client.connect();
console.log(network.network_id, network.protocol_version);
```

The default nonce provider is in-memory. It is useful for a test or short-lived process, but it does not survive process restarts and is not coordinated across multiple processes. Implement the exported `NonceProvider` interface and inject an atomic durable allocator for a production signer.

## Create an Entity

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

const result = await client.createEntity({
  name: "Example workspace",
  entityType: "ORGANIZATION",
  signer,
  metadata: buildEntityBotMetadata({
    provider: "openai-compatible",
    modelId: "your-existing-model-id",
    scope: "NETWORK",
    directoryVisibility: "PRIVATE",
  }),
});

console.log(result);
```

The metadata helper defaults directory visibility to `PRIVATE`. Set it to `PUBLIC` only when the Entity is intended to appear in Bots' public Entity discovery. The provider and model identifiers describe an existing inference configuration; they are not credentials and do not provision a model.

The signer must hold the authority required by Evechain/core to create the Entity. The SDK does not bypass core authorization.

## Signers and key custody

`createEd25519Keypair()` generates a signer using the platform cryptographic random source. `signerFromPrivateHex(seed)` restores a signer from a 32-byte Ed25519 seed.

The signer object exposes `private_key_hex` for persistence/import workflows. Treat it as a root credential: do not log it, commit it, place it in Entity metadata or send it to a model endpoint. Use an OS credential store, HSM, KMS or managed signer for long-lived identities.

## Available client surface

The package exports:

- `EvechainClient` for network connection, summary reads and transaction submission.
- `createEntity` for the signed `CreateEntity` operation.
- `submitOperation` for callers that deliberately construct another core operation and hold its required authority.
- `createEd25519Keypair` and `signerFromPrivateHex`.
- `buildEntityBotMetadata`.
- `canonicalJsonBytes`, `blake3Hex`, `SUPPORTED_PROTOCOL_VERSION` and `InMemoryNonceProvider`.

Generic operation submission is a low-level transport/signing utility, not an authorization shortcut. Core validates the operation and signer.

## What this package does not include

Version 0.0.2 does not export the repository's AgentV2 runtime, encrypted memory store, model planner, device tool host, public Entity directory or Agent provisioning helper. Those implementations live in the TypeScript workspace under `packages/`. Do not import workspace source paths from a published application and assume they are part of this package.

## Development and tests

From the repository root:

```sh
npm install
npm run sdk:javascript:test
```

The SDK builds TypeScript declarations and JavaScript output into `dist/` and runs its Node test suite. The CI workflow also builds and tests this package on Windows, Ubuntu and macOS.

See [SDK overview](../../docs/SDKs.md) for cross-language support and [Core compatibility](../../docs/CORE_COMPATIBILITY.md) for the signed transaction contract.
