# Design

## Context

See proposal.md for the motivation. A probe of main (46d094b) gave these causes. They are few, and each one makes more than one symptom.

- **A conversion loses information.** `Number()` and luxon change a value on the way in: `9007199254740993` becomes `…992`, `2.0` typed `xsd:double` becomes the integer 2, and a time without an offset gets the zone of the machine. When `unified()` starts to delete equal records, each such loss deletes a record.
- **The comparison is a string with separators** that a value can contain, so two different records can have one `record.key`. `equals()` is a second comparison, with another answer.
- **The writer and the reader do not have the same view.** The writer numbers in insertion order and the reader sees type order. The reader puts PROV attributes first, and the writer does not.
- **Plain objects are maps**, so `constructor` is found and `__proto__` is lost.

## Goals / Non-Goals

**Goals:** one place for each decision: the form of a number, the form of a time, the comparison, the numbering.

**Non-Goals:** the PROV-N writer (#27), a reader that refuses input, a merge across record types, and rules for the spelling of names. The documents of the known users declare one prefix, and have no bundle, no default namespace, no double, and no time below one millisecond.

## Decisions

**One number form, and conversion only when it comes back.** `numberForm(n)` in `literal.ts` gives `{text, datatype}`: `BigInt(n)` for a whole number, with the first of `xsd:int`, `xsd:long`, `xsd:integer` that holds it, else `String(n)`, `NaN`, `INF`, `-INF` as `xsd:double`. The writer uses it, and the `Literal` constructor uses it for a `number`. A literal becomes native only when `numberForm` of the parsed number gives back its value: for the integer types the same digits, for `xsd:double` a finite value that is not whole, or the same special text. `xsd:int` and `xsd:long` accept each whole number, because they are one value space and 0.6.0 wrote `xsd:int` for each. `xsd:integer` becomes native only outside the range of `xsd:long`, where the writer gives that type; below, it stays a literal, as today.
Alternative: the rule of Python 3.3.1 (native only for the canonical text and type). Rejected, because `xsd:int` 3000000000 of 0.6.0 would become a second value beside the new `xsd:long`.
Alternative: native for each whole `xsd:double`, as today. Rejected, because the writer changes the type, and `unified()` would drop one of two relations that differ only in `2.0` and `2`. The rule above keeps it with no special case.

**A time without an offset has its own zone object.** A text without an offset is parsed into a module-private zone object, `FixedOffsetZone.parseSpecifier("UTC+0")`, which gives a new object; the formatter writes no offset for that object. The zone survives `plus()` and the other methods of luxon. The formatter pads the fields itself, because `toFormat()` obeys the locale, the calendar, and the digits of the settings of luxon. The key of a time with an offset is its text in UTC, as in Python: 0.6.0 wrote a `Date` in the zone of its machine, and the same `Date` must stay one value.
Alternative: UTC for a time without an offset. Rejected, because it states an offset that the source did not give.

**One comparison: an injective `key`.** The key stays a string with separators, and each field escapes the separator characters. Keys without them do not change. Then equal keys are equal fields, `equals()` of a record is a comparison of keys, and `unified()` and bundle equality use the same answer.
Alternative: compare the fields after equal keys. Rejected, because it is a second comparison beside the first.

**Group, then number.** The writer puts the records of a container into one list for each type, in order of first occurrence, and then numbers each anonymous record. This is the order that the reader sees. Equal records do not share a number as in Python, because the schema refuses a list of relations. Thus the writer needs no key. In each record the PROV attributes come first, because the reader adds them first.

**A warning, not an error.** The reader calls the warning handler (`setWarningHandler`). A strict reader is out of scope, and a caller can treat an exception as a damaged document and start a new one.

**Containers without a prototype.** `Object.create(null)` for each object that has names as keys.

## Risks / Trade-offs

- [Consumers that compare `$` with a JSON number] → the pull request and the changelog list each class of byte change.
- [A consumer reads a whole `xsd:double` as a `Literal`] → only foreign documents have one, because 0.6.0 writes a whole number as `xsd:int`.
- [Digits below one millisecond are lost at the read (D2 in DEVIATIONS), so `unified()` keeps one of two relations that differ only there] → accepted. The model holds equal records.
- [`JSON.parse` rounds an unquoted integer above 2^53 before the reader sees it] → stays, with a row in DEVIATIONS. Only foreign text has one.
- [A 0.6.0 reader changes values that this version keeps] → unavoidable while both run. The file size is the case that products have, and it is stable.
- [A key costs time for each anonymous record in `unified()`] → measured in task 5.1.

## Responsibility map

The lines are those of this change, and the paths are below `packages/tsprov/src`.

| Rule | Enforced by | Test | Findings |
| --- | --- | --- | --- |
| R1. Write, read, write gives the same bytes, and a snapshot between two parts does not change the final bytes, for a document of the class below | `json.ts:105`, `:129`, `record.ts:299` | `json-text.test.ts`: "write, read, write", the generated tests | C4 K9 C20 |
| R2. Each anonymous record has its own blank identifier, numbered in the order that a reader sees: type by first occurrence, then insertion | `json.ts:90`, `:110` | `json-text.test.ts`: "blank identifiers are numbered type by type", "each anonymous record has its own identifier" | C5 |
| R3. PROV attributes stand before the other attributes of a record | `json.ts:129` | `json-text.test.ts`: "a time that is set after another attribute stands before it" |  |
| R4. `$` is a string, a number has the type of its range, and the W3C schema accepts the output | `literal.ts:57`, `json.ts:166`, `:110` | `json-text.test.ts`: "numbers", "the W3C schema of PROV-JSON", also over the generated documents | C5 K5 K6 K14 C23 |
| R5. A literal becomes native only when the native value gives back the same value; else its text and type stay | `literal.ts:135`, `:147`, `:109` | `json-text.test.ts`: "keeps its text and its type", "values that a number would make equal stay apart" | T1 |
| R6. Text of 0.6.0 reads with the values of 0.6.0, and mixed writers make no second value for a whole number up to 2^53 | `literal.ts:103`, `datetime.ts:121` | `json-text.test.ts`: "text of 0.6.0", with `fixtures/written-by-0.6.0.json`, "a time that 0.6.0 wrote from a Date"; the mix of versions in the pull request | K1 K11 |
| R7. A time keeps "no offset", in each way to set it, and no text depends on the zone, the locale, or the date of the machine | `datetime.ts:22`, `:65`, `:85`, `record.ts:105` | `datetime.test.ts`, `element.test.ts`: "setTime", `json-text.test.ts`: "times" | C1 C2 C3 K2 K3 K4 K7 C21 C22 N1 N2 |
| R8. Two values, records, or namespaces with one `key` are equal, for each content of their fields; two times with an offset are equal when they are one instant | `identifier.ts:36`, `record.ts:452`, `value.ts:44` | `equality.test.ts`: "two values with one key are equal" | C2 |
| R9. `equals()` gives one answer from each side, for records, bundles, and documents | `record.ts:443`, `bundle.ts:336`, `document.ts:224` | `equality.test.ts`: "equality gives one answer from each side" |  |
| R10. `unified()` drops a record only when an equal one stays, and keeps the first | `bundle.ts:489` | `equality.test.ts`: "unified() keeps one of equal records", `graph.test.ts`: "equal anonymous relations are one edge" | K1 K12 |
| R11. Each object of the writer that has names as keys has no prototype | `json.ts:51` | `json-text.test.ts`: "names of JavaScript object members are ordinary names" |  |
| R13. The reader drops nothing without a warning | `json.ts:241`, `:232`, `:261` | `json-text.test.ts`: "the reader tells what it drops" | T2 T3 K8 N3 N4 |
| R14. An empty language tag is no tag | `literal.ts:212` | `json-text.test.ts`, `literal.test.ts`: "an empty language tag is no tag" |  |
| R15. A consumer that installs only the package typechecks in strict mode | `package.json`, `dependencies` | `scripts/smoke.mjs`, `index.test.ts`: "luxon and its types are the only runtime dependencies" | |
| R16. The time is linear up to 200,000 records | `bundle.ts`, `json.ts` | measurement in the pull request | |

### Copies of state

None. The change adds no cache.

R12 (names) went out of scope before the build.

There is no access rule: the library has no caller identity and does no input or output.

### Concurrent operations

The library is synchronous. The operations that overlap are writers of different versions on one stored document:

| Pair | Result |
| --- | --- |
| 0.7.0 and 0.7.0, in turns | one copy of each relation, and one text for one order of records |
| 0.6.0 writes, 0.7.0 merges | the same native values; whole numbers up to 2^53 merge into one |
| 0.7.0 writes, 0.6.0 merges and writes | 0.6.0 rounds a long above 2^53, makes a whole `xsd:double` an `xsd:int`, and gives a time without an offset the zone of its machine. 0.7.0 then sees a second value for these. A file size does not have this problem |
| 0.6.0 stored a `Date` in the zone of its machine, 0.7.0 merges the same `Date` | one instant, thus one value, and the text of 0.6.0 stays |
| 0.6.0 wrote `null` for `NaN` or `Infinity` | the source value is gone. 0.7.0 reads the text `null` typed `xsd:double`, as 0.6.0 does |

### Known limits

- `unified()` merges records of different types with one identifier into the type that comes first, and a snapshot can change which one that is. The merge by type is out of scope.
- `hadMember` with more than one entity in one record writes the first one. Out of scope.
- Names. R1 holds for this class of documents: each container (the document, and each bundle) declares the prefix of each name before it uses the name, and a name in the default namespace is not empty and holds no colon. Outside it, main and this change behave alike: a bundle declares a prefix of its document again at the second write, a datatype or an asserted type of an undeclared namespace is lost or stops the reader, a name such as `a:b` in the default namespace becomes another IRI, and a prefix called `default` becomes the default namespace. The tests of R1 make only documents of this class.
- A bundle identifier resolves in the document. A bundle that binds its prefix to another IRI is in #27.
- `unified()` declares the prefixes of a bundle again, in the order of its records. After a snapshot, that order can be another one when a bundle uses more than one prefix.
- Names that look like an integer move to the front at the first write.
- A document that declares the prefix `_` can have an identified `_:id1`, which is the text of a generated blank identifier. The two records then have one entry.
- 0.6.0 gave a time without an offset the zone of its machine, so the source value is gone. A merge of that text with the same time from this version has two values: `unified()` throws under the default policy, and keeps the last value under `last`.
- A time that `setTime()` of 0.6.0 stored without an offset reads as a time without an offset. 0.6.0 read it in the zone of its machine.
- A literal typed `prov:QUALIFIED_NAME` whose prefix is declared only later stays a literal. The same name beside it is a second value, and the two are one value after a read.
- A year outside 0000 to 9999, and an offset such as `+99:99`, are written in a form that the reader drops with a warning. Main does the same, without the warning.
- `toUTC()` of luxon does not state an offset for a time that has none (D3 in DEVIATIONS).

### Questions for the user

None open. The scope of the names, of the digits below one millisecond, and of the whole `xsd:double` is decided.
