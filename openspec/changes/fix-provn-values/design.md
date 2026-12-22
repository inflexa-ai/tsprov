# Design: Fix PROV-N Values

## Context

`getProvN()` concatenates `String(name)` and `encodingProvnValue(value)`. Neither knows the PROV-N
grammar. Python `prov` 3.3.1 has a PROV-N reader and is the oracle. Probed before this design: it
reads the current output of all 398 corpus files and gets different values for 66.

The probe also showed failures that escapes cannot repair: `xsi` is not predeclared in PROV-N; a
default-namespace name that starts with `//` or `/*` is a comment; an empty default-namespace name
has no text; a prefix that is redeclared after use, or a literal datatype whose namespace was never
registered, names nothing or another IRI.

## Goals / Non-Goals

**Goals:** a PROV-N reader gets the values and datatypes that the document holds, or the writer
throws.

**Non-Goals:** a PROV-N reader; the 80-column wrap; the number types of PROV-JSON, `unified()`, and
equality (#28). A value that is already changed when it is asserted (an `xsd:long` "5" becomes the
number 5, D5; microseconds, D2) is what the document holds.

## Decisions

### D1: Numbers and booleans by value

`numberForm` (`literal.ts`) gives the text and the datatype, as it does for PROV-JSON. PROV-N writes
an `xsd:int` as a bare integer, and quotes each other number. Booleans are `true`/`false`.
The exponent text of JS (`1e-7`) differs from Python (`1e-07`); the value does not, so no code
imitates it.

### D2: One string quoter

Escape `\`, `"`, and CR; triple-quote on LF. Python leaves CR raw inside a triple-quoted string. We
escape it there too: it is one rule, and a raw CR does not survive a tool that normalizes line ends.
A lone surrogate has no PROV-N escape and no UTF-8 form, so the container writer refuses it (D4).

### D3: One owner for names, `ProvNScope`

One object per container decides both the spelling of each name and the declarations of the header.
It starts with the declared namespaces that PROV-N can write. For each name:

1. If the prefix and the local part have a PROV-N text, and the prefix is bound in this scope (own,
   then enclosing, then `prov`/`xsd`) to the namespace of the name, write it.
2. If the prefix is bound to nothing, declare it here, and write it.
3. Else use a fresh prefix `nsN` for the namespace. When the local part itself has no PROV-N text
   (`€`, a bare `%`), bind the fresh prefix to the whole IRI and leave the local part empty.
4. If the IRI to declare is not an `IRI_REF`, throw.

Records are written before the header is assembled, so there is no second pass over the names.
The identifier of a bundle is spelled in the scope of the bundle (PROV-N 3.1.3).

Python refuses the names of rule 3 when they are created. tsprov accepts them, and a document that
holds them must still export. Alternatives rejected: a refusal at creation (it rejects PROV-JSON
that reads today), and percent-encoding (it changes the IRI).

A declared namespace that PROV-N cannot write is left out of the header; a name that needs it goes
through rules 3 and 4.

### D4: Only the container writer throws

`String(record)` and `String(literal)` are used in messages, so they never
throw: without a scope they escape, best effort. `ProvBundle.getProvN()` throws `ProvException` for
a name without a legal IRI, a lone surrogate, a language tag outside the grammar, and an invalid `DateTime`.

### D5: Times

An offset above 14:00 has no `xsd:dateTime` text, so PROV-N writes the same instant in UTC.
`toXsdDateTime` stays as it is, because PROV-JSON uses it.

### D6: A literal without a datatype

`"x" %% ` does not parse. It is written as the plain string `"x"`.

### D7: Bundle identifiers in PROV-JSON

The reader applies the declarations of the bundle, then resolves the identifier in that scope, then
decodes the records. The writer keeps `prefix:local` when that text resolves in the scope of the
bundle to the same IRI and is not yet a key; else it declares a fresh prefix in the bundle and uses it.
A full IRI as the key is rejected: a registered prefix with the name of the scheme (`http`) captures it.
Attaching must not re-home the identifier into the bundle, because that would add a prefix to the
PROV-JSON of the bundle.

### D8: The oracle is stored

A Python script (`packages/tsprov/scripts/provn-oracle.py`, prov 3.3.1) reads the PROV-N text that
tsprov wrote and stores the text with what Python read. Each generated case declares the value and the
datatype that it expects, by hand, and the test compares what Python read with that. For the corpus it compares with what Python
reads from the original PROV-JSON, and names each allowed difference. CI compares text with text: if
the bytes are the ones that Python read, the values are too.

## Risks / Trade-offs

- An export that wrote a broken file now throws → the message names the IRI and the reason.
- PROV-N text changes for every number and boolean → stated in the changelog, released in 0.7.0.
