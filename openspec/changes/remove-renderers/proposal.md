# Proposal

## Why

The repository carries a family of renderer packages that is not on npm and has no known user. Its private test package, `packages/evals`, is at the same time the only thing that catches some defects of the published library (issue #29). The renderers can go only after that protection lives in the library.

## What Changes

- Add direct library tests for value types and `label`, record and attribute order, three large real documents, the public exports, and the permitted runtime dependencies.
- Make the smoke gate pack the library, install the tarball into a temporary consumer, load each entry point through the package name, and typecheck the consumer with `tsc`.
- Remove `packages/tsprov-render-*`, `packages/evals`, and `docs/rendering`, with their build, workflow, lockfile, and documentation text.
- Replace `docs/migration` with one design note that keeps the reasons that still apply.

No published function, type, or byte changes, except the packed `CHANGELOG.md`.

## Capabilities

### New Capabilities

- `output-protection`: what the checks of the library guarantee about the PROV-JSON it reads and writes, its public surface, and its published tarball.

### Modified Capabilities

None.

## Impact

- `packages/tsprov`: test files, test fixtures, and `scripts/smoke.mjs`. `src/` changes in tests only.
- Root `package.json`, `bun.lock`, `.github/workflows/test.yml`.
- `README.md`, `RELEASING.md`, `DEVIATIONS.md`, `CLAUDE.md`, both copies of `CHANGELOG.md`, `docs/`.
- `@dagrejs/dagre` leaves the lockfile, so Dependabot stops proposing bumps for it.
