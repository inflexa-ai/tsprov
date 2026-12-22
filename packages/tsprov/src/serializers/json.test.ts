import { test, expect, describe } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DateTime } from "luxon";

import { XSD_FLOAT } from "../constants.js";
import { ProvBundle } from "../bundle.js";
import { ProvDocument } from "../document.js";
import { Identifier, Namespace, QualifiedName } from "../identifier.js";
import { Literal } from "../literal.js";
import { ProvEntity } from "../record/element.js";
import type { ProvRecord } from "../record/record.js";
import { ProvJsonSerializer } from "./json.js";
import { getSerializer } from "./serializer.js";

describe("PROV-JSON serializer basics", () => {
  test("is registered", () => {
    expect(getSerializer("json")).toBeInstanceOf(ProvJsonSerializer);
  });

  test("round-trips a hand-built document", () => {
    const d = new ProvDocument();
    d.addNamespace("ex", "http://example.org/");
    const e = d.entity("ex:report", { "prov:type": "ex:Doc" });
    const a = d.activity("ex:write", "2024-01-01T09:00:00+00:00");
    d.wasGeneratedBy(e, a, "2024-01-01T09:05:00+00:00");
    const back = ProvDocument.deserialize(d.serialize("json"), "json");
    expect(d.equals(back)).toBe(true);
  });

  test("round-trips a document with a sub-bundle", () => {
    const d = new ProvDocument();
    d.addNamespace("ex", "http://example.org/");
    d.entity("ex:top");
    const b = d.bundle("ex:b1");
    b.entity("ex:nested");
    const back = ProvDocument.deserialize(d.serialize("json"), "json");
    expect(d.equals(back)).toBe(true);
  });
});

describe("PROV-JSON bundle identifiers", () => {
  const PREFIX = { ex: "http://document/" };

  test("the identifier resolves with the prefixes of the bundle", () => {
    const text = JSON.stringify({
      prefix: PREFIX,
      bundle: {
        "ex:b": { prefix: { ex: "http://bundle/" }, entity: { "ex:e": {} } },
        "own:b": { prefix: { own: "http://own/" } },
        "ex:c": {},
      },
    });
    const d = ProvDocument.deserialize(text);
    expect(d.bundles.map((b) => b.identifier?.uri)).toEqual([
      "http://bundle/b",
      "http://own/b",
      "http://document/c",
    ]);
    expect(d.serialize()).toBe(text);
  });

  test("an identifier that the bundle would read as another IRI gets a fresh prefix", () => {
    const d = new ProvDocument(null, PREFIX);
    d.bundle("ex:b").addNamespace("ex", "http://bundle/");
    expect(JSON.parse(d.serialize()).bundle).toEqual({
      "ns1:b": { prefix: { ex: "http://bundle/", ns1: "http://document/" } },
    });
    const back = ProvDocument.deserialize(d.serialize());
    expect(back.bundles[0]?.identifier?.uri).toBe("http://document/b");
  });

  test("two bundles with one short text both stay", () => {
    const d = new ProvDocument();
    for (const uri of ["http://one/", "http://two/"]) {
      const ns = new Namespace("p", uri);
      d.addBundle(new ProvBundle(null, ns.qn("b"), [ns]));
    }
    const back = ProvDocument.deserialize(d.serialize());
    expect(back.bundles.map((b) => b.identifier?.uri)).toEqual([
      "http://one/b",
      "http://two/b",
    ]);
  });

  test("a prefix with the name of the scheme does not capture the identifier", () => {
    const d = new ProvDocument(null, { ex: "http://document/", http: "http://trap/" });
    d.bundle("ex:b").addNamespace("ex", "http://bundle/");
    const back = ProvDocument.deserialize(d.serialize());
    expect(back.bundles[0]?.identifier?.uri).toBe("http://document/b");
  });

  test.each<[string, (d: ProvDocument) => void, string, Record<string, string>]>([
    [
      "a fresh prefix comes before the default namespace",
      (d) => {
        d.setDefaultNamespace("http://d/");
        d.bundle("b").setDefaultNamespace("http://e/");
      },
      "ns1:b",
      { ns1: "http://d/", default: "http://e/" },
    ],
    [
      "a prefix of the bundle for the same IRI is used again",
      (d) => {
        const b = d.bundle("ex:b");
        b.addNamespace("ex", "http://bundle/");
        b.addNamespace("doc", "http://document/");
      },
      "doc:b",
      { ex: "http://bundle/", doc: "http://document/" },
    ],
    [
      "a prefix that the bundle renamed does not change the key",
      (d) => {
        const b = d.bundle("ex:b");
        b.addNamespace("p", "http://q/");
        b.addNamespace("ex", "http://q/");
      },
      "ex:b",
      { p: "http://q/" },
    ],
    [
      "a fresh prefix is not one that the document or the bundle binds",
      (d) => {
        d.addNamespace("ns1", "http://taken/");
        const b = d.bundle("ex:b");
        b.addNamespace("ex", "http://bundle/");
        b.addNamespace("ns2", "http://also/");
      },
      "ns3:b",
      { ex: "http://bundle/", ns2: "http://also/", ns3: "http://document/" },
    ],
  ])("%s, and a read and a write give the same bytes", (_name, build, key, prefix) => {
    const d = new ProvDocument(null, PREFIX);
    build(d);
    const text = d.serialize();
    expect(JSON.stringify(JSON.parse(text).bundle)).toBe(
      JSON.stringify({ [key]: { prefix } }),
    );
    expect(ProvDocument.deserialize(text).serialize()).toBe(text);
  });

  test("a namespace IRI that starts like a fresh prefix does not stop the search", () => {
    const d = new ProvDocument(null, { ...PREFIX, x: "ns" });
    d.bundle("ex:b").addNamespace("ex", "http://bundle/");
    const back = ProvDocument.deserialize(d.serialize());
    expect(back.bundles[0]?.identifier?.uri).toBe("http://document/b");
  });

  test("a repeated identifier is refused", () => {
    expect(() =>
      ProvDocument.deserialize(
        JSON.stringify({
          prefix: PREFIX,
          bundle: { "ex:b": {}, "http://document/b": {} },
        }),
      ),
    ).toThrow("A bundle with that identifier already exists");
  });
});

// The 398-file Python corpus as the round-trip oracle (timestamp-safe — never
// regenerates fixtures): parse golden → serialize → parse → assert `.equals()`.
const CORPUS_DIR = join(
  import.meta.dir,
  // The corpus is checked out at the repo root, four levels above this file
  // (packages/tsprov/src/serializers) — it is a shared, gitignored checkout, not
  // vendored into the package.
  "../../../../reference/prov/src/prov/tests/json",
);
const corpusFiles = readdirSync(CORPUS_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort();

describe("PROV-JSON corpus round-trip oracle", () => {
  test("corpus is present (398 files)", () => {
    expect(corpusFiles.length).toBe(398);
  });

  for (const file of corpusFiles) {
    test(file, () => {
      const original = readFileSync(join(CORPUS_DIR, file), "utf8");
      const doc = ProvDocument.deserialize(original, "json");
      const doc2 = ProvDocument.deserialize(doc.serialize("json"), "json");
      expect(doc.equals(doc2)).toBe(true);
    });
  }
});

type Container = Record<string, Record<string, unknown>>;
type Prefixes = Record<string, unknown>;

/**
 * Lists the records of raw PROV-JSON, each with its container, type, identifier, and
 * attribute names as IRIs. It does not use the reader: a defect of the reader changes both
 * documents of the round trip above in the same way, so that test cannot show it.
 */
function listRecords(json: string): string[] {
  const list = (container: Container, inherited: Prefixes, name: string): string[] => {
    const { prefix, bundle, ...types } = container;
    const prefixes: Prefixes = { prov: "prov:", ...inherited, ...prefix };
    const expand = (id: string): string => {
      const colon = id.indexOf(":");
      if (id.startsWith("_:")) return "blank";
      return colon < 0 ? `${prefixes["default"]}${id}` : `${prefixes[id.slice(0, colon)]}${id.slice(colon + 1)}`;
    };
    const own = Object.entries(types).flatMap(([type, records]) =>
      Object.entries(records).flatMap(([id, record]) =>
        [record].flat().flatMap((value) => {
          // The PROV-JSON format gives each record as an object.
          const attributes = value as Record<string, unknown>;
          const row = [name, type, expand(id), ...Object.keys(attributes).map(expand).sort()].join(" ");
          // A membership with a list of entities stands for one membership for each entity.
          return type === "hadMember" ? [attributes["prov:entity"]].flat().map(() => row) : [row];
        }),
      ),
    );
    // The PROV-JSON format gives each bundle as a container.
    const nested = Object.entries((bundle ?? {}) as Record<string, Container>);
    return [...own, ...nested.flatMap(([id, inner]) => list(inner, prefixes, id))];
  };
  // JSON.parse gives `any`; the corpus files are PROV-JSON containers.
  return list(JSON.parse(json) as Container, {}, "document").sort();
}

test("no corpus file loses a record or an attribute name", () => {
  for (const file of corpusFiles) {
    const original = readFileSync(join(CORPUS_DIR, file), "utf8");
    const written = ProvDocument.deserialize(original, "json").serialize("json");
    expect({ file, records: listRecords(written) }).toEqual({ file, records: listRecords(original) });
  }
});

// Products hash and sign PROV-JSON output, and `equals()` ignores order and compares two
// documents that the same reader decoded. These tests assert the written text instead.
const FIXTURES_DIR = join(import.meta.dir, "../../fixtures");

function readFixture(file: string): string {
  return JSON.stringify(JSON.parse(readFileSync(join(FIXTURES_DIR, file), "utf8")));
}

/** Gives each number of a fixture the form of the writer. The fixtures hold the form of 0.6.0, a JSON number. */
function numbersAsText(json: string): string {
  return json.replace(/"\$":(-?\d+(?:\.\d+)?)/g, '"$$":"$1"');
}

/** Numbers the blank identifiers in order of appearance, as the writer does for one container. */
function renumberBlankIds(json: string): string {
  const seen = new Map<string, string>();
  return json.replace(/_:id\d+/g, (id) => {
    const known = seen.get(id) ?? `_:id${seen.size + 1}`;
    seen.set(id, known);
    return known;
  });
}

describe("PROV-JSON output bytes", () => {
  for (const file of ["every-record.json", "edge-cases.json"]) {
    test(`a read and a write keep ${file}, with each number as text and one identifier for each blank record`, () => {
      const text = readFixture(file);
      const expected = numbersAsText(text).replace(
        '"_:id1":[{"prov:activity":"ex:a"},{"prov:activity":"ex:a"}]',
        '"_:id1":{"prov:activity":"ex:a"},"_:id2":{"prov:activity":"ex:a"}',
      );
      expect(ProvDocument.deserialize(text, "json").serialize("json")).toBe(expected);
      expect(ProvDocument.deserialize(expected, "json").serialize("json")).toBe(expected);
    });
  }

  test("unified() merges the records of one identifier and keeps each order", () => {
    const text = readFixture("every-record.json");
    const expected = JSON.parse(numbersAsText(text));
    expected.entity["ex:data"] = { "ex:part": ["second", "first"] };
    // A unified bundle also registers the prefix of its own identifier.
    expected.bundle["ex:zz"].prefix.ex = "http://example.org/";
    expected.bundle["ex:aa"] = { prefix: { ex: "http://example.org/" }, ...expected.bundle["ex:aa"] };
    expect(ProvDocument.deserialize(text, "json").unified().serialize("json")).toBe(JSON.stringify(expected));
  });

  for (const [file, records] of [
    ["prov-inflexa.1.json", 279],
    ["prov-inflexa.2.json", 638],
    ["prov-inflexa.3.json", 386],
  ] as const) {
    test(`large real document: ${file}`, () => {
      const text = readFixture(file);
      const expected = renumberBlankIds(numbersAsText(text));
      const doc = ProvDocument.deserialize(text, "json");
      expect(doc.getRecords()).toHaveLength(records);
      expect(doc.serialize("json")).toBe(expected);
      expect(doc.unified().serialize("json")).toBe(expected);
    });
  }
});

test("the public views of a document keep the order of the input", () => {
  const text = readFixture("every-record.json");
  const { prefix, bundle, ...types } = JSON.parse(text);
  const { entity } = types;
  const identified = Object.values(types as Container)
    .flatMap((records) => Object.keys(records))
    .filter((id) => !id.startsWith("_:"));
  const read = ProvDocument.deserialize(text, "json");
  for (const doc of [read, read.unified()]) {
    const ids = doc.getRecords().flatMap((r) => (r.identifier ? [String(r.identifier)] : []));
    expect([...new Set(ids)]).toEqual(identified);
    const entities = doc.getRecords(ProvEntity);
    expect([...new Set(entities.map((e) => String(e.identifier)))]).toEqual(Object.keys(entity));
    const names = (pairs: ReadonlyArray<readonly [unknown, unknown]>): string[] => [
      ...new Set(pairs.map(([name]) => String(name))),
    ];
    expect(names(entities[0]!.attributes)).toEqual(Object.keys(entity["ex:report"])); // the identifiers above are not empty
    expect(names(entities[0]!.extraAttributes)).toEqual(Object.keys(entity["ex:report"]));
  }
});

test("the reader gives each value its type, and the record its label", () => {
  const doc = ProvDocument.deserialize(readFixture("every-record.json"), "json");
  const only = (id: string): ProvRecord => {
    const [record, ...rest] = doc.getRecord(id);
    if (record === undefined || rest.length > 0) throw new Error(`expected one record ${id}`);
    return record;
  };
  const report = only("ex:report");
  const value = (name: string): unknown => report.getAttribute(name)[0];

  const type = value("prov:type");
  expect(type).toBeInstanceOf(QualifiedName);
  expect((type as QualifiedName).uri).toBe("http://example.org/Report"); // instance checked above
  expect(report.getAttribute("ex:tag").map((v) => (v instanceof QualifiedName ? v.uri : v))).toEqual([
    "z",
    "a",
    "http://a.example/ns#m",
  ]);

  const home = value("ex:home");
  expect(home).toBeInstanceOf(Identifier);
  expect(home).not.toBeInstanceOf(QualifiedName);
  expect(String(home)).toBe("http://elsewhere.example/a?b=1#c");

  expect(value("ex:ratio")).toEqual(new Literal("1.0", XSD_FLOAT));
  expect(value("prov:label")).toEqual(new Literal("report", undefined, "en"));
  expect(value("ex:count")).toBe(7);
  expect(value("ex:mean")).toBe(1.5);
  expect(value("ex:final")).toBe(true);
  expect(value("ex:zeta")).toBe("text");
  const seen = value("ex:seen");
  expect(seen).toBeInstanceOf(DateTime);
  expect((seen as DateTime).toMillis()).toBe(Date.UTC(2024, 1, 29, 18, 29, 59, 123)); // instance checked above

  expect(only("unprefixed").identifier?.uri).toBe("http://default.example/unprefixed");
  expect(only("ex:ana").label).toBe("ex:ana");
  expect(only("ex:lab").label).toBe("The lab");
  expect(report.label).toBe('"report"@en');
});

test("a membership with a list of entities becomes one membership for each entity", () => {
  const prefix = { ex: "http://example.org/" };
  const read = ProvDocument.deserialize(
    JSON.stringify({
      prefix,
      hadMember: { "_:id1": { "prov:collection": "ex:c", "prov:entity": ["ex:e1", "ex:e2"] } },
    }),
    "json",
  );
  expect(JSON.parse(read.serialize("json"))).toEqual({
    prefix,
    hadMember: {
      "_:id1": { "prov:collection": "ex:c", "prov:entity": "ex:e1" },
      "_:id2": { "prov:collection": "ex:c", "prov:entity": "ex:e2" },
    },
  });
});

test("a list of one value for a formal attribute is that value", () => {
  const document = (activity: string | string[]): string =>
    JSON.stringify({
      prefix: { ex: "http://example.org/" },
      used: { "ex:u": { "prov:activity": activity, "prov:entity": "ex:e" } },
    });
  expect(ProvDocument.deserialize(document(["ex:a"]), "json").serialize("json")).toBe(document("ex:a"));
});
