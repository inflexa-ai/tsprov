// Post-build smoke test: the packed tarball must actually *execute*, round-trip, and
// typecheck for a consumer, under BOTH module systems Node resolves it with.
//
// A type-correct package is not necessarily a runnable one: a bundler tree-shake
// can drop the implementation or the serializers' import-time
// `registerSerializer(...)` side effects, leaving complete `.d.ts` over a bundle
// that throws on import. A runnable `dist/` is not necessarily a shipped one either:
// `files` and `exports` decide what a consumer gets. This script therefore packs the
// library, unpacks the tarball as `node_modules/@inflexa-ai/tsprov` of a temporary
// consumer, and loads each entry point by package name. It exits non-zero on any
// failure so that `prepublishOnly` (and the CI smoke step) refuse to publish a broken
// build.
//
// It runs under `node` on purpose: Node's ESM/CJS resolution is stricter than
// Bun's, and it is the runtime our consumers actually use.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
// node:fs (not Bun.file) on purpose: this script runs under `node` (see above).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import vm from "node:vm";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Runs a command and puts its output into the error when it fails. */
function run(command, args, cwd) {
  try {
    execFileSync(command, args, { cwd, encoding: "utf8", stdio: "pipe" });
  } catch (err) {
    throw new Error(`${command} ${args.join(" ")} failed:\n${err.stdout ?? ""}${err.stderr ?? ""}`, { cause: err });
  }
}

/**
 * Installs the packed library into `consumer`, with the dependencies that its manifest
 * names and no other package. They are links to the workspace copies, so the check needs no
 * network.
 */
function installTarball(consumer) {
  const installed = join(consumer, "node_modules", "@inflexa-ai", "tsprov");
  mkdirSync(installed, { recursive: true });
  // `bun pm pack` and not `npm pack`: under `npm publish --dry-run` the inherited
  // npm_config_dry_run makes a nested `npm pack` write no tarball.
  run("bun", ["pm", "pack", "--ignore-scripts", "--destination", consumer], packageDir);
  const tarball = readdirSync(consumer).find((name) => name.endsWith(".tgz"));
  if (tarball === undefined) throw new Error("bun pm pack wrote no tarball");
  run("tar", ["-xzf", join(consumer, tarball), "-C", installed, "--strip-components=1"], consumer);
  mkdirSync(join(consumer, "node_modules", "@types"));
  const { dependencies } = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  for (const dependency of Object.keys(dependencies)) {
    symlinkSync(join(packageDir, "node_modules", dependency), join(consumer, "node_modules", dependency), "dir");
  }
  return installed;
}

/**
 * Checks that the tarball holds each file that the `exports` map names. `tsc` cannot
 * show a missing CommonJS declaration: it falls back to the ES module declarations.
 */
function exportsSmoke(installed) {
  const collect = (node) => (typeof node === "string" ? [node] : Object.values(node).flatMap(collect));
  const targets = collect(JSON.parse(readFileSync(join(installed, "package.json"), "utf8")).exports);
  const missing = targets.filter((target) => !existsSync(join(installed, target)));
  if (missing.length > 0) throw new Error(`the tarball does not hold ${missing.join(", ")}`);
  console.log(`  ok  exports map  (${targets.length} targets)`);
}

// The type-only exports have no runtime trace, so a removed one shows only in `tsc`.
const CORE_TYPES = [
  "ActivityRef",
  "AgentRef",
  "AttrKey",
  "AttrValue",
  "AttributeValue",
  "BuiltinProvFormat",
  "DateLike",
  "DeserializeOptions",
  "EntityRef",
  "FormalAttributeConflictPolicy",
  "NamespaceCollection",
  "ProvAttributes",
  "ProvFormat",
  "QNameString",
  "QualifiedNameCandidate",
  "RecordBundle",
  "RecordClass",
  "RecordCtor",
  "RecordInstance",
  "RecordTypeQName",
  "SerializeOptions",
  "Serializer",
  "UnifiedOptions",
  "WarningHandler",
];
const GRAPH_TYPES = [
  "AttributePredicate",
  "ClosurePolicy",
  "FlatNodeKind",
  "FrontierEntry",
  "GraphEdge",
  "GraphNode",
  "LineageDirection",
  "LineageDocument",
  "LineageFlatEdge",
  "LineageFlatGraph",
  "LineageFlatNode",
  "LineageOptions",
  "LineagePath",
  "LineagePathsOptions",
  "LineagePathsResult",
  "LineageResult",
  "LineageRoot",
  "PathOrientation",
  "RecordSelector",
  "RelationProfile",
  "Resolution",
  "SkipReason",
  "SkippedRelation",
  "ToProvDocumentOptions",
  "UniqueResolution",
  "WalkDirection",
];

// The TypeScript versions of the consumers. The library builds with the first one.
const CONSUMER_COMPILERS = ["typescript", "typescript-6", "typescript-5"];

/**
 * Typechecks a consumer of each entry point through `import` and through `require`, with
 * each compiler. `skipLibCheck: false` makes `tsc` examine the shipped declarations too, and
 * `lib` has no DOM, because a consumer can have none.
 */
function typecheckSmoke(consumer) {
  const source = `
import type { ${CORE_TYPES.join(", ")} } from "@inflexa-ai/tsprov";
import type { ${GRAPH_TYPES.join(", ")} } from "@inflexa-ai/tsprov/graph";
import { ProvDocument, QualifiedName, type ProvEntity } from "@inflexa-ai/tsprov";
import { lineage, provToGraph } from "@inflexa-ai/tsprov/graph";
const doc: ProvDocument = new ProvDocument();
doc.addNamespace("ex", "http://example.org/");
const entity: ProvEntity = doc.entity("ex:e1");
export const label: string = entity.label;
export const values: AttrValue[] = entity.getAttribute("prov:type");
export const name: QualifiedName | null = doc.validQualifiedName("ex:e1");
export const walk: LineageResult = lineage(provToGraph(doc), "ex:e1");
// @ts-expect-error A declaration that degrades to \`any\` would accept this.
export const wrong: number = doc.serialize("json");
`;
  writeFileSync(join(consumer, "consumer.mts"), source);
  writeFileSync(join(consumer, "consumer.cts"), source);
  const flags = ["--noEmit", "--strict", "--skipLibCheck", "false", "--target", "ESNext", "--lib", "ESNext"];
  for (const compiler of CONSUMER_COMPILERS) {
    const root = join(packageDir, "node_modules", compiler);
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    for (const [module, resolution] of [["nodenext", "nodenext"], ["preserve", "bundler"]]) {
      const args = [...flags, "--module", module, "--moduleResolution", resolution, "consumer.mts", "consumer.cts"];
      run(process.execPath, [join(root, "bin", "tsc"), ...args], consumer);
      console.log(`  ok  tsc ${version}  --moduleResolution ${resolution}  (import + require)`);
    }
  }
}

/**
 * Drive a full author → serialize(both formats) → deserialize → equals cycle.
 * `serialize("json")` is the default format and lives or dies on the JSON
 * serializer's import-time `registerSerializer("json", …)` having survived into the
 * build — exactly the side effect a `"sideEffects": false` tree-shake would drop.
 */
function roundtrip(ProvDocument, label) {
  const doc = new ProvDocument();
  doc.addNamespace("ex", "http://example.org/");
  doc.entity("ex:e1", { "ex:foo": "bar" });
  doc.activity("ex:a1");
  const json = doc.serialize("json");
  const provn = doc.serialize("provn");
  if (!json.length || !provn.length) {
    throw new Error(`${label}: empty serialization (json=${json.length} provn=${provn.length})`);
  }
  const back = ProvDocument.deserialize(json, "json");
  if (!back.equals(doc)) throw new Error(`${label}: deserialize → equals round-trip failed`);
  console.log(`  ok  ${label}  (json=${json.length}B, provn=${provn.length}B, round-trip equal)`);
}

/**
 * Drive the `./graph` subpath: the same tree-shake / side-effect risks apply to a
 * second entry point, and the graph module must resolve `../document.js` etc. to
 * the SAME built module instances the root entry uses (else `instanceof` breaks).
 * Builds a doc with the root `ProvDocument`, converts it, and checks the
 * lossless round-trip against the flattened+unified transform.
 */
function graphSmoke(ProvDocument, graph, label) {
  if ([graph.ProvGraph, graph.provToGraph, graph.graphToProv].some((name) => typeof name !== "function")) {
    throw new Error(`${label}: ProvGraph/provToGraph/graphToProv export missing`);
  }
  const doc = new ProvDocument();
  doc.addNamespace("ex", "http://example.org/");
  doc.entity("ex:e1");
  doc.activity("ex:a1");
  doc.wasGeneratedBy("ex:e1", "ex:a1");
  const g = graph.provToGraph(doc);
  if (g.nodes.length !== 2) throw new Error(`${label}: expected 2 nodes, got ${g.nodes.length}`);
  if (g.edges.length !== 1) throw new Error(`${label}: expected 1 edge, got ${g.edges.length}`);
  const back = graph.graphToProv(g);
  if (!back.equals(doc.flattened().unified())) {
    throw new Error(`${label}: graphToProv(provToGraph(doc)) round-trip failed`);
  }
  console.log(`  ok  ${label}  (nodes=${g.nodes.length}, edges=${g.edges.length}, round-trip equal)`);
}

/**
 * Drive the browser artifact under its consumer's actual constraint: a classic
 * `<script src>` on a `file://` page — no module system, no `require`, no Node
 * globals. A bare `vm` context is the closest Node approximation: `new vm.Script`
 * parses classic-script source (an `import`/`export` statement is a SyntaxError
 * there, so execution alone proves the bundle is a classic script), and an empty
 * contextified sandbox proves the bundle resolves nothing at load time and leaks
 * exactly the one intended global. The surface assertions pin the flat core+graph
 * merge — they also go red if a future graph export ever shadows a core name.
 */
function browserSmoke(bundlePath) {
  const source = readFileSync(bundlePath, "utf8");

  // The linked source map is part of the published contract; assert it here so a
  // bundler-flag regression (the `--outfile`+`--sourcemap` combination already
  // misbehaves on Bun 1.3.14) cannot ship a map-less or dangling-link artifact.
  if (!source.includes("//# sourceMappingURL=tsprov.min.js.map")) {
    throw new Error("browser bundle: missing sourceMappingURL link to tsprov.min.js.map");
  }
  readFileSync(`${bundlePath}.map`); // throws if the linked map is absent

  const sandbox = {};
  vm.createContext(sandbox);
  new vm.Script(source, { filename: "tsprov.min.js" }).runInContext(sandbox);

  const globals = Object.keys(sandbox);
  if (globals.length !== 1 || globals[0] !== "tsprov") {
    throw new Error(
      `browser bundle: expected exactly one new global "tsprov", got [${globals.join(", ")}]`,
    );
  }
  const t = sandbox.tsprov;
  const walkSurface = ["read", "ProvGraph", "provToGraph", "resolve", "resolveUnique", "lineage"];
  for (const name of walkSurface) {
    if (typeof t[name] !== "function") {
      throw new Error(`browser bundle: walk-surface export "${name}" missing or not a function`);
    }
  }

  // Same author → serialize → read cycle as `roundtrip`, but through the global:
  // it lives or dies on the serializers' import-time registration surviving the
  // bundler's minified IIFE output.
  const doc = new t.ProvDocument();
  doc.addNamespace("ex", "http://example.org/");
  doc.entity("ex:e1");
  doc.activity("ex:a1");
  doc.wasGeneratedBy("ex:e1", "ex:a1");
  const json = doc.serialize("json");
  const provn = doc.serialize("provn");
  if (!json.length || !provn.length) {
    throw new Error(`browser bundle: empty serialization (json=${json.length} provn=${provn.length})`);
  }
  const back = t.read(json, "json");
  if (!back.equals(doc)) throw new Error("browser bundle: read → equals round-trip failed");

  // The consumer's walk: document → graph → lineage from the entity.
  const g = t.provToGraph(doc);
  if (g.nodes.length !== 2 || g.edges.length !== 1) {
    throw new Error(`browser bundle: expected 2 nodes / 1 edge, got ${g.nodes.length}/${g.edges.length}`);
  }
  const lin = t.lineage(g, "ex:e1");
  if (lin.nodes.length !== 2) {
    throw new Error(`browser bundle: lineage from ex:e1 expected 2 nodes, got ${lin.nodes.length}`);
  }
  console.log(
    `  ok  IIFE dist/browser/tsprov.min.js  (global=tsprov, round-trip equal, lineage nodes=${lin.nodes.length})`,
  );
}

const consumer = mkdtempSync(join(tmpdir(), "tsprov-smoke-"));
try {
  console.log("smoke: validating the packed tarball under node…");
  const installed = installTarball(consumer);
  exportsSmoke(installed);

  // `import` condition. The module sits in the consumer, so Node resolves the bare
  // specifiers there. The root module supplies `ProvDocument` to the graph check, so the
  // document and the graph share the same built class instances.
  const entry = join(consumer, "entry.mjs");
  writeFileSync(
    entry,
    'export * as core from "@inflexa-ai/tsprov";\nexport * as graph from "@inflexa-ai/tsprov/graph";\n',
  );
  const esm = await import(pathToFileURL(entry).href);
  roundtrip(esm.core.ProvDocument, 'import "@inflexa-ai/tsprov"');
  graphSmoke(esm.core.ProvDocument, esm.graph, 'import "@inflexa-ai/tsprov/graph"');

  // `require` condition.
  const require = createRequire(entry);
  const cjs = require("@inflexa-ai/tsprov");
  if (cjs.ProvDocument === esm.core.ProvDocument) {
    throw new Error("require() gave the ES module build, not the CommonJS build");
  }
  roundtrip(cjs.ProvDocument, 'require("@inflexa-ai/tsprov")');
  graphSmoke(cjs.ProvDocument, require("@inflexa-ai/tsprov/graph"), 'require("@inflexa-ai/tsprov/graph")');

  // The browser artifact — classic-script semantics, no module system at all.
  browserSmoke(join(installed, "dist", "browser", "tsprov.min.js"));

  typecheckSmoke(consumer);

  console.log("smoke: OK — the tarball loads, round-trips, and typechecks.");
} catch (err) {
  console.error("smoke: FAILED —", err?.stack ?? err);
  process.exitCode = 1;
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
