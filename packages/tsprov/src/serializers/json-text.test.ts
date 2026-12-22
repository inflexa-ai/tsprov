// One document has one PROV-JSON text. Products hash and sign the text and merge documents of
// more than one writer, so these tests assert the bytes and the native values.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ProvBundle } from "../bundle.js";
import { PROV_QUALIFIEDNAME, XSD_ANYURI, XSD_DOUBLE, XSD_INT, XSD_INTEGER, XSD_LONG, XSD_STRING } from "../constants.js";
import { ProvDocument } from "../document.js";
import { setWarningHandler } from "../error.js";
import { Identifier, Namespace } from "../identifier.js";
import { Literal } from "../literal.js";
import type { ProvAttributes } from "../record/record.js";
import type { ProvActivity } from "../record/element.js";
import type { AttrValue } from "../value.js";
import "./json.js"; // registers the format

const EX = new Namespace("ex", "http://example.org/");

function newDocument(): ProvDocument {
  const doc = new ProvDocument();
  doc.addNamespace(EX);
  return doc;
}

function reread(doc: ProvDocument): ProvDocument {
  return ProvDocument.deserialize(doc.serialize("json"), "json");
}

function readFixture(file: string): string {
  return readFileSync(join(import.meta.dir, "../../fixtures", file), "utf8");
}

/** Writes one value and gives its form in the text. */
function written(value: AttrValue): unknown {
  const doc = newDocument();
  doc.entity("ex:e", [["ex:v", value]]);
  return JSON.parse(doc.serialize("json")).entity["ex:e"]["ex:v"];
}

/** Reads one value from its form in the text. */
function read(form: unknown): AttrValue[] {
  const text = JSON.stringify({ prefix: { ex: EX.uri }, entity: { "ex:e": { "ex:v": form } } });
  return ProvDocument.deserialize(text, "json").getRecords()[0]!.getAttribute("ex:v"); // the text has one record
}

afterEach(() => setWarningHandler((message) => console.warn(message)));

// Each document is of the class that the text rule covers: each container declares the prefix
// of each name that it uses, and no name in the default namespace is empty or holds a colon.
// Outside it, see "Known limits" of the change in openspec.
type Step = (doc: ProvDocument) => void;

const NAMES = ["constructor", "toString", "__proto__", "hasOwnProperty", "plain"];

/** A generator with a fixed seed (mulberry32), so a failure repeats. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

function generate(seed: number): Step[] {
  const below = random(seed);
  const pick = <T>(items: readonly T[]): T => items[below(items.length)]!; // the index is in range
  const values: readonly AttrValue[] = [
    "text", "", "a\u0001b\u0000c", 0, -0, 7, 3e9, -3e9, 2 ** 53, 1e21, 0.1, 1e-7, NaN, Infinity, -Infinity, true, false,
    EX.qn("name"), new Identifier("http://elsewhere.example/a"),
    new Literal("2.0", XSD_DOUBLE), new Literal("9007199254740993", XSD_LONG), new Literal("5", XSD_INTEGER),
    new Literal("ex:name", PROV_QUALIFIEDNAME), new Literal("http://elsewhere.example/a", XSD_ANYURI), new Literal("text", XSD_STRING),
    new Literal("5", XSD_LONG), new Literal("0x10", XSD_INT), new Literal("tag", undefined, "en"), new Literal("no tag", undefined, ""),
  ];
  const times = ["2024-01-01T09:00:00Z", "2024-01-01T09:00:00", "2024-06-01T09:00:00.250+02:00", new Date(0)];
  const attributes = (): ProvAttributes =>
    Array.from({ length: below(4) }, () => [pick(["ex:a", "ex:b", ...NAMES]), pick(values)] as const);
  const id = (kind: string): string => pick([`ex:${kind}1`, `ex:${kind}2`, ...NAMES.map((name) => `${name}-${kind}`)]);
  const steps: readonly ((bundle: ProvBundle) => void)[] = Array.from({ length: 1 + below(12) }, () => {
    const [e, a, g, t, extra, relation] = [id("e"), id("a"), id("g"), pick(times), attributes(), pick([undefined, undefined, "ex:r"])];
    const element = pick(NAMES);
    return pick<(bundle: ProvBundle) => void>([
      (b) => void b.entity(element, extra),
      (b) => void b.entity(e, extra),
      (b) => void b.activity(a, t, undefined, extra),
      (b) => void b.agent(g, extra),
      (b) => void b.used(a, e, t, relation && `${relation}-used`, extra),
      (b) => void b.used(a, e),
      (b) => void b.wasGeneratedBy(e, a, undefined, relation && `${relation}-generated`),
      (b) => void b.wasAssociatedWith(a, g),
      (b) => void b.wasDerivedFrom(e, "ex:e1"),
      (b) => {
        // An activity that an earlier step made gets a time after its other attributes.
        const [activity] = b.getRecord(a);
        (activity as ProvActivity | undefined)?.setTime(undefined, t); // only activities have an "-a" identifier
      },
    ]);
  });
  const inBundle = below(3) === 0;
  return [
    (doc) => {
      doc.addNamespace(EX);
      doc.setDefaultNamespace("http://default.example/");
      if (inBundle) {
        const bundle = doc.bundle("ex:bundle");
        bundle.addNamespace(EX);
        bundle.setDefaultNamespace("http://default.example/");
      }
    },
    ...steps.map((step, i): Step => (doc) => step(inBundle && i % 2 === 0 ? doc.bundles[0]! : doc)), // made above
  ];
}

const SEEDS = Array.from({ length: 400 }, (_, seed) => seed);

function run(steps: readonly Step[], doc = new ProvDocument()): ProvDocument {
  for (const step of steps) step(doc);
  return doc;
}

describe("write, read, write", () => {
  test("gives the same bytes and an equal document", () => {
    for (const seed of SEEDS) {
      const doc = run(generate(seed));
      const text = doc.serialize("json");
      const back = ProvDocument.deserialize(text, "json");
      expect({ seed, text: back.serialize("json") }).toEqual({ seed, text });
      expect({ seed, equal: [back.equals(doc), doc.equals(back)] }).toEqual({ seed, equal: [true, true] });
    }
  });

  test("a snapshot between two parts does not change the final bytes", () => {
    const last = { formalAttributeConflict: "last" } as const;
    for (const seed of SEEDS) {
      const steps = generate(seed);
      const whole = run(steps);
      const cut = 1 + (seed % steps.length);
      const parts = run(steps.slice(cut), reread(run(steps.slice(0, cut))));
      expect({ seed, text: parts.serialize("json") }).toEqual({ seed, text: whole.serialize("json") });
      expect({ seed, text: parts.unified(last).serialize("json") }).toEqual({ seed, text: whole.unified(last).serialize("json") });
    }
  });

  test("blank identifiers are numbered type by type", () => {
    const doc = newDocument();
    doc.used("ex:a", "ex:e");
    doc.wasGeneratedBy("ex:e", "ex:a");
    doc.used("ex:a", "ex:f");
    const { used, wasGeneratedBy } = JSON.parse(doc.serialize("json"));
    expect([Object.keys(used), Object.keys(wasGeneratedBy)]).toEqual([["_:id1", "_:id2"], ["_:id3"]]);
  });

  test("each anonymous record has its own identifier, also when two are equal", () => {
    const doc = newDocument();
    doc.used("ex:a", "ex:e");
    doc.used("ex:a", "ex:e");
    const usage = { "prov:activity": "ex:a", "prov:entity": "ex:e" };
    expect(JSON.parse(doc.serialize("json")).used).toEqual({ "_:id1": usage, "_:id2": usage });
  });

  test("a typed name and the same name are one value", () => {
    const doc = newDocument();
    doc.entity("ex:e", [["ex:v", new Literal("ex:name", PROV_QUALIFIEDNAME)], ["ex:v", EX.qn("name")]]);
    expect(JSON.parse(doc.serialize("json")).entity["ex:e"]).toEqual({ "ex:v": { $: "ex:name", type: "prov:QUALIFIED_NAME" } });
  });

  test("a time that is set after another attribute stands before it", () => {
    const doc = newDocument();
    doc.activity("ex:a", undefined, undefined, { "ex:x": "1" }).setTime("2024-01-01T09:00:00Z");
    expect(doc.serialize("json")).toBe(
      '{"prefix":{"ex":"http://example.org/"},"activity":{"ex:a":{"prov:startTime":"2024-01-01T09:00:00+00:00","ex:x":"1"}}}',
    );
  });
});

describe("numbers", () => {
  test.each([
    [0, "0", "xsd:int"],
    [-0, "0", "xsd:int"],
    [2147483647, "2147483647", "xsd:int"],
    [2147483648, "2147483648", "xsd:long"],
    [-2147483648, "-2147483648", "xsd:int"],
    [-2147483649, "-2147483649", "xsd:long"],
    // The number before 2^63, and 2^63: xsd:long ends at 2^63 - 1, which is not a `number`.
    [9223372036854774784, "9223372036854774784", "xsd:long"],
    [9223372036854775808, "9223372036854775808", "xsd:integer"],
    [-9223372036854775808, "-9223372036854775808", "xsd:long"],
    [-9223372036854777856, "-9223372036854777856", "xsd:integer"],
    [1e21, "1000000000000000000000", "xsd:integer"],
    [1e23, "99999999999999991611392", "xsd:integer"],
    [0.1, "0.1", "xsd:double"],
    [1e-7, "1e-7", "xsd:double"],
    [NaN, "NaN", "xsd:double"],
    [Infinity, "INF", "xsd:double"],
    [-Infinity, "-INF", "xsd:double"],
  ])("%p is written as %s with %s, and is the same number after a read", (value, $, type) => {
    expect(written(value)).toEqual({ $, type });
    expect(read({ $, type })).toEqual([value === 0 ? 0 : value]);
  });

  test.each([
    ["9007199254740993", "xsd:long"], // 2^53 + 1
    ["9223372036854775807", "xsd:long"],
    ["9007199254740993", "xsd:int"],
    ["1".repeat(400), "xsd:integer"],
    ["5", "xsd:integer"],
    ["2.0", "xsd:double"],
    ["-0", "xsd:double"],
    ["1e3", "xsd:double"],
    ["1e400", "xsd:double"],
    ["", "xsd:int"],
    ["0x10", "xsd:int"],
    ["1.5", "xsd:int"],
    ["1e3", "xsd:int"],
    ["", "xsd:double"],
    ["Infinity", "xsd:double"],
    ["abc", "xsd:double"],
    ["null", "xsd:double"], // what 0.6.0 reads for a NaN that it wrote
  ])("%s typed %s keeps its text and its type", ($, type) => {
    const [value] = read({ $, type });
    expect(value).toBeInstanceOf(Literal);
    expect(written(value!)).toEqual({ $, type }); // `read` gives one value
  });

  test.each([
    [3000000000, "xsd:int", 3000000000],
    ["3000000000", "xsd:int", 3000000000],
    [1e21, "xsd:int", 1e21],
    ["5", "xsd:long", 5],
    ["007", "xsd:int", 7],
    ["+7", "xsd:int", 7],
    ["1.50", "xsd:double", 1.5],
    [0.1, "xsd:double", 0.1],
  ])("%p typed %s is the number %p", ($, type, expected) => {
    expect(read({ $, type })).toEqual([expected]);
  });

  test("values that a number would make equal stay apart", () => {
    const close = [
      { $: "9007199254740992", type: "xsd:long" },
      { $: "9007199254740993", type: "xsd:long" },
      { $: "2.0", type: "xsd:double" },
      { $: "2", type: "xsd:int" },
    ];
    expect(read(close)).toHaveLength(close.length);
  });

  test("a JSON number typed xsd:double keeps its type", () => {
    const [value] = read({ $: 2, type: "xsd:double" });
    expect(written(value!)).toEqual({ $: "2", type: "xsd:double" }); // `read` gives one value
  });
});

describe("text of 0.6.0", () => {
  const { text, read: expected } = JSON.parse(readFixture("written-by-0.6.0.json"));

  test("gives the values that 0.6.0 reads", () => {
    const doc = ProvDocument.deserialize(text, "json");
    const describeValue = (value: AttrValue): string =>
      `${value.constructor.name} ${typeof value === "object" && "toISO" in value ? value.toISO() : value}`;
    const values = doc.getRecords().map((record, i) => [
      `${i} ${record.identifier}`,
      record.attributes.map(([name, value]) => `${name} ${describeValue(value)}`),
    ]);
    expect(Object.fromEntries(values)).toEqual(expected);
  });

  test("a merge with a document of this version keeps one value and one record", () => {
    const doc = newDocument();
    doc.entity("ex:e", { "ex:size": 3e9 });
    doc.used("ex:a", "ex:f");
    const merged = ProvDocument.deserialize(text, "json");
    merged.update(reread(doc));
    const unified = merged.unified();
    expect(unified.getRecord("ex:e")[0]!.getAttribute("ex:size")).toEqual([3e9]); // merged above
    expect(unified.serialize("json")).toBe(ProvDocument.deserialize(text, "json").unified().serialize("json"));
  });
});

test("a time that 0.6.0 wrote from a Date, in the zone of its machine, is the time of the same Date", () => {
  const date = new Date("2024-01-01T09:00:00Z");
  const time = "2024-01-01T12:00:00+03:00";
  const old = {
    prefix: { ex: EX.uri },
    activity: { "ex:a": { "prov:startTime": time } },
    used: { "_:id1": { "prov:activity": "ex:a", "prov:entity": "ex:e", "prov:time": time } },
  };
  const merged = ProvDocument.deserialize(JSON.stringify(old), "json");
  merged.activity("ex:a", date);
  merged.used("ex:a", "ex:e", date);
  expect(JSON.parse(merged.unified().serialize("json"))).toEqual(old);
});

test("an empty language tag is no tag", () => {
  expect(written(new Literal("t", undefined, ""))).toBe("t");
  expect(read({ $: "t", lang: "" })).toEqual(["t"]);
  expect(written(new Literal("1.0", EX.qn("T"), ""))).toEqual({ $: "1.0", type: "ex:T" });
});

test("names of JavaScript object members are ordinary names", () => {
  const names = ["constructor", "toString", "__proto__", "plain"];
  const doc = new ProvDocument();
  doc.setDefaultNamespace("http://default.example/");
  doc.addNamespace("__proto__", "http://proto.example/");
  for (const name of names) {
    doc.entity(name, names.map((attribute) => [attribute, name] as const));
    doc.bundle(name).entity("__proto__:e");
  }
  const back = reread(doc);
  expect(back.getRecords().map((record) => record.attributes.map(([name, value]) => `${name}=${value}`))).toEqual(
    names.map((name) => names.map((attribute) => `${attribute}=${name}`)),
  );
  expect(back.bundles.map((bundle) => bundle.getRecords().map((record) => record.identifier?.uri))).toEqual(
    names.map(() => ["http://proto.example/e"]),
  );
});

describe("times", () => {
  const start = (time: string | Date): string => {
    const doc = newDocument();
    doc.activity("ex:a", time);
    return JSON.parse(doc.serialize("json")).activity["ex:a"]["prov:startTime"];
  };

  test("a time without an offset is written without one", () => {
    expect(start("2024-01-01T09:00:00")).toBe("2024-01-01T09:00:00");
    expect(written(new Literal("2024-01-01T09:00:00.5", new Namespace("xsd", "http://www.w3.org/2001/XMLSchema#").qn("dateTime")))).toEqual({
      $: "2024-01-01T09:00:00.500000",
      type: "xsd:dateTime",
    });
  });

  test("the text does not depend on the time zone of the machine", () => {
    const script = `
      import { ProvDocument } from ${JSON.stringify(join(import.meta.dir, "../index.ts"))};
      const doc = new ProvDocument();
      doc.addNamespace("ex", "http://example.org/");
      doc.activity("ex:a", "2024-07-01T09:00:00", new Date(0)).setTime(undefined, new Date(1));
      doc.used("ex:a", "ex:e", new Date(2));
      const text = doc.serialize("json");
      console.log(text === ProvDocument.deserialize(text).serialize("json"), text);`;
    const run = (TZ: string): string => {
      const { stdout, stderr } = Bun.spawnSync([process.execPath, "-e", script], { env: { ...process.env, TZ } });
      return stdout.toString() + stderr.toString();
    };
    const [newYork, tokyo] = [run("America/New_York"), run("Asia/Tokyo")];
    expect(newYork).toBe(tokyo);
    expect(newYork).toStartWith("true {");
    expect(newYork).toContain('"prov:startTime":"2024-07-01T09:00:00","prov:endTime":"1970-01-01T00:00:00.001000+00:00"');
  });
});

describe("the reader tells what it drops", () => {
  function warningsFor(content: object): { warnings: string[]; doc: ProvDocument } {
    const warnings: string[] = [];
    setWarningHandler((message) => warnings.push(message));
    return { doc: ProvDocument.deserialize(JSON.stringify({ prefix: { ex: EX.uri }, ...content }), "json"), warnings };
  }

  test.each([
    ["an entity with an unknown prefix", { used: { "ex:r": { "prov:activity": "ex:a", "prov:entity": "no:e" } } }, "prov:entity", "no:e"],
    ["an invalid time", { used: { "ex:r": { "prov:activity": "ex:a", "prov:time": "noon" } } }, "prov:time", "noon"],
    ["a time in an object", { used: { "ex:r": { "prov:activity": "ex:a", "prov:time": { $: "2024-01-01T09:00:00Z" } } } }, "prov:time", "an object"],
    ["an object without $", { used: { "ex:r": { "prov:activity": "ex:a", "ex:v": { value: 3 } } } }, "ex:v", "an object"],
    ["an object in $", { used: { "ex:r": { "prov:activity": "ex:a", "ex:v": { $: { a: 1 }, type: "ex:T" } } } }, "ex:v", "an object"],
    ["null in $", { used: { "ex:r": { "prov:activity": "ex:a", "ex:v": { $: null, type: "xsd:string" } } } }, "ex:v", "null"],
    ["a list in a list", { used: { "ex:r": { "prov:activity": "ex:a", "ex:v": [["t"]] } } }, "ex:v", "a list"],
    ["a null value", { used: { "ex:r": { "prov:activity": "ex:a", "ex:v": null } } }, "ex:v", "null"],
    ["a datatype with an unknown prefix", { used: { "ex:r": { "prov:activity": "ex:a", "ex:v": { $: "t", type: "no:T" } } } }, "ex:v", "no:T"],
  ])("%s", (_, content, attribute, value) => {
    const { doc, warnings } = warningsFor(content);
    expect(warnings).toHaveLength(1);
    for (const part of ["ex:r", attribute, value]) expect(warnings[0]).toContain(part);
    expect(doc.getRecord("ex:r")[0]!.getAttribute("prov:activity")).toHaveLength(1); // the record is read
  });

  test("a relation identifier with an unknown prefix", () => {
    const { doc, warnings } = warningsFor({ used: { "no:r": { "prov:activity": "ex:a" } } });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("no:r");
    expect(doc.getRecords()).toHaveLength(1);
  });

  test("each member of a membership whose collection has an unknown prefix", () => {
    const { doc, warnings } = warningsFor({
      hadMember: { "ex:m": { "prov:collection": "no:c", "prov:entity": ["ex:e1", "ex:e2", "ex:e3"] } },
    });
    expect(warnings).toHaveLength(3);
    for (const [i, dropped] of ["no:c", "ex:e2", "ex:e3"].entries()) expect(warnings[i]).toContain(dropped);
    expect(doc.getRecords()).toHaveLength(1);
  });

  test("a document without a loss gives no warning", () => {
    expect(warningsFor({ used: { "_:id1": { "prov:activity": "ex:a", "ex:v": { $: "t", type: "xsd:token" } } } }).warnings).toEqual([]);
  });

  test("a value with deep nesting is dropped, and the rest is read", () => {
    const deep = "[".repeat(100_000) + "]".repeat(100_000);
    for (const attribute of [`"prov:entity":${deep}`, `"ex:v":${deep}`, `"ex:v":{"$":"t","type":${deep}}`, `"ex:v":{"$":${deep}}`]) {
      const warnings: string[] = [];
      setWarningHandler((message) => warnings.push(message));
      const text = `{"prefix":{"ex":"${EX.uri}"},"used":{"ex:r":{"prov:activity":"ex:a",${attribute}}}}`;
      expect(ProvDocument.deserialize(text, "json").getRecords()[0]!.getAttribute("prov:activity")).toHaveLength(1); // one record
      expect(warnings).toHaveLength(1);
    }
  });

  test("control characters of the input do not reach the log", () => {
    const { warnings } = warningsFor({ used: { "ex:r\n\u001b[2J": { "prov:activity": "ex:a", "ex:v\r\u001b[1m": null } } });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toMatch(/[\u0000-\u001f]/);
  });

  test("a long value is cut in the message", () => {
    const { warnings } = warningsFor({ used: { "ex:r": { "prov:time": "x".repeat(100_000) } } });
    expect(warnings[0]!.length).toBeLessThan(500); // the value is not a time
  });
});

describe("the W3C schema of PROV-JSON", () => {
  type Schema = Record<string, unknown>;
  const schema = JSON.parse(
    readFileSync(join(import.meta.dir, "../../../../reference/prov/src/prov/tests/schemas/prov-json.schema.json"), "utf8"),
  ) as { properties: Schema; definitions: Record<string, Schema> }; // the shape of this one file
  // The schema spells `wasEndedby`, and the specification `wasEndedBy`. It has no `mentionOf`,
  // which comes from PROV-Links.
  for (const container of [schema, schema.definitions["bundle"] as typeof schema]) {
    container.properties["wasEndedBy"] = container.properties["wasEndedby"];
    container.properties["mentionOf"] = container.properties["specializationOf"];
  }

  /** Lists the errors of `value` for the keywords that this schema uses. `format` is not examined. */
  function errors(value: unknown, rule: Schema, path = "#"): string[] {
    const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
    const found: string[] = [];
    for (const [keyword, argument] of Object.entries(rule)) {
      // The casts give each keyword the argument type that JSON Schema defines for it.
      switch (keyword) {
        case "$ref":
          found.push(...errors(value, schema.definitions[(argument as string).replace("#/definitions/", "")]!, path));
          break;
        case "type": {
          const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
          if (actual !== argument) found.push(`${path}: ${actual}, not ${argument}`);
          break;
        }
        case "anyOf":
          if ((argument as Schema[]).every((option) => errors(value, option, path).length > 0)) found.push(`${path}: no option matches`);
          break;
        case "required":
          for (const name of argument as string[]) if (isObject && !Object.hasOwn(value, name)) found.push(`${path}: no ${name}`);
          break;
        case "minItems":
          if (Array.isArray(value) && value.length < (argument as number)) found.push(`${path}: too few items`);
          break;
        case "items":
          if (Array.isArray(value)) found.push(...value.flatMap((item, i) => errors(item, argument as Schema, `${path}/${i}`)));
          break;
        case "properties":
        case "additionalProperties":
          break; // together, below
        case "id": case "$schema": case "description": case "title": case "definitions": case "format": case "patternProperties":
        case "prov:startTime": case "prov:endTime": // misplaced in the schema: they are not under `properties`
          break;
        default:
          throw new Error(`the schema uses the keyword ${keyword}, which this test does not examine`);
      }
    }
    if (isObject) {
      const properties = (rule["properties"] ?? {}) as Record<string, Schema>;
      for (const [name, member] of Object.entries(value)) {
        const memberRule = Object.hasOwn(properties, name) ? properties[name]! : rule["additionalProperties"];
        if (memberRule === false) found.push(`${path}: unknown ${name}`);
        else if (memberRule !== undefined) found.push(...errors(member, memberRule as Schema, `${path}/${name}`));
      }
    }
    return found;
  }

  test("accepts each record type and each kind of value", () => {
    const every = JSON.parse(readFixture("every-record.json"));
    // The schema asks for one object for each identifier, and this fixture repeats one.
    every.entity["ex:data"] = every.entity["ex:data"][0];
    const doc = ProvDocument.deserialize(JSON.stringify(every), "json");
    doc.update(ProvDocument.deserialize(JSON.parse(readFixture("written-by-0.6.0.json")).text, "json"));
    doc.entity("ex:more", [["ex:v", NaN], ["ex:v", Infinity], ["ex:v", 2 ** 70], ["ex:v", new Literal("t", undefined, "")]]);
    expect(errors(JSON.parse(doc.serialize("json")), schema)).toEqual([]);
  });

  test("accepts generated documents", () => {
    for (const seed of SEEDS) {
      // Unified, because the schema asks for one object for each identifier.
      const doc = run(generate(seed)).unified({ formalAttributeConflict: "last" });
      expect({ seed, errors: errors(JSON.parse(doc.serialize("json")), schema) }).toEqual({ seed, errors: [] });
    }
  });

  test("the check refuses what 0.6.0 wrote for a number", () => {
    expect(errors({ entity: { "ex:e": { "ex:v": { $: 7, type: "xsd:int" } } } }, schema)).toEqual(["#/entity/ex:e/ex:v: no option matches"]);
  });
});
