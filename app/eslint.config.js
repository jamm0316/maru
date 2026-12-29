'use strict';
// @MX:NOTE ESLint settings. Rules: the recommended set plus a 2,000-line limit per file.
// @MX:SPEC docs/specs/README.md
// Run with `npm run lint`. CI runs the same command.
const js = require('@eslint/js');
const globals = require('globals');

// The renderer is split into script tags that share one global scope (index.html loads them in this order).
// Each file gets the top-level names of the other files as globals, so no-undef still finds typos.
// no-redeclare with builtinGlobals finds a name that two files both declare (a second let/const stops the page).
const RENDERER_PARTS = ['renderer/renderer-core.js', 'renderer/renderer-startdog.js', 'renderer/renderer-read.js', 'renderer/renderer-fill.js', 'renderer/renderer-kids.js', 'renderer/renderer-conn.js', 'renderer/renderer-widgets.js', 'renderer/renderer-side.js', 'renderer/renderer-prev.js', 'renderer/renderer-done.js', 'renderer/renderer-notices.js', 'renderer/renderer-newws.js', 'renderer/renderer-tips.js', 'renderer/renderer-rail.js', 'renderer/renderer-spaces.js', 'renderer/renderer-onboard.js', 'renderer/renderer-find.js', 'renderer/renderer-recap.js', 'renderer/renderer-projects.js', 'renderer/renderer-learned.js', 'renderer/renderer-settings.js', 'renderer/renderer.js'];
function topLevelNames(file) {
  const espree = require('espree');
  const src = require('fs').readFileSync(require('path').join(__dirname, file), 'utf8');
  const ast = espree.parse(src, { ecmaVersion: 'latest', sourceType: 'script' });
  const out = {};
  for (const node of ast.body) {
    if ((node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') && node.id) out[node.id.name] = 'readonly';
    if (node.type === 'VariableDeclaration') {
      for (const d of node.declarations) {
        const names = [];
        (function walk(p) {
          if (!p) return;
          if (p.type === 'Identifier') names.push(p.name);
          else if (p.type === 'ObjectPattern') p.properties.forEach((q) => walk(q.type === 'RestElement' ? q.argument : q.value));
          else if (p.type === 'ArrayPattern') p.elements.forEach(walk);
          else if (p.type === 'AssignmentPattern') walk(p.left);
          else if (p.type === 'RestElement') walk(p.argument);
        })(d.id);
        for (const n of names) out[n] = node.kind === 'const' ? 'readonly' : 'writable';
      }
    }
  }
  return out;
}
const RENDERER_NAMES = Object.fromEntries(RENDERER_PARTS.map((f) => [f, topLevelNames(f)]));
const rendererPartConfigs = RENDERER_PARTS.map((file) => ({
  files: [file],
  languageOptions: { globals: Object.assign({}, ...RENDERER_PARTS.filter((f) => f !== file).map((f) => RENDERER_NAMES[f])) },
  rules: {
    // A top-level name used only by another file is not unused, so only local names are checked.
    'no-unused-vars': ['warn', { vars: 'local', caughtErrors: 'none' }],
    'no-redeclare': ['error', { builtinGlobals: true }],
  },
}));

module.exports = [
  { ignores: ['node_modules/**', 'dist/**', 'renderer/vendor/**', 'native/**'] },
  js.configs.recommended,
  {
    // Node files. The renderer runs in a sandbox without Node, so it does not get the Node globals.
    files: ['**/*.js'],
    ignores: ['renderer/**'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 'latest' },
    rules: {
      'max-lines': ['error', { max: 2000 }],
      // The code checks control characters on purpose (input validation).
      'no-control-regex': 'off',
      // The rules below had findings when ESLint was added (2026-12-09). They are warnings
      // until someone reviews each finding. Do not change behaviour only to make them quiet.
      'no-unused-vars': ['warn', { caughtErrors: 'none' }],
      'no-useless-assignment': 'warn',
      'no-useless-escape': 'warn',
      'no-empty': 'warn',
      'no-regex-spaces': 'warn',
      'no-irregular-whitespace': 'warn',
      'no-misleading-character-class': 'warn',
      'preserve-caught-error': 'warn',
    },
  },
  {
    // These rules point at likely defects. They are errors everywhere else.
    // The test files (tests/) had findings when ESLint was added. They are warnings there until someone reviews them.
    files: ['tests/**/*.js'],
    rules: {
      'no-loss-of-precision': 'warn',
      'no-constant-binary-expression': 'warn',
      'no-constant-condition': 'warn',
      'no-dupe-keys': 'warn',
    },
  },
  {
    // lib.js, its parts in lib/ and i18n.js run in Node and in the renderer.
    files: ['lib.js', 'lib/**/*.js', 'i18n.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['renderer/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
  },
  ...rendererPartConfigs,
  {
    // Pixel-grid data for the dog sprites. It is data, not logic, so the line limit does not apply.
    // test.js also loads this file with require, so the file checks for `module`.
    files: ['renderer/dogsprites.js'],
    languageOptions: { globals: { module: 'readonly' } },
    rules: { 'max-lines': 'off' },
  },
  {
    // The 3D dog is loaded by a script tag and by the tests, so the file checks for `module`.
    files: ['renderer/maru3d.js'],
    languageOptions: { globals: { module: 'readonly' } },
  },
];
