// Writes fixtures/written-by-0.6.0.json: text that the published 0.6.0 wrote, and each value that
// 0.6.0 read from that text. A later version must read the same values.
//
//   mkdir fixture && cd fixture && npm init -y && npm install @inflexa-ai/tsprov@0.6.0
//   cp ../packages/tsprov/scripts/write-0.6.0-fixture.mjs . && node write-0.6.0-fixture.mjs > written-by-0.6.0.json
import { Identifier, Literal, Namespace, ProvDocument } from "@inflexa-ai/tsprov";

const EX = new Namespace("ex", "http://example.org/");
const XSD = new Namespace("xsd", "http://www.w3.org/2001/XMLSchema#");
const doc = new ProvDocument();
doc.addNamespace(EX);
const values = {
  size: 3000000000,
  negative: -3000000000,
  limits: [2147483647, 2147483648, -2147483648, -2147483649],
  safe: 9007199254740992,
  huge: 1e21,
  fraction: [0.1, 1.5, 1e-7, -2.25, 5e-324],
  zero: [0, -0],
  nan: NaN,
  infinite: -Infinity,
  text: ["7", "", "true"],
  flag: [true, false],
  name: EX.qn("thing"),
  iri: new Identifier("http://elsewhere.example/a"),
  float: new Literal("1.0", XSD.qn("float")),
  decimal: new Literal("10.00", XSD.qn("decimal")),
  integer: new Literal("5", XSD.qn("integer")),
  short: new Literal("5", XSD.qn("short")),
  long: new Literal("5", XSD.qn("long")),
  double: new Literal("2.0", XSD.qn("double")),
  seen: new Literal("2024-02-29T23:59:59.123+05:30", XSD.qn("dateTime")),
  french: new Literal("un lieu", undefined, "fr"),
  emptyTag: new Literal("no tag", undefined, ""),
};
doc.entity("ex:e", Object.entries(values).flatMap(([name, value]) => [value].flat().map((v) => [`ex:${name}`, v])));
doc.activity("ex:a", "2024-01-01T09:00:00Z", "2024-01-01T10:00:00.250+02:00", { "ex:host": "h1" });
doc.used("ex:a", "ex:e", "2024-01-01T09:01:00Z");
doc.wasGeneratedBy("ex:e", "ex:a");
doc.used("ex:a", "ex:f");

const text = doc.serialize("json");
const read = Object.fromEntries(
  ProvDocument.deserialize(text)
    .getRecords()
    .map((record, i) => [
      `${i} ${record.identifier}`,
      record.attributes.map(([name, value]) => `${name} ${value?.constructor.name} ${value?.toISO?.() ?? value}`),
    ]),
);
console.log(JSON.stringify({ text, read }, null, 2));
