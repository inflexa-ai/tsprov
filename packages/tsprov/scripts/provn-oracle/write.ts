// Writes the PROV-N text of the corpus and of the generated documents to stdout, for `read.py`.
//
//   bun scripts/provn-oracle/write.ts | uv run --no-project --with prov==3.3.1 scripts/provn-oracle/read.py
//
// Run it in packages/tsprov after `bun run bootstrap`, when the PROV-N text changes on purpose.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ProvDocument } from "../../src/document.js";
import "../../src/serializers/json.js";
import { oracleDocuments } from "./documents.js";

const corpus = join(import.meta.dir, "../../../../reference/prov/src/prov/tests/json");
process.stdout.write(
  JSON.stringify({
    corpusDirectory: corpus,
    corpus: Object.fromEntries(
      readdirSync(corpus)
        .filter((file) => file.endsWith(".json"))
        .sort()
        .map((file) => [
          file,
          ProvDocument.deserialize(readFileSync(join(corpus, file), "utf8")).getProvN(),
        ]),
    ),
    generated: Object.fromEntries(
      Object.entries(oracleDocuments()).map(([name, { document }]) => [name, document.getProvN()]),
    ),
  }),
);
