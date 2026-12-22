// Typed literal values and XSD datatype handling.
//
// Port of `Literal` and the datatype helpers in `model.py` (`Literal`
// model.py:148, `parse_boolean` model.py:80, `XSD_DATATYPE_PARSERS`
// model.py:98, `parse_xsd_types` model.py:109). A `Literal` carries its value
// (always a string), an optional XSD `datatype` QName, and an optional language
// tag; equality/`key` are structural over the triple, mirroring Python's
// `__eq__`/`__hash__` (model.py:182-197).
//
// Carrying the datatype ON the value is how we survive the JS `number` collapse
// (int vs double): a parsed numeric value is just a `number`, but the datatype
// QName preserves whether it was `xsd:int` or `xsd:double` (04 §3.2).

import { DateTime } from "luxon";

import {
  escapeKeyField,
  Identifier,
  type NameSpelling,
  type QualifiedName,
  quoteProvnString,
} from "./identifier.js";
import { parseXsdDateTime } from "./datetime.js";
import { warn } from "./error.js";
import {
  PROV_INTERNATIONALIZEDSTRING,
  XSD_STRING,
  XSD_DOUBLE,
  XSD_LONG,
  XSD_INT,
  XSD_INTEGER,
  XSD_BOOLEAN,
  XSD_DATETIME,
  XSD_ANYURI,
} from "./constants.js";

/**
 * Tri-state `xsd:boolean` parser, mirroring `parse_boolean` (`model.py:80`):
 * `"true"`/`"1"` → `true`, `"false"`/`"0"` → `false`, anything else → `null`.
 *
 * @param value The lexical boolean string (case-insensitive).
 * @returns `true`, `false`, or `null` when unrecognized.
 */
export function parseBoolean(value: string): boolean | null {
  const lower = value.toLowerCase();
  if (lower === "false" || lower === "0") {
    return false;
  }
  if (lower === "true" || lower === "1") {
    return true;
  }
  return null;
}

/**
 * The one form of a number in PROV text: its XSD lexical text, and the first of `xsd:int`,
 * `xsd:long`, and `xsd:integer` whose range holds it, or `xsd:double` when it is not whole.
 *
 * @param value The number; `-0` has the form of `0`.
 * @returns The text and the datatype.
 */
export function numberForm(value: number): {
  text: string;
  datatype: QualifiedName;
} {
  if (Number.isInteger(value)) {
    const datatype =
      value >= -(2 ** 31) && value < 2 ** 31
        ? XSD_INT
        : value >= -(2 ** 63) && value < 2 ** 63
          ? XSD_LONG
          : XSD_INTEGER;
    // `String()` rounds the digits above 2^53 and uses an exponent from 1e21.
    return { text: BigInt(value).toString(), datatype };
  }
  const text = Number.isFinite(value)
    ? String(value)
    : String(value).replace("Infinity", "INF");
  return { text, datatype: XSD_DOUBLE };
}

/** The native value an XSD-typed lexical string decodes to. */
export type XsdParsedValue =
  | string
  | number
  | boolean
  | DateTime
  | Identifier
  | null;

/** A function decoding an XSD lexical string to its native value. */
export type XsdParser = (lexical: string) => XsdParsedValue;

/**
 * Decoders for the XSD datatypes PROV recognizes, keyed by `datatype.uri`.
 * Mirrors `XSD_DATATYPE_PARSERS` (`model.py:98`), and adds `xsd:integer`, which
 * {@link numberForm} gives. `xsd:float` is intentionally absent (Python maps only
 * `xsd:double` to a float parser).
 *
 * A numeric parser returns `null` when no `number` stands for the literal: a
 * malformed text, an integer that a `number` rounds, or a value that the writer
 * would give another kind of type. The caller then keeps the literal (DEVIATIONS D5, D6).
 */
export const XSD_DATATYPE_PARSERS: ReadonlyMap<string, XsdParser> = new Map([
  [XSD_STRING.uri, (s: string): XsdParsedValue => s],
  [XSD_DOUBLE.uri, (s: string): XsdParsedValue => parseDouble(s)],
  [XSD_LONG.uri, (s: string): XsdParsedValue => parseInteger(s)],
  // The range is not examined: 0.6.0 wrote each whole number as xsd:int.
  [XSD_INT.uri, (s: string): XsdParsedValue => parseInteger(s)],
  [
    XSD_INTEGER.uri,
    (s: string): XsdParsedValue => {
      const n = parseInteger(s);
      return n !== null && numberForm(n).datatype === XSD_INTEGER ? n : null;
    },
  ],
  [XSD_BOOLEAN.uri, (s: string): XsdParsedValue => parseBoolean(s)],
  [XSD_DATETIME.uri, (s: string): XsdParsedValue => parseXsdDateTime(s)],
  [XSD_ANYURI.uri, (s: string): XsdParsedValue => new Identifier(s)],
]);

/**
 * Decodes a lexical string to its native value for the given datatype, or
 * `null` when the datatype has no registered parser. Mirrors `parse_xsd_types`
 * (`model.py:109`).
 *
 * @param value    The lexical string.
 * @param datatype The XSD datatype QName.
 * @returns The native value, or `null` if the datatype is not parseable.
 */
export function parseXsdTypes(
  value: string,
  datatype: QualifiedName,
): XsdParsedValue {
  const parser = XSD_DATATYPE_PARSERS.get(datatype.uri);
  return parser ? parser(value) : null;
}

/** The number that an integer text denotes, or `null` when no `number` holds each digit. */
function parseInteger(value: string): number | null {
  const text = value.trim();
  const n = Number(text);
  // The finite check keeps a long value from `BigInt`; leading zeros cost only linear time.
  return /^[+-]?\d+$/.test(text) &&
    Number.isFinite(n) &&
    BigInt(text) === BigInt(n)
    ? n + 0 // `-0` becomes `0`
    : null;
}

/** The number that an `xsd:double` text denotes, or `null` when the writer would not give it `xsd:double`. */
function parseDouble(value: string): number | null {
  const text = value.trim();
  switch (text) {
    case "NaN":
      return NaN;
    case "INF":
      return Infinity;
    case "-INF":
      return -Infinity;
  }
  const n = Number(text);
  return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text) &&
    Number.isFinite(n) &&
    !Number.isInteger(n)
    ? n
    : null;
}

/** Undefined-safe QName equality: both absent ⇒ equal; one absent ⇒ not equal. */
function datatypeEquals(
  a: QualifiedName | undefined,
  b: QualifiedName | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return a.equals(b);
}

/**
 * A typed PROV literal: a string value with an optional XSD datatype and an
 * optional language tag. Mirrors `Literal` (`model.py:148`).
 */
export class Literal {
  /** The literal's value, always stored as a string (Python `str(value)`). */
  readonly value: string;
  /** The XSD datatype QName, or `undefined` when untyped. */
  readonly datatype: QualifiedName | undefined;
  /** The language tag, or `undefined` when absent. */
  readonly langtag: string | undefined;

  /**
   * @param value    The value; a number gets its XSD text, each other value `String()`.
   * @param datatype Optional XSD datatype QName. A language tag forces it to
   *   `prov:InternationalizedString` (warning if a conflicting type was given).
   * @param langtag  Optional language tag; a tag implies an internationalized
   *   string (`model.py:156-171`). An empty tag is no tag.
   */
  constructor(value: unknown, datatype?: QualifiedName, langtag?: string) {
    this.value =
      typeof value === "number" ? numberForm(value).text : String(value);
    let resolved = datatype;
    if (langtag) {
      // `if langtag:` — a non-empty tag forces prov:InternationalizedString.
      if (resolved === undefined) {
        resolved = PROV_INTERNATIONALIZEDSTRING;
      } else if (!resolved.equals(PROV_INTERNATIONALIZEDSTRING)) {
        warn(
          `Invalid data type (${resolved}) for "${this.value}"@${langtag}, ` +
            `overridden as prov:InternationalizedString.`,
        );
        resolved = PROV_INTERNATIONALIZEDSTRING;
      }
    }
    this.datatype = resolved;
    this.langtag = langtag ? String(langtag) : undefined;
  }

  /** True iff this literal has no language tag (`model.py:211`). */
  hasNoLangtag(): boolean {
    return this.langtag === undefined;
  }

  /** Structural equality over `(value, datatype, langtag)` (`model.py:182`). */
  equals(other: unknown): boolean {
    return (
      other instanceof Literal &&
      other.value === this.value &&
      datatypeEquals(other.datatype, this.datatype) &&
      other.langtag === this.langtag
    );
  }

  /**
   * Canonical key reproducing `hash((value, datatype, langtag))`
   * (`model.py:196`).
   */
  get key(): string {
    const datatype = this.datatype?.uri ?? "";
    const langtag = this.langtag === undefined ? "" : `@${this.langtag}`;
    return `L\u0000${[this.value, datatype, langtag].map(escapeKeyField).join("\u0000")}`;
  }

  /**
   * PROV-N representation: `"value"@lang` or `"value" %% datatype` (`model.py:214`). Without
   * either it is a plain string: Python writes `%% None`, which reads back as another value.
   *
   * @param spell How to write the datatype.
   */
  provnRepresentation(spell?: NameSpelling): string {
    const quoted = quoteProvnString(this.value);
    if (this.langtag) {
      return `${quoted}@${this.langtag}`;
    }
    if (this.datatype === undefined) {
      return quoted;
    }
    return `${quoted} %% ${spell ? spell(this.datatype) : this.datatype.provnBareRepresentation()}`;
  }

  /** PROV-N form, so a `Literal` stringifies like Python `__str__` (`model.py:176`). */
  toString(): string {
    return this.provnRepresentation();
  }
}
