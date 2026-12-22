// `unified()` deletes equal records, so a comparison that is wrong loses a record.
import { describe, expect, test } from "bun:test";

import { ProvBundle } from "./bundle.js";
import { XSD_DOUBLE, XSD_INT, XSD_LONG } from "./constants.js";
import { ProvDocument } from "./document.js";
import { Namespace } from "./identifier.js";
import { Literal } from "./literal.js";
import type { ProvAttributes, ProvRecord } from "./record/record.js";
import "./serializers/json.js"; // registers the format

const EX = new Namespace("ex", "http://example.org/");

function newDocument(): ProvDocument {
  const doc = new ProvDocument();
  doc.addNamespace(EX);
  return doc;
}

/** One document with an anonymous usage for each list of attributes. */
function usages(...attributes: ProvAttributes[]): ProvDocument {
  const doc = newDocument();
  for (const extra of attributes) doc.used("ex:a", "ex:e", undefined, undefined, extra);
  return doc;
}

describe("equality gives one answer from each side", () => {
  const usage = (identifier?: string): ProvRecord => newDocument().used("ex:a", "ex:e", undefined, identifier);
  const withBundle = (): ProvDocument => {
    const doc = newDocument();
    doc.bundle("ex:b");
    return doc;
  };

  test.each([
    ["an anonymous and an identified relation", usage(), usage("ex:u"), false],
    ["two anonymous relations", usage(), usage(), true],
    ["two identified relations", usage("ex:u"), usage("ex:u"), true],
    ["a document and one with an extra bundle", newDocument(), withBundle(), false],
    ["two documents with a bundle", withBundle(), withBundle(), true],
    ["a bundle and a document", new ProvBundle(), new ProvDocument(), false],
    ["two bundles", new ProvBundle(), new ProvBundle(), true],
  ])("%s", (_, a, b, expected) => {
    expect([a.equals(b), b.equals(a)]).toEqual([expected, expected]);
  });
});

describe("two values with one key are equal", () => {
  // Each pair moves a separator of the key from one field into its neighbor.
  test.each([
    [
      "an attribute that looks like two",
      [["ex:x", "a"], ["ex:y", "b"]],
      [["ex:x", "a\u0001http://example.org/y\u0000S\u0000b"]],
    ],
    [
      "a literal whose text holds the datatype",
      [["ex:x", new Literal("t", new Namespace("p", "http://p/\u0000http://q/").qn(""))]],
      [["ex:x", new Literal("t\u0000http://p/", new Namespace("q", "http://q/").qn(""))]],
    ],
    [
      "an attribute name that holds the value",
      [[EX.qn("x\u0000S\u0000y"), "z"]],
      [[EX.qn("x"), "y\u0000S\u0000z"]],
    ],
  ] as [string, ProvAttributes, ProvAttributes][])("%s", (_, one, other) => { // the casts only widen the tuples
    const doc = usages(one, other);
    const [a, b] = doc.getRecords();
    expect(a!.equals(b)).toBe(false); // two usages
    expect(a!.key).not.toBe(b!.key);
    expect(doc.unified().getRecords()).toHaveLength(2);
    expect(Object.keys(JSON.parse(doc.serialize("json")).used)).toEqual(["_:id1", "_:id2"]);
  });

  test("a namespace whose prefix holds a separator", () => {
    expect(new Namespace("a\u0000b", "c").key).not.toBe(new Namespace("a", "b\u0000c").key);
  });

  test("the escape itself is not a collision", () => {
    const texts = ["\u0000", "\u0001", "\u0002", "\\0", "\u00020", "\u0002\u0000", "\u0002\u0002", ""];
    expect(new Set(texts.map((text) => new Literal(text, XSD_INT).key)).size).toBe(texts.length);
  });
});

describe("unified() keeps one of equal records", () => {
  test("the first of equal anonymous relations, in order", () => {
    const doc = usages({ "ex:n": "1" }, { "ex:n": "2" }, { "ex:n": "1" });
    doc.wasGeneratedBy("ex:e", "ex:a");
    doc.wasGeneratedBy("ex:e", "ex:a");
    expect(doc.unified().getRecords().map(String)).toEqual(
      [0, 1, 3].map((i) => String(doc.getRecords()[i])),
    );
  });

  test("inside a bundle too", () => {
    const doc = newDocument();
    const bundle = doc.bundle("ex:b");
    bundle.used("ex:a", "ex:e");
    bundle.used("ex:a", "ex:e");
    expect(doc.unified().bundles[0]!.getRecords()).toHaveLength(1); // made above
  });

  test("relations that differ only in a close value stay", () => {
    const doc = usages(
      { "ex:n": 1 },
      { "ex:n": "1" },
      { "ex:n": new Literal("1.0", XSD_DOUBLE) },
      { "ex:n": new Literal("9007199254740992", XSD_LONG) },
      { "ex:n": new Literal("9007199254740993", XSD_LONG) },
      { "ex:n": NaN },
      { "ex:n": Infinity },
      { "ex:n": -Infinity },
    );
    const back = ProvDocument.deserialize(doc.serialize("json"), "json");
    for (const each of [doc, back]) expect(each.unified().getRecords()).toHaveLength(doc.getRecords().length);
  });

  test("an anonymous relation stays beside an identified one", () => {
    const doc = newDocument();
    doc.used("ex:a", "ex:e", undefined, "ex:u");
    doc.used("ex:a", "ex:e");
    doc.used("ex:a", "ex:e", undefined, "ex:u");
    expect(doc.unified().getRecords()).toHaveLength(2);
  });

  test("two writers that take turns keep one copy of each relation", () => {
    let stored = newDocument().serialize("json");
    const writers = [newDocument(), newDocument()];
    for (let turn = 0; turn < 14; turn++) {
      const live = writers[turn % 2]!; // two writers
      live.entity(`ex:e${turn}`);
      live.used("ex:a", `ex:e${turn}`);
      const merged = newDocument();
      merged.update(ProvDocument.deserialize(stored, "json"));
      merged.update(live);
      live.update(ProvDocument.deserialize(stored, "json"));
      stored = merged.unified().serialize("json");
    }
    const { used, entity } = JSON.parse(stored);
    expect(Object.keys(entity)).toHaveLength(14);
    expect(Object.values(used).flat()).toHaveLength(14);
  });
});
