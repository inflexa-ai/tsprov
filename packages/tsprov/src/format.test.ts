import { test, expect, describe } from "bun:test";
import { DateTime, FixedOffsetZone } from "luxon";

import { encodingProvnValue, provnTime } from "./format.js";
import { Namespace, Identifier, quoteProvnString } from "./identifier.js";
import { Literal } from "./literal.js";
import { parseXsdDateTime } from "./datetime.js";
import { XSD_INTEGER } from "./constants.js";

const EX = new Namespace("ex", "http://example.org/");

describe("quoteProvnString", () => {
  test.each([
    ["a place", '"a place"'],
    ["", '""'],
    ["line1\nline2", '"""line1\nline2"""'],
    ['say "hi"', '"say \\"hi\\""'],
    ["C:\\new\\table.csv", '"C:\\\\new\\\\table.csv"'],
    ["ends with \\", '"ends with \\\\"'],
    ["a\rb", '"a\\rb"'],
    ["a\r\nb", '"""a\\r\nb"""'],
    ['line1\nends with "', '"""line1\nends with \\""""'],
  ])("%j is written %s", (value, expected) => {
    expect(quoteProvnString(value)).toBe(expected);
  });
});

describe("encodingProvnValue", () => {
  test.each([
    [0, "0"],
    [-0, "0"],
    [-7, "-7"],
    [2147483647, "2147483647"],
    [-2147483648, "-2147483648"],
    [2147483648, '"2147483648" %% xsd:long'],
    [-2147483649, '"-2147483649" %% xsd:long'],
    [1234567890123, '"1234567890123" %% xsd:long'],
    [-(2 ** 63), '"-9223372036854775808" %% xsd:long'],
    [2 ** 63, '"9223372036854775808" %% xsd:integer'],
    [1e21, '"1000000000000000000000" %% xsd:integer'],
    [0.1, '"0.1" %% xsd:double'],
    [3.141592653589793, '"3.141592653589793" %% xsd:double'],
    [1e-7, '"1e-7" %% xsd:double'],
    [NaN, '"NaN" %% xsd:double'],
    [Infinity, '"INF" %% xsd:double'],
    [-Infinity, '"-INF" %% xsd:double'],
    [true, '"true" %% xsd:boolean'],
    [false, '"false" %% xsd:boolean'],
  ])("%p is written %s", (value, expected) => {
    expect(encodingProvnValue(value)).toBe(expected);
  });

  test("a string is quoted with no datatype", () => {
    expect(encodingProvnValue("hello")).toBe('"hello"');
  });

  test("a time has the xsd:dateTime datatype", () => {
    expect(
      encodingProvnValue(parseXsdDateTime("2024-01-01T00:00:00+00:00")!),
    ).toBe('"2024-01-01T00:00:00+00:00" %% xsd:dateTime');
  });

  test("a name, an IRI, and a literal use their PROV-N form", () => {
    expect(encodingProvnValue(EX.qn("a=b"))).toBe("'ex:a\\=b'");
    expect(encodingProvnValue(new Identifier('http://x/"\\'))).toBe(
      '"http://x/\\"\\\\" %% xsd:anyURI',
    );
    expect(encodingProvnValue(new Literal("7", XSD_INTEGER))).toBe(
      '"7" %% xsd:integer',
    );
  });
});

describe("provnTime", () => {
  test.each([
    [900, "2023-12-31T09:00:00+00:00"],
    [19.5, "2023-12-31T23:40:30+00:00"],
    [840, "2024-01-01T00:00:00+14:00"],
  ])("an offset of %p minutes", (offset, expected) => {
    const time = DateTime.fromISO("2024-01-01T00:00:00", {
      zone: FixedOffsetZone.instance(offset),
    });
    expect(provnTime(time)).toBe(expected);
  });
});
