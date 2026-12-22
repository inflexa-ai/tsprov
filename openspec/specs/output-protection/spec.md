# output-protection

## Purpose

What the checks of the `@inflexa-ai/tsprov` library guarantee about the PROV-JSON that it reads
and writes, its public surface, and its published tarball. Products hash and sign the output, so a
change of it must fail a check first.

## Requirements

### Requirement: The stored PROV-JSON documents survive a read and a write byte for byte
Products hash and sign PROV-JSON output. Reading a stored fixture document of version 0.6.0 and writing it again SHALL give the same compact JSON text, except that the writer numbers blank identifiers again and writes each number with a string in `$` and the type of its range. The second write SHALL give the bytes of the first. No document of the Python corpus SHALL lose a record or an attribute name.

#### Scenario: Each record type and a bundle
- **WHEN** the stored document that holds each record type, repeated identifiers, a default namespace, and a bundle is read and written
- **THEN** the output is identical to the compact JSON text of the input, except for the form of the numbers

#### Scenario: Large real documents
- **WHEN** each stored real document is read and written
- **THEN** the output is identical to the input, except for the form of the numbers and for blank identifiers, which are numbered in the order of their appearance

### Requirement: The reader gives each value its PROV type
The reader SHALL give a qualified name, an IRI, an `xsd:float` literal, a language-tagged literal, and a plain JSON scalar as distinct value types. The label of a record SHALL be its `prov:label` when it has one, and its identifier otherwise.

#### Scenario: Value types after a read
- **WHEN** the stored document with these values is read
- **THEN** the qualified name and the IRI have their full IRIs, the two literals keep their text with the datatype or the language tag, and the scalars are plain values

#### Scenario: Label of a record
- **WHEN** a record has a plain text `prov:label`, and another record has none
- **THEN** the first gives that text, and the second gives its identifier

### Requirement: The public surface and the runtime dependencies are pinned
The runtime exports of each entry point and the runtime dependencies SHALL change only together with a reviewed change of the test that lists them. A public type SHALL NOT disappear without a failed check.

#### Scenario: A changed runtime export
- **WHEN** a name leaves or joins an entry point
- **THEN** a library test fails and names it

#### Scenario: A removed type
- **WHEN** a type-only name leaves an entry point
- **THEN** the consumer typecheck of the smoke gate fails and names it

#### Scenario: A new runtime dependency
- **WHEN** the package manifest gets a runtime dependency other than `luxon` and `@types/luxon`
- **THEN** a library test fails

### Requirement: The packed tarball works for a consumer
The smoke gate SHALL examine the packed tarball, not the working tree. It SHALL install only the dependencies that the package manifest names, load each entry point by package name as an ES module and as CommonJS, execute the browser artifact, and typecheck a consumer of each entry point. A failure SHALL stop a release.

#### Scenario: A file is missing from the tarball
- **WHEN** a runtime or declaration file that the `exports` map names is not in the tarball
- **THEN** the smoke gate exits with an error

#### Scenario: Consumer typecheck
- **WHEN** the tarball is installed with the dependencies of its manifest and nothing else, and a consumer uses each entry point through `import` and through `require`
- **THEN** `tsc` accepts it in strict mode under the `nodenext` and the `bundler` module resolution
