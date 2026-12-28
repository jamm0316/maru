'use strict';
// @MX:NOTE PDF 미리보기 시험: 다시 그리기, 글자 층, 링크
// @MX:SPEC docs/specs/file-preview.md
const { assert, L, t, srcText } = require('./helpers');
t('PDF 보기: 누른 링크는 http·https·mailto 만 열고(pdfLinkUrl), 틀은 폭이 바뀌면 다시 그리고 글자 층을 얹는다', () => {
  assert.strictEqual(L.pdfLinkUrl('https://example.com/a?b=1#c'), 'https://example.com/a?b=1#c');
  assert.strictEqual(L.pdfLinkUrl('mailto:a@example.com'), 'mailto:a@example.com'); assert.ok(L.pdfLinkUrl('http://example.com'));
  for (const u of ['', null, 5, 'example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'x-apple.systempreferences:a', 'tel:010', 'https://u:p@example.com', 'https://a.com/\u202egpj', 'https://a.com/ b', 'mailto:', 'https://a.com/' + 'x'.repeat(2000)]) assert.strictEqual(L.pdfLinkUrl(u), null, String(u).slice(0, 40));
  const m = srcText('main/files.js'); const h = m.slice(m.indexOf("ipcMain.handle('files:pdf-link'"), m.indexOf('const PDF_ASSET_DIR'));
  assert.ok(/SYS\.fromMain\(e\) \? L\.pdfLinkUrl\(url\) : null; if \(!safe \|\| ASK\.ASK_FAKE\(\)\) return false;/.test(h) && /openExternal\(safe\)/.test(h), '확인한 주소만 연다');
  assert.ok(/m\.t === 'pdf-link' && typeof m\.url === 'string' && navigator\.userActivation\.isActive/.test(srcText('renderer/renderer.js')), '사람이 누른 때만');
  const fj = srcText('renderer/pdf-frame.js');
  assert.ok(/new ResizeObserver\(resized\)/.test(fj) && /setTimeout\(redraw, 150\)/.test(fj), '칸을 넓히면 새 폭으로 다시 그린다');
  assert.ok(/\{ root: document, rootMargin: '800px 0px' \}/.test(fj), '격리 틀에서는 root 를 주어야 rootMargin 이 먹는다');
  const css = srcText('renderer/pdf-frame.html'); const z = (c) => Number((new RegExp('^\\.' + c + '\\{[^}]*z-index:(\\d)', 'm').exec(css) || [])[1]);
  assert.ok(z('textLayer') < z('lk') && z('lk') < z('pin'), '글자 층 < 링크 < 짚은 자리 표지');
  assert.ok(/new lib\.TextLayer\(/.test(fj) && !/innerHTML|\.href\s*=/.test(fj), '글자 층을 얹고, 틀 안에서 이동하지 않는다');
});
