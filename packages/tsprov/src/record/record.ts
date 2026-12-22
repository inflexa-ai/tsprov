// `ProvRecord` — the abstract base of every PROV element and relation.
//
// Port of `ProvRecord` (model.py:269-609). Built on the `AttributeStore` +
// `valueKey`. The load-bearing pieces:
//   - `addAttributes` enforces the single-valued-formal rule (model.py:505-524),
//     including the "non-comparable second value counts as different" branch
//     (model.py:514-516) — here a `valueKey` mismatch.
//   - `equals`/`key` are one comparison, on the inputs of `__hash__` (model.py:297).
//
// The bundle as a resolver: Python resolves attribute-name strings via the bundle's
// `NamespaceManager`. `ProvRecord` depends only on the minimal `RecordBundle`
// resolver interface below — decoupling the record layer from the full bundle —
// which `ProvBundle` implements.

import { DateTime } from "luxon";

import {
  escapeKeyField,
  Identifier,
  type NameSpelling,
  QualifiedName,
} from "../identifier.js";
import { type AttrValue, valueKey } from "../value.js";
import { Literal, parseXsdTypes } from "../literal.js";
import { parseXsdDateTime, ensureDateTime } from "../datetime.js";
import { encodingProvnValue, provnTime } from "../format.js";
import { ProvException } from "../error.js";
import { AttributeStore } from "./attributes.js";
import { getRecordClass } from "./registry.js";
import {
  PROV_TYPE,
  PROV_LABEL,
  PROV_VALUE,
  PROV_ATTR_COLLECTION,
  PROV_ATTRIBUTE_QNAMES,
  PROV_ATTRIBUTE_LITERALS,
  PROV_ATTRIBUTES,
  PROV_N_MAP,
  PROV_QUALIFIEDNAME,
} from "../constants.js";
// Type-only: lets `isElement`/`isRelation` narrow at the call site. Erased at
// compile time (`import type`), so it adds no runtime edge to the element/relation
// modules that import this one.
import type { ProvElement } from "./element.js";
import type { ProvRelation } from "./relation.js";

/** A value that can be resolved to a {@link QualifiedName}: a QName, a prefixed string, or an Identifier. */
export type QualifiedNameCandidate = QualifiedName | string | Identifier;

/** An attribute-name candidate (same shape as {@link QualifiedNameCandidate}). */
export type AttrKey = QualifiedNameCandidate;

/**
 * A raw attribute value as accepted by the authoring API. A {@link ProvRecord}
 * is resolved to its identifier; `null`/`undefined` values are skipped (so the
 * fluent builders can pass optional formal arguments through).
 */
export type AttributeValue = AttrValue | ProvRecord;

/** One attribute value (or a list, for the object form), or `null`/`undefined`. */
type AttributeInput = AttributeValue | null | undefined;

/**
 * Attributes passed to a record: an ordered pair-array (allows duplicate keys),
 * a `Map`, or a plain object (a value array means multiple values for that key).
 */
export type ProvAttributes =
  | ReadonlyArray<readonly [AttrKey, AttributeInput]>
  | ReadonlyMap<AttrKey, AttributeInput | readonly AttributeValue[]>
  | Record<string, AttributeInput | readonly AttributeValue[]>;

/**
 * How {@link ProvRecord.addAttributes} resolves a second, *different* value for a
 * single-valued formal attribute (e.g. two `prov:startTime`s on one activity id).
 *
 * - `"throw"` — reject the conflict (`ProvException`). This is the default and
 *   mirrors Python's unconditional behavior (`model.py:505-524`): in a world
 *   where each record is observed exactly once, two different start times for the
 *   same activity is a genuine data error, not something to paper over.
 * - `"first"` — keep the value that was recorded first; drop the later one.
 * - `"last"` — keep the value that was recorded last (last-write-wins).
 *
 * "First"/"last" are ordered by **record insertion order**, not by comparing the
 * values themselves — they exist for consumers whose records can legitimately be
 * observed more than once (e.g. an event source that replays on crash recovery),
 * where a deterministic merge is wanted instead of a serialization-time throw.
 */
export type FormalAttributeConflictPolicy = "throw" | "first" | "last";

/**
 * The minimal bundle contract a {@link ProvRecord} needs: qualified-name
 * resolution. Implemented by `ProvBundle`'s `NamespaceManager`.
 */
export interface RecordBundle {
  /** Resolves a candidate to a {@link QualifiedName}, or `null` if it cannot be resolved. */
  validQualifiedName(name: QualifiedNameCandidate): QualifiedName | null;
  /** Resolves a candidate to a {@link QualifiedName}, throwing if it cannot be resolved. */
  mandatoryValidQname(name: QualifiedNameCandidate): QualifiedName;
}

/**
 * Converts a value of a time attribute (`prov:time`, `prov:startTime`, `prov:endTime`).
 *
 * @param attr  The attribute, for the message.
 * @param value The value of the caller.
 * @returns The time.
 * @throws {ProvException} When the value is not a time.
 */
// `unknown`: `addAttributes` passes a value of each kind, and this function narrows it.
export function timeValue(attr: QualifiedName, value: unknown): DateTime {
  const time =
    typeof value === "string"
      ? parseXsdDateTime(value)
      : value instanceof DateTime || value instanceof Date
        ? ensureDateTime(value)
        : null;
  if (time === null || !time.isValid) {
    throw new ProvException(
      `Invalid value for attribute ${attr}: ${String(value)}. ` +
        `Expected a datetime object or a string that can be parsed as a datetime.`,
    );
  }
  return time;
}

/** Normalizes any {@link ProvAttributes} shape to an ordered list of `(key, value)` pairs. */
export function normalizeAttributes(
  attributes: ProvAttributes,
): Array<[AttrKey, AttributeInput]> {
  if (Array.isArray(attributes)) {
    return (
      attributes as ReadonlyArray<readonly [AttrKey, AttributeInput]>
    ).map(([key, value]): [AttrKey, AttributeInput] => [key, value]);
  }
  const out: Array<[AttrKey, AttributeInput]> = [];
  const entries: Iterable<
    readonly [AttrKey, AttributeInput | readonly AttributeValue[]]
  > =
    attributes instanceof Map
      ? attributes.entries()
      : (Object.entries(attributes) as Array<
          [string, AttributeInput | readonly AttributeValue[]]
        >);
  for (const [key, value] of entries) {
    if (Array.isArray(value)) {
      for (const item of value as readonly AttributeValue[]) {
        out.push([key, item]);
      }
    } else {
      out.push([key, value as AttributeInput]);
    }
  }
  return out;
}

/** Base class for all PROV records (elements and relations). Mirrors `ProvRecord` (`model.py:269`). */
export abstract class ProvRecord {
  /** The record's PROV type QName; overridden by every concrete subclass. */
  static readonly prov_type: QualifiedName | null = null;
  /** The record's formal-attribute QNames, in order; overridden per subclass. */
  static readonly FORMAL_ATTRIBUTES: readonly QualifiedName[] = [];

  /** The record's (possibly null) identifier. */
  readonly identifier: QualifiedName | null;
  /** The owning bundle / qualified-name resolver. */
  protected readonly _bundle: RecordBundle;
  /** Backing attribute storage. */
  protected readonly attrs = new AttributeStore();

  /**
   * @param bundle     The owning bundle (qualified-name resolver).
   * @param identifier The record identifier, or `null` for a blank node.
   * @param attributes Optional initial attributes.
   */
  constructor(
    bundle: RecordBundle,
    identifier: QualifiedName | null,
    attributes?: ProvAttributes,
  ) {
    this._bundle = bundle;
    this.identifier = identifier;
    if (attributes !== undefined) {
      this.addAttributes(attributes);
    }
  }

  /** The owning bundle. */
  get bundle(): RecordBundle {
    return this._bundle;
  }

  /** Returns the record's PROV type, from the subclass's `static prov_type` (`model.py:308`). */
  getType(): QualifiedName {
    const type = (this.constructor as typeof ProvRecord).prov_type;
    if (type === null) {
      throw new Error("Type not defined for this record.");
    }
    return type;
  }

  /** The subclass's formal-attribute order (`static FORMAL_ATTRIBUTES`). */
  get formalAttributesOrder(): readonly QualifiedName[] {
    return (this.constructor as typeof ProvRecord).FORMAL_ATTRIBUTES;
  }

  /** Narrows to {@link ProvElement} (overridden there to return `true`). */
  isElement(): this is ProvElement {
    return false;
  }

  /** Narrows to {@link ProvRelation} (overridden there to return `true`). */
  isRelation(): this is ProvRelation {
    return false;
  }

  /** The asserted `prov:type` values (`model.py:315`). */
  getAssertedTypes(): AttrValue[] {
    return this.attrs.get(PROV_TYPE);
  }

  /** Adds a `prov:type` assertion (`model.py:319`). */
  addAssertedType(typeIdentifier: QualifiedName): void {
    this.attrs.add(PROV_TYPE, typeIdentifier);
  }

  /** Returns the value(s) for `attrName`, resolving the name first (`model.py:327`). */
  getAttribute(attrName: AttrKey): AttrValue[] {
    return this.attrs.get(this._bundle.mandatoryValidQname(attrName));
  }

  /** All `(name, value)` pairs (`model.py:344`). */
  get attributes(): Array<[QualifiedName, AttrValue]> {
    return this.attrs.pairs();
  }

  /** Attributes grouped by name: `(name, values[])` in insertion order (mirrors `record._attributes.items()`). */
  attributeEntries(): Array<[QualifiedName, AttrValue[]]> {
    return this.attrs
      .attrNames()
      .map((attr): [QualifiedName, AttrValue[]] => [attr, this.attrs.get(attr)]);
  }

  /** The formal attributes in order, each paired with its single value (or `undefined`) (`model.py:368`). */
  get formalAttributes(): Array<[QualifiedName, AttrValue | undefined]> {
    return this.formalAttributesOrder.map(
      (attr): [QualifiedName, AttrValue | undefined] => [
        attr,
        this.attrs.first(attr),
      ],
    );
  }

  /** The values of the formal attributes, in order (`model.py:357`). */
  get args(): Array<AttrValue | undefined> {
    return this.formalAttributesOrder.map((attr) => this.attrs.first(attr));
  }

  /** The non-formal attributes as `(name, value)` pairs (`model.py:380`). */
  get extraAttributes(): Array<[QualifiedName, AttrValue]> {
    const formal = new Set(this.formalAttributesOrder.map((q) => q.uri));
    return this.attrs.pairs().filter(([name]) => !formal.has(name.uri));
  }

  /** Identifying label: the `prov:label`, else the identifier (`model.py:402`). */
  get label(): string {
    const labels = this.attrs.get(PROV_LABEL);
    return String(labels.length > 0 ? labels[0] : this.identifier);
  }

  /** The `prov:value` value(s) (`model.py:411`). */
  get value(): AttrValue[] {
    return this.attrs.get(PROV_VALUE);
  }

  /**
   * Normalizes a single literal/value the way `_auto_literal_conversion` does
   * (`model.py:417`): records → their identifier; strings pass through; QNames
   * are resolved; a langtag-free typed `Literal` whose datatype is parseable is
   * converted to its native value (others are kept as `Literal`).
   */
  protected autoLiteralConversion(input: AttributeValue): AttrValue | null {
    let literal: AttributeValue | null = input;
    if (literal instanceof ProvRecord) {
      literal = literal.identifier;
    }
    if (typeof literal === "string") {
      return literal;
    }
    if (literal instanceof QualifiedName) {
      return this._bundle.validQualifiedName(literal);
    }
    if (literal instanceof Literal && literal.hasNoLangtag()) {
      // The PROV-JSON reader gives a name for `prov:QUALIFIED_NAME`, so the literal and the
      // name are one value here too.
      const converted: AttrValue | null = !literal.datatype
        ? this.autoLiteralConversion(literal.value)
        : literal.datatype.equals(PROV_QUALIFIEDNAME)
          ? this._bundle.validQualifiedName(literal.value)
          : parseXsdTypes(literal.value, literal.datatype);
      if (converted !== null && converted !== undefined) {
        return converted;
      }
    }
    return literal;
  }

  /**
   * Adds attributes, enforcing PROV's rules (`model.py:443`): QName-valued
   * formal attrs resolve to qualified names; literal-valued formal attrs must be
   * datetimes; a second value for a single-valued formal attribute is ignored if
   * *equal*, and — when *different* — handled per `conflictPolicy` (unless this is
   * a collection, which lifts the single-value rule entirely).
   *
   * @param attributes     The attributes to add (any {@link ProvAttributes} shape).
   * @param conflictPolicy How to resolve a different second value for a
   *   single-valued formal attribute (see {@link FormalAttributeConflictPolicy}).
   *   Defaults to `"throw"`, which reproduces the Python reference exactly; the
   *   merge policies are opt-in for callers that unify replayed observations.
   * @param singleValued   URIs of NON-formal attributes to additionally treat as
   *   single-valued (resolved by `conflictPolicy`, exactly like a formal attr).
   *   Defaults to none, so every non-formal attribute stays multi-valued.
   * @throws {ProvException} On an invalid value, or a conflicting formal value
   *   under the `"throw"` policy.
   */
  addAttributes(
    attributes: ProvAttributes,
    conflictPolicy: FormalAttributeConflictPolicy = "throw",
    singleValued?: ReadonlySet<string>,
  ): void {
    const pairs = normalizeAttributes(attributes);
    if (pairs.length === 0) {
      return;
    }

    // A collection (an attr resolving to prov:collection among the inputs) lifts
    // the single-valued rule (model.py:460). Python checks the raw keys.
    const isCollection = pairs.some(
      ([key]) =>
        key instanceof QualifiedName && key.uri === PROV_ATTR_COLLECTION.uri,
    );

    for (const [attrName, original] of pairs) {
      if (original === null || original === undefined) {
        continue;
      }
      const attr = this._bundle.mandatoryValidQname(attrName);

      let value: AttrValue | null;
      if (PROV_ATTRIBUTE_QNAMES.has(attr.uri)) {
        // Expecting a qualified name.
        let candidate: AttributeValue | null = original;
        if (candidate instanceof ProvRecord) {
          candidate = candidate.identifier;
          if (candidate === null) {
            throw new ProvException(
              `Invalid value for attribute ${attr}: ${String(original)}. The record has no identifier.`,
            );
          }
        }
        value = this._bundle.mandatoryValidQname(
          candidate as QualifiedNameCandidate,
        );
      } else if (PROV_ATTRIBUTE_LITERALS.has(attr.uri)) {
        value = timeValue(attr, original);
      } else {
        value = this.autoLiteralConversion(original);
      }

      if (value === null || value === undefined) {
        throw new ProvException(
          `Invalid value for attribute ${attr}: ${String(original)}`,
        );
      }

      if (
        !isCollection &&
        (PROV_ATTRIBUTES.has(attr.uri) || (singleValued?.has(attr.uri) ?? false)) &&
        this.attrs.has(attr)
      ) {
        const existing = this.attrs.first(attr)!;
        // A non-comparable second value counts as different (model.py:514-516);
        // valueKey is total, so a key mismatch covers both "different" cases.
        if (valueKey(value) !== valueKey(existing)) {
          switch (conflictPolicy) {
            case "throw":
              // Python throws here unconditionally (model.py:517-521); this is
              // the default so the strict path stays byte-identical to the spec.
              throw new ProvException(
                `Cannot have more than one value for attribute ${attr}`,
              );
            case "first":
              break; // keep the earliest-recorded value; discard this one
            case "last":
              // Last-write-wins by record insertion order: replace all values
              // under this attr with the newer one.
              this.attrs.set(attr, value);
              break;
            default: {
              // Exhaustiveness: a future policy variant must handle its own case
              // rather than silently falling through to "keep existing". Unlike
              // the "throw" arm's ProvException — a catchable domain error for a
              // genuine runtime conflict — this branch is unreachable, so a plain
              // Error is deliberate: reaching it is a programmer bug, not a
              // user-facing condition callers should ever catch.
              const unhandled: never = conflictPolicy;
              throw new Error(
                `Unhandled formal-attribute conflict policy: ${String(unhandled)}`,
              );
            }
          }
        }
        continue; // conflict resolved (or values equal) → never store a second value
      }

      this.attrs.add(attr, value);
    }
  }

  /**
   * Returns an independent copy of this record, dispatched through the registry
   * (`model.py:300`). Requires the concrete class to be registered (it is, once
   * `element.ts`/`relation.ts` have loaded).
   *
   * @throws {Error} If no class is registered for this record's type.
   */
  copy(): ProvRecord {
    const ctor = getRecordClass(this.getType());
    if (ctor === undefined) {
      throw new Error(
        `No record class registered for type ${this.getType()}.`,
      );
    }
    return new ctor(this._bundle, this.identifier, this.attributes);
  }

  /**
   * Value equality: equal {@link key}s, thus the same type, identifier, and set of attributes.
   * Python ignores the identifier of `other` when this record has none (`model.py:533`), so the
   * answer depends on the side there (DEVIATIONS D27).
   */
  equals(other: unknown): boolean {
    return other instanceof ProvRecord && other.key === this.key;
  }

  /**
   * Canonical key reproducing `hash((type, identifier, frozenset(attributes)))` (`model.py:297`).
   * Different records have different keys: each field is escaped, U+0000 separates the fields,
   * and U+0001 the attributes.
   */
  get key(): string {
    const attributes = this.attrs
      .pairs()
      .map(([name, value]) => `${escapeKeyField(name.uri)}\u0000${valueKey(value)}`)
      .sort()
      .join("\u0001");
    return `${escapeKeyField(this.getType().uri)}\u0000${escapeKeyField(this.identifier?.uri ?? "")}\u0000${attributes}`;
  }

  /**
   * PROV-N representation of the record (`model.py:541`). Alone, a record does not know which
   * prefixes a reader will have, so this never throws; `ProvBundle.getProvN` gives `spell`, and
   * refuses what PROV-N cannot hold.
   *
   * @param spell How to write the names of the record; by default with their own prefixes.
   */
  getProvN(
    spell: NameSpelling = (name) => name.provnBareRepresentation(),
  ): string {
    const items: string[] = [];
    let relationId = "";
    if (this.identifier !== null) {
      const id = spell(this.identifier);
      if (this.isElement()) {
        items.push(id);
      } else {
        relationId = `${id}; `;
      }
    }

    // Formal attributes, in order, with "-" placeholders for the missing ones.
    for (const attr of this.formalAttributesOrder) {
      const value = this.attrs.has(attr) ? this.attrs.first(attr) : undefined;
      if (value === undefined) {
        items.push("-");
      } else if (value instanceof QualifiedName) {
        items.push(spell(value));
      } else if (value instanceof DateTime) {
        items.push(provnTime(value));
      } else {
        items.push(String(value));
      }
    }

    // Extra (non-formal) attributes as a `[name=value, …]` block.
    const formal = new Set(this.formalAttributesOrder.map((q) => q.uri));
    const extra: string[] = [];
    for (const attr of this.attrs.attrNames()) {
      if (formal.has(attr.uri)) {
        continue;
      }
      for (const value of this.attrs.get(attr)) {
        extra.push(`${spell(attr)}=${encodingProvnValue(value, spell)}`);
      }
    }
    if (extra.length > 0) {
      items.push(`[${extra.join(", ")}]`);
    }

    const provName = PROV_N_MAP.get(this.getType().uri) ?? String(this.getType());
    return `${provName}(${relationId}${items.join(", ")})`;
  }

  /** PROV-N form, so a record stringifies like Python `__str__` (`model.py:538`). */
  toString(): string {
    return this.getProvN();
  }
}
