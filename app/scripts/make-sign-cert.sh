#!/bin/bash
# @MX:NOTE 빌드 서명에 쓸 자체 서명 코드 서명 인증서를 로그인 키체인에 만든다
# @MX:SPEC docs/specs/app-shell.md
# 쓰기: ./scripts/make-sign-cert.sh ["인증서 이름"] [유효 일수]
#   기본 이름은 "Maru Self-Signed", 기본 유효 기간은 3650일이다.
#   만든 뒤 MARU_SIGN_IDENTITY="인증서 이름" 으로 빌드한다(tools/sign-identity.js).
# 알아 둘 것:
#   - 인증서가 바뀌면 지정 요구 조건이 바뀌어 macOS 권한이 다시 풀린다. 그래서 유효 기간을 길게 잡는다.
#   - 개인 키는 이 맥의 로그인 키체인에만 있다. 키체인 접근에서 .p12 로 내보내 따로 보관한다.
#   - 자체 서명은 Gatekeeper 의 첫 실행 경고를 없애지 못한다.
#   - 개인 키와 임시 암호는 임시 폴더에만 두고 끝날 때 지운다. 저장소에는 아무것도 쓰지 않는다.
set -euo pipefail

NAME="${1:-Maru Self-Signed}"
DAYS="${2:-3650}"
OPENSSL=/usr/bin/openssl   # macOS 기본 LibreSSL. 이 판이 만든 .p12 를 security 가 그대로 읽는다
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"

# 이름은 openssl 설정 파일과 codesign 인자에 그대로 들어간다. 뜻이 바뀌는 글자를 막으려고 영문·숫자·공백·._- 만 받는다
case "$NAME" in ""|-*|" "*|*" "|*[!A-Za-z0-9\ ._-]*) echo "make-sign-cert: 인증서 이름은 영문, 숫자, 공백, . _ - 만 쓸 수 있습니다" >&2; exit 1;; esac
case "$DAYS" in ''|*[!0-9]*) echo "make-sign-cert: 유효 일수는 숫자여야 합니다" >&2; exit 1;; esac
[ -f "$KEYCHAIN" ] || { echo "make-sign-cert: 로그인 키체인을 찾을 수 없습니다" >&2; exit 1; }

if /usr/bin/security find-certificate -c "$NAME" "$KEYCHAIN" >/dev/null 2>&1; then
  echo "make-sign-cert: 같은 이름의 인증서가 이미 있습니다. 새로 만들지 않습니다: $NAME" >&2
  exit 1
fi

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
chmod 700 "$TMP"

cat > "$TMP/cert.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $NAME
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
EOF

"$OPENSSL" req -x509 -newkey rsa:2048 -nodes -sha256 -days "$DAYS" \
  -config "$TMP/cert.cnf" -keyout "$TMP/key.pem" -out "$TMP/cert.pem" 2>"$TMP/openssl.txt" \
  || { cat "$TMP/openssl.txt" >&2; echo "make-sign-cert: 인증서를 만들지 못했습니다" >&2; exit 1; }
PASS="$("$OPENSSL" rand -hex 16)"
"$OPENSSL" pkcs12 -export -inkey "$TMP/key.pem" -in "$TMP/cert.pem" -name "$NAME" \
  -out "$TMP/id.p12" -passout "pass:$PASS"

# -T: codesign 이 이 키를 쓰도록 허용 목록에 넣는다. 그래도 첫 서명 때 키체인이 허용을 물을 수 있다(「항상 허용」)
/usr/bin/security import "$TMP/id.p12" -k "$KEYCHAIN" -P "$PASS" -T /usr/bin/codesign >/dev/null

# 실제로 서명이 되는지 임시 파일로 확인한다
cp /usr/bin/true "$TMP/probe"
if /usr/bin/codesign --force --sign "$NAME" --timestamp=none "$TMP/probe" 2>"$TMP/err.txt"; then
  echo "make-sign-cert: 만들었습니다: $NAME (유효 ${DAYS}일)"
  /usr/bin/codesign -dv -r- "$TMP/probe" 2>&1 | grep -E '^(# )?designated' || true
  echo "make-sign-cert: 빌드할 때 MARU_SIGN_IDENTITY=\"$NAME\" 을 줍니다"
else
  cat "$TMP/err.txt" >&2
  echo "make-sign-cert: 인증서는 넣었지만 서명 확인에 실패했습니다." >&2
  echo "  키체인 접근에서 이 인증서를 열어 「신뢰 > 코드 서명」을 「항상 신뢰」로 바꾼 뒤 다시 서명해 보십시오." >&2
  echo "  인증서는 키체인에 남아 있습니다. 이 스크립트를 다시 돌리면 「이미 있습니다」로 멈춥니다. 지우려면 키체인 접근에서 직접 지웁니다." >&2
  exit 1
fi
