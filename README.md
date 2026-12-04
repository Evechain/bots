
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
