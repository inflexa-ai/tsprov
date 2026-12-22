"""Reads the PROV-N text of tsprov with Python prov, and stores what it read.

``write.ts`` gives the command. The stored files are the oracle of
``provn-oracle.test.ts``: CI never runs Python. For the corpus, each document is
compared with what Python reads from the original PROV-JSON. A difference that
``one_number_type`` does not explain stops the run, so nothing is stored.
"""

import datetime
import hashlib
import json
import sys
from importlib.metadata import version
from pathlib import Path

from prov.constants import PROV_QUALIFIEDNAME, XSD_INT, XSD_LONG
from prov.identifier import Identifier, QualifiedName
from prov.model import Literal, ProvDocument
from prov.model._values import python_value_form

XSD = "http://www.w3.org/2001/XMLSchema#"


def read_value(value):
    """[datatype IRI, text] or [datatype IRI, text, language tag]."""
    if isinstance(value, QualifiedName):
        return [PROV_QUALIFIEDNAME.uri, value.uri]
    if isinstance(value, Identifier):
        return [XSD + "anyURI", value.uri]
    if isinstance(value, Literal):
        tag = [value.langtag] if value.langtag else []
        return [value.datatype.uri, value.value, *tag]
    text, datatype = python_value_form(value)
    return [datatype.uri, text]


def statements(document, normalize=lambda value: value):
    """Every record as [bundle, type, id, sorted attributes], sorted."""
    rows = []
    for container in [document, *document.bundles]:
        bundle = None if container is document else container.identifier.uri
        for record in container.records:
            # Normalized values of one attribute can be equal; a record holds one of them.
            pairs = {
                json.dumps([a.uri, read_value(normalize(v))])
                for a, v in record.attributes
            }
            attributes = [json.loads(pair) for pair in sorted(pairs)]
            identifier = record.identifier.uri if record.identifier else None
            rows.append([bundle, record.get_type().uri, identifier, attributes])
    return sorted(rows, key=json.dumps)


def one_number_type(value):
    """D5: a whole number has no datatype of its own in JavaScript, so its range
    gives the datatype."""
    if isinstance(value, Literal) and value.datatype in (XSD_INT, XSD_LONG):
        return int(value.value)
    return value


def main():
    if version("prov") != "3.3.1":
        sys.exit("the oracle is prov 3.3.1")
    written = json.load(sys.stdin)
    here = Path(__file__).parent

    corpus, unexplained = {}, []
    for file, text in written["corpus"].items():
        original = ProvDocument.deserialize(str(Path(written["corpusDirectory"], file)))
        read = statements(ProvDocument.deserialize(content=text, format="provn"))
        equal = statements(original) == read
        if not equal and statements(original, one_number_type) != read:
            unexplained.append(file)
        digest = hashlib.sha256(text.encode()).hexdigest()
        corpus[file] = {"sha256": digest, "differences": [] if equal else ["D5"]}
    if unexplained:
        sys.exit(f"unexplained differences: {unexplained}")

    generated = {}
    for name, text in written["generated"].items():
        read = statements(ProvDocument.deserialize(content=text, format="provn"))
        entities = [[bundle, uri, attributes] for bundle, _, uri, attributes in read]
        generated[name] = {"text": text.split("\n"), "read": entities}

    store(here / "corpus.json", {f: json.dumps(row) for f, row in corpus.items()})
    store(
        here / "generated.json",
        {
            name: "{" + ", ".join(f'"{key}": {rows(value)}' for key, value in entry.items()) + "}"
            for name, entry in generated.items()
        },
    )


def rows(values):
    """A JSON array with one element on each line, so that a change has a small diff."""
    return "[\n" + ",\n".join(json.dumps(value) for value in values) + "\n]"


def store(path, entries):
    """Writes a JSON object whose values are JSON text already."""
    body = ",\n".join(f"{json.dumps(name)}: {text}" for name, text in entries.items())
    path.write_text("{\n" + body + "\n}\n", encoding="utf-8")
    print(f"{path.name}: {len(entries)} documents")


if __name__ == "__main__":
    main()
