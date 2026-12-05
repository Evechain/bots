# Evechain Bots Go SDK

Native Go client for creating Evechain Web4 Entities through the signed transaction API.

- Module: `github.com/Evechain/bots/sdks/go`
- Current version: `v0.0.2`
- Go: 1.22 or later

The Go module is independent of Node.js. It does not contain the repository's TypeScript resident Agent runtime.

## Install

```sh
go get github.com/Evechain/bots/sdks/go@v0.0.2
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
    if err != nil {
        log.Fatal(err)
    }

    client, err := bots.NewClient(os.Getenv("EVECHAIN_API_URL"))
    if err != nil {
        log.Fatal(err)
    }
    client.ExpectedNetworkID = os.Getenv("EVECHAIN_NETWORK_ID")

    metadata, err := bots.BuildEntityBotMetadata(
        "openai-compatible",
        "your-existing-model-id",
    )
    if err != nil {
        log.Fatal(err)
    }

    result, err := client.CreateEntity(
        context.Background(),
        bots.CreateEntityInput{
            EntityType: bots.EntityOrganization,
            Name:       "Example workspace",
            Metadata:   metadata,
        },
        signer,
    )
    if err != nil {
        log.Fatal(err)
    }

    log.Printf("created: %#v", result)
}
```

The helper returns standard Bots metadata with directory visibility set to `PRIVATE`. The returned Entity is created only if the signer has the authority required by Evechain/core.

## Connection and protocol check

`client.Connect(ctx)` reads the network information endpoint and checks the supported protocol version (`vector-network/2.0.0`). Set `ExpectedNetworkID` before connecting when an application must bind to one specific network.

The client exposes `HTTP` so an application can supply an appropriately configured HTTP client. Keep production endpoints on HTTPS and configure timeouts and transport policy deliberately.

## Signers and key custody

- `NewEd25519Signer()` generates a signer using the Go cryptographic random source.
- `Ed25519SignerFromSeed(seed)` restores from a 32-byte Ed25519 seed.
- `Signer` is an interface, so a host can supply a managed signing implementation.
- `PrivateSeedHex()` exposes the local seed for persistence/import workflows.

Never print, commit or send private seed material to a model or API. Use an OS credential vault, HSM, KMS or managed signer for long-lived production identities.

## Nonce handling

The default `InMemoryNonceProvider` is process-local and not crash-safe. For a persistent service, implement `NonceProvider` and assign it to `client.Nonces`:

```go
type NonceProvider interface {
    Reserve(networkID, actorPublicKey string, minimumNextNonce uint64) (uint64, error)
}
```

The implementation must coordinate concurrent workers and persist independent counters per network ID and actor public key. Do not reset the counter while continuing to use the same signing key.

## Available client surface

Version 0.0.2 exports network connection, Ed25519 signing, metadata construction and the signed `CreateEntity` operation. The public Go package does not yet expose Agent registration, Agent key enrollment, capability grants, assignments, the resident Agent runtime, device storage or tool execution.

## Tests

From the repository root:

```sh
cd sdks/go
go test ./...
```

The release CI workflow runs this module's tests on Windows, Ubuntu and macOS.

See [SDK overview](../../docs/SDKs.md) and [Core compatibility](../../docs/CORE_COMPATIBILITY.md).
