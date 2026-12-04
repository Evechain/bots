# Security policy

## Reporting

Do not publish exploitable details, private keys, device memory, access tokens or unredacted personal data in public issues. Use the security contact configured in the Evechain GitHub organization to report vulnerabilities privately.

## Security invariants

- Core signatures, nonces, capability grants and consensus receipts are authoritative.
- The inference model is never a signer and cannot grant itself privileges.
- Agent keys are generated and retained on the participant device. Enrollment sends only the public key and proof of possession.
- Provider credentials are resolved from a private local secret store or host environment, never from Entity metadata.
- Device memory is encrypted at rest; the passphrase is not stored beside the vault.
- Generic shell, arbitrary code execution and ambient file/network access are disabled by default.
- Critical, irreversible, financial, identity, permission and external-communication actions require explicit owner approval.
- Unknown tools, action names, scopes, provider endpoints and model output are untrusted.
- Ledger reconstruction restores only data that Evechain actually committed.

## Threat assumptions

Model output may be incorrect or adversarial. Provider responses may be malicious. Local files can be copied. Network responses can be stale. The device may be compromised. Encryption at rest does not protect information while the device is unlocked or compromised. A remote inference provider receives prompt context when remote inference is deliberately enabled.

Before enabling a device tool, review its implementation, OS permissions, data egress, output validation and approval policy. Never run unattended wallet transfers or private-key operations.
