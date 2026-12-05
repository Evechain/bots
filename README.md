
## Mobile resident-agent host

The Expo-managed iOS/Android host is in apps/mobile. It uses the same Agent v2 runtime, planner, encrypted storage abstractions and device policy engine as the shared packages.

From the repository root:

    npm install
    npm run mobile:typecheck
    npm run mobile:bundle
    cd apps/mobile && npx expo start

The host includes OS-backed secure key storage, an AES-GCM encrypted local vault, native Ed25519 key generation/signing, microphone recording, native share-sheet handoff, local notifications, best-effort background maintenance, a core public Entity directory browser and local/remote model endpoint configuration.

The OS does not allow an ordinary iOS/Android app to run an always-on unrestricted AI process. Background work is deferrable; iOS BGTaskScheduler may delay or skip it, and Android WorkManager has a 15-minute minimum interval. Voice calls open the system dialler and require the owner to tap Call. Voice notes and text use the native share sheet. Third-party messenger reactions require a separate provider bridge.

The mobile app can discover public Entities and create a resident device profile, but it clearly marks the profile as local-only until the selected Entity controller's signed Agent registration/key-enrollment and the participant's signed Personal Entity grant/assignment are confirmed by core. It never copies an Entity controller private key to a participant device.


### Mobile host capabilities

The host at `apps/mobile` reuses the shared Agent v2 packages. It provides encrypted profile/journal storage, native Ed25519 key generation, public Entity discovery, model chat and allowlisted action planning, voice-note recording, dialler handoff, OS share sheets, local notifications and deferrable background maintenance.

The host creates a **local device profile only**. It does not mark an Agent as enrolled until the selected Entity controller and participant have completed their separate authorized core signatures. iOS/Android background processing is opportunistic, phone calls are handed to the dialler, and voice/text are passed to the system share sheet rather than sent silently through third-party messengers.

## Multi-language developer SDKs

Developers can integrate Evechain Bots from JavaScript/TypeScript, Python, Go or Rust. Each SDK is a native package and uses the same signed Evechain/core transaction protocol.

| Language | Install |
| --- | --- |
| JavaScript / TypeScript | `npm install @evechain/bots-sdk@0.0.2` |
| Python | `python -m pip install evechainbots==0.0.2` |
| Go | `go get github.com/Evechain/bots/sdks/go@v0.0.2` |
| Rust | `cargo add evechainbots@0.0.2` |

SDK version `0.0.2` is the next release target. The release workflow publishes the matching JavaScript, Python and Rust package versions and creates the Go module tag `sdks/go/v0.0.2` after the `v0.0.2` Git tag is pushed. Install these versions after the release workflow completes successfully.

The SDK CI matrix builds/tests all four packages on Windows, Ubuntu and macOS. See [SDK documentation](docs/SDKs.md) for Entity creation examples, platform coverage, nonce/key-custody guidance and registry release setup.
