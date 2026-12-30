'use strict';
// @MX:NOTE 앱 순수 함수와 소스 구역을 점검하는 시험 모음(node test.js)
// @MX:SPEC docs/specs/app-shell.md
// 시험 러너와 공유 도우미는 tests/helpers.js, 시험은 주제별로 tests/ 아래 파일에 있다. 아래 순서가 원래 test.js 의 순서다(동기 시험은 순서대로 돈다).
const { finish } = require('./tests/helpers');
require('./tests/lib-basics');
require('./tests/lib-layout');
require('./tests/projects-memory');
require('./tests/session-settings');
require('./tests/spaces');
require('./tests/space-ask');
require('./tests/projects');
require('./tests/read-surface');
require('./tests/read-surface-bg');
require('./tests/read-sask');
require('./tests/read-context');
require('./tests/read-activity');
require('./tests/read-extras');
require('./tests/read-build');
require('./tests/schedules');
require('./tests/cc-screen');
require('./tests/widgets');
require('./tests/reset');
require('./tests/child-tell-done');
require('./tests/child-rename');
require('./tests/child-ask');
require('./tests/send-project');
require('./tests/tips');
require('./tests/recap');
require('./tests/notices');
require('./tests/user-menu');
require('./tests/mcp-connect');
require('./tests/connect-card');
require('./tests/place-card');
require('./tests/sign-release');
require('./tests/send-finish');
require('./tests/mobile');
require('./tests/onboard');
require('./tests/main-load');
require('./tests/find');
require('./tests/platform');
require('./tests/file-preview');
require('./tests/diag');
require('./tests/backup');
require('./tests/headless-claude');
// 비동기 시험(ta)은 모든 동기 시험 뒤에 차례로 돈다. 끝나면 통과 수를 찍는다.
// 나누기 전에는 비동기 실행기가 파일 중간에서 시작해, 첫 ta 의 await 앞 부분이 뒤쪽 동기 시험보다 먼저 돌았다. 지금은 맨 끝에서 시작한다(출력은 같다).
finish();
