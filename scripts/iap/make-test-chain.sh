#!/bin/bash
# Builds the throwaway certificate chain used by functions/_shared/appleIap.test.ts:
# a P-384 root, a P-384 intermediate with Apple's intermediate marker
# (1.2.840.113635.100.6.2.1) and a P-256 leaf with the leaf marker
# (1.2.840.113635.100.6.11.1), the same shape as the App Store's x5c chain.
# The keys are test-only and committed on purpose; they sign nothing real.
# Usage: scripts/iap/make-test-chain.sh  (writes functions/_shared/fixtures/appleTestChain.json)
set -euo pipefail
cd "$(dirname "$0")/../.."
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

cat > "$T/inter.ext" <<'EOF'
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
1.2.840.113635.100.6.2.1=ASN1:NULL
EOF
cat > "$T/leaf.ext" <<'EOF'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
1.2.840.113635.100.6.11.1=ASN1:NULL
EOF

openssl ecparam -name secp384r1 -genkey -noout -out "$T/root.key"
openssl req -new -x509 -sha384 -key "$T/root.key" -days 36500 -subj "/CN=PatternChess Test Root" -out "$T/root.pem"

openssl ecparam -name secp384r1 -genkey -noout -out "$T/inter.key"
openssl req -new -sha384 -key "$T/inter.key" -subj "/CN=PatternChess Test Intermediate" -out "$T/inter.csr"
openssl x509 -req -sha384 -in "$T/inter.csr" -CA "$T/root.pem" -CAkey "$T/root.key" -CAcreateserial -days 36500 -extfile "$T/inter.ext" -out "$T/inter.pem"

openssl ecparam -name prime256v1 -genkey -noout -out "$T/leaf.key"
openssl pkcs8 -topk8 -nocrypt -in "$T/leaf.key" -out "$T/leaf.p8"
openssl req -new -sha256 -key "$T/leaf.key" -subj "/CN=PatternChess Test Leaf" -out "$T/leaf.csr"
openssl x509 -req -sha384 -in "$T/leaf.csr" -CA "$T/inter.pem" -CAkey "$T/inter.key" -CAcreateserial -days 36500 -extfile "$T/leaf.ext" -out "$T/leaf.pem"

der64() { openssl x509 -in "$1" -outform DER | base64 | tr -d '\n'; }
FP=$(openssl x509 -in "$T/root.pem" -outform DER | openssl dgst -sha256 -hex | awk '{print $NF}')
mkdir -p functions/_shared/fixtures
node -e '
const fs = require("fs");
const [leaf, inter, root, fp, keyFile, out] = process.argv.slice(1);
fs.writeFileSync(out, JSON.stringify({ x5c: [leaf, inter, root], rootFingerprint: fp, leafKeyPkcs8: fs.readFileSync(keyFile, "utf8") }, null, 2) + "\n");
' "$(der64 "$T/leaf.pem")" "$(der64 "$T/inter.pem")" "$(der64 "$T/root.pem")" "$FP" "$T/leaf.p8" functions/_shared/fixtures/appleTestChain.json
echo "wrote functions/_shared/fixtures/appleTestChain.json (root sha256 $FP)"
