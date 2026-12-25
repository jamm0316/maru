# Calendar (com.apple.iCal)

## 일정 조회
- `maru cal [일수] [--from YYYY-MM-DD]` 한 번이면 기간의 일정(반복 일정의 각 회차, 시작·끝, 장소, 메모)과 마감 있는 미리 알림이 날짜순으로 나온다. 기본은 오늘부터 14일, 최대 62일이다.
- 맥 캘린더 앱에 보이는 계정(iCloud·구글·Exchange)의 일정만 나온다. 웹에서만 쓰는 구글 캘린더는 나오지 않는다. 출력에 「맥 캘린더가 비어 있음」이 있으면 캘린더 커넥터로 읽거나, 시스템 설정 > 인터넷 계정에서 연결하는 방법을 안내한다.
- 명령이 실패하면 표준오류의 까닭을 본다. 권한 문제면 사용자가 앱 설정에서 켜야 한다. 그 밖의 실패면 `osascript -l JavaScript` 에서 EventKit(`ObjC.import('EventKit')`, `predicateForEvents…`)으로 읽는다.
- 캘린더 앱을 AppleScript 로 훑는 조회(`every event … whose`)는 1분을 넘기기도 하니 조회에는 쓰지 않는다. `.swift` 파일을 만들어 돌리는 방법은 총괄 세션에서 막힌다.

## 일정 만들기 (검증됨)
- 날짜는 문자열 파싱 대신 `current date` 를 복사해 year/month/day/hours/minutes/seconds 를 하나씩 설정한다(로캘 형식에 안 흔들림).
- `tell calendar "<이름>" to make new event with properties {summary:…, start date:s, end date:e, location:…, description:…}`
- 알림: `make new display alarm at end of display alarms of ev with properties {trigger interval:-60}` (분 단위, 음수 = 시작 전). 하루 전은 -1440.
- 검증: `every event of calendar "<이름>" whose start date is s` 로 다시 읽고 `count of display alarms` 확인. 시작 시각을 정확히 지정하면 전체 이벤트를 훑지 않아 빠르다.

## 함정
- `get name of every calendar` 에 "예정된 미리 알림"·"Siri 제안" 같은 읽기 전용 캘린더도 섞여 나온다. 쓰기 대상은 이름으로 정확히 고른다.
- AppleScript `every event … whose` 는 반복 일정을 펼치지 않는다(첫 발생일만 나옴). 특정 연도의 생일·반복 일정은 `maru cal --from <날짜>` 나 EventKit 으로 읽어야 실제 날짜가 나온다. 생일 캘린더는 이름 대신 `$0.type == .birthday` 로 고른다(이름이 로캘마다 다름). 음력 생일도 그해 양력 날짜로 펼쳐진다.
- 종일 일정(`allday event:true`)은 끝 날짜를 다음 날 0시로 주면 하루가 더 붙어 이틀짜리가 된다. 끝 날짜를 시작과 같은 날(`end date:s`)로 주면 그날 23:59:59로 저장된다. 만든 뒤 `end date` 를 다시 읽어 확인한다.
- 기존 일정을 더 늦은 시각으로 옮길 때 시작 시각을 먼저 바꾸면 "시작 날짜는 종료 날짜 이전이어야 합니다"(-10025)로 저장이 실패한다. 늦출 때는 `end date` 를 먼저, 당길 때는 `start date` 를 먼저 바꾼다.
- 특정 일정은 `first event of calendar "<이름>" whose uid is "<uid>"` 로 잡으면 고친 뒤 다시 읽기도 정확하다.
