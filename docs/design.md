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
- A record without an identifier never equals a record that has one. In Python the answer depends on the
  side.
- A bundle never equals a document.
- A bundle or a document has no `key`. It can change, thus it must never be a key.

`valueKey()` puts a type tag before each attribute value. Without the tag, the string `"http://x"` and
the qualified name with that URI are the same value.

A value can contain the characters that separate the fields of a `key`. Thus each field escapes them, and
two different records never have one `key`. This is necessary because `unified()` keeps one of equal
anonymous records: a false match deletes a record.

`ns()` returns one shared object for each pair of prefix and URI, and a namespace returns one object for
each name. Thus the constants are singletons. Code outside the constants must still use `equals()`,
because two namespaces can give different objects with one URI.

## Order

Equality ignores order, but the writers keep the order of insertion. Products hash and sign PROV-JSON
output, so a change of the order is a change of the output.

The PROV-JSON writer uses the order that its reader sees. It puts the records into one group for each type,
and then it numbers each record that has no identifier, also when two are equal. In each record, the PROV attributes come before the
other attributes. Thus a write, a read, and a write give the same bytes. This is true when each container
declares the prefix of each name before it uses the name, and when no name in the default namespace is empty or holds a
colon. For example, a bundle that uses a prefix of its document declares that prefix at the second write.

An identifier such as `10` is an exception to the order of insertion: the writer puts the records into an
object, and JavaScript puts such a key first. Python uses sets for attribute values and has no fixed order
there.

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

JavaScript has one number type, and XSD has more. `numberForm()` in `literal.ts` gives the one text and the
one type of a number: `xsd:int`, `xsd:long`, or `xsd:integer` by range for a whole number, and `xsd:double`
for each other number. `NaN`, `INF`, and `-INF` are the texts of the other values of `xsd:double`. The
PROV-JSON schema accepts only a string in `$`.

A typed literal becomes a native number only when no information is lost:

- `xsd:int` and `xsd:long`: when a `number` holds each digit. The range is not important, because version
  0.6.0 wrote `xsd:int` for each whole number.
- `xsd:integer`: only outside the range of `xsd:long`, because the writer gives the other values another type.
- `xsd:double`: only when it is not whole, for the same reason.

Each other typed number stays a `Literal` with its text and its type.

## Date and time

`Date` loses the UTC offset, thus the library uses luxon. `setZone: true` keeps the offset of the input.
The formatter in `datetime.ts` gives the text of the Python `isoformat()`.

- luxon has a precision of one millisecond. Smaller digits become zero.
- luxon reads ISO 8601 only.
- luxon gives a zone to each value. A text without an offset gets a zone object of the library, and the
  formatter writes no offset for that object. The zone of the machine is never a part of the output.
- A `Date` has no offset, thus the library writes it in UTC.
- Two times with an offset are equal when they are the same instant, as in Python.
- The formatter does not use `toFormat()`, which obeys the calendar and the digits of the settings of luxon.
- A historic zone can have an offset with seconds, and the text holds only minutes. Such a time is written in UTC.

## Warnings

Python writes warnings to a logger. The library calls a function that `setWarningHandler()` replaces. The
default is `console.warn`. A logger dependency is not necessary for this.

The PROV-JSON reader gives a warning for each part of the input that it drops, for example a name with an
unknown prefix. It does not throw, because a caller can treat an exception as a damaged document and lose
the rest of it.

## Serializers

A serializer takes and returns a value, and does no input or output. Thus it works in a browser.

Each format registers itself when its module loads. This is a side effect. Never declare
`"sideEffects": false` in `package.json`: a bundler then removes the registration. Version 0.1.0 had
that line, and its published runtime was empty.

Two rules of PROV-JSON are easy to break:

- A second record with the same identifier changes the object into a list.
- A membership with a list of entities becomes one membership for each entity.

PROV-N has no reader here, thus Python `prov` 3.3.1 is the judge: a reader must get the values and the
datatypes of the document. `scripts/provn-oracle/` holds the text and what Python read from it, and a test
compares the text byte for byte.

`ProvNScope` owns the spelling of each name and the declarations of the header. Escapes alone are not
sufficient: PROV-N does not declare `xsi`, a name that starts with `//` is a comment, and a bundle can bind
a prefix again. The writer throws for a value that PROV-N cannot hold.

## Graph

The `./graph` subpath has its own small multigraph, and does not use networkx or a JavaScript graph library.
It adds no dependency.

## Build

`tsc` writes one output file for each source file, as ES modules and as CommonJS. A bundler does not make
these files, because a bundler caused the empty runtime of 0.1.0. Only the browser file comes from a
bundler.

Correct types do not prove that a package runs. `scripts/smoke.mjs` packs the library, loads the tarball
under Node, and does a typecheck of a consumer without the DOM types, with TypeScript 5.9, 6, and 7. CI and
each release run it. The library itself builds with TypeScript 7.

## Dependencies

luxon is the only runtime dependency. `@types/luxon` is in `dependencies` too, because the published
declarations import its types. A test fails when another dependency appears.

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
