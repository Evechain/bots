# Evechain Bots Go SDK

Install directly from the repository:

```sh
go get github.com/Evechain/bots/sdks/go@v0.0.1
```

## Create an Entity

```go
package main

import (
  "context"
  "log"
  "os"

  bots "github.com/Evechain/bots/sdks/go"
)

func main() {
  signer, err := bots.NewEd25519Signer()
  if err != nil { log.Fatal(err) }
  client, err := bots.NewClient(os.Getenv("EVECHAIN_API_URL"))
  if err != nil { log.Fatal(err) }
  client.ExpectedNetworkID = os.Getenv("EVECHAIN_NETWORK_ID")
  metadata, err := bots.BuildEntityBotMetadata("openai-compatible", "deepseek-9b")
  if err != nil { log.Fatal(err) }
  result, err := client.CreateEntity(context.Background(), bots.CreateEntityInput{
    EntityType: bots.EntityOrganization,
    Name: "My Evechain Entity",
    Metadata: metadata,
  }, signer)
  if err != nil { log.Fatal(err) }
  log.Printf("created: %#v", result)
}
```

The default nonce provider is process-local. Replace it with durable, actor-scoped storage in production and persist private seeds in an OS credential vault or HSM/KMS.
