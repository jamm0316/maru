'use strict';
// @MX:NOTE 윈도우 빌드 준비: 맥 전용 캘린더 도우미 자리에 빈 파일을 둔다(extraResources 목록은 맥·윈도우가 같이 쓴다)
// @MX:SPEC docs/specs/platform.md
// 윈도우 앱은 캘린더를 읽지 않는다(platform R1). 빈 자리 파일은 실행되지 않는다: 도우미는 맥에서만 고른다.
const fs = require('fs');
const path = require('path');
const f = path.join(__dirname, '..', 'native', 'bin', 'maru-cal');
fs.mkdirSync(path.dirname(f), { recursive: true });
if (!fs.existsSync(f)) fs.writeFileSync(f, '');
