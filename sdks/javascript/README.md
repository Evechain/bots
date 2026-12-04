# @evechain/bots-sdk

JavaScript and TypeScript SDK for Evechain Web4. Supports Node.js 20+ and modern runtimes with Web Crypto and Fetch APIs.

## Install

```sh
npm install @evechain/bots-sdk@0.0.1
```

## Create an Entity

```ts
import { EvechainClient, createEd25519Keypair, buildEntityBotMetadata } from "@evechain/bots-sdk";

const signer = await createEd25519Keypair();
const client = new EvechainClient({
  baseUrl: process.env.EVECHAIN_API_URL ?? "https://api.evechain.example",
  expectedNetworkId: process.env.EVECHAIN_NETWORK_ID,
});

const result = await client.createEntity({
  name: "My Evechain Entity",
  entityType: "ORGANIZATION",
  signer,
  metadata: buildEntityBotMetadata({
    provider: "openai-compatible",
    modelId: "deepseek-9b",
    scope: "NETWORK",
    directoryVisibility: "PUBLIC",
  }),
});
console.log(result);
```

The example creates a new local signing key. Production applications must securely persist the private seed and use a durable nonce provider shared across restarts. The included in-memory nonce provider is suitable for tests and short-lived scripts only. Entity creation requires the signing principal to have the corresponding core authority.
