# Tasks

Each group lands its tests, its DEVIATIONS rows, and its changelog lines. Each test fails on main first.

## 1. Values

- [x] 1.1 Store text that 0.6.0 wrote, with the values that 0.6.0 read from it. Verify: the script that made it runs against the published 0.6.0
- [x] 1.2 One function gives the text and the type of a number, and one rule decides when a literal becomes native. Verify: tests of the range limits, inexact integers, whole doubles, malformed text, text of 0.6.0
- [x] 1.3 An empty language tag is no tag. Verify: `literal.test.ts`, `json.test.ts`
- [x] 1.4 A time without an offset stays without one, a `Date` is UTC, `setTime()` uses the same conversion. Verify: `datetime.test.ts`, and a test that runs the writer under two `TZ` values

## 2. Comparison

- [x] 2.1 Make each `key` injective. Verify: a test with separator characters in each field
- [x] 2.2 `equals()` of records, bundles, and documents is symmetric. Verify: a test over pairs, from each side
- [x] 2.3 `unified()` keeps one of equal records. Verify: writers that take turns, close values, colliding fields

## 3. Text

- [x] 3.1 Group by type, then number; PROV attributes first; containers without a prototype. Verify: write, read, write over generated documents, with a snapshot between two parts, a bundle that declares its prefixes, and names of object members
- [x] 3.2 The reader gives a warning for each part that it drops. Verify: a test with a collected warning for each case
- [x] 3.3 Examine the output with the W3C schema of the reference checkout. Verify: the fixture documents and generated documents

## 4. Package and documents

- [x] 4.1 `@types/luxon` is a dependency, and the smoke gate installs only what the manifest names. Verify: the smoke gate fails with TS7016 when the entry is a development dependency
- [x] 4.2 Correct `docs/design.md`, `DEVIATIONS.md`, `CLAUDE.md`, the README files, and the changelogs. Verify: no sentence contradicts the behavior

## 5. Integration

- [x] 5.1 Measure write, read, and `unified()` up to 200,000 records, against main. Verify: the numbers are in the report and in the pull request
- [x] 5.2 Run a mix of the published 0.6.0 and this build over merges in turns. Verify: one value for a file size of 3 GB
- [x] 5.3 Compare the output of main and of this build over the corpus and the fixtures, and list each class of byte change. Verify: each difference is in a listed class
