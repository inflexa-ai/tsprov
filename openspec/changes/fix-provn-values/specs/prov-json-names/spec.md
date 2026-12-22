# prov-json-names

## ADDED Requirements

### Requirement: Compaction removes only the leading namespace IRI

Resolution of a full IRI SHALL give a name with that same IRI.

#### Scenario: Namespace IRI occurs twice
- **WHEN** `http://ex/r?u=http://ex/a` is resolved and `http://ex/` is registered
- **THEN** the local part is `r?u=http://ex/a`

### Requirement: A bundle identifier resolves in the scope of its bundle

The PROV-JSON reader SHALL resolve a bundle identifier with the declarations of the bundle first, then those of the document. The writer SHALL write a text that this resolution maps to the same IRI.

#### Scenario: Prefix of the bundle
- **WHEN** the identifier uses a prefix that the bundle declares, also when the document binds it to another IRI
- **THEN** the identifier gets the namespace of the bundle

#### Scenario: Prefix redeclared after the bundle got its identifier
- **WHEN** the text `prefix:local` would name another IRI in the scope of the bundle, or is the key of another bundle
- **THEN** the writer declares a fresh prefix in the bundle for the identifier, and a read gives the same IRI
