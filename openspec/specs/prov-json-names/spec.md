# prov-json-names

## Purpose

How a full IRI becomes a name, and in which scope PROV-JSON resolves the identifier of a bundle.

## Requirements

### Requirement: Compaction removes only the leading namespace IRI

Resolution of a full IRI SHALL give a name with that same IRI.

#### Scenario: Namespace IRI occurs twice
- **WHEN** `http://ex/r?u=http://ex/a` is resolved and `http://ex/` is registered
- **THEN** the local part is `r?u=http://ex/a`

### Requirement: A bundle identifier resolves in the scope of its bundle

The PROV-JSON reader SHALL resolve a bundle identifier with the declarations of the bundle first, then those of the document. The writer SHALL write a text that this resolution maps to the same IRI. This does not apply when a namespace IRI of the bundle starts with `<prefix>:`, where `<prefix>` is a prefix of the document: the text then compacts against that IRI first (DEVIATIONS D25).

#### Scenario: Prefix of the bundle
- **WHEN** the identifier uses a prefix that the bundle declares, also when the document binds it to another IRI
- **THEN** the identifier gets the namespace of the bundle

#### Scenario: Prefix redeclared after the bundle got its identifier
- **WHEN** the text `prefix:local` would name another IRI in the scope of the bundle, or is the key of another bundle
- **THEN** the writer uses another prefix of the bundle for the same namespace, or declares a fresh one, and a read gives the same IRI

#### Scenario: Stable bytes
- **WHEN** a document with such a bundle is written, read, and written again
- **THEN** the two texts are identical
