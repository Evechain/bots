# evechainbots

Rust SDK for Evechain Web4.

## Install

Add to your Cargo.toml:

```toml
[dependencies]
evechainbots = "0.0.2"
```

## Create an Entity

```rust
use std::collections::HashMap;
use evechainbots::{build_entity_bot_metadata, CreateEntityInput, Ed25519Signer, EvechainClient};

fn main() -> Result<(), String> {
    let signer = Ed25519Signer::generate();
    let api_url = std::env::var("EVECHAIN_API_URL").map_err(|e| e.to_string())?;
    let network_id = std::env::var("EVECHAIN_NETWORK_ID").unwrap_or_default();
    let client = EvechainClient::new(api_url)?.with_expected_network_id(network_id);
    let metadata = build_entity_bot_metadata("openai-compatible", "deepseek-9b")?;
    let result = client.create_entity(CreateEntityInput {
        entity_id: None,
        entity_type: "ORGANIZATION".into(),
        name: "My Evechain Entity".into(),
        parent_entity_id: None,
        metadata,
    }, &signer)?;
    println!("{result}");
    Ok(())
}
```

The SDK's default nonce tracking is in-memory and process-local. Use a durable nonce store in production and store private seeds in an OS credential manager or HSM/KMS.
