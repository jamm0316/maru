'use strict';
// 시험 러너와 여러 주제 파일이 같이 쓰는 도우미. t 는 동기 시험, ta 는 비동기 시험(finish 가 모든 동기 시험 뒤에 돌린다).
const assert = require('assert');
const L = require('../lib');
const I = require('../i18n');
let n = 0;
const fs = require('fs'); const os = require('os'); const path = require('path');
const APP_DIR = path.join(__dirname, '..'); // 소스 경로는 app/ 기준이다(이 파일은 app/tests/ 에 있다)
// 소스 파일을 글자로 읽는다. lib.js 는 app/lib/ 의 조각으로 나뉘었다. 조각을 로드 순서대로 이어 붙이고 끝에 lib.js 를 붙인다.
const LIB_PARTS = ['base', 'cc-screen', 'todos-input', 'read-display', 'workspace-data', 'memory-settings', 'setup-children', 'skill-revise', 'connect', 'place', 'list-send', 'surface-talk', 'surface-proto', 'layout', 'schedules', 'widgets', 'tips', 'notices', 'space-ask', 'find-text', 'rename', 'mobile', 'recap', 'diag', 'backup', 'projects', 'learned', 'platform'];
// renderer/renderer.js 도 script 태그 5개로 나뉘었다. index.html 의 로드 순서대로 이어 붙인다. 파일이 없으면 오류를 낸다.
const RENDERER_PARTS = ['renderer/renderer-core.js', 'renderer/renderer-startdog.js', 'renderer/renderer-read.js', 'renderer/renderer-fill.js', 'renderer/renderer-kids.js', 'renderer/renderer-conn.js', 'renderer/renderer-widgets.js', 'renderer/renderer-side.js', 'renderer/renderer-prev.js', 'renderer/renderer-done.js', 'renderer/renderer-notices.js', 'renderer/renderer-newws.js', 'renderer/renderer-tips.js', 'renderer/renderer-rail.js', 'renderer/renderer-spaces.js', 'renderer/renderer-onboard.js', 'renderer/renderer-find.js', 'renderer/renderer-recap.js', 'renderer/renderer-projects.js', 'renderer/renderer-learned.js', 'renderer/renderer-settings.js', 'renderer/renderer.js'];
// main.js 도 app/main/ 의 조각으로 나뉜다. 조각을 main.js 가 읽어 들이는 순서로 이어 붙이고 끝에 main.js 를 붙인다.
const MAIN_PARTS = ['platform', 'diag', 'mobile', 'mobile-push', 'state', 'spaces', 'ask', 'workspaces', 'session-tui', 'system', 'open-past', 'read-send', 'files', 'children', 'inbox-setup', 'schedules', 'widgets', 'candidates', 'tips', 'mcp-connect', 'notices', 'space-ask', 'recap', 'mobile-chats', 'backup', 'projects', 'learned', 'connect-card'];
const srcText = (rel) => (rel === 'lib.js' ? [...LIB_PARTS.map((n) => 'lib/' + n + '.js'), 'lib.js'] : rel === 'main.js' ? [...MAIN_PARTS.map((n) => 'main/' + n + '.js'), 'main.js'] : rel === 'renderer/renderer.js' ? RENDERER_PARTS : [rel]).map((f) => fs.readFileSync(path.join(APP_DIR, f), 'utf8')).join('\n');
const pending = []; // 비동기 시험: 모든 동기 시험이 끝난 뒤 차례로 돈다
function ta(name, fn) { pending.push(async () => { try { await fn(); n++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n  ' + e.message); process.exitCode = 1; } }); }
function t(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n  ' + e.message); process.exitCode = 1; } }
// 여러 주제 파일이 같이 쓰는 최상위 이름
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maru-test-'));
const tl = (role, text, extra) => JSON.stringify(Object.assign({ v: 1, at: 1700000000, role, text }, extra || {}));
const PERM_B = '─'.repeat(80);
const PERM_D = '╌'.repeat(80);
const permBash = () => [' ⏺ Bash(date > sample.txt)', '', PERM_B, ' Bash command', ' Write current date to sample.txt', PERM_D, ' date > sample.txt', PERM_D, ' Do you want to proceed?',
  ' ❯ 1. Yes', '   2. Yes, and always allow access to', '      /tmp/sample/repo from this', '      project', '   3. Yes, and switch to auto mode · auto mode handles these prompts for you', '   4. No', '',
  ' Esc to cancel · Tab to amend · ctrl+x r to report unwanted prompt'];
async function finish() {
  for (const f of pending) await f();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n} 통과` + (process.exitCode ? ', 실패 있음' : ''));
}
module.exports = { assert, L, I, fs, os, path, t, ta, srcText, LIB_PARTS, RENDERER_PARTS, MAIN_PARTS, tmp, tl, PERM_B, PERM_D, permBash, APP_DIR, finish };
