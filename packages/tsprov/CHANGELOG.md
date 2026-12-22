# Changelog

All notable changes to `tsprov` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/), and the project adheres to semantic versioning.

## [Unreleased]

### Not yet included

PROV-XML, PROV-RDF, DOT (graph-visualisation) rendering, and the CLI. See `DEVIATIONS.md` for
intentional divergences from the Python reference. Note the
`@inflexa-ai/tsprov/graph` layer (multi-digraph + lineage queries) *did* ship in `0.5.0`; only
DOT/image rendering of that graph remains out of scope.

## [0.7.0] — 2026-12-22

### Changed

PROV-JSON output has other bytes than 0.6.0 for the inputs below. If you compare or hash the output, read
this list. A signature over stored text stays valid when the verifier uses the stored text. This version
reads the documents of 0.6.0 with the same values, except a bundle identifier whose prefix the bundle binds
again (below), and a time without an offset. 0.6.0 gave such a time the zone of the machine: when it stored the
time with that offset, a merge with the same time from this version has two values, and `unified()` throws
unless you set `formalAttributeConflict`.

- **`$` is always a string**, as the W3C schema of PROV-JSON requires: `{"$":7,"type":"xsd:int"}` becomes
  `{"$":"7","type":"xsd:int"}`.
- **A whole number has the type of its range**: 3000000000 has the type `xsd:long`, and not `xsd:int`. A
  number outside the range of `xsd:long` has the type `xsd:integer`, with each digit and no exponent.
- **`NaN`, `Infinity`, and `-Infinity`** are `"NaN"`, `"INF"`, and `"-INF"`. Before, each was `null`.
- **A typed number that a `number` cannot give back stays a `Literal`** with its text and its type, for
  example `9007199254740993` typed `xsd:long`, `2.0` typed `xsd:double`, and `0x10` typed `xsd:int`. Before,
  the first lost a digit, the second became an `xsd:int`, and the third became 16.
- **Anonymous records get their numbers type by type** (`_:id1`, `_:id2`), which is the order that a reader
  sees. Before, a write, a read, and a write changed the numbers of interleaved types.
- **Each anonymous record has its own identifier.** Before, equal records were a list below one identifier,
  which the W3C schema refuses.
- **The PROV attributes of a record come before its other attributes.**
- **`unified()` keeps the first of equal anonymous records.** Before, it kept each copy, and the text grew
  with each merge. `ProvGraph` uses `unified()`, thus equal anonymous relations are one edge.
- **A time without an offset is written without one**, and a JavaScript `Date` is written in UTC. Before,
  both got the offset of the machine. A time of day without a date is not a time.
- **Two times with an offset are equal when they are the same instant**, as in Python. Thus a `Date` that
  0.6.0 stored in the zone of its machine merges with the same `Date`.
- **A `DateTime` in a zone whose offset has seconds is written in UTC**, for example a time of the year 1850 in
  New York: `1850-01-01T00:00:00-04:56` is now `1850-01-01T04:56:02+00:00`. Before, the time moved by the seconds.
- **A `Literal` made from a number has the XSD text of the number**: `new Literal(Infinity, XSD_FLOAT)` has the
  value `INF`, and not `Infinity`, and 1e21 has all its digits.
- **PROV-N changes too for these values**: `2.0` typed `xsd:double` was `"2" %% xsd:float`, and is
  `"2.0" %% xsd:double`. A literal typed `prov:QUALIFIED_NAME` is a name, `'ex:n'`. Times change as in PROV-JSON.
- **`ProvActivity.setTime()` converts its values** as the constructor does, and refuses a text that is not a
  time. Before, it kept each text as it was.
- **Equality does not depend on the side.** An anonymous record does not equal an identified one, a bundle
  does not equal a document, and a document does not equal one that has one more bundle.
- **`@types/luxon` is a dependency**, because the published declarations import it. Before, a consumer in
  strict mode had to install it.
- **The identifier of a stored bundle can have another IRI.** If a bundle binds the prefix of its own identifier
  again, the reader now uses the declaration of the bundle, as Python does. The same applies to an identifier
  without a prefix, when the bundle has its own default namespace. For
  `{"prefix":{"default":"http://d/"},"bundle":{"b":{"prefix":{"default":"http://e/"}}}}`, 0.6.0 gave
  `http://d/b`, and this version gives `http://e/b`. `DEVIATIONS.md` (D25) has a rare limit.
- **PROV-N text keeps each value and its datatype.** Python `prov` 3.3.1 reads the output for the
  conformance corpus and for generated values, and gets equal values. `DEVIATIONS.md` (D5, D22 to D26, and D31)
  lists the differences that stay. ([#27](https://github.com/inflexa-ai/tsprov/issues/27))
  - A number keeps each digit. An integer is bare, or has `xsd:long` or `xsd:integer`. Each other
    number is `xsd:double`. Before, `1234567890` was `"1.23457e+09" %% xsd:float`.
  - A boolean is `true` or `false`, not `1` or `0`.
  - A backslash, a double quote, and a carriage return are escaped in strings and IRIs. The special
    characters of a name are escaped.
  - Each name has a declaration that gives its IRI. If the usual prefix is not possible, the writer
    declares a fresh prefix `nsN`.
- `getProvN()` and `serialize("provn")` throw `ProvException` for a value that PROV-N cannot hold.
  Examples are an IRI with a space, a malformed language tag, and a bundle without an identifier. Before, the
  text did not parse. They also throw for a membership record with more than one member. Before, the text had
  only the first member.

### Fixed

- Records, attributes, prefixes, and bundles with a name such as `constructor`, `toString`, or `__proto__`
  are written and read correctly.
- A `Literal` with an empty language tag is a literal without a tag. Before, its type was the text
  `undefined`.
- Two different records never have the same comparison key, also when their values contain control
  characters. Before, two such anonymous records got one identifier.
- The calendar, the locale, and the digits in the settings of luxon do not change a time.
- A `Literal` typed `prov:QUALIFIED_NAME` and the same name are one value.
- The PROV-JSON reader gives a warning (`setWarningHandler()`) for each part of the input that it drops: a
  name or a datatype with an unknown prefix, an invalid time, and a value that is not a string, a number, or a
  boolean. Before, `{"value": 3}` became the text `undefined`.
- A full IRI compacts to the correct name when it contains the namespace IRI more than one time.
  `http://ex/r?u=http://ex/a` was `http://ex/r?u=a`. This changes PROV-JSON for such a name.
- The PROV-JSON reader resolves a bundle identifier with the prefixes of the bundle. If the prefix
  gives another IRI there, the writer declares a fresh prefix in the bundle.

## [0.6.0] — 2026-08-27

### Added

- **A prebuilt browser bundle ships in the dist**: `dist/browser/tsprov.min.js` (with
  `tsprov.min.js.map`) is a minified classic script (IIFE) that registers a single global,
  `tsprov`, exposing the flat union of the root and `/graph` entry points — including `read`,
  `ProvGraph`, `provToGraph`, `resolve`, `resolveUnique`, and `lineage` — with `luxon` inlined.
  Stage the file into page assets and load it with a relative `<script src>` (it works on
  `file://` pages, where ES modules refuse to load). The publish-gating smoke test executes the
  bundle under classic-script semantics. ([#21](https://github.com/inflexa-ai/tsprov/issues/21))

### Changed

- **tsprov is now published to the public [npm registry](https://www.npmjs.com/package/@inflexa-ai/tsprov)**
  instead of GitHub Packages: `npm install @inflexa-ai/tsprov` works with no `.npmrc` scope mapping
  and no auth token. Releases are published from CI with npm provenance attestations, and each
  release is tagged (`vX.Y.Z`) with a matching GitHub Release. The published package now also ships
  `NOTICE` and `CHANGELOG.md`.
- **`CITATION.cff`'s `version` is derived from `package.json`** instead of being maintained by
  hand: release PRs run `.github/citation/sync.sh` alongside the version bump, and the `test`
  check fails any PR where the two drift apart. The per-version Zenodo DOI no longer appears in
  `CITATION.cff` — Zenodo mints it only after the tag is published, so a value written into the
  file could only ever name the previous release; the concept DOI (which always resolves to the
  latest release) remains.

## [0.5.1] — 2026-07-11

### Fixed

- **`src/graph/resolve.ts` contained a literal NUL (U+0000) byte** inside the `normalizeAttrValue`
  JSDoc (the value-key separator was embedded as the raw character instead of a printable
  stand-in). The byte made some tools classify the source file as binary — silently excluded from
  text searches, shown as `Bin` in diffs. It is now the printable `␀` (U+2400) symbol. No code
  change; published `dist/` output is unaffected in behavior.
- Graph-layer doc comments no longer reference internal planning artifacts; the rationale is
  stated inline where a citation used to be.

## [0.5.0] — 2026-07-11

### Added

- **Graph & lineage layer under the `@inflexa-ai/tsprov/graph` subpath.** A new optional entry
  point — the core public surface and its `luxon`-only dependency are unchanged — for querying
  provenance as a graph. Zero new dependencies.
  - **`ProvGraph`** with `provToGraph` / `graphToProv`: a hand-rolled multi-digraph built from
    `document.flattened().unified()`, matching Python `prov.graph` behavior (first-two-formal-
    attributes edges, inferred-endpoint sentinel). Two deliberate divergences: bundled records
    participate as nodes/edges, and the null-bundle sentinel becomes an explicit `inferred` flag
    (`DEVIATIONS.md` D13/D14).
  - **`resolve` / `resolveUnique`**: a composable selector stage (exact QName/URI, localpart/suffix,
    substring/regex, record-class filter, attribute predicates, injectable matcher) that surfaces
    *all* matches with typed matched/ambiguous/not-found results.
  - **`lineage`**: a directional (`backward` / `forward` / `both`), bounded, cycle-safe
    breadth-first walk returning a flat result (nodes, edges, roots, truncation frontier).
  - **Views** — `toProvDocument` (a standalone document under a `referenced` reference-closure
    fixpoint or `none`, with opt-in `tsprovq` frontier annotation), `toFlatGraph` (JSON-safe
    projection), and `lineagePaths` (bounded, orientation-labeled simple-path enumeration).

## [0.4.0] — 2026-07-06

### Added

- **Opt-in single-valued merge for caller-named non-formal attributes.** `UnifiedOptions` now
  accepts `singleValued?: Iterable<QualifiedNameCandidate>` — non-formal attribute names that
  `unified()` resolves under the existing `formalAttributeConflict` policy instead of unioning
  their values into a multi-value. Naming an attribute here makes a later record's value supersede
  (`"last"`) or be discarded (`"first"`), exactly as a single-valued formal attribute already does,
  so a status/outcome attribute re-emitted across a durable-workflow resume keeps only its latest
  value rather than a contradictory union — while an idempotent replay of identical values still
  dedupes. Unresolvable candidates are ignored (that attribute stays multi-valued). Additive and
  backward-compatible; the default merge is byte-identical to before. See commit `97941c7`.

## [0.3.0] — 2026-07-06

### Added

- **Opt-in merge policy for `unified()` formal-attribute conflicts.** `ProvBundle.unified` and
  `ProvDocument.unified` now accept `{ formalAttributeConflict?: "throw" | "first" | "last" }`
  (default `"throw"`). Previously, unifying two same-identifier records that carried different
  values for a single-valued formal attribute (e.g. two `prov:startTime`s on one activity) always
  raised `"Cannot have more than one value for attribute …"`. Consumers whose records can
  legitimately be observed more than once — an event source that replays on crash recovery — can now
  pass `"first"` (keep the earliest-recorded value) or `"last"` (last-write-wins), both ordered by
  record insertion order. The default is unchanged and byte-identical to the Python reference; see
  `DEVIATIONS.md` D12. New public types: `FormalAttributeConflictPolicy` and `UnifiedOptions`.

## [0.1.1] — 2026-06-25

### Fixed

- **The published runtime was non-functional.** `0.1.0` shipped a `bun build` bundle that was
  tree-shaken empty — `import { ProvDocument } from "@inflexa-ai/tsprov"` threw
  `"NamespaceManager" is not declared in this file` at load, even though the `.d.ts` were complete.
  Root cause: `"sideEffects": false` was declared while the serializer modules self-register at
  import time (`registerSerializer(...)`), which let the bundler strip the implementation (and the
  default-format JSON registration) out of the re-export barrel.
- The runtime is now emitted **per-module by `tsc`** (no bundler, no tree-shaking) — a deterministic
  mirror of the per-module `.d.ts` — and `"sideEffects": false` was removed. A post-build smoke test
  (`scripts/smoke.mjs`, run by `prepublishOnly` and CI) loads both the ESM and CJS entry points and
  round-trips a document, so a runtime-broken build can no longer be published.

## [0.1.0] — 2026-06-19

The first feature-complete core, ported from the Python `prov` library (v2.1.1).

> **Note:** the `0.1.0` artifact was non-functional at runtime; use `0.1.1`. See above.

### Added

- **PROV-DM in-memory model**: `Identifier`, `QualifiedName`, `Namespace`, `Literal`; the record
  hierarchy (`ProvRecord` → `ProvElement`/`ProvRelation` → 3 elements + 15 relation classes);
  `NamespaceManager`, `ProvBundle`, `ProvDocument`.
- **Content-based value equality** (`equals()` / canonical `key`) — the core correctness guarantee,
  validated against the full 398-file Python PROV-JSON conformance corpus via a round-trip oracle.
- **Fluent authoring API** on both containers (`doc.wasGeneratedBy(e, a)`) and records
  (`e.wasGeneratedBy(a)`), with the camelCase PROV vocabulary primary and descriptive aliases.
- **Serializers**: PROV-JSON (serialize + deserialize) and PROV-N (serialize; byte-exact vs Python).
- `read()` convenience reader with format auto-detection.
- Sub-bundles, `flattened()`, namespaces, anonymous identifiers.
- Dual ESM + CJS build with `.d.ts`; core dependency: `luxon` only.
