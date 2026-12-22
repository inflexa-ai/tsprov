# Proposal

## Why

Products hash and sign PROV-JSON text, and merge documents of more than one writer. Today one document has more than one text: a write, a read, and a write can change it, some numbers are not valid PROV-JSON, and `unified()` keeps each copy of an equal anonymous relation, so the text grows with each merge (issue #28).

## What Changes

- `unified()` keeps one of equal records. Different records always stay.
- The writer groups the records by type before it numbers the anonymous ones, and writes the PROV attributes of a record before its other attributes.
- **BREAKING (bytes)** `$` is always a string. An integer has `xsd:int`, `xsd:long`, or `xsd:integer` by range. A non-finite number is `NaN`, `INF`, or `-INF`.
- The reader gives a native number for an `xsd:int` or `xsd:long` that a `number` holds exactly, also for text of 0.6.0, and for an `xsd:double` or `xsd:integer` that the writer gives the same type. Each other typed number keeps its text and its type.
- A time without an offset is written without one. A JavaScript `Date` is written in UTC.
- Names such as `constructor`, `toString`, and `__proto__` are ordinary names.
- An empty language tag is no language tag.
- The reader gives a warning for each part of the input that it drops.
- **BREAKING (API)** Equality is symmetric: an anonymous record does not equal an identified one, a bundle does not equal a document, and an extra bundle makes documents unequal.
- `ProvActivity.setTime()` accepts the same times as each other way to set a time, and stores the same value.
- `@types/luxon` becomes a dependency, because the published declarations import it.

Not in this change: a strict reader, a merge by record type, `hadMember` with more than one entity, `xsd:QName`, digits below one millisecond, the prefixes of a bundle and other rules for the spelling of names, PROV-N values and the name defects of #27, the order of identifiers that look like an integer, and the release. TypeScript 7 follows in its own pull request.

## Capabilities

### New Capabilities

- `prov-json-text`: what one PROV document looks like as PROV-JSON text, which values it keeps, and when two documents are equal.

### Modified Capabilities

- `output-protection`: the stored 0.6.0 documents now pin a known set of byte changes, and the permitted runtime dependencies include the types of luxon.

## Impact

- `packages/tsprov/src`: `serializers/json.ts`, `bundle.ts`, `document.ts`, `record/record.ts`, `record/element.ts`, `literal.ts`, `value.ts`, `identifier.ts`, `datetime.ts`.
- Consumers that compare or hash the output see new bytes for the listed classes. Signatures over stored text stay valid, because a verifier uses the stored text.
- `packages/tsprov/package.json`, `bun.lock`, `scripts/smoke.mjs`, `DEVIATIONS.md`, `docs/design.md`, `CLAUDE.md`, `README.md`, both copies of `CHANGELOG.md`.
