// PROV-N text of single values.
//
// Port of the value formatting of prov 3.3.1 (`model/records.py` `encoding_provn_value`). The
// contract is that a PROV-N reader gets the value and the datatype back; DEVIATIONS D22 lists
// the spellings that differ from Python.

import { DateTime } from "luxon";

import { type NameSpelling, quoteProvnString } from "./identifier.js";
import type { AttrValue } from "./value.js";
import { toXsdDateTime } from "./datetime.js";
import { XSD_INT } from "./constants.js";
import { numberForm } from "./literal.js";

/**
 * Formats a time for PROV-N. An offset above 14:00, which `xsd:dateTime` does not have, becomes
 * UTC, which is the same instant.
 *
 * @param value The time.
 * @returns The `xsd:dateTime` text.
 */
export function provnTime(value: DateTime | Date): string {
  const isTooFar = value instanceof DateTime && Math.abs(value.offset) > 14 * 60;
  return toXsdDateTime(isTooFar ? value.toUTC() : value);
}

/** Formats a number with the XSD datatype of its value. PROV-N reads a bare integer as `xsd:int`. */
function provnNumber(value: number): string {
  const { text, datatype } = numberForm(value);
  return datatype === XSD_INT ? text : `"${text}" %% ${datatype}`;
}

/**
 * Renders a single attribute value in PROV-N.
 *
 * @param value The attribute value.
 * @param spell How to write the names in it.
 * @returns The PROV-N rendering.
 */
export function encodingProvnValue(
  value: AttrValue | Date,
  spell?: NameSpelling,
): string {
  if (typeof value === "string") {
    return quoteProvnString(value);
  }
  if (typeof value === "number") {
    return provnNumber(value);
  }
  if (typeof value === "boolean") {
    return `"${value}" %% xsd:boolean`;
  }
  if (value instanceof DateTime || value instanceof Date) {
    return `"${provnTime(value)}" %% xsd:dateTime`;
  }
  return value.provnRepresentation(spell);
}
