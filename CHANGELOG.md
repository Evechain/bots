# Changelog

## [Unreleased]

### Documentation
- Rebuilt the repository overview, architecture, security, core compatibility, lifecycle, mobile, SDK and release guides from the current implementation.
- Added contribution guidance and aligned each published SDK README with its exported API.

## [0.0.2] — 2026-12-05

### Fixed
- Reject invalid, non-finite, circular and non-JSON values during canonical serialization before signing.
- Require a cryptographically secure random source for generated identifiers.
- Correct Agent vectorization to use all digest bytes and expand deterministically beyond 32 dimensions.
- Reject malformed public Entity manifests and inconsistent/cross-network ledger pages.
- Merge the structured-action instruction into the model's first system message.
- Deny unknown risk labels, require owner approval by default even for LOW-risk actions, and bind approvals to a hash of the complete action proposal.
- Bind device-tool execution to the Agent that created the proposal.
- Delete the private event journal when removing a local Agent profile.

### Release
- Align JavaScript, Python, Go and Rust SDK metadata at version 0.0.2.
- Align all language install instructions and the Go nested module tag with v0.0.2.
- Retire the one-time npm v0.0.1 bootstrap workflow; later versions use the normal tag-based publishing workflow.

### Validation
- Added regression coverage for canonical JSON, vector dimensions, approval tampering/defaults, planner prompts, Agent execution context, public Entity validation, ledger network identity and journal deletion.
- Cross-platform CI passed for the release commit. The v0.0.2 publishing workflow completed for npm, PyPI and crates.io, verified the Go module tag and finalized the GitHub Release. Registry publishing depends on external account permissions and repository publisher configuration.
