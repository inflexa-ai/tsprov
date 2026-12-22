# Spec Delta

## Purpose

What one PROV document looks like as PROV-JSON text, which values survive a write and a read, and when two records or documents are equal. Products hash and sign this text and merge documents of more than one writer.

## ADDED Requirements

### Requirement: A document has one PROV-JSON text
Writing a document, reading the text, and writing it again SHALL give the same bytes. A write and a read between two parts of the authoring SHALL NOT change the final bytes. The text SHALL NOT depend on the time zone or the locale of the machine. The first two rules apply to a document in which each container declares the prefix of each name before it uses the name, no name in the default namespace is empty or holds a colon, and each time has a year from 0000 to 9999 and a valid offset.

#### Scenario: Interleaved relation types
- **WHEN** a document gets anonymous relations of different types in turns, is written, read, and written again
- **THEN** the two texts are identical

#### Scenario: A snapshot between two parts
- **WHEN** the first part of a document is written and read, and then the second part is added
- **THEN** the text is identical to the text of a document that got both parts at once, also after `unified()`

#### Scenario: A time set after other attributes
- **WHEN** an activity gets an attribute first and its start time later
- **THEN** the first text and the text after a read are identical

### Requirement: Numbers are valid PROV-JSON
Each typed value SHALL have a string in `$`. A whole number SHALL have the type `xsd:int`, `xsd:long`, or `xsd:integer`, the first whose range holds it. Each other finite number SHALL have the type `xsd:double`. Non-finite numbers SHALL be `NaN`, `INF`, and `-INF` with the type `xsd:double`. Each anonymous record SHALL have its own blank identifier. The W3C schema SHALL accept the output of a document whose relations have the arguments that PROV requires and in which no two records have the same identifier, with these corrections of the schema: the member is `wasEndedBy`, which the schema spells `wasEndedby`; `mentionOf` of PROV-Links is a member; and a time without an offset, which `xsd:dateTime` permits, is permitted for `prov:time`, where the schema asks for the format `date-time`.

#### Scenario: Range limits
- **WHEN** numbers at and one past each limit of `xsd:int` and `xsd:long` are written
- **THEN** each has the first type whose range holds it, and `$` holds each digit

#### Scenario: Non-finite numbers
- **WHEN** `NaN`, `Infinity`, and `-Infinity` are written and read
- **THEN** the text holds `NaN`, `INF`, and `-INF`, and the values are the same numbers

#### Scenario: Schema
- **WHEN** a document with each record type and each kind of value is written, and when generated documents are unified and written
- **THEN** the W3C schema accepts each text

#### Scenario: Equal anonymous relations
- **WHEN** a document with two equal anonymous relations is written without unification
- **THEN** each has its own blank identifier

### Requirement: A typed literal keeps its value
A literal typed `xsd:int` or `xsd:long` SHALL become a native number when a `number` holds its value exactly, also when the value is outside the range of the type, and also when `$` is a JSON number. A literal typed `xsd:double` or `xsd:integer` SHALL become a native number when the writer gives that number the same type. Each other literal SHALL keep its text and its type.

#### Scenario: Text of 0.6.0
- **WHEN** stored text that 0.6.0 wrote is read
- **THEN** each value is the value that 0.6.0 read, and a file size of 3 GB typed `xsd:int` is the number 3000000000

#### Scenario: Mixed writers
- **WHEN** documents that 0.6.0 and this version wrote for one file of 3 GB are merged in turns
- **THEN** the size attribute has one value

#### Scenario: An integer that a number does not hold
- **WHEN** `9007199254740992` and `9007199254740993` typed `xsd:long` are values of one attribute
- **THEN** both values stay, with each digit

#### Scenario: A whole double
- **WHEN** `2.0` typed `xsd:double` and `2` typed `xsd:int` are values of one attribute
- **THEN** both values stay, each with its type

#### Scenario: Text outside the type
- **WHEN** an empty text, `0x10`, or `1.5` is typed `xsd:int`
- **THEN** the text and the type stay

### Requirement: An empty language tag is no language tag
A literal with an empty language tag SHALL be the same value as the literal without a tag.

#### Scenario: Empty tag
- **WHEN** a text has an empty `lang` and no type
- **THEN** it is a plain text value, and the output holds no `type`

### Requirement: Unification keeps one of equal records
`unified()` SHALL keep the first of equal anonymous records, and SHALL drop an anonymous record only when an earlier one is equal in type, attributes, and values. Records that share an identifier SHALL merge into the first one, with the conflict policy of the caller, as before.

#### Scenario: Two writers that take turns
- **WHEN** two writers merge the document of the other with their own and unify it, again and again
- **THEN** each anonymous relation has one copy

#### Scenario: Separator characters in values
- **WHEN** two anonymous relations differ, and their values hold the separator characters of the internal comparison
- **THEN** both stay

#### Scenario: Values that are close
- **WHEN** anonymous relations differ only in the type of a whole number (`xsd:double` or `xsd:int`) or in the sixteenth digit of an integer
- **THEN** each stays

### Requirement: Equality does not depend on the side
For records, bundles, and documents, `a.equals(b)` SHALL give the same answer as `b.equals(a)`.

#### Scenario: Pairs that are not equal
- **WHEN** an anonymous relation is compared with an identified one, a bundle with a document, or a document with one that has an extra bundle
- **THEN** the answer is false from each side

### Requirement: A time keeps its offset
A time without an offset SHALL be written without one. A JavaScript `Date` SHALL be written in UTC. A text without a date SHALL NOT be a time. Two times with an offset SHALL be equal when they are the same instant. A time in a zone whose offset has seconds SHALL be written in UTC, because the text holds only minutes.

#### Scenario: A `Date` that 0.6.0 stored
- **WHEN** 0.6.0 stored a `Date` in the zone of its machine, and a document of this version with the same `Date` is merged with it
- **THEN** the merge gives no conflict, and one value stays

#### Scenario: A time of day
- **WHEN** the text of a time is `09:00`, `0930Z`, or `1234-05:00`
- **THEN** it is not a time

#### Scenario: Two time zones
- **WHEN** a process in New York and a process in Tokyo write the same times, one without an offset and one from a `Date`
- **THEN** the two texts are identical

### Requirement: Each name is an ordinary name
The name of a member that each JavaScript object has SHALL work as the name of a record, an attribute, a prefix, or a bundle.

#### Scenario: Names of JavaScript object members
- **WHEN** records and attributes in the default namespace have the names `constructor`, `toString`, and `__proto__`
- **THEN** a read gives the same records and attributes

### Requirement: The reader tells what it drops
The reader SHALL give a warning, with the record identifier and the attribute, for each formal attribute that has an unknown prefix or an invalid time, for each value that is not a string, a number, or a boolean, for each member of a membership without a collection, for a datatype with an unknown prefix, and for a relation identifier with an unknown prefix. It SHALL still read the rest.

#### Scenario: Unknown prefix and invalid time
- **WHEN** a usage names an entity with an undeclared prefix, and an activity has a start time that is not a time
- **THEN** the warning handler gets one message for each, and the rest of the two records is there

### Requirement: The time of a write, a read, and a unification is linear
The time for 200,000 records SHALL be proportional to the time for 50,000 records.

#### Scenario: Large documents
- **WHEN** documents of 50,000, 100,000, and 200,000 records are written, read, and unified
- **THEN** the time for each record does not grow with the size
