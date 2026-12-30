'use strict';
// @MX:NOTE 윈도우 CI 잡이 돌리는 시험 묶음(node tests/platform-only.js): 운영체제에 기대지 않는 lib 시험과 운영체제별 판정만
// @MX:SPEC docs/specs/platform.md
const { finish } = require('./helpers');
require('./platform');
finish();
