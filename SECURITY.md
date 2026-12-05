# Security policy

Security reports are welcome. A report that gives the maintainers time to investigate and prepare a fix is safer for users than a public disclosure of an exploitable issue.

## Reporting a vulnerability

**Do not open a public issue or pull request for an unpatched vulnerability.** Do not include private keys, seed phrases, access tokens, unredacted Agent journals, private prompts or personal data in a public report.

Use GitHub's private vulnerability reporting for this repository when the **Report a vulnerability** option is available:

1. Open the [Evechain Bots Security page](https://github.com/Evechain/bots/security).
2. Choose **Report a vulnerability**.
3. Provide a clear description, affected version or commit, impact, reproduction steps and any proposed mitigation.
4. Include only the minimum proof-of-concept data needed to demonstrate the issue. Redact credentials and personal data.

If private vulnerability reporting is unavailable, contact the repository maintainers through a verified private Evechain organization channel and ask for a secure reporting route. Do not publish exploit details while arranging contact.

Please do not send reports to an unverified address or paste credentials into chat, issue comments or CI logs.

## What to include

A useful report identifies:

- The affected package, app, workflow or public SDK version.
- The commit SHA or release tag where the issue was observed.
- The security boundary being crossed and the impact an attacker could achieve.
- Exact reproduction steps, logs and a minimal proof of concept.
- Whether the issue requires local device access, owner interaction, a compromised model provider, network access or another precondition.
- A suggested mitigation, if one is known.

The maintainers will acknowledge and assess reports through the private channel used for disclosure. No response-time or remediation-time commitment is made by this policy.

## Scope

The security boundary includes the source and release artifacts in this repository:

- Shared serialization, hashing, identity and network protocol code.
- Transaction signing, nonce handling, ledger-event validation and Entity discovery.
- Agent runtime, model context construction, action parsing and local policy evaluation.
- Device tools, key handling, encrypted storage and deletion/recovery behavior.
- The Expo mobile host and its native integrations.
- SDK packaging, GitHub Actions publishing workflows and repository release configuration.

Evechain/core has its own authority and security boundary. Report core consensus, ledger, authorization or wallet defects to the maintainers of the affected core repository as well. A Bots client-side defect that exposes a core trust boundary is still in scope here.

## Security design commitments

- Evechain/core remains authoritative for network identity, permissions, signed operations and ledger finality.
- The model provider is not an Agent principal and never receives an Agent private signing key.
- Model output is untrusted input. It is parsed as a bounded structured proposal and checked against the host's registered tool set.
- Device action approval is bound to the exact proposal ID and content hash. The host remains responsible for authenticating the approving owner.
- Agent keys and provider credentials do not belong in Entity metadata, prompts, source code or logs.
- Public Entity discovery is opt-in through explicit metadata; public metadata must not contain secrets or private participant data.
- Local encryption protects stored data at rest, not data on an unlocked or compromised device.
- Remote inference is a separate data boundary and must be explicitly enabled by the owner.
- Local Agent deletion does not revoke a network Agent or delete immutable ledger history.

## Supported security contact boundaries

This policy does not promise a formal bug-bounty program, service-level response time, third-party audit or guaranteed remediation window. Please share exploit details only through the private reporting route.
