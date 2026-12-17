'use strict';
// @MX:NOTE MCP 창의 이름·로고 도메인·아바타·연결 단추 조건·`claude mcp login` 출력 읽기(docs/specs/user-menu.md R22~R28)
// @MX:SPEC docs/specs/user-menu.md
const { assert, L, t, srcText, I } = require('./helpers');

t('mcpDisplay: 「claude.ai 」 접두를 떼고 꼬리표 표시', () => {
  assert.deepStrictEqual(L.mcpDisplay('claude.ai Notion'), { label: 'Notion', claudeAi: true });
  assert.deepStrictEqual(L.mcpDisplay('notion'), { label: 'notion', claudeAi: false });
  assert.deepStrictEqual(L.mcpDisplay('claude.ai '), { label: 'claude.ai ', claudeAi: false });
  assert.deepStrictEqual(L.mcpDisplay(null), { label: '', claudeAi: false });
});
t('mcpLogoDomain: 원격 호스트의 등록 도메인만, 안쪽·IP·stdio 는 빈 글', () => {
  assert.strictEqual(L.mcpLogoDomain('http', 'mcp.notion.com'), 'notion.com');
  assert.strictEqual(L.mcpLogoDomain('sse', 'mcp.atlassian.com'), 'atlassian.com');
  assert.strictEqual(L.mcpLogoDomain('http', 'drivemcp.googleapis.com'), 'googleapis.com');
  assert.strictEqual(L.mcpLogoDomain('http', 'api.example.co.kr'), 'example.co.kr');
  assert.strictEqual(L.mcpLogoDomain('http', 'Mcp.Linear.App:443'), 'linear.app');
  for (const bad of ['localhost', '127.0.0.1', '10.0.0.5', 'intranet', 'x.local', 'a b.com', '', 'evil.com/../x']) assert.strictEqual(L.mcpLogoDomain('http', bad), '', bad);
  assert.strictEqual(L.mcpLogoDomain('stdio', 'npx'), '');
  assert.strictEqual(L.mcpLogoDomain('http', undefined), '');
});
t('mcpAvatar: 같은 이름은 같은 색, 기존 CSS 변수만', () => {
  const a = L.mcpAvatar('Notion'); const b = L.mcpAvatar('notion');
  assert.strictEqual(a.letter, 'N'); assert.strictEqual(a.cssVar, b.cssVar);
  const css = srcText('renderer/style.css');
  for (const n of ['Notion', 'Linear', 'plane', 'github', 'x', '한글', '']) { const v = L.mcpAvatar(n).cssVar; assert.ok(css.includes(v + ':'), v + ' 가 :root 에 있다'); }
  assert.strictEqual(L.mcpAvatar('').letter, '?');
  assert.strictEqual(L.mcpAvatar('한글').letter, '한');
});
t('mcpConnectKind: 연결 단추 표시 조건', () => {
  const k = L.mcpConnectKind;
  assert.strictEqual(k({ name: 'atlassian', kind: 'sse', status: 'auth' }), 'login');
  assert.strictEqual(k({ name: 'notion', kind: 'http', status: 'failed' }), 'login');
  assert.strictEqual(k({ name: 'claude.ai Gmail', kind: 'http', status: 'auth' }), 'claudeai');
  assert.strictEqual(k({ name: 'claude.ai Gmail', kind: 'http', status: 'failed' }), 'claudeai');
  assert.strictEqual(k({ name: 'plane', kind: 'stdio', status: 'failed' }), '');
  assert.strictEqual(k({ name: 'plane', kind: 'stdio', status: 'auth' }), '');
  for (const s of ['connected', 'pending', 'off', 'unknown']) assert.strictEqual(k({ name: 'a', kind: 'http', status: s }), '', s);
  assert.strictEqual(k(null), '');
});
t('mcpNameOk·mcpLoginUrlOk·mcpPasteOk: 검사', () => {
  for (const n of ['notion', 'my-server', 'a.b_c', 'plane:x']) assert.ok(L.mcpNameOk(n), n);
  for (const n of ['--help', '-x', '', 'a b', 'claude.ai Notion', 'a;b', 'x'.repeat(61), 5]) assert.ok(!L.mcpNameOk(n), String(n));
  assert.ok(L.mcpLoginUrlOk('https://mcp.notion.com/authorize?client_id=x&state=y'));
  for (const u of ['http://mcp.notion.com/a', 'https://u:p@x.com/a', 'https://localhost/a', 'javascript:alert(1)', 'https://a.com/ b', '']) assert.ok(!L.mcpLoginUrlOk(u), u);
  assert.ok(L.mcpPasteOk('http://localhost:54321/callback?code=abc&state=s'));
  assert.ok(L.mcpPasteOk(' https://x.com/cb?code=1 '));
  for (const u of ['file:///etc/passwd', 'ftp://x.com', 'abc', 'http://a.com/ x', '', null]) assert.ok(!L.mcpPasteOk(u), String(u));
});
t('mcpLoginParse: URL·붙여 넣기 요구·성공·알 수 없는 명령', () => {
  const url = L.mcpLoginParse('\x1b[2KOpening browser...\nIf it does not open, visit:\nhttps://mcp.notion.com/authorize?client_id=abc&state=xyz\n');
  assert.strictEqual(url.url, 'https://mcp.notion.com/authorize?client_id=abc&state=xyz');
  assert.ok(!url.needPaste && !url.success && !url.unknown);
  assert.ok(L.mcpLoginParse('Could not open a browser.\nPaste the redirect URL here: ').needPaste);
  assert.ok(L.mcpLoginParse('After approving, paste the callback URL').needPaste);
  assert.ok(L.mcpLoginParse('Authentication successful. Connected to notion').success);
  assert.ok(L.mcpLoginParse("error: unknown command 'login'").unknown);
  assert.ok(L.mcpLoginParse('Usage: claude mcp [options] [command]\nerror: unrecognized subcommand').unknown);
  const bad = L.mcpLoginParse('open http://evil.example/x and https://u:p@x.com/a');
  assert.strictEqual(bad.url, '');
  assert.deepStrictEqual(L.mcpLoginParse(5), { url: '', needPaste: false, success: false, unknown: false });
});
t('mcpLogoMime: 이미지 형식만, 64KB 이하', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  assert.strictEqual(L.mcpLogoMime(png), 'image/png');
  assert.strictEqual(L.mcpLogoMime(Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0])), 'image/x-icon');
  assert.strictEqual(L.mcpLogoMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), 'image/jpeg');
  assert.strictEqual(L.mcpLogoMime(Buffer.from('GIF89a......')), 'image/gif');
  assert.strictEqual(L.mcpLogoMime(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.strictEqual(L.mcpLogoMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), '');
  assert.strictEqual(L.mcpLogoMime(Buffer.from('<html>not found</html>')), '');
  assert.strictEqual(L.mcpLogoMime(Buffer.concat([png, Buffer.alloc(L.MCP_LOGO_MAX)])), '');
  assert.strictEqual(L.mcpLogoMime(null), '');
});
t('MCP 창 문구: 한국어·영어 모두 있다', () => {
  const keys = ['mcp.conn.btn', 'mcp.conn.retry', 'mcp.conn.continue', 'mcp.conn.fail', 'mcp.conn.pasteNote', 'mcp.conn.pastePh', 'mcp.conn.pasteAria', 'mcp.conn.pasteGo', 'mcp.conn.pasteBad', 'mcp.conn.noLogin', 'mcp.claudeai.me', 'mcp.claudeai.co', 'mcp.claudeai.fail', 'mcp.stdioFail', 'set.cur.me', 'set.cur.co'];
  for (const l of ['ko', 'en']) for (const k of keys) assert.ok(I.t(l, k) && I.t(l, k) !== k, l + ' ' + k);
  assert.ok(!/보기만 해요|read-only/.test(I.t('ko', 'mcp.sub') + I.t('en', 'mcp.sub')));
  const rd = srcText('renderer/renderer.js');
  assert.ok(!/innerHTML/.test(rd.slice(rd.indexOf('function mcpIcon'), rd.indexOf("$('mcp-close').addEventListener"))), 'MCP 창은 textContent 로만 그린다');
});
