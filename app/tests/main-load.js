'use strict';
// @MX:NOTE 메인 프로세스가 불러오는 단계에서 죽지 않는지(1.9.4 시작 오류 재발 막기)
// @MX:SPEC docs/specs/app-shell.md
const { assert, t } = require('./helpers');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

t('main.js 를 불러올 때 오류가 없다(electron 대역, 순환 require 의 초기화 전 접근 포함)', () => {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, MARU_APP_SMOKE: '1' };
  const r = spawnSync(process.execPath, [path.join(__dirname, 'main-load-run.js')], { encoding: 'utf8', timeout: 30000, env });
  assert.ok(/LOADED/.test(r.stdout || ''), 'main.js 불러오기 실패: ' + (r.stdout || '') + (r.stderr || '').slice(0, 400));
});

t('main/*.js 맨 위 module.exports 에 넣는 이름은 함수 선언이다(const 는 순환 require 때 초기화 전이라 죽는다)', () => {
  const dir = path.join(__dirname, '..', 'main');
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const re = /Object\.assign\(module\.exports,\s*\{([\s\S]*?)\}\);/g; let m;
    while ((m = re.exec(s))) {
      for (const raw of m[1].split(',')) {
        const n = raw.trim().split(':')[0].trim();
        if (!/^[A-Za-z_$][\w$]*$/.test(n) || raw.includes(':')) continue;
        if (new RegExp('^(async\\s+)?function\\*?\\s+' + n.replace(/\$/g, '\\$') + '\\s*\\(', 'm').test(s)) continue;
        const d = new RegExp('^(const|let|class)\\s+' + n.replace(/\$/g, '\\$') + '\\b|[;\\s](const|let)\\s+' + n.replace(/\$/g, '\\$') + '\\s*=', 'm').exec(s);
        if (d && d.index > m.index) bad.push(f + ':' + n);
      }
    }
  }
  assert.deepStrictEqual(bad, []);
});
