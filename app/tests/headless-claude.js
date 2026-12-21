'use strict';
// @MX:NOTE 화면 없는 claude -p 호출이 사용자 설정(훅·MCP·플러그인)을 싣지 않는지 소스 구역을 점검한다
// 까닭(2026-12-21): 사용자 전역 settings.json 의 다른 도구 훅(asyncRewake)이 -p 에서는 끝날 때까지 프로세스를 붙잡아
// 회고·정리 한 번이 3초에서 182초로 늘었다(시작 90초 + 끝 90초). 마루 훅은 AGENT_REFLECTING=1 이면 어차피 바로 끝나므로
// 화면 없는 호출은 --setting-sources "" 로 사용자·프로젝트 설정을 통째로 빼고, --strict-mcp-config 로 MCP 를 뺀다.
const { assert, fs, path, t } = require('./helpers');

const ROOT = path.join(__dirname, '..', '..');
const list = (dir, re) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => re.test(f)).map((f) => dir + '/' + f);
const FILES = [
  ...list('scripts', /^(?!test-).*\.(sh|py)$/),
  ...list('app/main', /\.js$/),
  ...list('app/lib', /\.js$/),
];
// 호출이 시작되는 모양: 셸은 줄 첫머리의 `claude -p`(이어 쓴 줄), 파이썬은 인자 목록의 첫 두 칸, 앱은 spawn(bin, ['-p', …])
const SH = /^[ \t]*claude -p\b/gm;
const STARTS = [
  /\[\s*(?:"claude"|claude_bin\(\)|os\.environ\.get\("MARU_CLAUDE_BIN", "claude"\)),\s*"-p"/g,
  /spawn\(bin,\s*\['-p'/g,
];

function calls() {
  const out = [];
  for (const rel of FILES) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const re of rel.endsWith('.sh') ? [SH] : STARTS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src))) {
        const line = src.slice(0, m.index).split('\n').length;
        out.push({ where: rel + ':' + line, text: src.slice(m.index, m.index + 700) });
      }
    }
  }
  return out;
}

t('화면 없는 claude -p 호출은 모두 --setting-sources "" 와 --strict-mcp-config 를 붙인다', () => {
  const all = calls();
  assert.ok(all.length >= 12, '찾은 호출이 너무 적다(찾는 모양이 소스와 어긋남?): ' + all.length);
  const bad = all.filter((c) => !/--setting-sources['"]?,?\s*(?:""|'')/.test(c.text) || !c.text.includes('--strict-mcp-config')).map((c) => c.where);
  assert.deepStrictEqual(bad, []);
});
