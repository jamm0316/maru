#!/bin/bash
# 카카오톡 대화방 하나에 글 한 줄을 보낸다.
# 쓰기: kakao-send.sh <방 이름> <글>
#   방 이름은 채팅 목록에 보이는 이름과 정확히 같아야 한다(나와의 채팅은 내 이름).
# 결과(표준출력 한 줄):
#   SENT <캡처 경로>        입력칸이 비워졌다 = 전송됨
#   NOT_SENT <캡처 경로>    Return 뒤에도 입력칸에 글이 남아 있다
#   NO_ROOM                 목록에서 방을 찾지 못했다
#   ERROR <내용>            권한 등 그 밖의 실패
# 주의: 메시지 발송은 사용자 명의 발신이다. 나와의 채팅이 아닌 방은 부르기 전에 사용자 확인을 받는다.
# 필요 권한: 실행 주체 앱의 손쉬운 사용(필수), 화면 기록(캡처용, 없으면 캡처만 빠진다).
set -u
ROOM="${1:-}"; TEXT="${2:-}"
if [ -z "$ROOM" ] || [ -z "$TEXT" ]; then
  echo "ERROR 쓰기: kakao-send.sh <방 이름> <글>"; exit 2
fi
SHOT="${TMPDIR:-/tmp}/kakao-send-$(date +%s).png"

open -a KakaoTalk
sleep 0.8

RESULT=$(osascript - "$ROOM" "$TEXT" <<'APPLESCRIPT' 2>&1
on run argv
  set roomName to item 1 of argv
  set msg to item 2 of argv
  tell application "System Events" to tell process "KakaoTalk"
    set frontmost to true
    if not (exists window roomName) then
      -- 채팅 목록에서 방 이름이 정확히 같은 줄을 찾으면 바로 멈춘다
      set t to table 1 of scroll area 1 of window "카카오톡"
      set n to count of rows of t
      set idx to 0
      repeat with i from 1 to n
        try
          if (value of static text 1 of UI element 1 of row i of t) is roomName then
            set idx to i
            exit repeat
          end if
        end try
      end repeat
      if idx = 0 then return "NO_ROOM"
      select row idx of t
      delay 0.2
      key code 36
      repeat 20 times
        if exists window roomName then exit repeat
        delay 0.1
      end repeat
      if not (exists window roomName) then return "NO_ROOM"
    end if
    set w to window roomName
    perform action "AXRaise" of w
    set ta to missing value
    repeat with sa in scroll areas of w
      try
        set ta to text area 1 of sa
        exit repeat
      end try
    end repeat
    if ta is missing value then return "ERROR 입력칸을 찾지 못함"
    set focused of ta to true
    set value of ta to msg
    if (value of ta) is not msg then return "ERROR 입력칸에 글이 들어가지 않음"
    delay 0.2
    key code 36
    delay 0.8
    set p to position of w
    set s to size of w
    set geo to ((item 1 of p) as string) & "," & ((item 2 of p) as string) & "," & ((item 1 of s) as string) & "," & ((item 2 of s) as string)
    if (value of ta) is "" then
      return "SENT " & geo
    else
      return "NOT_SENT " & geo
    end if
  end tell
end run
APPLESCRIPT
)

case "$RESULT" in
  SENT\ *|NOT_SENT\ *)
    STATUS="${RESULT%% *}"; GEO="${RESULT#* }"
    if screencapture -x -R"$GEO" "$SHOT" 2>/dev/null; then
      echo "$STATUS $SHOT"
    else
      echo "$STATUS (캡처 실패: 화면 기록 권한 확인)"
    fi
    [ "$STATUS" = SENT ] && exit 0 || exit 1
    ;;
  NO_ROOM) echo "NO_ROOM"; exit 1 ;;
  *) echo "ERROR $RESULT"; exit 1 ;;
esac
