'use strict';
// @MX:NOTE 윈도우 빌드 준비: 맥 전용 캘린더 도우미 자리에 빈 파일을 두고, 훅이 쓰는 jq.exe 를 받아 둔다
// @MX:SPEC docs/specs/platform.md
// 윈도우 앱은 캘린더를 읽지 않는다(platform R1). 빈 자리 파일은 실행되지 않는다: 도우미는 맥에서만 고른다.
// jq 는 Git for Windows 에 없다(platform R9): 공식 릴리스의 jq-windows-amd64.exe 를 받아 sha256 이 맞을 때만 native/win/jq.exe 로 둔다.
// 설치된 마루의 관리형 홈에는 win/jq.exe 로 풀리고, scripts/lib.sh 가 윈도우에서 그 폴더를 PATH 앞에 둔다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const JQ_URL = 'https://github.com/jqlang/jq/releases/download/jq-1.7.1/jq-windows-amd64.exe';
const JQ_SHA256 = '7451fbbf37feffb9bf262bd97c54f0da558c63f0748e64152dd87b0a07b6d6ab';
const jq = path.join(__dirname, '..', 'native', 'win', 'jq.exe');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
async function main() {
  const f = path.join(__dirname, '..', 'native', 'bin', 'maru-cal');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) fs.writeFileSync(f, '');
  if (fs.existsSync(jq) && sha(fs.readFileSync(jq)) === JQ_SHA256) return;
  const r = await fetch(JQ_URL, { redirect: 'follow' });
  if (!r.ok) throw new Error('jq 받기 실패: HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (sha(buf) !== JQ_SHA256) throw new Error('jq sha256 이 맞지 않음');
  fs.mkdirSync(path.dirname(jq), { recursive: true });
  fs.writeFileSync(jq, buf);
}
module.exports = { JQ_URL, JQ_SHA256 };
if (require.main === module) main().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
