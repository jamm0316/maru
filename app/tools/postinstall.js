'use strict';
// @MX:NOTE npm install 뒤 node-pty 를 Electron 판에 맞춰 다시 빌드한다(맥·윈도우 공통, 셸 문법 없이)
// @MX:SPEC docs/specs/platform.md
// 맥은 예전처럼 DEVELOPER_DIR 를 CommandLineTools 로 둔다(Xcode 가 있어도 같은 도구로 빌드). 윈도우는 환경을 그대로 쓴다(platform R4).
const { spawnSync } = require('child_process');
const path = require('path');
const env = { ...process.env };
if (process.platform === 'darwin') env.DEVELOPER_DIR = '/Library/Developer/CommandLineTools';
const cli = path.join(__dirname, '..', 'node_modules', '@electron', 'rebuild', 'lib', 'cli.js');
const r = spawnSync(process.execPath, [cli, '-f', '-w', 'node-pty'], { stdio: 'inherit', env, cwd: path.join(__dirname, '..') });
process.exit(r.status === null ? 1 : r.status);
