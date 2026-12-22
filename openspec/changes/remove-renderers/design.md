# Design

## Context

`packages/evals` renders documents and compares pictures. A picture shows more of a document than the library tests look at: those read a document, write it, read it again, and compare with `equals()`. That comparison goes through the same reader twice and ignores order, so a symmetric reader defect and each change of order pass.

## Goals / Non-Goals

**Goals:** each library defect that only `packages/evals` finds today fails a check of the library; then the renderers and `packages/evals` go.

**Non-Goals:** a change of `src/` outside tests, of the published API, of `./graph`, of the browser bundle, or of the CommonJS build.

## Decisions

**Compare bytes, not models.** The new corpus tests assert the text that the writer gives. One assertion covers types, order, and size. A hand-written document covers each record type; the three real documents cover size. Alternative: keep the scene counts of `evals` as snapshots. Rejected, because counts need the renderer and do not name the defect.

**Assert decoded values directly.** A byte comparison cannot see a wrong in-memory type that writes the same text, so one test asserts classes, IRIs, datatypes, and language tags after a read.

**Blank identifiers are renumbered in the expectation.** The reader drops `_:idN` and the writer numbers again. Two of the real documents have gaps in that numbering. The test renumbers the stored text in order of appearance and compares the rest byte for byte.

**The tarball check lives in `scripts/smoke.mjs`.** It needs a build, and `bun test` must work without one. The smoke gate already runs in CI and before each publish. It now packs, extracts into a temporary consumer, and loads by package name, instead of loading `dist/` by path. Dependencies are linked from the workspace, so the gate needs no network.

**Find the gap by mutation, not by reading.** Mechanical mutants of `src/` run against the library tests, and the survivors run against `packages/evals`. The baseline runs in a copy of the base commit, before a fixture moves. The mutants that only `evals` kills are the list that the new tests must kill.

**One design note replaces `docs/migration`.** Comments in `src/` cite sections of the migration documents by number. `src/` ships in the tarball, so those comments stay, and the note maps each cited section to its text.

## Risks / Trade-offs

- [The document is hand-written, so it could encode a wrong expectation] → it states what the library writes today; the Python corpus stays as the independent oracle for reading.
- [A future deliberate change of the output breaks the byte tests] → this is the purpose. The same change updates the fixture in a reviewed diff.
- [Mechanical mutants do not include each possible defect] → these mutants are added by hand: a string for a qualified name, sorted record identifiers, reversed attributes, a limit of 64 identifiers per type, an error above 50 records, a `label` that ignores `prov:label`, a removed export, a new dependency, no CommonJS declarations, and no `dist` in the tarball.

## Responsibility map

The rules of the protection that moves out of `packages/evals`. Tests are in `packages/tsprov/src` unless a script is named. "Findings" gives the ids of review round 1.

| Rule | Enforced by | Findings |
| --- | --- | --- |
| R1. A read and a write keep the compact JSON text of the stored documents | `serializers/json.test.ts`: "a read and a write keep …", "large real document" | K10, K11, D2 (D = the data review) |
| R2. The reader loses no record and no attribute name, also for a relation with an unset end | `serializers/json.test.ts`: "no corpus file loses a record or an attribute name" (compares raw JSON, not two reads) | D1 |
| R3. `unified()` keeps the order of records, attributes, values, and bundles of the stored documents. No test covers a merge of records that have more than one attribute | `serializers/json.test.ts`: "unified() merges …", "large real document"; `transformations.test.ts`: "keeps the order of the bundles" | K1, K2 |
| R4. `getRecords()` keeps the order of the identifiers, and `attributes` and `extraAttributes` keep the order of the names. No test covers the order of the values in `attributes` | `serializers/json.test.ts`: "the public views of a document …" | C1 |
| R5. Each decoded value has its PROV type, and a record has its label | `serializers/json.test.ts`: "the reader gives each value its type …" | |
| R6. Each constant names its term of the standard | `index.test.ts`: "each constant names …" | |
| R7. The exports and the runtime dependencies change only in a reviewed diff | `index.test.ts`; types in `scripts/smoke.mjs` `typecheckSmoke` | |
| R8. The tarball holds each file of the `exports` map, loads as ESM, CommonJS, and a classic script, and typechecks | `scripts/smoke.mjs` | C3, K7, K15 |
| R9. No document cites a removed file, except the archived changes and the table of section numbers in `docs/design.md` | a search for the removed names over text and binary files | K5, K6, C4, D4, D8, D9 |

There is no access rule, no cache, and no concurrent operation in this change.

Known limits, in `src/` and thus outside this change: a time without an offset gets the zone of the machine; the writer uses plain objects as maps, so an identifier such as `constructor` breaks the output.

Questions for the user: none.
