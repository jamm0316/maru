# 1.9.4 시작 오류와 재발 막기

상태: 끝남. 1.9.4는 내리고 1.9.5로 고쳐 냈다.

## 무슨 일이 있었나

2026-12-17 공개한 1.9.4가 켜자마자 메인 프로세스 오류로 죽었다.

```
ReferenceError: Cannot access 'mcpKnownName' before initialization
    at app/main/system.js:13  ← app/main/workspaces.js:21 의 require
```

설치된 앱은 1.9.3 보관본으로 되돌렸다. 공개 릴리스 v1.9.4는 시험판(prerelease)으로 돌렸다. 그래서 자동 업데이트(`app/updater.js`, `releases/latest`)가 1.9.4를 받지 않는다. 랜딩도 마지막 정상 판을 가리키게 되돌린 뒤 1.9.5를 냈다.

## 원인

`app/main/*.js` 조각은 서로를 `require` 한다(예: `system.js` ↔ `workspaces.js`). 순환이 있어도 되게, 각 파일은 맨 위에서 `Object.assign(module.exports, { ... })` 로 이름을 먼저 내보낸다.

- `function` 선언은 끌어올려진다. 맨 위에서 읽어도 값이 있다.
- `const f = () => …` 는 그 줄이 실행되기 전까지 초기화 전 구간(TDZ)에 있다. 맨 위 `Object.assign` 이 이 이름을 읽는 순간 `ReferenceError` 가 난다.

PR 173 에서 `system.js` 에 `const mcpKnownName = …`, `const mcpKnownDomain = …` 를 더하고 맨 위 내보내기 목록에 넣었다. 그래서 파일을 불러오는 첫 단계에서 죽었다.

## 왜 놓쳤나

- `node test.js` 는 순수 함수와 소스 글자를 본다. `main.js` 를 실제로 불러오지 않았다. 1,161개가 통과해도 앱 시작은 확인되지 않았다.
- 독립 검토도 diff 와 관련 함수만 읽었다. 파일 맨 위 내보내기 목록과 선언 방식의 관계는 보지 않았다.
- 출시 절차에 「교체 전에 빌드한 앱을 실제로 켜 본다」 단계가 없었다. 공개 릴리스와 랜딩을 먼저 올리고 설치본을 마지막에 바꿨다.

## 막는 장치

1. 시험 `app/tests/main-load.js`
   - electron·node-pty 를 빈 대역으로 바꾸고 자식 프로세스에서 `main.js` 를 불러온다. 불러오는 단계의 오류(순환 require의 TDZ 포함)를 잡는다.
   - `app/main/*.js` 맨 위 `Object.assign(module.exports, {…})` 에 넣은 이름이 그보다 뒤의 `const`/`let` 이면 실패한다.
   - 두 시험 모두 고치기 전 코드에서 실패하고 고친 뒤 통과하는 것을 확인했다.
2. 규칙: `main/*.js` 에서 맨 위 내보내기에 넣는 것은 `function` 선언으로 쓴다. 상수가 필요하면 아래쪽 내보내기에 둔다.
3. 출시 절차(`RELEASING.md`): 빌드한 앱을 공개하기 전에 맥에서 실제로 켜서 창이 뜨는지 본다. 이 단계를 통과해야 릴리스·랜딩·설치본 교체를 한다.
