// Documents that exercise the PROV-N writer, each with the statements that a reader must get.
//
// The expectation is declared next to each value and never derived from the PROV-N text, so a
// defect of the writer cannot become its own oracle. `read.py` stores what Python prov reads,
// and `provn-oracle.test.ts` compares the two.

import { DateTime } from "luxon";

import { XSD, XSI } from "../../src/constants.js";
import { ProvDocument } from "../../src/document.js";
import { Identifier, Namespace, type QualifiedName } from "../../src/identifier.js";
import { Literal } from "../../src/literal.js";
import type { AttrValue } from "../../src/value.js";

/** What a reader gets for one attribute value: the datatype IRI, the text, and a language tag. */
export type ReadValue = readonly [datatype: string, text: string, langtag?: string];
/** One entity as read: its bundle IRI (or `null`), its IRI, and its attributes by IRI. */
export type ReadEntity = readonly [
  bundle: string | null,
  id: string,
  attributes: ReadonlyArray<readonly [name: string, value: ReadValue]>,
];
/** A document to write, and the entities that a reader must get from its text. */
export type OracleDocument = { document: ProvDocument; expected: ReadEntity[] };

const EX = new Namespace("ex", "http://example.org/");
const xsd = (local: string): string => XSD.uri + local;
const NAME = "http://www.w3.org/ns/prov#QUALIFIED_NAME";
const LANG = "http://www.w3.org/ns/prov#InternationalizedString";

/** A fixed sequence of numbers in [0, 1), so that each run makes the same documents. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Distinct strings of up to `maxLength` parts of `alphabet`. */
function strings(
  seed: number,
  count: number,
  maxLength: number,
  alphabet: readonly string[],
): string[] {
  const random = sequence(seed);
  const found = new Set<string>();
  while (found.size < count) {
    let text = "";
    for (let n = Math.floor(random() * (maxLength + 1)); n > 0; n -= 1) {
      // `!`: the index is below the length.
      text += alphabet[Math.floor(random() * alphabet.length)]!;
    }
    found.add(text);
  }
  return [...found];
}

function valueDocument(
  values: ReadonlyArray<readonly [AttrValue, ReadValue]>,
): OracleDocument {
  const document = new ProvDocument(null, [EX]);
  const expected = values.map(([value, read], i): ReadEntity => {
    document.entity(`ex:e${i}`, [[EX.qn("v"), value]]);
    return [null, `${EX.uri}e${i}`, [[`${EX.uri}v`, read]]];
  });
  return { document, expected };
}

const TEXT_PARTS = [
  "\\", '"', "'", "\n", "\r", "\t", "\b", "\u0000", "\u2028", "\u0085", " ",
  "a", "n", "u0041", "é", "😀", "%%", "@en", "<", ">", "{", "|", "//", "/*", "]",
];
const TEXTS = [
  "C:\\new\\table.csv", "ends with \\", "\\\\", '"', '"""', 'x"""', "\r", "\r\n", "\n", "a\n", '\n"',
  `awk '{print $1"\\t"$2}' in.tsv \\`,
  ...strings(1, 300, 7, TEXT_PARTS),
];

const NAME_PARTS = [
  "=", "'", "(", ")", ",", ":", ";", "[", "]", "-", ".", "/", "//", "/*", "@", "~", "&", "+", "*",
  "?", "#", "$", "!", "_", "a", "B", "7", "%20", "%", "é", "·", "\u0301", "–", "€", "😀", "document",
];
const NAMES = [
  "-1", ".x", "x.", ".", "-", "//x", "/*x", "123", "document", "endDocument", "100%", "a–b.csv", "entity",
  "2024-01-01T00:00:00Z", "http://example.org/x",
  ...strings(2, 300, 6, NAME_PARTS),
];

function numbers(): Array<readonly [AttrValue, ReadValue]> {
  const integers: Array<readonly [number, string, string]> = [
    [0, "int", "0"],
    [-1, "int", "-1"],
    [2147483647, "int", "2147483647"],
    [-2147483648, "int", "-2147483648"],
    [2147483648, "long", "2147483648"],
    [-2147483649, "long", "-2147483649"],
    [3221225472, "long", "3221225472"],
    [Number.MAX_SAFE_INTEGER, "long", "9007199254740991"],
    [-(2 ** 63), "long", "-9223372036854775808"],
    [2 ** 63, "integer", "9223372036854775808"],
    [1e21, "integer", "1000000000000000000000"],
    [-1e25, "integer", "-10000000000000000905969664"],
  ];
  const doubles = [
    0.1, -0.5, 1234567.891, 1e-7, 5e-324, 1.7976931348623157e-300, Math.PI,
    ...Array.from({ length: 200 }, (_, i) => {
      const random = sequence(i + 3);
      return (random() - 0.5) * 10 ** Math.floor(random() * 40 - 30) + 1 / 3;
    }),
  ].filter((n) => !Number.isInteger(n));
  return [
    ...integers.map(([n, type, text]) => [n, [xsd(type), text]] as const),
    ...doubles.map((n) => [n, [xsd("double"), String(n)]] as const),
    [NaN, [xsd("double"), "NaN"]],
    [Infinity, [xsd("double"), "INF"]],
    [-Infinity, [xsd("double"), "-INF"]],
  ];
}

function otherValues(): Array<readonly [AttrValue, ReadValue]> {
  const at = (text: string): DateTime => DateTime.fromISO(text, { setZone: true });
  return [
    [true, [xsd("boolean"), "true"]],
    [false, [xsd("boolean"), "false"]],
    [new Literal("true", XSD.qn("boolean")), [xsd("boolean"), "true"]],
    [new Literal("9007199254740993", XSD.qn("integer")), [xsd("integer"), "9007199254740993"]],
    [new Literal("1.50", XSD.qn("decimal")), [xsd("decimal"), "1.50"]],
    [new Literal("not a number", XSD.qn("int")), [xsd("int"), "not a number"]],
    [new Literal("x", undefined, ""), [xsd("string"), "x"]],
    [at("2024-01-01T09:00:00+02:00"), [xsd("dateTime"), "2024-01-01T09:00:00+02:00"]],
    [at("2024-01-01T09:00:00.120Z"), [xsd("dateTime"), "2024-01-01T09:00:00.120000+00:00"]],
    [at("2024-01-01T09:00:00+15:00"), [xsd("dateTime"), "2023-12-31T18:00:00+00:00"]],
  ];
}

/** Each name at each position: the identifier, an attribute name, a value, and a datatype. */
function nameDocument(document: ProvDocument, namespace: Namespace): OracleDocument {
  const expected = NAMES.map((local): ReadEntity => {
    const name = namespace.qn(local);
    document.entity(name, [
      [name, name],
      [EX.qn("typed"), new Literal("1", name)],
    ]);
    return [
      null,
      name.uri,
      [
        [name.uri, [NAME, name.uri]],
        [`${EX.uri}typed`, [name.uri, "1"]],
      ],
    ];
  });
  return { document, expected };
}

function scopeDocument(): OracleDocument {
  const document = new ProvDocument(null, [EX, new Namespace("ns1", "http://taken/")]);
  document.setDefaultNamespace("http://default/");
  document.addNamespace("_odd", "http://odd/");
  document.addNamespace("unused", "http://not an iri/");
  const expected: ReadEntity[] = [];
  const add = (
    bundle: ProvDocument | ReturnType<ProvDocument["bundle"]>,
    id: string | QualifiedName,
    uri: string,
    datatype?: QualifiedName,
  ): void => {
    bundle.entity(id, datatype && [[XSI.qn("type"), new Literal("1", datatype)]]);
    expected.push([
      bundle.identifier?.uri ?? null,
      uri,
      datatype ? [[XSI.uri + "type", [datatype.uri, "1"]]] : [],
    ]);
  };
  add(document, "x", "http://default/x");
  add(document, "http://default/", "http://default/");
  add(document, "_odd:x", "http://odd/x");
  add(document, "ex:x", "http://example.org/x", new Namespace("ex", "http://other/").qn("T"));
  add(document, "ex:y", "http://example.org/y", new Namespace("late", "http://late/").qn("T"));

  const inherits = document.bundle("ex:b(1)");
  add(inherits, "x", "http://default/x");
  add(inherits, "ns1:x", "http://taken/x");
  add(inherits, "ex:€", "http://example.org/€");

  const shadows = document.bundle("ex:shadow");
  add(shadows, "ex:before", "http://example.org/before");
  shadows.setDefaultNamespace("http://one/");
  add(shadows, "x", "http://one/x");
  shadows.setDefaultNamespace("http://two/");
  add(shadows, "x", "http://two/x");

  const redeclares = document.bundle("ex:own");
  redeclares.addNamespace("ex", "http://own/");
  add(redeclares, "ex:x", "http://own/x");
  return { document, expected };
}

/** The generated documents, by name. */
export function oracleDocuments(): Record<string, OracleDocument> {
  const defaultNamespace = new ProvDocument(null, [EX]);
  defaultNamespace.setDefaultNamespace("http://default/");
  // `!`: set on the line above.
  const bare = defaultNamespace.getDefaultNamespace()!;
  return {
    numbers: valueDocument(numbers()),
    strings: valueDocument(TEXTS.map((text) => [text, [xsd("string"), text]])),
    literals: valueDocument(
      TEXTS.map((text) => [new Literal(text, EX.qn("T")), [`${EX.uri}T`, text]]),
    ),
    "language-tags": valueDocument(
      TEXTS.map((text) => [new Literal(text, undefined, "en-GB"), [LANG, text, "en-GB"]]),
    ),
    iris: valueDocument(TEXTS.map((text) => [new Identifier(text), [xsd("anyURI"), text]])),
    "other-values": valueDocument(otherValues()),
    names: nameDocument(new ProvDocument(null, [EX]), new Namespace("p", "http://names/")),
    "default-names": nameDocument(defaultNamespace, bare),
    scopes: scopeDocument(),
  };
}
