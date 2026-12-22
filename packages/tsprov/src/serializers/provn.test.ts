import { test, expect, describe } from "bun:test";

import { DateTime } from "luxon";

import {
  PROV_ATTR_COLLECTION,
  PROV_ATTR_ENTITY,
  PROV_MEMBERSHIP,
  XSD_INTEGER,
  XSI,
} from "../constants.js";
import { ProvBundle } from "../bundle.js";
import { ProvDocument } from "../document.js";
import { ProvException } from "../error.js";
import { Identifier, Namespace } from "../identifier.js";
import { Literal } from "../literal.js";
import type { AttrValue } from "../value.js";
import { ProvNSerializer } from "./provn.js";
import {
  getSerializer,
  registeredFormats,
  DoNotExist,
  UnsupportedOperationError,
} from "./serializer.js";

function sampleDoc(): ProvDocument {
  const d = new ProvDocument();
  d.addNamespace("ex", "http://example.org/");
  const e = d.entity("ex:report");
  const a = d.activity(
    "ex:write",
    "2024-01-01T09:00:00+00:00",
    "2024-01-01T09:05:00+00:00",
  );
  d.wasGeneratedBy(e, a, "2024-01-01T09:05:00+00:00");
  return d;
}

// Both expected strings are the exact output of Python `doc.get_provn()` from
// the reference interpreter.
const DOC_PROVN =
  "document\n" +
  "  prefix ex <http://example.org/>\n" +
  "  \n" +
  "  entity(ex:report)\n" +
  "  activity(ex:write, 2024-01-01T09:00:00+00:00, 2024-01-01T09:05:00+00:00)\n" +
  "  wasGeneratedBy(ex:report, ex:write, 2024-01-01T09:05:00+00:00)\n" +
  "endDocument";

describe("container getProvN", () => {
  test("a document matches Python's get_provn byte-for-byte", () => {
    expect(sampleDoc().getProvN()).toBe(DOC_PROVN);
  });

  test("nested bundles are framed and indented like Python", () => {
    const d = sampleDoc();
    const b = d.bundle("ex:b1");
    b.entity("ex:nested");
    expect(d.getProvN()).toBe(
      DOC_PROVN.replace(
        "\nendDocument",
        "\n  bundle ex:b1\n    entity(ex:nested)\n  endBundle\nendDocument",
      ),
    );
  });
});

const EX = new Namespace("ex", "http://example.org/");

/** The lines of the PROV-N text of `d`, without indentation and blank lines. */
function provnLines(d: ProvDocument): string[] {
  return d
    .getProvN()
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function exDoc(): ProvDocument {
  const d = new ProvDocument();
  d.addNamespace("ex", "http://example.org/");
  return d;
}

describe("PROV-N values", () => {
  const cases: Array<[string, AttrValue, string]> = [
    ["an integer in the xsd:int range", 42, "42"],
    ["a large integer", 1234567890123, '"1234567890123" %% xsd:long'],
    ["a fraction", 1234567.891, '"1234567.891" %% xsd:double'],
    ["a boolean", true, '"true" %% xsd:boolean'],
    ["a backslash at the end", "C:\\new\\", '"C:\\\\new\\\\"'],
    ["a carriage return", "a\rb", '"a\\rb"'],
    ["an IRI with a quote", new Identifier('http://x/"'), '"http://x/\\"" %% xsd:anyURI'],
    ["a typed literal", new Literal("1\\", XSD_INTEGER), '"1\\\\" %% xsd:integer'],
    ["a literal without a datatype", new Literal("x", undefined, ""), '"x"'],
    ["a language tag", new Literal("x", undefined, "en-GB"), '"x"@en-GB'],
  ];
  test.each(cases)("%s", (_name, value, expected) => {
    const d = exDoc();
    d.entity("ex:e", [[EX.qn("v"), value]]);
    expect(provnLines(d)).toContain(`entity(ex:e, [ex:v=${expected}])`);
  });

  test("a date without a time of day becomes a full xsd:dateTime", () => {
    const d = exDoc();
    d.activity("ex:a").setTime("2024-01-01");
    expect(provnLines(d)).toContain("activity(ex:a, 2024-01-01T00:00:00, -)");
  });
});

describe("PROV-N names", () => {
  test("metacharacters are escaped at every position of a name", () => {
    const d = exDoc();
    const e = d.entity("ex:-a(1).", [
      [EX.qn("k=1"), EX.qn("v,'[]")],
      [EX.qn("t"), new Literal("1", EX.qn("T:x"))],
    ]);
    d.newRecord(d.wasDerivedFrom(e, e).getType(), "ex:d;1", [
      ["prov:generatedEntity", e],
      ["prov:usedEntity", e],
    ]);
    d.bundle("ex:b:1");
    const lines = provnLines(d);
    expect(lines).toContain(
      "entity(ex:\\-a\\(1\\)\\., [ex:k\\=1='ex:v\\,\\'\\[\\]', ex:t=\"1\" %% ex:T\\:x])",
    );
    expect(lines).toContain(
      "wasDerivedFrom(ex:d\\;1; ex:\\-a\\(1\\)\\., ex:\\-a\\(1\\)\\., -, -, -)",
    );
    expect(lines).toContain("bundle ex:b\\:1");
  });

  test("ordinary characters stay as they are", () => {
    const d = exDoc();
    d.entity("ex:a-b.c/d%20e@~&+*?#$!é");
    expect(provnLines(d)).toContain("entity(ex:a-b.c/d%20e@~&+*?#$!é)");
  });

  test("a prefix that is used but not declared is declared", () => {
    const d = exDoc();
    d.entity("ex:e", [
      [XSI.qn("type"), new Literal("1", new Namespace("u", "http://u/").qn("T"))],
    ]);
    expect(provnLines(d)).toEqual([
      "document",
      "prefix ex <http://example.org/>",
      "prefix xsi <http://www.w3.org/2001/XMLSchema-instance>",
      "prefix u <http://u/>",
      'entity(ex:e, [xsi:type="1" %% u:T])',
      "endDocument",
    ]);
  });

  test("a prefix that names another IRI in the scope gets a fresh prefix", () => {
    const d = exDoc();
    const b = d.bundle("ex:b");
    b.entity("ex:before");
    b.setDefaultNamespace("http://one/");
    b.entity("x");
    b.setDefaultNamespace("http://two/");
    b.entity("x");
    b.entity("ex:e", [
      [EX.qn("t"), new Literal("1", new Namespace("ex", "http://other/").qn("T"))],
    ]);
    expect(provnLines(d).slice(2, -1)).toEqual([
      "bundle ex:b",
      "default <http://two/>",
      "prefix ex <http://example.org/>",
      "prefix ns1 <http://one/>",
      "prefix ns2 <http://other/>",
      "entity(ex:before)",
      "entity(ns1:x)",
      "entity(x)",
      'entity(ex:e, [ex:t="1" %% ns2:T])',
      "endBundle",
    ]);
  });

  test("a fresh prefix is not one that the scope or its document binds", () => {
    const d = exDoc();
    d.addNamespace("ns1", "http://taken/");
    d.bundle("ex:b").entity("ex:100%");
    expect(provnLines(d)).toContain("entity(ns2:)");
  });

  test("a name without a usual spelling gets a fresh prefix", () => {
    const d = new ProvDocument();
    d.setDefaultNamespace("http://d/");
    d.addNamespace("1x", "http://digit/");
    d.entity("//comment");
    d.entity("http://d/");
    d.entity("1x:a");
    d.entity("a–b.csv");
    expect(provnLines(d)).toEqual([
      "document",
      "default <http://d/>",
      "prefix ns1 <http://d/>",
      "prefix ns2 <http://digit/>",
      "prefix ns3 <http://d/a–b.csv>",
      "entity(ns1://comment)",
      "entity(ns1:)",
      "entity(ns2:a)",
      "entity(ns3:)",
      "endDocument",
    ]);
  });

  test("a bundle identifier is spelled in the scope of the bundle", () => {
    const d = exDoc();
    d.bundle("ex:b").addNamespace("ex", "http://other/");
    expect(provnLines(d).slice(2, -1)).toEqual([
      "bundle ns1:b",
      "prefix ex <http://other/>",
      "prefix ns1 <http://example.org/>",
      "endBundle",
    ]);
  });
});

describe("PROV-N refusals", () => {
  test("a name whose IRI has a space", () => {
    const d = exDoc();
    const e = d.entity("ex:a b");
    expect(() => d.getProvN()).toThrow(ProvException);
    expect(() => d.getProvN()).toThrow("http://example.org/a b");
    expect(String(e)).toBe("entity(ex:a b)");
  });

  test("a namespace IRI that PROV-N cannot declare", () => {
    const d = exDoc();
    d.addNamespace("bad", "http://x/{y}/");
    d.entity("ex:e");
    expect(provnLines(d)).toEqual([
      "document",
      "prefix ex <http://example.org/>",
      "entity(ex:e)",
      "endDocument",
    ]);
    d.entity("bad:e");
    expect(() => d.getProvN()).toThrow("http://x/{y}/");
  });

  test.each<[string, AttrValue, string]>([
    ["a language tag", new Literal("x", undefined, "en_US"), "en_US"],
    ["a lone surrogate", "cut \ud83d", "lone surrogate"],
    ["an invalid time", DateTime.fromISO("nonsense"), "time"],
  ])("%s", (_name, value, message) => {
    const d = exDoc();
    const e = d.entity("ex:e", [[EX.qn("v"), value]]);
    expect(() => d.getProvN()).toThrow(ProvException);
    expect(() => d.getProvN()).toThrow(message);
    expect(() => String(e)).not.toThrow();
  });
});

describe("PROV-N refusals of a whole statement", () => {
  test("a membership with more than one member", () => {
    const d = exDoc();
    d.newRecord(PROV_MEMBERSHIP, null, [
      [PROV_ATTR_COLLECTION, "ex:c"],
      [PROV_ATTR_ENTITY, "ex:a"],
      [PROV_ATTR_ENTITY, "ex:b"],
    ]);
    expect(() => d.getProvN()).toThrow(ProvException);
    expect(() => d.getProvN()).toThrow("prov:entity");
  });

  test("a bundle without an identifier", () => {
    expect(() => new ProvBundle().getProvN()).toThrow(ProvException);
  });
});

describe("PROV-N serializer", () => {
  test("serialize delegates to getProvN", () => {
    const d = sampleDoc();
    expect(d.serialize("provn")).toBe(d.getProvN());
    expect(new ProvNSerializer().serialize(d)).toBe(d.getProvN());
  });

  test("deserialize is unsupported", () => {
    expect(() => ProvDocument.deserialize("anything", "provn")).toThrow(
      UnsupportedOperationError,
    );
  });
});

describe("serializer registry", () => {
  test("provn is registered", () => {
    expect(registeredFormats()).toContain("provn");
    expect(getSerializer("provn")).toBeInstanceOf(ProvNSerializer);
  });

  test("an unknown format throws DoNotExist", () => {
    expect(() => getSerializer("nope")).toThrow(DoNotExist);
    expect(() => new ProvDocument().serialize("nope")).toThrow(DoNotExist);
  });
});
