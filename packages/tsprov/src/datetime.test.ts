import { test, expect, describe } from "bun:test";
import { DateTime, Settings } from "luxon";

import { ensureDateTime, parseXsdDateTime, toXsdDateTime } from "./datetime.js";

describe("ensureDateTime", () => {
  test("passes through null/undefined as null", () => {
    expect(ensureDateTime(null)).toBeNull();
    expect(ensureDateTime(undefined)).toBeNull();
  });

  test("passes a DateTime through unchanged (same instance)", () => {
    const dt = DateTime.fromISO("2024-01-01T00:00:00+00:00", { setZone: true });
    expect(ensureDateTime(dt)).toBe(dt);
  });

  test("wraps a JS Date", () => {
    const out = ensureDateTime(new Date("2024-01-01T00:00:00Z"));
    expect(out).toBeInstanceOf(DateTime);
    expect(out!.toUTC().toISO()).toContain("2024-01-01T00:00:00");
  });

  test("parses an ISO string, preserving the offset", () => {
    const out = ensureDateTime("2024-06-18T09:00:00+01:00");
    expect(out!.isValid).toBe(true);
    expect(out!.offset).toBe(60); // +01:00 preserved (minutes)
  });

  test("throws on an invalid datetime string", () => {
    expect(() => ensureDateTime("not-a-date")).toThrow("Invalid datetime");
  });
});

describe("parseXsdDateTime", () => {
  test("returns a DateTime for valid ISO", () => {
    expect(parseXsdDateTime("2024-01-01T00:00:00+00:00")!.isValid).toBe(true);
  });

  test("returns null for invalid input (does not throw)", () => {
    expect(parseXsdDateTime("garbage")).toBeNull();
  });

  test("a time of day is not a dateTime: it would take the date of the machine", () => {
    const texts = ["09:00", "09:00:00Z", "T09:00", "09", "0930Z", "123456Z", "123456.5", "1200:00", "093015+02:00", "1234-05:00", "093015-05", "1234+05", "12-05"];
    for (const text of texts) expect({ text, time: parseXsdDateTime(text) }).toEqual({ text, time: null });
  });

  test("each ISO form of a date is accepted", () => {
    const read = (text: string): string => toXsdDateTime(parseXsdDateTime(text)!); // valid text
    expect(["2024", "2024-02", "20240203", "2024-034", "2024-W05-6", "20240203T040506Z", "2024-02-03t04:05z"].map(read)).toEqual([
      "2024-01-01T00:00:00",
      "2024-02-01T00:00:00",
      "2024-02-03T00:00:00",
      "2024-02-03T00:00:00",
      "2024-02-03T00:00:00",
      "2024-02-03T04:05:06+00:00",
      "2024-02-03T04:05:00+00:00",
    ]);
  });
});

describe("toXsdDateTime", () => {
  // Each expected value is the actual Python `dateutil.parse(s).isoformat()`
  // output, verified against the reference venv.
  test.each([
    ["2024-01-01T00:00:00+00:00", "2024-01-01T00:00:00+00:00"],
    ["2024-06-18T09:00:00+01:00", "2024-06-18T09:00:00+01:00"],
    ["2024-01-01T09:00:00.500000+00:00", "2024-01-01T09:00:00.500000+00:00"],
    ["2024-01-01T09:00:00-05:00", "2024-01-01T09:00:00-05:00"],
  ])("formats %s like Python isoformat()", (input, expected) => {
    expect(toXsdDateTime(parseXsdDateTime(input)!)).toBe(expected);
  });

  test("emits +00:00 for UTC, never Z", () => {
    expect(toXsdDateTime(parseXsdDateTime("2024-01-01T09:00:00Z")!)).toBe(
      "2024-01-01T09:00:00+00:00",
    );
  });

  test("round-trips parse → format for an offset timestamp", () => {
    const s = "2024-06-18T09:30:00+02:00";
    expect(toXsdDateTime(parseXsdDateTime(s)!)).toBe(s);
  });

  test("a time without an offset keeps none, also after arithmetic", () => {
    const time = parseXsdDateTime("2024-02-28T09:00:00.25")!; // valid text
    expect(toXsdDateTime(time)).toBe("2024-02-28T09:00:00.250000");
    expect(toXsdDateTime(time.plus({ days: 2 }))).toBe("2024-03-01T09:00:00.250000");
    expect(toXsdDateTime(ensureDateTime("2024-02-28")!)).toBe("2024-02-28T00:00:00"); // valid text
  });

  test("a Date is written in UTC", () => {
    expect(toXsdDateTime(new Date(0))).toBe("1970-01-01T00:00:00+00:00");
    expect(toXsdDateTime(ensureDateTime(new Date(0))!)).toBe("1970-01-01T00:00:00+00:00"); // not null
  });

  test("the settings of luxon do not change the text", () => {
    const text = "2024-01-01T09:00:00-05:30";
    const { defaultLocale, defaultOutputCalendar, defaultNumberingSystem } = Settings;
    const original = { defaultLocale, defaultOutputCalendar, defaultNumberingSystem };
    const settings = [
      { defaultLocale: "ar-EG" },
      { defaultLocale: "ar-EG-u-nu-arab" },
      { defaultLocale: "th-TH-u-ca-buddhist" },
      { defaultOutputCalendar: "buddhist" },
      { defaultNumberingSystem: "arab" },
    ] as const;
    for (const setting of settings) {
      try {
        Object.assign(Settings, setting);
        expect({ setting, text: toXsdDateTime(parseXsdDateTime(text)!) }).toEqual({ setting, text }); // valid text
      } finally {
        Object.assign(Settings, original);
      }
    }
    const time = parseXsdDateTime(text)!.reconfigure({ locale: "th-TH", outputCalendar: "buddhist", numberingSystem: "thai" }); // valid text
    expect(toXsdDateTime(time)).toBe(text);
  });

  test("an offset with seconds, which the text cannot hold, does not move the time", () => {
    const time = DateTime.fromObject({ year: 1800 }, { zone: "Europe/Paris" }); // local mean time, +00:09:21
    expect(parseXsdDateTime(toXsdDateTime(time))!.toMillis()).toBe(time.toMillis()); // the text of a time
  });
});
