# Mobile host

The application under `apps/mobile` is an Expo-managed iOS/Android host for the TypeScript Agent runtime. It composes the workspace packages directly; it is not a separate implementation of the Agent state machine.

## 1. Application stack

The application manifest currently declares Expo SDK 58, React Native 0.88 and React 19.3. Its main entry is Expo Router. The app uses Expo SecureStore, Expo Crypto, Expo File System, Expo Audio, Expo Speech, Expo Sharing, Expo Notifications and Expo Background Task.

The CI workflow checks Expo package compatibility, TypeScript and Android/iOS bundle exports. It does not replace device testing of native permissions, secure storage or background scheduling.

## 2. What the app does

The current host supports:

- Reading and saving the local mobile settings.
- Discovering active, explicitly public Bots Entities from the configured core ledger.
- Creating a device-local Agent keypair and local Agent profile.
- Resuming a stored local profile and its encrypted journal.
- Sending chat requests to an OpenAI-compatible model provider.
- Creating structured proposals for the registered mobile tool allowlist.
- Presenting an in-app approve/reject control and recording action outcomes locally.
- Speaking the latest reply with the device's speech engine.
- Recording a voice note and offering it through the OS share sheet.
- Scheduling local reminders and handing URLs or telephone URIs to the OS.
- Registering best-effort local lifecycle and memory-compaction maintenance.

The app does not silently send SMS, WhatsApp, iMessage or other third-party messages. The share sheet opens and the owner chooses the destination. A telephone URI opens the system dialler; the owner must place the call.

## 3. Local-only Agent creation

The current **Create a resident Agent** screen asks for Person ID, Personal Entity ID, selected Entity ID, display name and gender presentation. It then:

1. Generates an Ed25519 keypair using the native cryptographic random source.
2. Stores the public/private key record in the encrypted vault.
3. Builds an AgentV2 local profile.
4. Creates a local ResidentAgentEngine and event journal.
5. Saves the active local Agent ID in SecureStore.

This flow does **not** submit `RegisterAgent`, `EnrollAgentKey`, `GrantCapability` or `AssignAgent` to Evechain/core. The Person and Entity IDs entered on this screen are local references; their existence and authority are not verified by the local creation path.

The current app therefore displays the profile as **LOCAL DEVICE PROFILE · NOT YET ENROLLED ON-CHAIN**. On-chain provisioning is implemented as a separate TypeScript workspace helper requiring both the Entity controller signer and participant signer. The mobile screen does not yet wire that helper or a delegated signing broker into its user flow.

See [Entity and Agent lifecycle](ENTITY_LIFECYCLE.md) for the full provisioning contract.

## 4. Storage and key custody

The mobile vault has two parts:

- A random 256-bit AES key stored in Expo SecureStore, backed by the platform secure storage.
- A JSON document encrypted using AES-GCM and written to the app's Documents directory.

The vault uses application-specific additional authenticated data. If encrypted data exists but the SecureStore key is missing, the implementation fails closed and does not create a replacement key over the existing data.

The vault contains Agent profiles, device Agent key records, local memory journal, semantic summaries and mobile settings. The model API key is stored separately through Expo SecureStore. The active Agent ID is also stored in SecureStore.

This provides data-at-rest protection under the OS secure-storage and app-sandbox assumptions. It is not protection against a compromised unlocked device, malicious host code or data intentionally sent to a remote provider.

## 5. Network and Entity discovery

The default API URL in the settings model is `http://127.0.0.1:8080`. Configure it to the reachable Evechain API endpoint for the device. On a physical phone, `127.0.0.1` refers to the phone itself, not a development computer on the same Wi-Fi network.

The discovery service connects to `/v1/network/info`, then scans paginated ledger events and constructs the latest Entity records. Only active Entities with a valid public Bots manifest are listed. The directory does not grant access or authorize subsequent operations.

Use HTTPS for a remote or production endpoint.

## 6. Model inference and privacy

The mobile app currently supports the OpenAI-compatible chat-completions interface. Settings include provider ID, model ID, base URL, optional API key and an `allowRemoteInference` switch. Remote inference is disabled by default.

For local development, the default model URL is `http://127.0.0.1:11434/v1`. As with the API URL, a physical device's loopback address points back to the phone. Use an endpoint reachable from the phone or run the app in a suitable simulator/development environment.

The chat flow records the owner message as a local observation, assembles Agent context, calls the model and records the reply as a local outcome. The model adapter treats private local memory and recent events as a separate remote data boundary and requires explicit context consent before those selected details are included in a remote request. The owner request itself is sent to the provider when the request is processed.

Provider retention, logging, training and location policies are controlled by the provider, not this application.

## 7. Current device tools

The host registers four tools:

| Tool | Current behavior |
| --- | --- |
| `network.external.open_url` | Validates an HTTP(S) URL and opens it using React Native Linking |
| `external.call.dial` | Validates a telephone number and opens the native dialler |
| `external.message.share` | Opens the native share sheet with text |
| `notifications.schedule` | Requests notification permission and schedules a local reminder |

The host currently enables policy defaults that require approval for LOW and MEDIUM actions. HIGH and CRITICAL actions always require fresh approval. Sensitive tool-name prefixes are elevated to their protected minimum risk even when the model labels the proposal LOW.

The in-app approval control constructs an owner approval record after the user taps the button. It is not biometric authentication, an OS-authenticated assertion or a cryptographic user signature. The shared policy engine trusts the host to make that approval record honestly. See [Security model](SECURITY_MODEL.md) before adding tools with higher impact.

The action card currently presents the tool name, resource scope, effective risk label and arguments. Hosts extending the tool set should also present the reason, expiry, resource estimates and expected side effects before requesting approval.

## 8. Voice, notifications and background work

Voice notes use Expo Audio and request microphone permission at runtime. The recording is saved in the app's Documents area and shared only after the owner chooses the share action.

Voice output uses the device's text-to-speech engine. Available voices and behavior depend on the operating system and installed voice packs.

Notifications require OS permission. URL and dialler actions are handed to the operating system. Messaging providers, direct calls, message reactions and other third-party integrations require separate permissioned adapters and are not silently implemented by the current app.

The registered background task only resumes the local engine, reconciles lifecycle state and compacts the local journal while keeping the most recent 96 events. It does not call a model, execute pending tool proposals, poll the network or run as an always-on daemon.

iOS and Android schedule deferrable background work. A task can be delayed or skipped due to battery, application state, network availability or platform policy. Foreground execution is the reliable place for interactive Agent work.

## 9. Development

From the repository root:

```sh
npm install
npm run mobile:typecheck
npm run mobile:bundle
```

Start the Expo development server:

```sh
cd apps/mobile
npx expo start
```

The repository includes EAS development, preview and production build profiles in `apps/mobile/eas.json`. A development build and physical-device validation are required to verify native behavior that a JavaScript bundle export cannot prove.

## 10. Production checklist

Before shipping a host build:

- Configure a reachable HTTPS Evechain API endpoint and the intended network ID.
- Configure a model endpoint and ID that exist at the selected provider.
- Keep remote inference disabled unless the owner has reviewed and accepted the provider data boundary.
- Confirm secure storage behavior on real iOS and Android devices, including missing-key recovery.
- Test key backup/recovery and local deletion behavior without logging private seeds.
- Review every tool's scope, data egress, OS permission and risk classification.
- Improve the approval screen to include all material proposal details and connect it to a trusted owner-authentication flow where the risk requires it.
- Test microphone, notification, share-sheet and dialler hand-offs on physical devices.
- Treat background work as opportunistic rather than guaranteed.
- Keep wallet signing and network mutation disabled until a separately reviewed core-authorized flow exists.
