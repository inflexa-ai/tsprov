# Tasks

## 1. Protection in the library

- [x] 1.1 Move the three real documents to `packages/tsprov/fixtures/`, and assert the bytes of a read and a write
- [x] 1.2 Assert the bytes of a document with each record type, repeated identifiers, a default namespace, and a bundle
- [x] 1.3 Assert decoded value types and `label`
- [x] 1.4 Assert the public exports and the runtime dependencies
- [x] 1.5 Make `scripts/smoke.mjs` examine the packed tarball, with `tsc`
- [x] 1.6 Show that each mutant that only `packages/evals` killed now fails a library check

## 2. Removal

- [x] 2.1 Delete `packages/tsprov-render-*`, `packages/evals`, and `docs/rendering`
- [x] 2.2 Correct the root `package.json`, `bun.lock`, and `.github/workflows/test.yml`
- [x] 2.3 Correct `README.md`, `RELEASING.md`, and `DEVIATIONS.md` (delete D15 to D21)

## 3. Design note

- [x] 3.1 Write `docs/design.md`, delete `docs/migration`, and correct each link

## 4. Proof

- [x] 4.1 Compare the packed tarball with the tarball of the base commit: the same paths and the same bytes, except `CHANGELOG.md`
- [x] 4.2 Check that no document links to a missing file, and that `bun.lock` names no removed package
