# Release process

This document describes how the four SDK packages and the GitHub Release are published from this repository.

## 1. Release artifacts

The coordinated SDK release uses one version across:

| Package | Version source | Registry/location |
| --- | --- | --- |
| JavaScript / TypeScript | `sdks/javascript/package.json` | npm: `@evechain/bots-sdk` |
| Python | `sdks/python/pyproject.toml` | PyPI: `evechainbots` |
| Rust | `sdks/rust/Cargo.toml` | crates.io: `evechainbots` |
| Go | `sdks/go/client.go` (`Version` constant) | Go module tag: `sdks/go/vX.Y.Z` |
| GitHub Release | root Git tag `vX.Y.Z` | GitHub Releases |

The latest published SDK version is `0.0.2`. This is a pre-1.0 release line.

## 2. Release prerequisites

Before preparing a version:

1. Update all four SDK version sources to the same value.
2. Update the changelog and language-specific install examples if they include an explicit version.
3. Run `npm run sdk:version:check`.
4. Run the repository checks and all four SDK test suites.
5. Confirm the intended workflow revision is on the commit that will receive the release tag.
6. Verify registry credentials and OIDC publisher configuration before starting the release.

A release tag runs the workflow definition from the tagged commit. Fixes made on a later branch or on `main` do not change the code used by an older tag.

## 3. CI and local verification

The standard repository CI workflow checks:

- The aligned SDK versions.
- JavaScript SDK build and tests.
- Python package installation and tests.
- Go module tests.
- Rust crate tests.
- The SDK build/test matrix on Windows, Ubuntu and macOS.
- Core TypeScript typecheck/tests.
- Mobile TypeScript and Android/iOS Expo exports.

Run the local checks described in [Contributing](../CONTRIBUTING.md). Do not tag a release while required checks are failing.

## 4. Registry credentials and publisher setup

The release workflow requires account-side configuration. It cannot create registry permissions by changing source files.

### npm

The current workflow publishes with the repository Actions secret `NPM_TOKEN`. The token must have package publish/write access to `@evechain/bots-sdk`. Use a scoped granular token where supported. Never commit the value or print it in a job log.

The workflow writes the secret to a temporary npm user configuration for the publish step and removes that file on exit. The current token-based step does not publish npm provenance through OIDC.

### PyPI

The Python job uses PyPI trusted publishing (OIDC) with the GitHub environment named `pypi`. The configured publisher must match:

- Owner: `Evechain`
- Repository: `bots`
- Workflow: `publish-sdks.yml`
- Environment: `pypi`

The environment name in GitHub and in the PyPI publisher configuration must match.

### crates.io

When the exact crate version is not already published, the Rust job requires the repository Actions secret `CARGO_REGISTRY_TOKEN`. Create the token in the crates.io account that owns the crate and store it as a repository secret. The workflow sends a descriptive User-Agent for the crates.io version preflight.

### Go and GitHub Release

The Go job runs `go test ./...` and creates the nested tag `sdks/go/vX.Y.Z` at the release commit if it does not already exist. The final job edits or creates the GitHub Release after all required publish and verification jobs succeed.

## 5. Normal release sequence

The normal release path is a root tag push:

1. Merge the release-ready changes to `main`.
2. Confirm the release commit contains the intended `.github/workflows/publish-sdks.yml`.
3. Create and push the root tag `vX.Y.Z` at that commit.
4. Open the [Publish Evechain Bots SDKs workflow](https://github.com/Evechain/bots/actions/workflows/publish-sdks.yml).
5. Confirm version verification, npm, PyPI, crates.io, Go and GitHub Release jobs complete successfully.
6. Verify the registry package pages and the GitHub Release before announcing the version.

The workflow checks the exact version before publishing and skips a registry upload when that exact version is already present. Published package versions cannot be overwritten; prepare a new version for a subsequent code change.

## 6. Manual workflow dispatch and tag recovery

The workflow also exposes a manual `workflow_dispatch` input named `release_tag`. A manual run validates the requested semantic version and compares it to all four SDK manifests. It then force-updates the root tag to the selected branch commit before running the publishing jobs.

This path exists to recover an existing tag whose workflow definition is stale. Use it only after reviewing the tag and branch state. Pushing the tag from the manual job also triggers the normal tag-push workflow, so two workflow runs can be created for the same tag. Exact-version checks protect already-published artifacts, but maintainers must inspect both runs and avoid using this recovery path for an ordinary first-time publication.

Do not re-run an old failed tag attempt when the tag points to a commit with an outdated workflow. Update the release tag to a commit containing the corrected workflow, or use the reviewed manual recovery path.

## 7. Historical bootstrap workflow

`.github/workflows/bootstrap-npm-package.yml` is retired. It exists as a historical notice for the first `0.0.1` npm publication and does not build or publish packages. All new coordinated releases use `publish-sdks.yml`.

## 8. Release integrity

- Never put registry tokens in source, package metadata, issue comments or logs.
- Keep all package version sources aligned.
- Do not reuse an existing published version for different code.
- Keep tag and release commit history auditable.
- Do not skip failed tests to force a release.
- Do not claim an Agent lifecycle feature is supported by a public SDK unless the package exports and tests it.
