# provn-serialization

## Purpose

What a PROV-N reader gets from the text that tsprov writes: values, datatypes, and names equal to those of the document, or an error of the writer.

## Requirements

### Requirement: Numbers and booleans keep value and datatype

The PROV-N writer SHALL write each number without loss of digits, with the XSD datatype of its value, and each boolean as `true` or `false`.

#### Scenario: Integer in the xsd:int range
- **WHEN** an attribute holds an integer from -2147483648 to 2147483647
- **THEN** the text is the bare integer, and a reader gets `xsd:int`

#### Scenario: Large integer
- **WHEN** an attribute holds an integer outside the `xsd:int` range
- **THEN** the text has every digit, with `xsd:long` inside the 64-bit range and `xsd:integer` beyond it

#### Scenario: Fraction and special numbers
- **WHEN** an attribute holds a number with a fraction, `NaN`, or an infinity
- **THEN** a reader gets the same `xsd:double`

#### Scenario: Boolean
- **WHEN** an attribute holds a boolean
- **THEN** the text is `"true" %% xsd:boolean` or `"false" %% xsd:boolean`

### Requirement: Strings and IRIs are escaped

The PROV-N writer SHALL write each string, literal, and IRI value so that a reader gets the same characters. A literal typed `xsd:QName` or `prov:QUALIFIED_NAME` keeps its characters in the text, and a reader resolves them (DEVIATIONS D31).

#### Scenario: Backslash, quote, line feed, and carriage return
- **WHEN** a value contains or ends with any of these characters
- **THEN** the text parses, and a reader gets the same value

#### Scenario: Literal without a datatype
- **WHEN** a literal has no datatype and no language tag
- **THEN** it is written as a plain string

### Requirement: Names resolve to the IRI that the document holds

Every name in the text (identifiers, attribute names, name values, datatypes, bundle identifiers) SHALL resolve in its scope to the IRI that the document holds.

#### Scenario: Special characters in a local part
- **WHEN** a local part contains PROV-N metacharacters, or starts with `-` or `.`, or ends with `.`
- **THEN** they are escaped with a backslash, and a reader gets the same IRI

#### Scenario: Prefix that is used but not declared
- **WHEN** a name uses `xsi`, or a datatype uses a namespace that was never registered
- **THEN** the header of the scope declares the prefix

#### Scenario: Prefix that names another IRI in the scope
- **WHEN** the prefix of a name is bound in the scope to another IRI
- **THEN** the name is written with a fresh prefix for its own namespace

#### Scenario: Name without a usual spelling
- **WHEN** the local part has a character that a PROV-N name cannot hold, or a default-namespace name is empty or starts as a comment, or a prefix is not a PROV-N prefix
- **THEN** the name is written with a fresh prefix, and a reader gets the same IRI

#### Scenario: Bundle identifier
- **WHEN** a bundle redeclares the prefix of its own identifier
- **THEN** the identifier is spelled in the scope of the bundle, and a reader gets the same IRI

### Requirement: The writer refuses what PROV-N cannot hold

`getProvN()` of a document or a bundle SHALL throw `ProvException` for a value without a PROV-N text. The string form of a single record or literal SHALL NOT throw.

#### Scenario: IRI with a space
- **WHEN** a document holds a name whose IRI contains a space
- **THEN** `getProvN()` throws a `ProvException` that names the IRI

#### Scenario: Lone surrogate
- **WHEN** a string holds half of a surrogate pair
- **THEN** `getProvN()` throws a `ProvException`

#### Scenario: More than one value for one position
- **WHEN** a membership record holds more than one member
- **THEN** `getProvN()` throws a `ProvException` that names the attribute

#### Scenario: Bundle without an identifier
- **WHEN** `getProvN()` is called on a bundle without an identifier
- **THEN** it throws a `ProvException`

#### Scenario: Malformed language tag or time
- **WHEN** a document holds a language tag such as `en_US`, or an invalid time
- **THEN** `getProvN()` throws a `ProvException` that names it

### Requirement: Times are xsd:dateTime

The PROV-N writer SHALL write each time as a legal `xsd:dateTime` of the same instant.

#### Scenario: Offset that xsd:dateTime does not have
- **WHEN** the offset is above 14:00 or is not a whole number of minutes
- **THEN** the time is written in UTC

#### Scenario: Date without a time of day
- **WHEN** a time slot gets a date without a time of day
- **THEN** the time slot holds a full `xsd:dateTime`

### Requirement: Python prov 3.3.1 reads the output

Stored fixtures SHALL prove that Python `prov` 3.3.1 reads the output of the corpus and of generated values with equal values and datatypes, except for the differences that `DEVIATIONS.md` lists.

#### Scenario: Corpus and generated values
- **WHEN** the writer runs on each corpus file and on the generated values
- **THEN** the text equals the stored text that Python read
