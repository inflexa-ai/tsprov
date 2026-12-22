// xsd:dateTime parsing and formatting, on a thin luxon facade.
//
// Port of the datetime helpers in `model.py` (`_ensure_datetime` model.py:65,
// `parse_xsd_datetime` model.py:72). Python uses `dateutil.parser.parse` and
// re-emits `value.isoformat()`; we use luxon `DateTime.fromISO(s, {setZone:true})`
// (preserves the source UTC offset) and a custom formatter that reproduces
// Python's `isoformat()` byte-for-byte for timezone-aware values.
//
// Known limitations vs Python (see 03-dependency-analysis §2 / 00-overview open
// questions):
//   - luxon has millisecond resolution, so sub-millisecond microseconds are lost
//     on parse (`...123456` round-trips as `...123000`).
//   - luxon is ISO-8601-only, stricter than `dateutil` (which parses many
//     non-ISO forms). PROV xsd:dateTime values are ISO, so this is acceptable.

import { DateTime, FixedOffsetZone } from "luxon";

// luxon has no DateTime without an offset. A text without one gets this zone, and the formatter
// recognizes the object by reference, so it must not be the shared `FixedOffsetZone.utcInstance`:
// `parseSpecifier` makes a new object. The zone of the machine would make the output depend on
// the machine.
const NO_OFFSET = FixedOffsetZone.parseSpecifier("UTC+0");

/** A value coercible to a {@link DateTime}: an ISO string, a JS `Date`, or a luxon `DateTime`. */
export type DateLike = string | Date | DateTime;

/**
 * Coerces a {@link DateLike} to a luxon {@link DateTime}, mirroring Python's
 * `_ensure_datetime` (`model.py:65`). A `DateTime` passes through unchanged; a
 * `Date` is wrapped in UTC, because it holds no offset; an ISO string is parsed with its
 * offset preserved. Without an offset, the wall clock of the result is the one of the text.
 *
 * @param value The value to coerce, or `null`/`undefined`.
 * @returns The `DateTime`, or `null` when `value` is `null`/`undefined`.
 * @throws {Error} When `value` is a string that is not valid ISO-8601 (like
 *   `dateutil.parser.parse`, which raises rather than returning `null`).
 */
export function ensureDateTime(
  value: DateLike | null | undefined,
): DateTime | null {
  if (value == null) {
    return null;
  }
  if (value instanceof DateTime) {
    return value;
  }
  if (value instanceof Date) {
    return DateTime.fromJSDate(value, { zone: "utc" });
  }
  const dt = parseXsdDateTime(value);
  if (dt === null) {
    throw new Error(`Invalid datetime: ${value}`);
  }
  return dt;
}

/**
 * Parses an `xsd:dateTime` lexical string, preserving its UTC offset. Mirrors
 * `parse_xsd_datetime` (`model.py:72`): returns `null` on failure rather than
 * throwing.
 *
 * @param value The ISO-8601 lexical string.
 * @returns The parsed `DateTime`, or `null` if it cannot be parsed.
 */
export function parseXsdDateTime(value: string): DateTime | null {
  // luxon gives a time of day the current date. A text with a date holds a date only, or a date
  // before the "T".
  if (!/^[+-]?\d{4}[\dW-]*(?:[Tt]|$)/.test(value)) {
    return null;
  }
  const dt = DateTime.fromISO(value, { zone: NO_OFFSET, setZone: true });
  return dt.isValid ? dt : null;
}

/**
 * Formats a {@link DateTime} (or `Date`) as an `xsd:dateTime` string equal to
 * Python's `datetime.isoformat()`: `YYYY-MM-DDTHH:MM:SS[.ffffff][±HH:MM]`, with a
 * 6-digit fractional part only when sub-second precision is present, `+00:00`
 * (never `Z`) for UTC, and no offset for a time that was read without one. A
 * `Date` is written in UTC.
 *
 * @param value The instant to format.
 * @returns The ISO-8601 representation matching Python `isoformat()`.
 */
export function toXsdDateTime(value: DateTime | Date): string {
  let dt =
    value instanceof DateTime
      ? value
      : DateTime.fromJSDate(value, { zone: "utc" });
  if (!dt.isValid) {
    return dt.toString();
  }
  // A historic zone can have an offset with seconds, and the text holds only minutes.
  if (!Number.isInteger(dt.offset)) {
    dt = dt.toUTC();
  }
  // Not `toFormat()`: it uses the calendar and the digits of the settings of luxon.
  const pad = (field: number, width = 2): string => String(field).padStart(width, "0");
  const year = `${dt.year < 0 ? "-" : ""}${pad(Math.abs(dt.year), 4)}`;
  const base =
    `${year}-${pad(dt.month)}-${pad(dt.day)}` +
    `T${pad(dt.hour)}:${pad(dt.minute)}:${pad(dt.second)}`;
  // Python emits microseconds (6 digits) only when non-zero; luxon resolves to
  // milliseconds, so multiply up to microseconds and pad.
  const fraction =
    dt.millisecond !== 0
      ? `.${String(dt.millisecond * 1000).padStart(6, "0")}`
      : "";
  const offset = dt.zone === NO_OFFSET ? "" : dt.toFormat("ZZ"); // "+HH:MM" form
  return `${base}${fraction}${offset}`;
}

/**
 * The canonical text of a time for a comparison. Two times with an offset are equal when they are
 * the same instant, as in Python: 0.6.0 wrote a `Date` in the zone of its machine, and the same
 * `Date` must stay one value. A time without an offset equals only a time without one.
 *
 * @param value The time.
 * @returns The text in UTC, or without an offset.
 */
export function dateTimeKey(value: DateTime): string {
  return toXsdDateTime(value.zone === NO_OFFSET ? value : value.toUTC());
}
