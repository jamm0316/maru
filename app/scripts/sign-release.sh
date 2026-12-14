#!/bin/bash
# @MX:NOTE 릴리스 dmg 에 SHA256SUMS 와 SHA256SUMS.sig 를 만든다(앱 안 업데이트가 검증하는 파일)
# @MX:SPEC docs/specs/app-shell.md
# 쓰기: ./scripts/sign-release.sh dist/Maru-<버전>-arm64.dmg
#   개인 키는 MARU_UPDATE_KEY (기본 ~/.maru-release/update-signing-key.pem, 권한 600). 저장소에 두지 않는다.
#   만든 서명은 package.json 의 공개 키로 다시 검증한다. 실제 일은 tools/sign-release.js 가 한다.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/../tools/sign-release.js" "$@"
