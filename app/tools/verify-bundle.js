'use strict';
// @MX:NOTE 빌드한 번들의 서명과 실린 파일을 검증하는 게이트
// @MX:SPEC docs/specs/app-shell.md
// 빌드 게이트: 최종 dist 번들이 codesign 검증을 통과해야 하고, 실린 payload 가 package.json 의 extraResources 와 맞아야 한다.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const bundle = path.join(__dirname, '..', 'dist', 'mac-arm64', 'Maru.app');
const payload = path.join(bundle, 'Contents', 'Resources', 'payload');
const res = path.join(bundle, 'Contents', 'Resources');
const fail = (m) => { console.error('bundle check FAILED: ' + m); process.exit(1); };

// 1) extraResources 의 모든 목적지가 있어야 한다
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
for (const e of pkg.build.extraResources) if (!fs.existsSync(path.join(res, e.to))) fail('missing ' + e.to);
// 2) 꼭 있어야 하는 파일 + VERSION
for (const f of ['VERSION', 'CLAUDE.md', 'CLAUDE.en.md', 'squads-en/dev/squad.md', 'prompts/reflect-prompt.en.md', '.claude/skills/first-meeting/SKILL.md', 'scripts/maru-status.sh', 'scripts/schedule_run.py', 'scripts/schedule_cli.py']) {
  if (!fs.existsSync(path.join(payload, f))) fail('payload missing ' + f);
}
// 3) 실행 비트
for (const f of ['install.sh', 'bin/maru', 'scripts/reflect.sh']) {
  let st; try { st = fs.statSync(path.join(payload, f)); } catch { fail('payload missing ' + f); }
  if (!(st.mode & 0o100)) fail('not executable: ' + f);
}
// 3b) 캘린더 도우미: 일반 파일이고 실행 비트가 있어야 한다
{
  let st; try { st = fs.lstatSync(path.join(res, 'native', 'maru-cal')); } catch { fail('missing native/maru-cal'); }
  if (!st.isFile() || !(st.mode & 0o100)) fail('native/maru-cal is not an executable file');
}
// 4) 싣지 말아야 할 것: data/, .git, settings.local.json, test-*.sh, __pycache__, 심볼릭 링크
(function walk(d, rel) {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n); const r = rel ? rel + '/' + n : n; const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) fail('symlink in payload: ' + r);
    const low = n.toLowerCase();
    if ((!rel && (low === 'data' || low === '.git')) || low === 'settings.local.json' || low === '__pycache__' || /^test-.*\.sh$/.test(n)) fail('forbidden in payload: ' + r);
    if (st.isDirectory()) walk(p, r);
  }
})(payload, '');
// 4b) 마루 개발용 지침과 이 저장소 전용 에이전트는 배포본에 없어야 한다
for (const f of ['CLAUDE.md', 'CLAUDE.en.md']) if (/maru:dev:|dev-impl/.test(fs.readFileSync(path.join(payload, f), 'utf8'))) fail('developer section in payload ' + f);
for (const n of fs.readdirSync(path.join(payload, '.claude', 'agents'))) if (!['expert.md', 'scout.md', 'worker.md'].includes(n)) fail('repository-only agent in payload: ' + n);
// 4c) app.asar 에는 넣기로 한 파일만 있어야 한다(시험·도구·다른 운영체제 판이 섞이면 실패)
{
  const bad = require('./check-files').checkAsar(path.join(res, 'app.asar'), 'darwin');
  if (bad.length) fail('unexpected files in app.asar:\n  ' + bad.slice(0, 20).join('\n  '));
}
// 5) 빌더의 홈 경로/사용자명이 번들 어디에도 남아 있으면 안 된다(공개 배포물 프라이버시)
{
  const home = require('os').homedir();
  const needles = [home, path.dirname(home) + '/' + path.basename(home)].map((s) => Buffer.from(s));
  const hits = [];
  (function scan(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) scan(p);
      else if (e.isFile()) {
        const b = fs.readFileSync(p);
        if (needles.some((n) => b.includes(n))) hits.push(path.relative(bundle, p));
      }
    }
  })(bundle);
  if (hits.length) fail('builder home path found in:\n  ' + hits.join('\n  '));
  console.log('home-path guard OK');
}
try {
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', bundle], { stdio: 'inherit' });
  console.log('codesign verify OK:', bundle);
  // 서명 신원을 정했으면(MARU_SIGN_IDENTITY) 번들과 도우미가 임시 서명으로 남아 있으면 안 된다. 지정 요구 조건을 보여 준다(빌드끼리 같은지 사람이 견준다)
  const { signIdentity, isAdhoc, HELPER_ID } = require('./sign-identity');
  const want = signIdentity(process.env.MARU_SIGN_IDENTITY);
  const { spawnSync } = require('child_process');
  const desc = (p) => { const r = spawnSync('/usr/bin/codesign', ['-dv', '-r-', p], { encoding: 'utf8' }); return String(r.stdout || '') + String(r.stderr || ''); };
  const helper = path.join(res, 'native', 'maru-cal');
  const db = desc(bundle); const dh = desc(helper);
  if (!new RegExp('^Identifier=' + HELPER_ID.replace(/\./g, '\\.') + '$', 'm').test(dh)) fail('maru-cal identifier is not ' + HELPER_ID);
  if (!isAdhoc(want) && (/^Signature=adhoc$/m.test(db) || /^Signature=adhoc$/m.test(dh))) fail('MARU_SIGN_IDENTITY is set but the bundle or maru-cal is ad-hoc signed');
  for (const d of [db, dh]) { const m = d.match(/^(?:# )?designated => .*$/m); if (m) console.log(m[0]); }
  // 인증서로 서명했는데 지정 요구 조건에 cdhash 가 있으면 빌드마다 달라진다. 권한이 유지되지 않으므로 막는다
  if (!isAdhoc(want)) for (const d of [db, dh]) { const m = d.match(/^(?:# )?designated => .*$/m); if (!m || /cdhash/.test(m[0])) fail('MARU_SIGN_IDENTITY is set but a designated requirement is missing or pinned to a cdhash'); }
} catch {
  console.error('codesign verify FAILED:', bundle);
  process.exit(1);
}
