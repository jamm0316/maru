#!/bin/bash
# @MX:NOTE 병합 전 검사: CI 의 lint·test-mx·test-devcheck(와 맥에서는 npm test)를 로컬에서 같은 순서로 돌린다
# @MX:SPEC docs/specs/README.md
# 쓰기: bash scripts/ci-local.sh   (저장소 루트 어디서든)
# PR 을 main 에 병합하기 전에 PR 브랜치에서 돌린다. CI 를 기다리지 않고 병합할 때 main 이 빨개지지 않게 하는 마지막 확인이다.
# npm test 는 맥(swiftc 로 캘린더 도우미를 만든다)에서만 돈다. 리눅스에서는 컨테이너 환경 차이(root·zsh 없음)로 실패할 수 있어 건너뛰고, PR 의 「npm test」 검사(ubuntu)를 본다.
# 끝 코드: 모두 통과 0, 하나라도 실패 1.
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root" || exit 1
failed=""
step() { # 이름, 명령...
  local name=$1; shift
  echo "== $name"
  if "$@"; then echo "PASS $name"; else echo "FAIL $name"; failed="$failed|$name"; fi
}
step test-mx bash scripts/test-mx.sh
step test-devcheck bash scripts/test-devcheck.sh
step bash-syntax bash -c 'for f in scripts/*.sh; do /bin/bash -n "$f" || exit 1; done'
if [ ! -d app/node_modules/eslint ]; then (cd app && npm ci --ignore-scripts >/dev/null 2>&1); fi
step lint bash -c 'cd app && npm run lint --silent -- --quiet'
if [ "$(uname)" = Darwin ]; then
  step npm-test bash -c 'cd app && npm run build:native >/dev/null && npm test'
else
  echo "== npm-test: 맥이 아니라 건너뜀(PR 의 CI 「npm test」를 확인한다)"
fi
if [ -n "$failed" ]; then echo "ci-local: FAIL${failed//|/ }"; exit 1; fi
echo "ci-local: OK"
