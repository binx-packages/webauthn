#!/usr/bin/env python3
"""Writes tests/data/spec.txt from the test vectors of the specification's source:

  https://raw.githubusercontent.com/w3c/webauthn/main/index.bs

  python3 -I tools/make_testdata.py index.bs
"""
import os
import re
import sys

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tests/data", "spec.txt")
text = open(sys.argv[1], encoding="utf-8").read()
text = text[text.index("{#sctn-test-vectors-attestation-root-cert}"):text.index("<!-- END GENERATED CONTENT: Use test-vectors/webauthn-test-vectors.py -->")]


def field(block, name):
    return re.search(r"^%s = h'([0-9a-f]*)'" % name, block, re.M).group(1)


lines = ["root " + field(text, "attestation_ca_cert")]
for part in re.split(r"^## ", text, flags=re.M)[1:]:
    name = re.search(r"\{#sctn-test-vectors-([^}]*)\}", part).group(1)
    first, second = part.split("[=authentication ceremony|Authentication=]")
    lines.append("|".join([
        "case " + name,
        field(first, "challenge"), field(first, "clientDataJSON"), field(first, "attestationObject"),
        field(second, "challenge"), field(second, "clientDataJSON"), field(second, "authenticatorData"), field(second, "signature"),
        field(first, "credential_id"),
    ]))
with open(OUT, "w") as f:
    f.write("\n".join(lines) + "\n")
print(len(lines) - 1, "cases")
