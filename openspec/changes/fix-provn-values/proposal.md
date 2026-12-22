# Fix PROV-N Values

## Why

The PROV-N writer loses values and writes text that no PROV-N reader accepts
([#27](https://github.com/inflexa-ai/tsprov/issues/27)): numbers keep 6 digits and become
`xsd:float`, a string escapes only the double quote, names and IRIs have no escape, and booleans
are `1` and `0`. Two defects of names also reach PROV-JSON: compaction removes every occurrence of
the namespace IRI, and a bundle identifier is resolved outside the scope of its bundle.

## What Changes

- **BREAKING (PROV-N text)**: numbers, booleans, strings, IRIs, and names are written so that Python
  `prov` 3.3.1 reads equal values and datatypes. The text is the text of 3.3.1 without its wrap at
  80 columns, except for spellings with the same meaning (design D1 and D2).
- Every name in PROV-N text resolves, in its own scope, to the IRI that the document holds. The
  writer declares a prefix that is used but not declared, and uses a fresh prefix where the usual
  spelling would not parse or would name another IRI.
- The PROV-N writer throws `ProvException` for the values that PROV-N has no text for (an IRI with
  a space, a lone surrogate, a malformed language tag, an invalid time) instead of writing a broken file.
- Compaction removes only the leading namespace IRI.
- The PROV-JSON reader resolves a bundle identifier in the scope of the bundle, and the writer
  spells it so that this resolution gives the same IRI.
- `formatFloatG` (internal) is deleted.

## Capabilities

### New Capabilities

- `provn-serialization`: what a PROV-N reader gets from the text that tsprov writes.
- `prov-json-names`: compaction of an IRI, and the scope of a bundle identifier in PROV-JSON.

### Modified Capabilities

<!-- None. -->

## Impact

- `packages/tsprov/src`: `format.ts`, `identifier.ts`, `literal.ts`, `record/record.ts`,
  `bundle.ts`, `document.ts`, `namespace-manager.ts`, `serializers/json.ts`, new `provn-scope.ts`.
- PROV-JSON bytes change only for the two defects of names.
- `String(literal)` is its PROV-N form, so the escapes also show where a caller prints a literal.
- No dependency change. Python is used once to make the fixtures, never in CI.
- Release and version belong to #28.
