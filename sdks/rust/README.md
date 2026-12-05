# `evechainbots`

Native Rust client for creating Evechain Web4 Entities through the signed transaction API.

- Crate: [`evechainbots`](https://crates.io/crates/evechainbots)
- Current version: `0.0.2`
- Edition: 2021

The crate is a blocking HTTP SDK. It does not include the repository's TypeScript resident Agent runtime or Expo device host.

## Install

```sh
cargo add evechainbots@0.0.2
```

## Create an Entity

```rust
use evechainbots::{
    build_entity_bot_metadata,
    CreateEntityInput,
    Ed25519Signer,
    EvechainClient,
};

fn main() -> Result<(), String> {
    let signer = Ed25519Signer::generate();

    let api_url = std::env::var("EVECHAIN_API_URL")
        .map_err(|error| error.to_string())?;
    let network_id = std::env::var("EVECHAIN_NETWORK_ID")
        .unwrap_or_default();

    let client = EvechainClient::new(api_url)?
        .with_expected_network_id(network_id);

    let metadata = build_entity_bot_metadata(
        "openai-compatible",
        "your-existing-model-id",
    )?;

    let result = client.create_entity(
        CreateEntityInput {
            entity_id: None,
            entity_type: "ORGANIZATION".into(),
            name: "Example workspace".into(),
            parent_entity_id: None,
            metadata,
        },
        &signer,
    )?;

    println!("{result}");
    Ok(())
}
```

The metadata helper creates the standard Bots metadata with directory visibility set to `PRIVATE`. Entity creation is accepted only when Evechain/core authorizes the signing principal.

## Connection and transport

`EvechainClient::connect()` reads `/v1/network/info` and checks protocol version `vector-network/2.0.0` and the optional expected network ID. The HTTP implementation uses blocking `reqwest` with Rustls TLS and a 20-second request timeout.

The API is synchronous/blocking. Applications that need asynchronous I/O should place the client behind an appropriate blocking boundary or use another integration layer.

## Signers and key custody

- `Ed25519Signer::generate()` creates a signer using `OsRng`.
- `Ed25519Signer::from_seed([u8; 32])` restores a signer from a 32-byte seed.
- `private_seed_hex()` exposes the local seed for persistence/import workflows.
- `NonceProvider` is the trait for an application-supplied nonce allocator.

Private signing seeds must never be logged, committed, placed in Entity metadata or sent to a model provider. Use an OS credential manager, HSM, KMS or managed signer for long-lived production identities.

## Nonce handling

The default nonce provider is process-local and is not suitable for a service that shares a signing key across processes or must recover nonce state after a restart.

Replace it with durable storage using `with_nonce_provider`:

```rust
use std::sync::Arc;
use evechainbots::{EvechainClient, NonceProvider};

// Implement NonceProvider for your atomic, durable allocator.
let client = EvechainClient::new(api_url)?
    .with_expected_network_id(network_id)
    .with_nonce_provider(Arc::new(my_nonce_provider));
```

The implementation must reserve counters atomically and independently per network ID and actor public key. Never reset a counter while reusing the same signing key.

## Available crate surface

Version 0.0.2 provides network connection, Ed25519 signing, metadata construction and the signed `CreateEntity` operation. It does not yet expose Agent registration, Agent key enrollment, capability grants, assignments, resident Agent execution, device storage or tool execution.

## Tests

From the repository root:

```sh
cargo test --manifest-path sdks/rust/Cargo.toml
```

The release CI workflow runs the crate tests on Windows, Ubuntu and macOS.

See [SDK overview](../../docs/SDKs.md) and [Core compatibility](../../docs/CORE_COMPATIBILITY.md).
