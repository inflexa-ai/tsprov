// The PROV-JSON serializer.
//
// Port of `serializers/provjson.py`. PROV-JSON
// (https://openprovenance.org/prov-json/) maps a document to a nested object
// keyed by record-type then identifier. The fiddly bits, all reproduced here:
//   - the **singleton-or-list collapse**: a second record under the same id turns
//     the slot into a list (`provjson.py:178`);
//   - the **membership HACK**: a JSON membership with several entities fans out
//     into one membership relation per entity on decode (`provjson.py:244`);
//   - typed-literal representation (`literal_json_representation`).
// Products hash and sign the text, so the writer uses the order in which the reader adds
// records and attributes: a write, a read, and a write give the same bytes.
// Inputs are never mutated (Python `del`s keys; we copy/destructure first).
//
// `any` appears at the JSON boundary (parsed JSON is untyped) — each use is local
// to encode/decode of a single value and noted.

import { DateTime } from "luxon";

import { Identifier, Namespace, QualifiedName } from "../identifier.js";
import { Literal, numberForm } from "../literal.js";
import { toXsdDateTime, parseXsdDateTime } from "../datetime.js";
import { ProvDocument } from "../document.js";
import { ProvBundle } from "../bundle.js";
import type { ProvRecord } from "../record/record.js";
import type { AttrValue } from "../value.js";
import { ProvError, warn } from "../error.js";
import { type Serializer, registerSerializer } from "./serializer.js";
import {
  PROV_N_MAP,
  PROV_RECORD_IDS_MAP,
  PROV_ATTRIBUTE_QNAMES,
  PROV_ATTRIBUTE_LITERALS,
  PROV_ATTRIBUTES,
  PROV_ATTRIBUTES_ID_MAP,
  PROV_QUALIFIEDNAME,
  XSD_ANYURI,
  PROV_MEMBERSHIP,
  PROV_ATTR_ENTITY,
  PROV_ATTR_COLLECTION,
} from "../constants.js";

// A parsed-JSON object/value. `any` is unavoidable at the JSON boundary.
// ANY-BUDGET: PROV-JSON containers are dynamically shaped, narrowed locally.
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * An object whose keys are names from the document. Without a prototype, `constructor` is not
 * found before it is set, and `__proto__` is an ordinary key.
 */
function newNameMap(): Json {
  return Object.create(null);
}

/** Raised for malformed PROV-JSON (`provjson.py:35`). */
export class ProvJSONException extends ProvError {
  override readonly name: string = "ProvJSONException";
}

// ── Encoding ──────────────────────────────────────────────────────────────

/** Encodes a document to the PROV-JSON object shape (`provjson.py:126`). */
function encodeJsonDocument(document: ProvDocument): Json {
  const container = encodeJsonContainer(document);
  const documentReader = new ProvDocument();
  const documentPrefixes = container["prefix"] ?? newNameMap();
  decodeJsonPrefixes(documentPrefixes, documentReader);
  const firstFree = new Map<string, number>();
  for (const bundle of document.bundles) {
    const bundles = (container["bundle"] ??= newNameMap());
    const { prefix = newNameMap(), ...records } = encodeJsonContainer(bundle);
    // `!`: a document only holds bundles with an identifier (`ProvDocument._attachBundle`).
    const key = encodeBundleKey(
      bundle.identifier!,
      prefix,
      documentReader,
      documentPrefixes,
      firstFree,
      (text) => Object.hasOwn(bundles, text),
    );
    bundles[key.text] =
      Object.keys(key.prefixes).length > 0 ? { prefix: key.prefixes, ...records } : records;
  }
  return container;
}

/**
 * Spells the identifier of a bundle so that a reader gets the same IRI. A reader resolves it in
 * the scope of the bundle, which can bind the prefix to another IRI. The full IRI is not a safe
 * key: a prefix that equals its scheme captures it.
 *
 * @param identifier       The identifier.
 * @param prefixes         The prefixes that the text of the bundle declares.
 * @param documentReader   A document that a reader makes from `documentPrefixes`.
 * @param documentPrefixes The prefixes that the text of the document declares.
 * @param firstFree        For each local part, the number below which each `nsN` is in use. It keeps
 *   the search linear when many bundles have the same local part.
 * @param isTaken          Whether another bundle has this key.
 * @returns The key, and the prefixes that the bundle must declare for it.
 */
function encodeBundleKey(
  identifier: QualifiedName,
  prefixes: Record<string, string>,
  documentReader: ProvDocument,
  documentPrefixes: Record<string, string>,
  firstFree: Map<string, number>,
  isTaken: (text: string) => boolean,
): { text: string; prefixes: Record<string, string> } {
  // The live namespaces of the bundle also know prefixes that are not in the text, so the
  // question goes to what a reader makes from the text.
  const reader = new ProvBundle(null, null, null, documentReader);
  decodeJsonPrefixes(prefixes, reader);
  const { uri } = identifier.namespace;
  const declared = Object.keys(prefixes).filter(
    (prefix) => prefix !== "default" && prefixes[prefix] === uri,
  );
  for (const text of [
    String(identifier),
    ...declared.map((prefix) => `${prefix}:${identifier.localpart}`),
  ]) {
    if (!isTaken(text) && reader.validQualifiedName(text)?.uri === identifier.uri) {
      return { text, prefixes };
    }
  }

  const local = identifier.localpart;
  const isUsed = (n: number): boolean =>
    Object.hasOwn(documentPrefixes, `ns${n}`) || isTaken(`ns${n}:${local}`);
  let count = firstFree.get(local) ?? 1;
  while (isUsed(count)) {
    count += 1;
  }
  firstFree.set(local, count);
  while (Object.hasOwn(prefixes, `ns${count}`) || isUsed(count)) {
    count += 1;
  }
  // The default namespace stays last, where `encodeJsonContainer` puts it.
  const { default: defaultUri, ...named } = prefixes;
  return {
    text: `ns${count}:${local}`,
    prefixes: {
      ...named,
      [`ns${count}`]: uri,
      ...(defaultUri === undefined ? {} : { default: defaultUri }),
    },
  };
}

/** Encodes one container (document-level or a bundle) (`provjson.py:135`). */
function encodeJsonContainer(bundle: ProvBundle): Json {
  const container: Json = newNameMap();

  const prefixes: Record<string, string> = newNameMap();
  for (const ns of bundle.getRegisteredNamespaces()) {
    prefixes[ns.prefix] = ns.uri;
  }
  const defaultNs = bundle.getDefaultNamespace();
  if (defaultNs) {
    prefixes["default"] = defaultNs.uri;
  }
  if (Object.keys(prefixes).length > 0) {
    container["prefix"] = prefixes;
  }

  // The numbers of the blank identifiers follow the order in which a reader sees the
  // records: type by type.
  const groups = new Map<string, ProvRecord[]>();
  for (const record of bundle.records) {
    const recLabel = PROV_N_MAP.get(record.getType().uri);
    if (recLabel === undefined) {
      throw new ProvJSONException(`Unknown record type ${String(record.getType())}`);
    }
    const group = groups.get(recLabel);
    if (group === undefined) {
      groups.set(recLabel, [record]);
    } else {
      group.push(record);
    }
  }

  let blankCount = 0;
  for (const [recLabel, records] of groups) {
    const group = (container[recLabel] = newNameMap());
    for (const record of records) {
      // Equal blank records do not share an identifier as in Python (provjson.py:45): the
      // schema refuses a list of relations (DEVIATIONS D29).
      const identifier = String(record.identifier ?? `_:id${++blankCount}`);
      const recordJson = encodeJsonRecord(record);
      if (!(identifier in group)) {
        group[identifier] = recordJson; // first instance of this id
      } else {
        // The singleton-or-list collapse (provjson.py:178).
        if (!Array.isArray(group[identifier])) {
          group[identifier] = [group[identifier]];
        }
        group[identifier].push(recordJson);
      }
    }
  }
  return container;
}

/** Encodes the attributes of one record. */
function encodeJsonRecord(record: ProvRecord): Json {
  // Two objects, because the reader adds the PROV attributes before the others.
  const formal = newNameMap();
  const extra = newNameMap();
  for (const [attr, values] of record.attributeEntries()) {
    if (values.length === 0) {
      continue;
    }
    const attrName = String(attr);
    if (PROV_ATTRIBUTE_QNAMES.has(attr.uri)) {
      formal[attrName] = String(values[0]); // a single QName, as a string
    } else if (PROV_ATTRIBUTE_LITERALS.has(attr.uri)) {
      const value = values[0]!;
      formal[attrName] =
        value instanceof DateTime ? toXsdDateTime(value) : String(value);
    } else if (values.length === 1) {
      extra[attrName] = encodeJsonRepresentation(values[0]!);
    } else {
      extra[attrName] = values.map((v) => encodeJsonRepresentation(v));
    }
  }
  return Object.assign(formal, extra);
}

/** Encodes a single attribute value to its PROV-JSON form (`provjson.py:296`). */
function encodeJsonRepresentation(value: AttrValue): Json {
  if (value instanceof Literal) {
    return literalJsonRepresentation(value);
  }
  if (value instanceof DateTime) {
    return { $: toXsdDateTime(value), type: "xsd:dateTime" };
  }
  if (value instanceof QualifiedName) {
    return { $: String(value), type: String(PROV_QUALIFIEDNAME) };
  }
  if (value instanceof Identifier) {
    return { $: value.uri, type: "xsd:anyURI" };
  }
  if (typeof value === "number") {
    const { text, datatype } = numberForm(value);
    return { $: text, type: String(datatype) };
  }
  // string / boolean are represented natively in PROV-JSON.
  return value;
}

/** The JSON form of a typed/tagged literal (`provjson.py:334`). */
function literalJsonRepresentation(literal: Literal): Json {
  if (literal.langtag) {
    return { $: literal.value, lang: literal.langtag };
  }
  return { $: literal.value, type: String(literal.datatype) };
}

// ── Decoding ────────────────────────────────────────────────────────────────

/** Decodes a PROV-JSON object into the given document (`provjson.py:194`). */
function decodeJsonDocument(content: Json, document: ProvDocument): void {
  // Copy without mutating the parsed input (Python `del content["bundle"]`).
  const { bundle: bundles, prefix: documentPrefixes, ...documentRecords } = content;
  decodeJsonPrefixes(documentPrefixes, document);
  decodeJsonRecords(documentRecords, document);
  if (bundles) {
    for (const bundleId of Object.keys(bundles)) {
      const { prefix, ...records } = bundles[bundleId];
      const child = new ProvBundle(null, null, null, document);
      decodeJsonPrefixes(prefix, child);
      // The declarations of the bundle apply to its own identifier.
      document._attachBundle(child, child.mandatoryValidQname(bundleId));
      decodeJsonRecords(records, child);
    }
  }
}

/** Declares the prefixes of one container in `bundle` (`provjson.py:208`). */
function decodeJsonPrefixes(prefixes: Json, bundle: ProvBundle): void {
  if (prefixes) {
    for (const [prefix, uri] of Object.entries(prefixes)) {
      if (prefix !== "default") {
        bundle.addNamespace(new Namespace(prefix, uri as string));
      } else {
        bundle.setDefaultNamespace(uri as string);
      }
    }
  }
}

/** Decodes the records of one container into `bundle` (`provjson.py:208`). */
function decodeJsonRecords(records: Json, bundle: ProvBundle): void {
  for (const recTypeStr of Object.keys(records)) {
    const recType = PROV_RECORD_IDS_MAP.get(recTypeStr);
    if (recType === undefined) {
      throw new ProvJSONException(`Unknown record type "${recTypeStr}"`);
    }
    const recordsOfType = records[recTypeStr];
    for (const recId of Object.keys(recordsOfType)) {
      const content = recordsOfType[recId];
      const elements = Array.isArray(content) ? content : [content];
      for (const element of elements) {
        decodeRecord(recType, recId, element, bundle);
      }
    }
  }
}

/**
 * Quotes a part of the input for a message. The input can hold control characters for the
 * terminal, a long text, or an object that is too deep for `JSON.stringify`.
 */
function quote(part: Json): string {
  if (typeof part === "object" && part !== null) {
    return Array.isArray(part) ? "a list" : "an object";
  }
  const text = String(part);
  return JSON.stringify(text.length > 100 ? `${text.slice(0, 100)}…` : text);
}

/** Tells the caller which part of the input is not in the document. */
function warnDropped(recId: string, what: string, value: Json, reason: string): void {
  warn(`PROV-JSON record ${quote(recId)}: dropped ${what}, because ${quote(value)} ${reason}.`);
}

/** Decodes a single record element, handling the membership HACK (`provjson.py:228`). */
function decodeRecord(
  recType: QualifiedName,
  recId: string,
  element: Json,
  bundle: ProvBundle,
): void {
  const attributes: Array<[QualifiedName, AttrValue | null]> = [];
  const otherAttributes: Array<[QualifiedName, AttrValue]> = [];
  let membershipExtraMembers: Json[] = [];
  let collectionValue: AttrValue | null = null;

  const addOther = (attr: QualifiedName, attrName: string, raw: Json): void => {
    const isObject = typeof raw === "object" && raw !== null && !Array.isArray(raw);
    const content = isObject ? raw["$"] : raw;
    // 0.6.0 wrote NaN and the infinities as null.
    const isOldNumber = content === null && isObject && raw["type"] === "xsd:double";
    if (!["string", "number", "boolean"].includes(typeof content) && !isOldNumber) {
      warnDropped(recId, quote(attrName), content === undefined ? raw : content, "is not a value");
      return;
    }
    const tellDatatype = (datatype: Json): void =>
      warnDropped(recId, `the datatype of ${quote(attrName)}`, datatype, "is not a name with a known prefix");
    otherAttributes.push([attr, decodeJsonRepresentation(raw, bundle, tellDatatype)]);
  };

  for (const [attrName, rawValues] of Object.entries(element)) {
    const attr =
      PROV_ATTRIBUTES_ID_MAP.get(attrName) ??
      bundle.mandatoryValidQname(attrName);

    if (PROV_ATTRIBUTES.has(attr.uri)) {
      let value: Json;
      if (Array.isArray(rawValues)) {
        if (rawValues.length > 1) {
          if (
            recType.uri === PROV_MEMBERSHIP.uri &&
            attr.uri === PROV_ATTR_ENTITY.uri
          ) {
            // Membership with multiple entities → fan out (provjson.py:244).
            membershipExtraMembers = rawValues.slice(1);
            value = rawValues[0];
          } else {
            throw new ProvJSONException(
              "The prov package does not support PROV attributes having multiple values.",
            );
          }
        } else {
          value = rawValues[0];
        }
      } else {
        value = rawValues;
      }
      const resolved: AttrValue | null = PROV_ATTRIBUTE_QNAMES.has(attr.uri)
        ? bundle.validQualifiedName(value)
        : parseXsdDateTime(value);
      if (resolved === null) {
        warnDropped(
          recId,
          quote(attrName),
          value,
          PROV_ATTRIBUTE_QNAMES.has(attr.uri) ? "is not a name with a known prefix" : "is not a time",
        );
      }
      attributes.push([attr, resolved]);
      if (attr.uri === PROV_ATTR_COLLECTION.uri) {
        collectionValue = resolved;
      }
    } else if (Array.isArray(rawValues)) {
      for (const v of rawValues) {
        addOther(attr, attrName, v);
      }
    } else {
      addOther(attr, attrName, rawValues);
    }
  }

  const record = bundle.newRecord(recType, recId, attributes, otherAttributes);
  if (record.identifier === null && !recId.startsWith("_:")) {
    warnDropped(recId, "the identifier", recId, "is not a name with a known prefix");
  }

  for (const member of membershipExtraMembers) {
    if (collectionValue instanceof QualifiedName) {
      bundle.hadMember(collectionValue, bundle.mandatoryValidQname(member));
    } else {
      warnDropped(recId, "a member", member, "has no collection");
    }
  }
}

/**
 * Decodes a single attribute value from its PROV-JSON form (`provjson.py:313`). It calls
 * `tellDatatype` with a datatype that does not resolve; the text of the value stays.
 */
function decodeJsonRepresentation(
  literal: Json,
  bundle: ProvBundle,
  tellDatatype: (datatype: Json) => void,
): AttrValue {
  if (literal !== null && typeof literal === "object" && !Array.isArray(literal)) {
    const value = literal["$"];
    const datatypeStr = "type" in literal ? literal["type"] : null;
    const datatype =
      datatypeStr != null ? bundle.validQualifiedName(datatypeStr) : null;
    if (datatypeStr != null && datatype === null) {
      tellDatatype(datatypeStr);
    }
    const langtag = "lang" in literal ? literal["lang"] : null;
    if (datatype !== null && datatype.uri === XSD_ANYURI.uri) {
      return new Identifier(value);
    }
    if (datatype !== null && datatype.uri === PROV_QUALIFIEDNAME.uri) {
      const qn = bundle.validQualifiedName(value);
      if (qn === null) {
        throw new ProvJSONException(`Invalid qualified name "${String(value)}"`);
      }
      return qn;
    }
    return new Literal(value, datatype ?? undefined, langtag ?? undefined);
  }
  return literal; // a simple JSON scalar
}

/** PROV-JSON serializer (`provjson.py:60`). */
export class ProvJsonSerializer implements Serializer {
  /** Encodes the document to a PROV-JSON string. */
  serialize(doc: ProvDocument): string {
    return JSON.stringify(encodeJsonDocument(doc));
  }

  /** Parses a PROV-JSON string/bytes into a new document. */
  deserialize(input: string | Uint8Array): ProvDocument {
    const text =
      typeof input === "string" ? input : new TextDecoder().decode(input);
    const document = new ProvDocument();
    decodeJsonDocument(JSON.parse(text), document);
    return document;
  }
}

registerSerializer("json", () => new ProvJsonSerializer());
