// `ProvBundle` — a named set of PROV records plus the fluent authoring API.
//
// Port of `ProvBundle` (model.py:1373). Holds a `NamespaceManager`, an ordered
// record list, and an id→records map. **Implements `RecordBundle`** (the resolver
// seam through which records resolve qualified names without depending on the
// concrete bundle type): `validQualifiedName` / `mandatoryValidQname` delegate to
// the NamespaceManager.
//
// Naming inversion (DEVIATIONS): the camelCase PROV vocabulary (`wasGeneratedBy`,
// `wasDerivedFrom`, …) is the **primary** API; Python's descriptive names
// (`generation`, `derivation`, …) are kept as aliases. (Python is the reverse,
// model.py:2479.)

import { NamespaceManager, type NamespaceCollection } from "./namespace-manager.js";
import { Namespace, type QualifiedName } from "./identifier.js";
import {
  ProvRecord,
  type RecordBundle,
  type ProvAttributes,
  type QualifiedNameCandidate,
  type FormalAttributeConflictPolicy,
  normalizeAttributes,
} from "./record/record.js";
import { getRecordClass, type RecordTypeQName } from "./record/registry.js";
// Side-effect imports: loading these modules runs their `registerRecordClass`
// calls, which `newRecord` depends on. Bare imports are never elided, unlike the
// type-only imports of the same classes below.
import "./record/element.js";
import "./record/relation.js";
import type { ProvEntity, ProvActivity, ProvAgent } from "./record/element.js";
import type {
  ProvGeneration,
  ProvUsage,
  ProvCommunication,
  ProvStart,
  ProvEnd,
  ProvInvalidation,
  ProvDerivation,
  ProvAttribution,
  ProvAssociation,
  ProvDelegation,
  ProvInfluence,
  ProvSpecialization,
  ProvAlternate,
  ProvMention,
  ProvMembership,
} from "./record/relation.js";
// Type-only: lets `isDocument` narrow `this`/a bundle ref to `ProvDocument` at the
// call site. Erased at compile time, so it adds no runtime edge to `document.ts`
// (which value-imports `ProvBundle` from here).
import type { ProvDocument } from "./document.js";
import { ProvException } from "./error.js";
import { ProvNScope, assertWritable } from "./provn-scope.js";
import { ensureDateTime, type DateLike } from "./datetime.js";
import {
  PROV_ENTITY,
  PROV_ACTIVITY,
  PROV_AGENT,
  PROV_GENERATION,
  PROV_USAGE,
  PROV_COMMUNICATION,
  PROV_START,
  PROV_END,
  PROV_INVALIDATION,
  PROV_DERIVATION,
  PROV_ATTRIBUTION,
  PROV_ASSOCIATION,
  PROV_DELEGATION,
  PROV_INFLUENCE,
  PROV_SPECIALIZATION,
  PROV_ALTERNATE,
  PROV_MENTION,
  PROV_MEMBERSHIP,
  PROV_REVISION,
  PROV_QUOTATION,
  PROV_PRIMARY_SOURCE,
  PROV_COLLECTION,
  PROV_ATTR_ENTITY,
  PROV_ATTR_ACTIVITY,
  PROV_ATTR_TIME,
  PROV_ATTR_STARTTIME,
  PROV_ATTR_ENDTIME,
  PROV_ATTR_TRIGGER,
  PROV_ATTR_STARTER,
  PROV_ATTR_ENDER,
  PROV_ATTR_INFORMED,
  PROV_ATTR_INFORMANT,
  PROV_ATTR_AGENT,
  PROV_ATTR_PLAN,
  PROV_ATTR_DELEGATE,
  PROV_ATTR_RESPONSIBLE,
  PROV_ATTR_INFLUENCEE,
  PROV_ATTR_INFLUENCER,
  PROV_ATTR_GENERATED_ENTITY,
  PROV_ATTR_USED_ENTITY,
  PROV_ATTR_GENERATION,
  PROV_ATTR_USAGE,
  PROV_ATTR_SPECIFIC_ENTITY,
  PROV_ATTR_GENERAL_ENTITY,
  PROV_ATTR_ALTERNATE1,
  PROV_ATTR_ALTERNATE2,
  PROV_ATTR_BUNDLE,
  PROV_ATTR_COLLECTION,
} from "./constants.js";

/**
 * A reference to an entity: the concrete {@link ProvEntity} record, or a name
 * candidate (a `QualifiedName`, a `prefix:local` string, or an `Identifier`).
 *
 * The role types are **distinct**: passing a {@link ProvActivity} where an
 * {@link EntityRef} is expected is a compile error. A string/QName id still passes
 * (you can reference any record by id) — that is the deliberate escape hatch.
 */
export type EntityRef = ProvEntity | QualifiedNameCandidate;
/** A reference to an activity: a {@link ProvActivity} record or a name candidate (see {@link EntityRef}). */
export type ActivityRef = ProvActivity | QualifiedNameCandidate;
/** A reference to an agent: a {@link ProvAgent} record or a name candidate (see {@link EntityRef}). */
export type AgentRef = ProvAgent | QualifiedNameCandidate;

/**
 * A {@link ProvRecord} subclass constructor — the filter accepted by
 * {@link ProvBundle.getRecords}. May be abstract (e.g. {@link ProvElement}), since it
 * is used only as the right operand of `instanceof`, never invoked.
 */
// `any[]` args: the constructor is never called here, only `instanceof`-tested, so
// the parameter types are irrelevant and this accepts every record class.
export type RecordClass<T extends ProvRecord = ProvRecord> = abstract new (
  ...args: any[]
) => T;

/**
 * The instance type a {@link RecordClass} constructs. Distributes over a union of
 * classes, so an array of filters yields the union of their instance types.
 */
export type RecordInstance<C> = C extends RecordClass<infer T> ? T : never;

/**
 * Options for {@link ProvBundle.unified} / {@link ProvDocument.unified}.
 *
 * @property formalAttributeConflict How merging same-identifier records resolves
 *   a clash on a single-valued formal attribute (see
 *   {@link FormalAttributeConflictPolicy}). Omitted ⇒ `"throw"`, so the default
 *   unify is identical to the Python reference (`model.py:1681`).
 */
export type UnifiedOptions = {
  formalAttributeConflict?: FormalAttributeConflictPolicy;
  /**
   * Non-formal attribute names to treat as SINGLE-VALUED during the merge, resolved by the same
   * {@link formalAttributeConflict} policy. By default every non-formal attribute is multi-valued
   * (a re-declared record's values UNION with the existing ones). Naming an attribute here makes a
   * later record's value supersede (`"last"`) or be discarded (`"first"`) instead — e.g. a status
   * attribute whose latest write is the truth, re-declared across an idempotent re-emit that may
   * carry a genuinely newer value. Names resolve against the bundle's namespaces like any QName
   * candidate; an unresolvable candidate is ignored (that attribute stays multi-valued).
   */
  singleValued?: Iterable<QualifiedNameCandidate>;
};

/** A named set of PROV records plus the fluent authoring API (`model.py:1373`). */
export class ProvBundle implements RecordBundle {
  // Mutable (not readonly): `ProvDocument.addBundle` rewrites a bundle's
  // identifier/document and links its namespace manager (`model.py:2671-2682`),
  // and `ProvDocument.unified` shares the namespace manager.
  protected _identifier: QualifiedName | null;
  protected _namespaces: NamespaceManager;
  protected _document: ProvBundle | null;
  protected readonly _records: ProvRecord[] = [];
  /** `identifier.uri` → records with that identifier (`model.py:1396`). */
  protected readonly _idMap = new Map<string, ProvRecord[]>();

  /**
   * @param records    Optional records to seed the bundle.
   * @param identifier Optional bundle identifier.
   * @param namespaces Optional namespaces to register.
   * @param document   Optional parent document (links the namespace managers).
   */
  constructor(
    records?: Iterable<ProvRecord> | null,
    identifier?: QualifiedName | null,
    namespaces?: NamespaceCollection | null,
    document?: ProvBundle | null,
  ) {
    this._identifier = identifier ?? null;
    this._document = document ?? null;
    this._namespaces = new NamespaceManager(
      namespaces ?? null,
      null,
      document ? document._namespaces : null,
    );
    if (records) {
      for (const record of records) {
        this.addRecord(record);
      }
    }
  }

  /** The bundle's identifier, or `null`. */
  get identifier(): QualifiedName | null {
    return this._identifier;
  }

  /** A shallow copy of the bundle's records (`model.py:1443`). */
  get records(): ProvRecord[] {
    return [...this._records];
  }

  /** The parent document, if any. */
  get document(): ProvBundle | null {
    return this._document;
  }

  /** The registered (user-added) namespaces (`model.py:1408`). */
  get namespaces(): Namespace[] {
    return this._namespaces.getRegisteredNamespaces();
  }

  /** The default-namespace URI, if set (`model.py:1417`). */
  get defaultNsUri(): string | null {
    return this._namespaces.getDefaultNamespace()?.uri ?? null;
  }

  /** Sets the default namespace by URI (`model.py:1451`). */
  setDefaultNamespace(uri: string): void {
    this._namespaces.setDefaultNamespace(uri);
  }

  /** The default namespace, or `null`. */
  getDefaultNamespace(): Namespace | null {
    return this._namespaces.getDefaultNamespace();
  }

  /**
   * Registers a namespace, returning the effective one. Accepts a `Namespace`,
   * or a `(prefix, uri)` pair (`model.py:1467`).
   *
   * @param namespaceOrPrefix A namespace, or a prefix string (with `uri`).
   * @param uri Required when a prefix string is given.
   */
  addNamespace(namespaceOrPrefix: Namespace, uri?: undefined): Namespace;
  addNamespace(prefix: string, uri: string): Namespace;
  addNamespace(namespaceOrPrefix: Namespace | string, uri?: string): Namespace {
    if (typeof namespaceOrPrefix !== "string") {
      return this._namespaces.addNamespace(namespaceOrPrefix);
    }
    if (uri === undefined) {
      throw new ProvException("Cannot add a namespace without a URI");
    }
    return this._namespaces.addNamespace(new Namespace(namespaceOrPrefix, uri));
  }

  /** All registered namespaces. */
  getRegisteredNamespaces(): Namespace[] {
    return this._namespaces.getRegisteredNamespaces();
  }

  /**
   * @internal Re-parents this bundle's namespace manager. Used by
   * `ProvDocument.addBundle` (TS forbids a subclass touching a base instance's
   * protected fields directly).
   */
  _setNamespaceParent(parent: NamespaceManager): void {
    this._namespaces.parent = parent;
  }

  /** @internal Rewrites the identifier and sets the owning document. Used by `ProvDocument.addBundle`. */
  _attachToDocument(document: ProvBundle, identifier: QualifiedName): void {
    this._identifier = identifier;
    this._document = document;
  }

  /** Resolves a candidate to a {@link QualifiedName}, or `null` (`RecordBundle`). */
  validQualifiedName(identifier: QualifiedNameCandidate): QualifiedName | null {
    return this._namespaces.validQualifiedName(identifier);
  }

  /** Resolves a candidate to a {@link QualifiedName}, throwing on failure (`model.py:1501`). */
  mandatoryValidQname(identifier: QualifiedNameCandidate): QualifiedName {
    const valid = this.validQualifiedName(identifier);
    if (valid === null) {
      throw new ProvException(`Invalid Qualified Name: ${String(identifier)}`);
    }
    return valid;
  }

  /** Narrows to {@link ProvDocument} (overridden there to return `true`). */
  isDocument(): this is ProvDocument {
    return false;
  }

  // Not a `this is ProvBundle` guard: `ProvDocument` *extends* `ProvBundle` yet
  // returns `false` here (a document is not a *plain* bundle, `model.py:2549`), so a
  // structural predicate would be unsound. This stays a semantic boolean.
  /** True for a plain (non-document) bundle. */
  isBundle(): boolean {
    return true;
  }

  /** True if this contains sub-bundles; overridden in `ProvDocument`. */
  hasBundles(): boolean {
    return false;
  }

  /** All records (`model.py:1514`). */
  getRecords(): ProvRecord[];
  /**
   * Records of a given subclass, narrowed to that type (`model.py:1527`).
   *
   * @param filter A record class, or an array of them, to keep (Python's
   *   `isinstance(rec, class_or_type_or_tuple)`).
   * @returns Only the records that are instances of `filter`, typed as such.
   */
  getRecords<C extends RecordClass>(filter: C | readonly C[]): RecordInstance<C>[];
  getRecords(
    filter?: RecordClass | readonly RecordClass[],
  ): ProvRecord[] {
    if (filter === undefined) {
      return [...this._records];
    }
    // `instanceof` makes the narrowing sound — no asserted cast needed.
    const classes = typeof filter === "function" ? [filter] : filter;
    return this._records.filter((r) => classes.some((cls) => r instanceof cls));
  }

  /** The records matching an identifier (`model.py:1532`). */
  getRecord(identifier: QualifiedNameCandidate): ProvRecord[] {
    const validId = this.validQualifiedName(identifier);
    if (validId === null) {
      return [];
    }
    return [...(this._idMap.get(validId.uri) ?? [])];
  }

  /**
   * Bundle value equality: set-equality of records by their canonical key (`model.py:1619`).
   * A bundle never equals a document.
   */
  equals(other: unknown): boolean {
    if (
      !(other instanceof ProvBundle) ||
      other.isDocument() !== this.isDocument()
    ) {
      return false;
    }
    const aKeys = new Set(this.getRecords().map((r) => r.key));
    const bKeys = new Set(other.getRecords().map((r) => r.key));
    if (aKeys.size !== bKeys.size) {
      return false;
    }
    for (const key of aKeys) {
      if (!bKeys.has(key)) {
        return false;
      }
    }
    return true;
  }

  /**
   * The PROV-N representation of this container (`model.py:1576`): a
   * `document … endDocument` or `bundle <id> … endBundle` block listing the
   * default/prefix declarations, the records, and (for a document) the bundles.
   *
   * @param indentLevel Indentation depth (sub-bundles are nested one level in).
   * @throws {ProvException} If the container holds a value that PROV-N has no text for.
   */
  getProvN(indentLevel = 0): string {
    return this._writeProvN(indentLevel);
  }

  /** @internal {@link getProvN} inside the scope of an enclosing document. */
  _writeProvN(indentLevel: number, parentScope?: ProvNScope): string {
    const indentation = "  ".repeat(indentLevel);
    const newline = `\n${"  ".repeat(indentLevel + 1)}`;
    const defaultNs = this._namespaces.getDefaultNamespace();
    const scope = new ProvNScope(
      [
        ...this._namespaces.getRegisteredNamespaces(),
        ...(defaultNs ? [defaultNs] : []),
      ],
      parentScope,
    );

    // The names add to the declarations, so the header is assembled last. A bundle identifier
    // is read in the scope of the bundle itself (PROV-N 3.1.3).
    let opening = "document";
    if (!this.isDocument()) {
      if (this._identifier === null) {
        throw new ProvException("PROV-N cannot write a bundle without an identifier");
      }
      opening = `bundle ${scope.spell(this._identifier)}`;
    }
    const statements = this._records.map((record) => {
      for (const [name, values] of record.attributeEntries()) {
        // A formal attribute has one position in a statement, but a membership can hold more
        // than one member.
        if (values.length > 1 && record.formalAttributesOrder.some((formal) => formal.equals(name))) {
          throw new ProvException(
            `PROV-N cannot write more than one value of ${String(name)} in one statement`,
          );
        }
        for (const value of values) {
          assertWritable(name, value);
        }
      }
      return record.getProvN(scope.spell);
    });
    statements.push(...this.subBundleProvN(indentLevel + 1, scope));

    const declarations = scope.declarations();
    if (declarations.length > 0) {
      declarations.push(""); // blank line between declarations and assertions
    }
    return `${[opening, ...declarations, ...statements].join(newline)}\n${indentation}${this.isDocument() ? "endDocument" : "endBundle"}`;
  }

  /** PROV-N of nested bundles — empty for a plain bundle; overridden by `ProvDocument`. */
  protected subBundleProvN(_indentLevel: number, _scope: ProvNScope): string[] {
    return [];
  }

  /** Internal: registers a record, updating the id-map (`model.py:1715`). */
  private addRecordInternal(record: ProvRecord): void {
    const id = record.identifier;
    if (id !== null) {
      const list = this._idMap.get(id.uri);
      if (list) {
        list.push(record);
      } else {
        this._idMap.set(id.uri, [record]);
      }
    }
    this._records.push(record);
  }

  /**
   * Creates and registers a new record (`model.py:1723`). The fluent builders
   * funnel through here.
   *
   * @param recordType      The PROV type QName (a registered record class).
   * @param identifier      The record identifier (or `null`/falsy for none).
   * @param attributes      The formal attributes.
   * @param otherAttributes Extra attributes.
   */
  newRecord<T extends ProvRecord = ProvRecord>(
    recordType: RecordTypeQName<T>,
    identifier?: QualifiedNameCandidate | null,
    attributes?: ProvAttributes,
    otherAttributes?: ProvAttributes,
  ): T {
    const attrList = [
      ...(attributes ? normalizeAttributes(attributes) : []),
      ...(otherAttributes ? normalizeAttributes(otherAttributes) : []),
    ];
    const recordId =
      identifier != null && identifier !== ""
        ? this.validQualifiedName(identifier)
        : null;
    const ctor = getRecordClass(recordType);
    if (ctor === undefined) {
      throw new ProvException(`No record class for type ${String(recordType)}`);
    }
    const record = new ctor(this, recordId, attrList);
    this.addRecordInternal(record);
    // The single justified cast: the URI-keyed registry can't statically prove
    // `ctor` builds `T`; the branded `recordType` is the source of truth for the link.
    return record as T;
  }

  /** Re-creates `record` inside this bundle (used when seeding records) (`model.py:1760`). */
  addRecord(record: ProvRecord): ProvRecord {
    return this.newRecord(
      record.getType(),
      record.identifier,
      record.formalAttributes,
      record.extraAttributes,
    );
  }

  /**
   * Merges records that share an identifier into one, and keeps the first of equal
   * anonymous records, preserving order (`model.py:1649`). A PROV instance is a set of
   * statements, and Python `prov` 3.3.0 does the same; without it, each merge of two
   * documents doubles the relations that they share.
   *
   * @param options Controls how a clash on a single-valued formal attribute is
   *   resolved during the merge; defaults to `"throw"` (see {@link UnifiedOptions}).
   */
  protected unifiedRecords(options?: UnifiedOptions): ProvRecord[] {
    const conflictPolicy = options?.formalAttributeConflict ?? "throw";
    // Resolve the caller's single-valued non-formal attribute names to URIs once (against this
    // bundle's namespaces). An unresolvable candidate contributes nothing, so that attribute keeps
    // the default multi-valued (union) merge.
    const singleValued = new Set<string>();
    if (options?.singleValued) {
      for (const candidate of options.singleValued) {
        const qn = this.validQualifiedName(candidate);
        if (qn !== null) singleValued.add(qn.uri);
      }
    }
    /** `identifier.uri` → the merged record, for each identifier with more than one record. */
    const mergedById = new Map<string, ProvRecord>();
    for (const [uri, records] of this._idMap) {
      const [first, ...rest] = records;
      if (first === undefined || rest.length === 0) {
        continue; // 0 or 1 record for this id — nothing to merge
      }
      // `first` is the earliest-recorded record for this id, so a `"first"`
      // policy keeps its formal values and `"last"` lets later records override.
      const merged = first.copy();
      for (const record of rest) {
        merged.addAttributes(record.attributes, conflictPolicy, singleValued);
      }
      mergedById.set(uri, merged);
    }
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    return this._records.flatMap((record) => {
      const uri = record.identifier?.uri;
      const seen = uri === undefined ? seenKeys : seenIds;
      const id = uri ?? record.key;
      if (seen.has(id)) {
        return [];
      }
      seen.add(id);
      return [(uri !== undefined && mergedById.get(uri)) || record];
    });
  }

  /**
   * Returns a new bundle with same-identifier records unified (`model.py:1681`).
   *
   * @param options Merge behavior for single-valued formal-attribute clashes;
   *   defaults to `"throw"` — the exact Python behavior (see {@link UnifiedOptions}).
   */
  unified(options?: UnifiedOptions): ProvBundle {
    return new ProvBundle(this.unifiedRecords(options), this._identifier);
  }

  /**
   * Appends all of `other`'s records into this bundle (`model.py:1691`).
   *
   * @param other The bundle whose records to append.
   * @throws {ProvException} If `other` is a document carrying sub-bundles.
   */
  update(other: ProvBundle): void {
    if (other.isDocument() && other.hasBundles()) {
      throw new ProvException(
        "ProvBundle.update(): the other bundle is a document with sub-bundle(s).",
      );
    }
    for (const record of other.getRecords()) {
      this.addRecord(record);
    }
  }

  // ── Element builders ──────────────────────────────────────────────────────

  /** Creates a new entity (`model.py:1773`). */
  entity(
    identifier: QualifiedNameCandidate,
    otherAttributes?: ProvAttributes,
  ): ProvEntity {
    return this.newRecord(PROV_ENTITY, identifier, undefined, otherAttributes);
  }

  /** Creates a new activity, optionally with start/end times (`model.py:1787`). */
  activity(
    identifier: QualifiedNameCandidate,
    startTime?: DateLike,
    endTime?: DateLike,
    otherAttributes?: ProvAttributes,
  ): ProvActivity {
    return this.newRecord(
      PROV_ACTIVITY,
      identifier,
      [
        [PROV_ATTR_STARTTIME, ensureDateTime(startTime)],
        [PROV_ATTR_ENDTIME, ensureDateTime(endTime)],
      ],
      otherAttributes,
    );
  }

  /** Creates a new agent (`model.py:2018`). */
  agent(
    identifier: QualifiedNameCandidate,
    otherAttributes?: ProvAttributes,
  ): ProvAgent {
    return this.newRecord(
      PROV_AGENT,
      identifier,
      undefined,
      otherAttributes,
    );
  }

  /** Creates a new collection entity (`model.py:2369`). */
  collection(
    identifier: QualifiedNameCandidate,
    otherAttributes?: ProvAttributes,
  ): ProvEntity {
    const record = this.entity(identifier, otherAttributes);
    record.addAssertedType(PROV_COLLECTION);
    return record;
  }

  // ── Relation builders (camelCase primary) ─────────────────────────────────

  /** `wasGeneratedBy` — an entity was generated by an activity (`model.py:1818`). */
  wasGeneratedBy(
    entity: EntityRef,
    activity?: ActivityRef,
    time?: DateLike,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvGeneration {
    return this.newRecord(
      PROV_GENERATION,
      identifier ?? null,
      [
        [PROV_ATTR_ENTITY, entity],
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_TIME, ensureDateTime(time)],
      ],
      otherAttributes,
    );
  }

  /** `used` — an activity used an entity (`model.py:1851`). */
  used(
    activity: ActivityRef,
    entity?: EntityRef,
    time?: DateLike,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvUsage {
    return this.newRecord(
      PROV_USAGE,
      identifier ?? null,
      [
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_ENTITY, entity],
        [PROV_ATTR_TIME, ensureDateTime(time)],
      ],
      otherAttributes,
    );
  }

  /** `wasInformedBy` — an activity was informed by another (`model.py:1991`). */
  wasInformedBy(
    informed: ActivityRef,
    informant: ActivityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvCommunication {
    return this.newRecord(
      PROV_COMMUNICATION,
      identifier ?? null,
      [
        [PROV_ATTR_INFORMED, informed],
        [PROV_ATTR_INFORMANT, informant],
      ],
      otherAttributes,
    );
  }

  /** `wasStartedBy` — an activity was started by a trigger (`model.py:1884`). */
  wasStartedBy(
    activity: ActivityRef,
    trigger?: EntityRef,
    starter?: ActivityRef,
    time?: DateLike,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvStart {
    return this.newRecord(
      PROV_START,
      identifier ?? null,
      [
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_TRIGGER, trigger],
        [PROV_ATTR_STARTER, starter],
        [PROV_ATTR_TIME, ensureDateTime(time)],
      ],
      otherAttributes,
    );
  }

  /** `wasEndedBy` — an activity was ended by a trigger (`model.py:1921`). */
  wasEndedBy(
    activity: ActivityRef,
    trigger?: EntityRef,
    ender?: ActivityRef,
    time?: DateLike,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvEnd {
    return this.newRecord(
      PROV_END,
      identifier ?? null,
      [
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_TRIGGER, trigger],
        [PROV_ATTR_ENDER, ender],
        [PROV_ATTR_TIME, ensureDateTime(time)],
      ],
      otherAttributes,
    );
  }

  /** `wasInvalidatedBy` — an entity was invalidated by an activity (`model.py:1958`). */
  wasInvalidatedBy(
    entity: EntityRef,
    activity?: ActivityRef,
    time?: DateLike,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvInvalidation {
    return this.newRecord(
      PROV_INVALIDATION,
      identifier ?? null,
      [
        [PROV_ATTR_ENTITY, entity],
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_TIME, ensureDateTime(time)],
      ],
      otherAttributes,
    );
  }

  /** `wasAttributedTo` — an entity was attributed to an agent (`model.py:2032`). */
  wasAttributedTo(
    entity: EntityRef,
    agent: AgentRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvAttribution {
    return this.newRecord(
      PROV_ATTRIBUTION,
      identifier ?? null,
      [
        [PROV_ATTR_ENTITY, entity],
        [PROV_ATTR_AGENT, agent],
      ],
      otherAttributes,
    );
  }

  /** `wasAssociatedWith` — an activity was associated with an agent (`model.py:2061`). */
  wasAssociatedWith(
    activity: ActivityRef,
    agent?: AgentRef,
    plan?: EntityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvAssociation {
    return this.newRecord(
      PROV_ASSOCIATION,
      identifier ?? null,
      [
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_AGENT, agent],
        [PROV_ATTR_PLAN, plan],
      ],
      otherAttributes,
    );
  }

  /** `actedOnBehalfOf` — an agent delegated to another (`model.py:2093`). */
  actedOnBehalfOf(
    delegate: AgentRef,
    responsible: AgentRef,
    activity?: ActivityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvDelegation {
    return this.newRecord(
      PROV_DELEGATION,
      identifier ?? null,
      [
        [PROV_ATTR_DELEGATE, delegate],
        [PROV_ATTR_RESPONSIBLE, responsible],
        [PROV_ATTR_ACTIVITY, activity],
      ],
      otherAttributes,
    );
  }

  /** `wasInfluencedBy` — generic influence between two things (`model.py:2125`). */
  wasInfluencedBy(
    influencee: EntityRef,
    influencer: EntityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvInfluence {
    return this.newRecord(
      PROV_INFLUENCE,
      identifier ?? null,
      [
        [PROV_ATTR_INFLUENCEE, influencee],
        [PROV_ATTR_INFLUENCER, influencer],
      ],
      otherAttributes,
    );
  }

  /** `wasDerivedFrom` — one entity derived from another (`model.py:2154`). */
  wasDerivedFrom(
    generatedEntity: EntityRef,
    usedEntity: EntityRef,
    activity?: ActivityRef,
    generation?: EntityRef,
    usage?: EntityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvDerivation {
    return this.newRecord(
      PROV_DERIVATION,
      identifier ?? null,
      [
        [PROV_ATTR_GENERATED_ENTITY, generatedEntity],
        [PROV_ATTR_USED_ENTITY, usedEntity],
        [PROV_ATTR_ACTIVITY, activity],
        [PROV_ATTR_GENERATION, generation],
        [PROV_ATTR_USAGE, usage],
      ],
      otherAttributes,
    );
  }

  /** `wasRevisionOf` — a derivation asserting `prov:Revision` (`model.py:2191`). */
  wasRevisionOf(
    generatedEntity: EntityRef,
    usedEntity: EntityRef,
    activity?: ActivityRef,
    generation?: EntityRef,
    usage?: EntityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvDerivation {
    const record = this.wasDerivedFrom(
      generatedEntity,
      usedEntity,
      activity,
      generation,
      usage,
      identifier,
      otherAttributes,
    );
    record.addAssertedType(PROV_REVISION);
    return record;
  }

  /** `wasQuotedFrom` — a derivation asserting `prov:Quotation` (`model.py:2229`). */
  wasQuotedFrom(
    generatedEntity: EntityRef,
    usedEntity: EntityRef,
    activity?: ActivityRef,
    generation?: EntityRef,
    usage?: EntityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvDerivation {
    const record = this.wasDerivedFrom(
      generatedEntity,
      usedEntity,
      activity,
      generation,
      usage,
      identifier,
      otherAttributes,
    );
    record.addAssertedType(PROV_QUOTATION);
    return record;
  }

  /** `hadPrimarySource` — a derivation asserting `prov:PrimarySource` (`model.py:2267`). */
  hadPrimarySource(
    generatedEntity: EntityRef,
    usedEntity: EntityRef,
    activity?: ActivityRef,
    generation?: EntityRef,
    usage?: EntityRef,
    identifier?: QualifiedNameCandidate | null,
    otherAttributes?: ProvAttributes,
  ): ProvDerivation {
    const record = this.wasDerivedFrom(
      generatedEntity,
      usedEntity,
      activity,
      generation,
      usage,
      identifier,
      otherAttributes,
    );
    record.addAssertedType(PROV_PRIMARY_SOURCE);
    return record;
  }

  /** `specializationOf` — a specific entity specializes a general one (`model.py:2306`). */
  specializationOf(
    specificEntity: EntityRef,
    generalEntity: EntityRef,
  ): ProvSpecialization {
    return this.newRecord(PROV_SPECIALIZATION, null, [
      [PROV_ATTR_SPECIFIC_ENTITY, specificEntity],
      [PROV_ATTR_GENERAL_ENTITY, generalEntity],
    ]);
  }

  /** `alternateOf` — two entities are alternates (`model.py:2327`). */
  alternateOf(alternate1: EntityRef, alternate2: EntityRef): ProvAlternate {
    return this.newRecord(PROV_ALTERNATE, null, [
      [PROV_ATTR_ALTERNATE1, alternate1],
      [PROV_ATTR_ALTERNATE2, alternate2],
    ]);
  }

  /** `mentionOf` — a specialization within a bundle (`model.py:2346`). */
  mentionOf(
    specificEntity: EntityRef,
    generalEntity: EntityRef,
    bundle: EntityRef,
  ): ProvMention {
    return this.newRecord(PROV_MENTION, null, [
      [PROV_ATTR_SPECIFIC_ENTITY, specificEntity],
      [PROV_ATTR_GENERAL_ENTITY, generalEntity],
      [PROV_ATTR_BUNDLE, bundle],
    ]);
  }

  /** `hadMember` — an entity is a member of a collection (`model.py:2385`). */
  hadMember(collection: EntityRef, entity: EntityRef): ProvMembership {
    return this.newRecord(PROV_MEMBERSHIP, null, [
      [PROV_ATTR_COLLECTION, collection],
      [PROV_ATTR_ENTITY, entity],
    ]);
  }

  // ── Descriptive aliases (Python's primary names) ──────────────────────────
  /** Alias of {@link wasGeneratedBy}. */
  generation = this.wasGeneratedBy;
  /** Alias of {@link used}. */
  usage = this.used;
  /** Alias of {@link wasInformedBy}. */
  communication = this.wasInformedBy;
  /** Alias of {@link wasStartedBy}. */
  start = this.wasStartedBy;
  /** Alias of {@link wasEndedBy}. */
  end = this.wasEndedBy;
  /** Alias of {@link wasInvalidatedBy}. */
  invalidation = this.wasInvalidatedBy;
  /** Alias of {@link wasAttributedTo}. */
  attribution = this.wasAttributedTo;
  /** Alias of {@link wasAssociatedWith}. */
  association = this.wasAssociatedWith;
  /** Alias of {@link actedOnBehalfOf}. */
  delegation = this.actedOnBehalfOf;
  /** Alias of {@link wasInfluencedBy}. */
  influence = this.wasInfluencedBy;
  /** Alias of {@link wasDerivedFrom}. */
  derivation = this.wasDerivedFrom;
  /** Alias of {@link wasRevisionOf}. */
  revision = this.wasRevisionOf;
  /** Alias of {@link wasQuotedFrom}. */
  quotation = this.wasQuotedFrom;
  /** Alias of {@link hadPrimarySource}. */
  primarySource = this.hadPrimarySource;
  /** Alias of {@link specializationOf}. */
  specialization = this.specializationOf;
  /** Alias of {@link alternateOf}. */
  alternate = this.alternateOf;
  /** Alias of {@link mentionOf}. */
  mention = this.mentionOf;
  /** Alias of {@link hadMember}. */
  membership = this.hadMember;
}
