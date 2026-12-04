# evechainbots

Python SDK for Evechain Web4.

## Install

```sh
python -m pip install evechainbots==0.0.1
```

## Create an Entity

```python
import os
from evechainbots import EvechainClient, Ed25519Keypair, EntityType, build_entity_bot_metadata

signer = Ed25519Keypair.generate()
client = EvechainClient(
    os.environ["EVECHAIN_API_URL"],
    expected_network_id=os.getenv("EVECHAIN_NETWORK_ID"),
)
result = client.create_entity(
    "My Evechain Entity",
    EntityType.ORGANIZATION,
    signer,
    metadata=build_entity_bot_metadata(
        "openai-compatible",
        "deepseek-9b",
        scope="NETWORK",
        directory_visibility="PUBLIC",
    ),
)
print(result)
```

The included nonce provider is process-local. Production services should inject a durable nonce provider and persist signing seeds using the operating system's credential vault or a dedicated HSM/KMS. Entity creation requires the signing principal to have the appropriate core authority.
