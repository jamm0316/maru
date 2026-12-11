'use strict';
// @MX:NOTE 화면 모드를 첫 그림 전에 <html data-theme> 에 정한다(깜박임 방지). 규칙은 renderer-core.js 의 applyTheme 와 같다
// @MX:SPEC docs/specs/ui-theme.md
(function () {
  var mode = 'system';
  try { mode = localStorage.getItem('maru.theme.v1') || 'system'; } catch (e) { mode = 'system'; }
  var light = mode === 'light' || (mode !== 'dark' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
})();
