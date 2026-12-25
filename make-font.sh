#!/bin/bash
# Subsets Pretendard Variable to the characters the page uses and writes assets/fonts/pretendard.woff2.
# Usage: site/make-font.sh <path to PretendardVariable.woff2>   (needs: pip install fonttools brotli)
# The full font comes from https://github.com/orioncactus/pretendard (SIL Open Font License).
set -euo pipefail
src="${1:?path to PretendardVariable.woff2}"
here="$(cd "$(dirname "$0")" && pwd)"
node -e '
const fs = require("fs"), d = process.argv[1];
let set = new Set(); for (let i = 32; i < 127; i++) set.add(String.fromCharCode(i));
for (const f of ["copy.js", "index.html"]) for (const c of fs.readFileSync(d + "/" + f, "utf8")) if (c > "~") set.add(c);
fs.writeFileSync(d + "/assets/fonts/chars.txt", [...set].sort().join(""));' "$here"
pyftsubset "$src" --text-file="$here/assets/fonts/chars.txt" --flavor=woff2 --layout-features='*' --output-file="$here/assets/fonts/pretendard.woff2"
ls -l "$here/assets/fonts/pretendard.woff2"
