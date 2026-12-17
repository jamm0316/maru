# @MX:NOTE 훅·래퍼가 쓰는 앱 상태 폴더의 data 를 칸에 맞게 고른다(회사 칸은 자기 MARU_DATA)
# @MX:SPEC docs/specs/spaces.md
# 훅이 앱과 주고받는 상태(data/state/app 아래)의 data 폴더를 구한다. source 해서 쓴다: . app-data.sh <저장소 data>
# 개인 칸·칸 변수가 어긋나면 $1(저장소 data). 회사 칸(MARU_SPACE=company/<슬러그>, CLAUDE_CONFIG_DIR 가 …/<슬러그>/claude,
# MARU_DATA 가 ..없는 절대 경로)이면 그 회사 MARU_DATA. 회사 칸은 개인 data 에 쓸 수 없다(docs/specs/spaces.md). 결과: APPDATA_DIR
APPDATA_DIR=$1
case "${MARU_SPACE:-}" in
  company/?*)
    _ad_slug=${MARU_SPACE#company/}
    case "${MARU_DATA:-}/" in
      */../*) ;;
      /*) case "${CLAUDE_CONFIG_DIR:-}" in
            */"$_ad_slug"/claude|*/"$_ad_slug"/claude/) APPDATA_DIR=$MARU_DATA ;;
          esac ;;
    esac ;;
esac
unset _ad_slug
