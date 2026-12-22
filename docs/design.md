# Design

This note gives the reasons behind the shape of the library. The code and its tests are the authority
for the behavior. [`DEVIATIONS.md`](../DEVIATIONS.md) lists each intended difference from the Python
[`prov`](https://github.com/trungdong/prov) library.

The Python source is the specification of the port. `bun run bootstrap` puts it in `reference/prov/`. An
anchor such as `model.py:293` in the code points into `reference/prov/src/prov/`. The port follows
`prov` 2.1.1, and the lines move in later versions. If an anchor does not match, search for the name.

## Value equality

Python puts qualified names, literals, and records into dictionaries and sets, and compares them by
value. A JavaScript `Map` or `Set` compares objects by reference. If an object is a key, a lookup with an
equal object fails without an error, duplicates stay, and equal documents compare as different.

Thus each value type has `equals()` and a `key`. The `key` is a string that holds the inputs of the
Python `__hash__`. Each `Map` and `Set` with value semantics uses that string.

| Type | Equal when | `key` holds |
| --- | --- | --- |
| `Identifier` | the URI is equal | the class and the URI |
| `QualifiedName` | the URI is equal | the URI |
| `Namespace` | the prefix and the URI are equal | the prefix and the URI |
| `Literal` | the value, the datatype, and the language tag are equal | these three |
| `ProvRecord` | the type, the identifier, and the set of attributes are equal | these three |

Some results are not obvious, and each one is intended:

- The prefix is not part of a qualified name. Names from two prefixes of one URI are equal.
- The prefix is part of a namespace.
- An `Identifier` and a `QualifiedName` with one URI are equal, but their keys are different.
- A record without an identifier can equal a record that has one. The comparison looks at the identifier
  only when the left record has one.
- A bundle or a document has no `key`. It can change, thus it must never be a key.

`valueKey()` puts a type tag before each attribute value. Without the tag, the string `"http://x"` and
the qualified name with that URI are the same value.

`ns()` returns one shared object for each pair of prefix and URI, and a namespace returns one object for
each name. Thus the constants are singletons. Code outside the constants must still use `equals()`,
because two namespaces can give different objects with one URI.

## Order

Equality ignores order, but the writers keep the order of insertion. Products hash and sign PROV-JSON
output, so a change of the order is a change of the output. An identifier such as `10` is an exception in
PROV-JSON: the writer puts the records into an object, and JavaScript puts such a key first. Python uses sets for attribute values and has
no fixed order there.

`PROV_ATTRIBUTES_ORDER` in `constants.ts` gives a fixed order to the formal attributes, because Python
iterates a set at that place too.

## Records are classes

A union of plain objects was the alternative. It loses the fluent methods (`entity.wasGeneratedBy(...)`),
and it changes `copy()` and the PROV-N writer into large `switch` statements. `ProvMention` is also a
`ProvSpecialization`, and a class says that directly.

Each class lists its `FORMAL_ATTRIBUTES`. Their order has a meaning: the first two are the ends of a graph
edge, and PROV-N writes them by position.

The registry maps the URI of a type to its class. Each class registers itself when its module loads.

## Attributes and namespaces

- A Python `defaultdict` adds an empty set when code reads a missing name. `AttributeStore` does not. A
  read changes nothing.
- A formal attribute holds one value. An equal second value is ignored, and a different one is an error.
  A membership is the exception, because it can have more than one entity.
- `NamespaceManager` holds maps, and does not extend `Map`. The Python class extends `dict`.
- `addNamespace()` can return a different namespace than its argument, because the URI is known already or
  the prefix is taken. The caller must use the result.

## Numbers

JavaScript has one number type, and PROV-JSON has `xsd:int` and `xsd:double`. The writer uses `xsd:int`
for a whole number and `xsd:double` for each other number.

## Date and time

`Date` loses the UTC offset, thus the library uses luxon. `setZone: true` keeps the offset of the input.
The formatter in `datetime.ts` gives the text of the Python `isoformat()`.

- luxon has a precision of one millisecond. Smaller digits become zero.
- luxon reads ISO 8601 only.
- luxon gives a zone to a value without an offset. Python keeps such a value without one.

## Warnings

Python writes warnings to a logger. The library calls a function that `setWarningHandler()` replaces. The
default is `console.warn`. A logger dependency is not necessary for this.

## Serializers

A serializer takes and returns a value, and does no input or output. Thus it works in a browser.

Each format registers itself when its module loads. This is a side effect. Never declare
`"sideEffects": false` in `package.json`: a bundler then removes the registration. Version 0.1.0 had
that line, and its published runtime was empty.

Two rules of PROV-JSON are easy to break:

- A second record with the same identifier changes the object into a list.
- A membership with a list of entities becomes one membership for each entity.

PROV-N is text that a test compares byte for byte, and `formatFloatG` copies the `%g` format of C for that.

## Graph

The `./graph` subpath has its own small multigraph, and does not use networkx or a JavaScript graph library.
It adds no dependency.

## Build

`tsc` writes one output file for each source file, as ES modules and as CommonJS. A bundler does not make
these files, because a bundler caused the empty runtime of 0.1.0. Only the browser file comes from a
bundler.

Correct types do not prove that a package runs. `scripts/smoke.mjs` packs the library, loads the tarball
under Node, and does a typecheck of a consumer. CI and each release run it.

## Dependencies

luxon is the only runtime dependency. A test fails when another one appears.

PROV-XML and PROV-RDF do not exist yet. If you add one, put it behind its own subpath export, and make its
parser an optional peer dependency. Then the core stays small. The Python tests list the inputs that these
formats cannot keep. Copy that list as named exceptions.

## Section numbers in the source

Some comments in `src/` cite sections of the earlier planning documents by number. This table gives the
section of this note.

| Comment | Section |
| --- | --- |
| `00-overview` in `datetime.ts` | [Date and time](#date-and-time) |
| `00-overview` in `constants.ts` | [Order](#order) |
| `03-dependency-analysis §2` | [Date and time](#date-and-time) |
| `03-dependency-analysis §3` | [Warnings](#warnings) |
| `03-dependency-analysis.md:75-80` | [Graph](#graph) |
| `04-typescript-feasibility §3.1`, `§6` | [Value equality](#value-equality) |
| `04 §3.2` | [Numbers](#numbers) |
| `04 §5`, `risk register` | [Attributes and namespaces](#attributes-and-namespaces) |
| `04 §7.1`, `§7.4` | [Serializers](#serializers) |
