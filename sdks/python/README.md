# `evechainbots`

Python client for creating Evechain Web4 Entities through the signed transaction API.

- Package: [`evechainbots`](https://pypi.org/project/evechainbots/)
- Current version: `0.0.2`
- Python: 3.9 or later

The package is a network SDK. It does not include the TypeScript workspace's resident Agent runtime or device host.

## Install

```sh
python -m pip install evechainbots==0.0.2
```

## Configure and connect

```sh
export EVECHAIN_API_URL="https://your-evechain-api"
export EVECHAIN_NETWORK_ID="your-network-id"
```

```python
import os
from evechainbots import EvechainClient

client = EvechainClient(
    os.environ["EVECHAIN_API_URL"],
    expected_network_id=os.getenv("EVECHAIN_NETWORK_ID"),
)

network = client.connect()
print(network["network_id"], network["protocol_version"])
```

The client checks for protocol version `vector-network/2.0.0`. Set `expected_network_id` when an application must not accidentally sign against another network.

## Create an Entity

```python
import os

from evechainbots import (
    Ed25519Keypair,
    EntityType,
    EvechainClient,
    build_entity_bot_metadata,
)

signer = Ed25519Keypair.generate()

client = EvechainClient(
    os.environ["EVECHAIN_API_URL"],
    expected_network_id=os.getenv("EVECHAIN_NETWORK_ID"),
)

result = client.create_entity(
    "Example workspace",
    EntityType.ORGANIZATION,
    signer,
    metadata=build_entity_bot_metadata(
        "openai-compatible",
        "your-existing-model-id",
        scope="NETWORK",
        directory_visibility="PRIVATE",
    ),
)

print(result)
```

The metadata helper defaults directory visibility to `PRIVATE`. Set `directory_visibility="PUBLIC"` only when the Entity should appear in Bots' public Entity discovery. Model identifiers are metadata; provider credentials must be kept separately.

Entity creation is authorized by Evechain/core. The signer must have the corresponding authority.

## Signers and key custody

- `Ed25519Keypair.generate()` creates a keypair.
- `Ed25519Keypair.from_private_hex(seed)` restores a keypair from a 32-byte hexadecimal seed.
- `canonical_json_bytes(value)` produces sorted-key compact JSON bytes.
- `blake3_hex(data)` calculates a BLAKE3 digest.

The keypair object exposes `private_key_hex`. Do not print it, commit it, place it in Entity metadata or send it to a model. Use an OS credential vault, HSM, KMS or managed signer for persistent production identities.

## Nonce handling

`InMemoryNonceProvider` is process-local. You can inject a provider implementing the `NonceProvider.reserve(network_id, actor_public_key, minimum_next_nonce)` contract:

```python
from evechainbots import EvechainClient

client = EvechainClient(
    os.environ["EVECHAIN_API_URL"],
    expected_network_id=os.getenv("EVECHAIN_NETWORK_ID"),
    nonce_provider=my_durable_nonce_provider,
)
```

The production provider must reserve atomically per network ID and actor public key, survive process restarts and coordinate concurrent workers sharing the same signer. Do not reset the counter while reusing a signing key.

## Available client surface

Version 0.0.2 exports Entity creation, generic signed-operation submission, network connection, Ed25519 signer helpers, metadata construction, canonical JSON, BLAKE3 and the in-memory nonce provider.

The public package does not yet expose Agent registration, key enrollment, capability grant, assignment, the resident Agent runtime, device storage or tool execution. Those broader components are implemented in the repository's TypeScript workspace, not in this Python package.

## Tests

From the repository root:

```sh
python -m pip install -e sdks/python
python -m unittest discover -s sdks/python/tests -v
```

The CI workflow runs the Python package tests with Python 3.12 on Windows, Ubuntu and macOS.

See [SDK overview](../../docs/SDKs.md) and [Core compatibility](../../docs/CORE_COMPATIBILITY.md).
