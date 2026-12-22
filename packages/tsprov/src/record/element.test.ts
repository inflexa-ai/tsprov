import { test, expect, describe } from "bun:test";
import { DateTime } from "luxon";

import { ProvEntity, ProvActivity, ProvAgent } from "./element.js";
import { type RecordBundle } from "./record.js";
import { Namespace, QualifiedName } from "../identifier.js";
import { toXsdDateTime } from "../datetime.js";
import { ProvElementIdentifierRequired, ProvExceptionInvalidQualifiedName } from "../error.js";
import {
  PROV_ENTITY,
  PROV_ACTIVITY,
  PROV_AGENT,
  PROV_ATTR_STARTTIME,
  PROV_ATTR_ENDTIME,
} from "../constants.js";

const EX = new Namespace("ex", "http://example.org/");
const bundle: RecordBundle = {
  validQualifiedName: (n) => (n instanceof QualifiedName ? n : null),
  mandatoryValidQname: (n) => {
    if (n instanceof QualifiedName) {
      return n;
    }
    throw new ProvExceptionInvalidQualifiedName(n);
  },
};

describe("ProvElement", () => {
  test("requires an identifier", () => {
    expect(() => new ProvEntity(bundle, null)).toThrow(
      ProvElementIdentifierRequired,
    );
  });

  test("elements report isElement / isRelation", () => {
    const e = new ProvEntity(bundle, EX.qn("e"));
    expect(e.isElement()).toBe(true);
    expect(e.isRelation()).toBe(false);
  });
});

describe("element types", () => {
  test("ProvEntity", () => {
    const e = new ProvEntity(bundle, EX.qn("e"));
    expect(e.getType()).toBe(PROV_ENTITY);
    expect(e.getProvN()).toBe("entity(ex:e)");
  });

  test("ProvAgent", () => {
    const a = new ProvAgent(bundle, EX.qn("ag"));
    expect(a.getType()).toBe(PROV_AGENT);
    expect(a.getProvN()).toBe("agent(ex:ag)");
  });

  test("ProvActivity has the start/end time formal attributes", () => {
    expect([...ProvActivity.FORMAL_ATTRIBUTES]).toEqual([
      PROV_ATTR_STARTTIME,
      PROV_ATTR_ENDTIME,
    ]);
    expect(new ProvActivity(bundle, EX.qn("a")).getType()).toBe(PROV_ACTIVITY);
  });
});

describe("ProvActivity.setTime", () => {
  const times = (a: ProvActivity): unknown[] =>
    [a.getStartTime(), a.getEndTime()].map((time) => (time instanceof DateTime ? toXsdDateTime(time) : time));

  test("replaces a time, and keeps a time without an offset as it is", () => {
    const a = new ProvActivity(bundle, EX.qn("a"));
    a.setTime("2024-01-01T09:00:00");
    expect(times(a)).toEqual(["2024-01-01T09:00:00", undefined]);
    a.setTime("2024-01-01T10:00:00", "2024-01-01T17:00:00Z");
    expect(times(a)).toEqual(["2024-01-01T10:00:00", "2024-01-01T17:00:00+00:00"]);
    a.setTime(undefined, new Date(0));
    expect(times(a)).toEqual(["2024-01-01T10:00:00", "1970-01-01T00:00:00+00:00"]);
  });

  test("gives the same value as the constructor", () => {
    const set = new ProvActivity(bundle, EX.qn("a"));
    set.setTime("2024-01-01T09:00:00Z");
    expect(set.equals(new ProvActivity(bundle, EX.qn("a"), [[PROV_ATTR_STARTTIME, "2024-01-01T09:00:00+00:00"]]))).toBe(true);
  });

  test("refuses a text that is not a time, and keeps the time before it", () => {
    const a = new ProvActivity(bundle, EX.qn("a"));
    a.setTime("2024-01-01T09:00:00");
    expect(() => a.setTime("noon")).toThrow("Invalid value for attribute prov:startTime: noon");
    expect(() => a.setTime(new Date(NaN))).toThrow("Invalid value for attribute prov:startTime");
    expect(times(a)).toEqual(["2024-01-01T09:00:00", undefined]);
  });

  test("renders times in PROV-N with a - for the missing one", () => {
    const a = new ProvActivity(bundle, EX.qn("a"));
    a.setTime("2024-01-01T09:00:00");
    expect(a.getProvN()).toBe("activity(ex:a, 2024-01-01T09:00:00, -)");
  });
});
