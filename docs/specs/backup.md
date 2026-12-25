# 백업과 되살리기
기억, 할 일, 프로젝트를 사용자가 고른 폴더에 하루 한 번 파일 하나로 저장하고, 그 파일로 되살린다.

## 약속
- R1. 백업은 기본으로 꺼져 있다. 사용자가 폴더를 고를 때만 켜진다. 앱은 그 폴더 말고 어디로도 보내지 않는다(마루 서버 없음).
- R2. 칸마다 파일이 따로다. 개인 칸은 iCloud Drive 의 「Maru 백업」 폴더를 먼저 권하고 다른 폴더도 고를 수 있다. 회사 칸은 iCloud Drive 를 권하지 않고 사용자가 폴더를 직접 고를 때만 켠다. 회사 칸 화면에서는 그 회사 것만 보이고 다룬다.
- R3. 앱이 켜져 있을 때 칸마다 하루 한 번 저장한다. 실패하면 한 시간 뒤에 다시 한다. 3일 넘게 실패하면 설정 줄에 「!」와 까닭을 보인다. 고른 폴더가 없으면 새로 만들지 않고 실패로 둔다.
- R4. 백업이 있는 최근 7일치만 남긴다. 방금 쓴 파일은 지우지 않는다. 지우는 것은 이 맥의 이 칸이 만든 이름(`maru-backup-<칸>-<번호>-<시각>.tar.gz`)뿐이다. 파일 수나 기억 수가 앞 백업의 절반 밑으로 줄면 번호를 새로 만들어 앞 백업이 밀려나지 않게 한다.
- R5. 넣는 것은 `BACKUP_ITEMS` 뿐이다: 기억 폴더(일지 포함), 이름, 할 일, 제안, 일감과 설계 문서, 직접 만든 프로젝트의 설정과 대화 목록, 프로젝트가 따로 둔 메모리, 리캡, 기능 소개 기록, 스쿼드, 위젯. 로그인 정보, 폰 연결(`mobile.json`), 예약, 작업 공간 목록, 대화 기록, `data/state/`, 백업 설정은 넣지 않는다. `~/.claude/skills` 에 설치한 스킬도 넣지 않는다. 폴더 안의 링크는 따라가지 않고 몇 개를 뺐는지 알린다. 항목 자체가 링크면 저장도 되살리기도 하지 않고 까닭을 알린다.
- R6. 설정 「기억」 묶음에 칸마다 「백업」과 「백업에서 되살리기」 두 줄을 둔다. 고른 폴더가 이 맥의 디스크면 맥이 고장 날 때 함께 사라진다고 알린다. 어느 칸이든 마루의 자료 폴더 안은 고를 수 없다.
- R7. 저장할 때 기억 쓰기 잠금(`data/state/lock.d`)을 쥐고 읽는다. 임시 이름으로 쓰고, 다시 읽어 맞는지 본 뒤에야 제 이름을 준다.
- R8. 되살리기는 사용자가 고른 파일로만, 확인 창을 거쳐 한다. 다른 칸의 파일, 더 새 판의 파일, 상한 파일, 목록 밖 이름이 하나라도 든 파일은 거절하고 아무것도 바꾸지 않는다.
- R9. 바꾸기 전에 지금 상태를 `<data>/backups/before-restore-<시각>.tar.gz` 로 보관한다. 보관하지 못하면 되살리지 않는다. 이 파일도 되살리기에서 고를 수 있다.
- R10. 백업에 든 항목만 통째로 바꾸고, 들어 있지 않은 항목은 그대로 둔다. 하나라도 실패하면 거꾸로 모두 되돌린다. 바꾸는 도중 앱이 꺼지면 다음에 켤 때 `backup-restore.json` 을 보고 앞 상태로 되돌린다. 비켜 둔 앞 자료는 휴지통의 「마루 되살리기 전 <시각>」 폴더로 옮기고, 못 옮기면 그 자리에 둔다(영구 삭제하지 않는다). 끝나면 앱을 다시 시작한다.
- R11. 개발 실행의 되살리기는 처음부터 다시 시작과 같은 조건(임시 폴더)에서만 한다(app-reset R8).

## 흐름
1. 설정에서 켜면 `backup:pick` 이 폴더를 고르게 하고 `backup.json` 을 쓴 뒤 바로 한 번 저장한다.
2. 앱이 켜지고 90초 뒤와 그 뒤 10분마다 `backupDue` 인 칸을 저장한다.
3. `backupCollect` 가 읽고 `backupPack` 이 `manifest.json` 과 함께 tar 로 묶어 gzip 한다.
4. 되살리기: `backupOpen` 으로 확인 → 확인 창 → 잠금 → 지금 상태 보관 → 옆 폴더에 풀기 → `backupSwap` → 휴지통으로 옮기기 → 다시 시작.

## 코드 위치
| 앵커 | 파일 | 붙일 자리 | 하는 일 |
|---|---|---|---|
| backup-collect | app/lib/backup.js | `function backupCollect(fs, where)` | 묶을 파일을 읽는다 |
| backup-prune | app/lib/backup.js | `function backupPrune(names, space, id)` | 지울 옛 백업을 고른다 |
| backup-swap | app/lib/backup.js | `function backupSwap(items, io)` | 바꿔 놓기와 되돌리기 |
| backup-recover | app/lib/backup.js | `function backupRecover(items, io)` | 끊긴 되살리기를 앞 상태로 되돌린다 |
| backup-run | app/main/backup.js | `async function runBackup(space)` | 한 칸을 한 번 저장한다 |
| backup-restore | app/main/backup.js | `ipcMain.handle('backup:restore'` | 확인, 보관, 되살리기, 다시 시작 |

## 파일과 데이터
- `<그 칸 data>/backup.json`: `dir`, `id`(여섯 자리 번호), `on`, `okAt`, `tryAt`, `since`, `files`, `mem`, `fail`. `<그 칸 data>/backup-restore.json` 은 바꾸는 동안에만 있다.
- 백업 파일: gzip 한 tar. Finder 에서도 열린다. 첫 파일 `manifest.json` 에 판 `v`, 앱 판, 시각, 칸, 파일 수가 있다.
- IPC: `backup:get`, `backup:now`, `backup:off`, `backup:pick`, `backup:show`, `backup:restore`. 폰에서는 부를 수 없다.
- 시험 전용: `MARU_APP_UI=setbackup` 은 지어낸 상태로 설정의 줄을 편다.

## 시험
- `cd app && node test.js`: `tests/backup.js` 가 임시 폴더에서 묶기·풀기·거절·옛 파일 고르기·하루 한 번 판정·되돌리기를 보고, `tests/backup-run.js` 는 electron 을 대역으로 바꿔 켜기 → 저장 → 자료 바꾸기 → 되살리기를 실제 파일로 돌린다.
- 시험이 못 보는 것: 맥의 폴더 접근 허용 창(iCloud Drive), 외장 디스크, 다시 시작 뒤 화면.
