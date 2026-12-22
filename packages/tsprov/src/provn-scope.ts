// How a name is written in the PROV-N text of one document or bundle.
//
// Escapes alone cannot make every name readable: PROV-N does not predeclare `xsi`, a bare
// name that starts with `//` is a comment, and a prefix can be bound to another IRI by the
// time the text is written. One object therefore owns both the spelling of each name and the
// declarations of the header, so that the two cannot disagree. Python refuses such names at
// creation (prov 3.3.1, `identifier.py`); tsprov accepts them, so the writer must cope.

import { DateTime } from "luxon";

import { PROV, XSD } from "./constants.js";
import { ProvException } from "./error.js";
import { Identifier, Namespace, QualifiedName } from "./identifier.js";
import { Literal } from "./literal.js";
import type { AttrValue } from "./value.js";

// The character classes of the PROV-N grammar (https://www.w3.org/TR/prov-n/#grammar-notes),
// spelled as code points because the glyphs at the range ends look alike.
const NAME_START =
  "A-Za-z\\u{C0}-\\u{D6}\\u{D8}-\\u{F6}\\u{F8}-\\u{2FF}\\u{370}-\\u{37D}\\u{37F}-\\u{1FFF}" +
  "\\u{200C}-\\u{200D}\\u{2070}-\\u{218F}\\u{2C00}-\\u{2FEF}\\u{3001}-\\u{D7FF}" +
  "\\u{F900}-\\u{FDCF}\\u{FDF0}-\\u{FFFD}\\u{10000}-\\u{EFFFF}";
const COMBINING = "\\u{B7}\\u{300}-\\u{36F}\\u{203F}-\\u{2040}";
const NAME_CHARS = `${NAME_START}_0-9${COMBINING}\\-`;

const PREFIX = new RegExp(
  `^[${NAME_START}](?:[${NAME_CHARS}.]*[${NAME_CHARS}])?$`,
  "u",
);
/** A local part that PROV-N can hold, given backslash escapes. */
const LOCAL_PART = new RegExp(
  `^(?![${COMBINING}])(?:[${NAME_CHARS}.\\/@~&+*?#$!='(),:;\\[\\]]|%[0-9A-Fa-f]{2})*$`,
  "u",
);
/** What a name without a prefix cannot be: nothing at all, or the start of a comment. */
const BARE_UNREADABLE = /^(?:$|\/[/*])/;
const IRI_FORBIDDEN = /[<>"{}|^`\\\u0000-\u0020\p{Surrogate}]/u;
const LANGTAG = /^[A-Za-z]+(?:-[A-Za-z0-9]+)*$/;
const LONE_SURROGATE = /\p{Surrogate}/u;

/** The prefixes that a PROV-N reader knows without a declaration. */
const PREDECLARED: ReadonlyMap<string, string> = new Map(
  [PROV, XSD].map((ns) => [ns.prefix, ns.uri]),
);

/** Spells the names of one container and collects the declarations that they need. */
export class ProvNScope {
  /** prefix → namespace IRI, as the header of this container declares them. */
  private readonly declared = new Map<string, string>();
  /** namespace IRI → the fresh prefix that this scope made for it. */
  private readonly fresh = new Map<string, string>();
  private freshCount = 0;

  /**
   * @param namespaces The namespaces that the container declares, the default one included.
   * @param parent     The scope of the enclosing document, if any.
   */
  constructor(
    namespaces: Iterable<Namespace>,
    private readonly parent?: ProvNScope,
  ) {
    for (const { prefix, uri } of namespaces) {
      // A declaration that PROV-N cannot hold would break the whole text. No value is lost
      // without it: `spell` decides again for each name that needs it.
      if ((prefix === "" || PREFIX.test(prefix)) && !IRI_FORBIDDEN.test(uri)) {
        this.declared.set(prefix, uri);
      }
    }
  }

  /** The IRI that a reader binds `prefix` to in this scope. */
  private lookup(prefix: string): string | undefined {
    return (
      this.declared.get(prefix) ??
      (this.parent ? this.parent.lookup(prefix) : PREDECLARED.get(prefix))
    );
  }

  /**
   * Returns `name` in a form that reads back as the same IRI in this scope.
   *
   * @throws {ProvException} If no namespace IRI that PROV-N can declare leads to the name.
   */
  readonly spell = (name: QualifiedName): string => {
    const { prefix, uri } = name.namespace;
    const local = name.localpart;
    const writable = LOCAL_PART.test(local);
    if (writable && (prefix === "" ? !BARE_UNREADABLE.test(local) : PREFIX.test(prefix))) {
      if (this.lookup(prefix) === undefined) {
        this.declare(prefix, uri, name);
      }
      if (this.lookup(prefix) === uri) {
        return name.provnBareRepresentation();
      }
    }
    // `prefix:` with an empty local part is a legal name, and an IRI can hold characters that a
    // local part cannot (`€`, a bare `%`), so the whole IRI can stand as the namespace.
    return writable
      ? new QualifiedName(new Namespace(this.freshPrefix(uri, name), uri), local).provnBareRepresentation()
      : `${this.freshPrefix(name.uri, name)}:`;
  };

  private freshPrefix(uri: string, name: QualifiedName): string {
    let prefix = this.fresh.get(uri);
    if (prefix === undefined) {
      do {
        this.freshCount += 1;
        prefix = `ns${this.freshCount}`;
      } while (this.lookup(prefix) !== undefined);
      this.declare(prefix, uri, name);
      this.fresh.set(uri, prefix);
    }
    return prefix;
  }

  private declare(prefix: string, uri: string, name: QualifiedName): void {
    if (IRI_FORBIDDEN.test(uri)) {
      throw new ProvException(
        `PROV-N cannot write the name <${name.uri}>: an IRI cannot contain a space, ` +
          'a control character, a lone surrogate, or one of <>"{}|^`\\',
      );
    }
    this.declared.set(prefix, uri);
  }

  /** The declarations of the header. The grammar requires the default namespace to come first. */
  declarations(): string[] {
    const lines: string[] = [];
    for (const [prefix, uri] of this.declared) {
      if (prefix === "") {
        lines.unshift(`default <${uri}>`);
      } else {
        lines.push(`prefix ${prefix} <${uri}>`);
      }
    }
    return lines;
  }
}

/**
 * Refuses a value that has no PROV-N text. {@link ProvNScope.spell} does the same for names.
 *
 * @param attribute The attribute, for the message.
 * @param value     The value.
 * @throws {ProvException} If a reader would reject the value or get another one.
 */
export function assertWritable(attribute: QualifiedName, value: AttrValue): void {
  const reason = unwritableReason(value);
  if (reason !== null) {
    throw new ProvException(
      `PROV-N cannot write a value of ${String(attribute)}: ${reason}`,
    );
  }
}

/** Why `value` has no PROV-N text, or `null` when it has one. */
function unwritableReason(value: AttrValue): string | null {
  if (value instanceof DateTime) {
    return value.isValid ? null : "the time is not valid";
  }
  if (value instanceof Literal && value.langtag && !LANGTAG.test(value.langtag)) {
    return `${JSON.stringify(value.langtag)} is not a language tag`;
  }
  const text =
    value instanceof Literal
      ? value.value
      : value instanceof Identifier
        ? value.uri
        : String(value);
  return LONE_SURROGATE.test(text) ? "the text holds a lone surrogate" : null;
}
