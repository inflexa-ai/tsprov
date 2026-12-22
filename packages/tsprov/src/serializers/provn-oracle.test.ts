// Python prov 3.3.1 read each text below and gave the values that the stored files hold
// (`scripts/provn-oracle/`). The same bytes give the same values, so CI needs no Python.

import { test, expect, describe } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ProvDocument } from "../document.js";
import corpus from "../../scripts/provn-oracle/corpus.json";
import {
  oracleDocuments,
  type ReadEntity,
} from "../../scripts/provn-oracle/documents.js";
import generated from "../../scripts/provn-oracle/generated.json";
import "./json.js";

const CORPUS_DIR = join(
  import.meta.dir,
  "../../../../reference/prov/src/prov/tests/json",
);
const DOUBLE = "http://www.w3.org/2001/XMLSchema#double";

/** Orders the entities and attributes, and gives a double the text of JavaScript (`1e-7`, not `1e-07`). */
function canonical(entities: readonly ReadEntity[]): string[] {
  return entities
    .map(([bundle, id, attributes]) =>
      JSON.stringify([
        bundle,
        id,
        attributes
          .map(([name, [type, text, ...langtag]]) =>
            JSON.stringify([
              name,
              type,
              type === DOUBLE && Number.isFinite(Number(text))
                ? String(Number(text))
                : text,
              ...langtag,
            ]),
          )
          .sort(),
      ]),
    )
    .sort();
}

describe("Python prov 3.3.1 reads the generated documents", () => {
  for (const [name, { document, expected }] of Object.entries(oracleDocuments())) {
    test(name, () => {
      // The cast types the JSON: `read.py` writes `ReadEntity` rows, and a wrong row fails below.
      const stored = (
        generated as unknown as Record<string, { text: string[]; read: ReadEntity[] }>
      )[name]!;
      expect(canonical(stored.read)).toEqual(canonical(expected));
      expect(document.getProvN().split("\n")).toEqual(stored.text);
    });
  }
});

describe("Python prov 3.3.1 reads the corpus", () => {
  for (const [file, { sha256 }] of Object.entries(corpus)) {
    test(file, () => {
      const document = ProvDocument.deserialize(
        readFileSync(join(CORPUS_DIR, file), "utf8"),
      );
      expect(createHash("sha256").update(document.getProvN()).digest("hex")).toBe(
        sha256,
      );
    });
  }
});
