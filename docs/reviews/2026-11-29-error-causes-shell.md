# 도구 오류 원인·sh 위임 후속 검증 (2026-11-29)

최신 main `3ef5a0e`에서 시작했다. 근거는 [최종 확인 46행](2026-11-29-stage5-final-check.md#2-1회차-결함-15건의-최종-상태)의 #6/B7(`sessions.mjs:721`, `session-metrics.mjs:339`)과 128·130행의 sh 위임·오류 원인 후보(`collect.mjs:812`, DiceForge `.githooks/pre-commit:6`)다. 변경 구현은 `engine/src/sessions.mjs:549`, `session-metrics.mjs:342`, `collect.mjs:76`, `collect.mjs:517`, `collect.mjs:842`에 있다.

## 실제 기록 확인과 분류 한계

`~/.claude/projects`의 JSONL을 읽어 필드·접두사만 확인했다. 원본·도구 입력·사용자 지시·Hook 사유·도구 출력 사본은 저장소에 넣지 않았다. 다음 위치는 조사 시점의 로컬 원본이며 외부에서 접근할 수 있는 테스트 픽스처가 아니다. 실제 내용 대신 필드와 고정 접두사만 합성 테스트로 재현했다.

| 원본(`~/.claude/projects/` 기준):줄 | 확인한 필드·판정 |
|---|---|
| `-Users-hsjeong-orca-workspaces-ddallang-harness-governance/3eea0cd7-68dc-4bf6-909c-2b99093e19a6.jsonl:1958` | `message.content[].type=tool_result`, `is_error=true`, 문자열 `content`의 `The user doesn't want to proceed… The tool use was rejected` 접두사. 사용자 거절 표지 |
| `-private-tmp-claude-501--Users-hsjeong-orca-workspaces-ddallang-harness-governance-66d257b7-367a-4013-a941-74a04c6c13d0-scratchpad-rt/0b2fa66f-1185-4493-a0e5-f29087b9d534.jsonl:22` | `content`는 `PreToolUse:Bash hook error: `, `toolUseResult`는 같은 문구 앞에 `Error: `가 붙은 문자열. 별도 차단·실행 오류 원인 필드는 없으므로 Hook 오류 표지로만 집계 |
| `-Users-hsjeong-orca-workspaces-DiceForge-starfish/c199cf82-3ba4-4f20-a3d2-4babca945e1d.jsonl:78` | `Permission to use Bash has been denied because…` 접두사. dontAsk 정책 거부를 사용자 거절로 세지 않음 |
| `-Users-hsjeong-orca-workspaces-DiceForge-flatback/e18f43fd-c8d5-4159-a4bb-1679b30779e4/subagents/agent-ace4a6fd2baf76ee9.jsonl:110` | `File does not exist.` 접두사. 확인한 파일 없음 실패만 tool_failure로 분류 |
| `-Users-hsjeong-orca-workspaces-DiceForge-bowfin/ae3128d4-02d8-459f-98d4-8ee212194288.jsonl:231` | `Exit code 1`은 테스트 실패·도구 자체 실패·프로그램 의도 종료를 구분하지 못하므로 unknown |

다섯 원인은 `user_rejected`, `hook_reported_error`, `permission_denied`, `tool_failure`, `unknown`이다. 각 원인의 전체·non-Bash 건수를 `axisMetrics`에 싣는다. 다른 문구·배열·임의 MCP 오류는 unknown이며, Hook 차단을 Hook 실행 오류와 나눴다고 주장하지 않는다. attachment의 차단 이벤트와 tool_result 사이의 안정적인 연결도 확인하지 못했다. 문자열 표지는 인증된 구조 필드가 아니어서 출력이 클라이언트 문구를 모방하면 오분류될 수 있다.

ES-M-02의 기존 포괄 오류율(차단·거절 포함), 표본 500회·임계값·분자·분모는 유지했다. 원인별 참고 건수만 추가하므로 **metricSetVersion 2 유지**이며 임의 점수나 실제 실패만의 새 대역은 만들지 않았다. 파서는 5→6으로 올려 원본에서 재집계한다. 읽을 수 없는 과거 원인은 추정·복원하지 않는다.

## sh 읽기 경계와 반례

Hook·Git Hook의 실행 명령 위치에서 명시적 프로젝트 상대 `.sh`만 한 단계 읽는다. 256KiB·16개 제한, 프로젝트 밖 경로·심볼릭 링크 이탈 제외, 실행 금지다. `sh scripts/verify.sh`, `./scripts/verify.sh`, `$CLAUDE_PROJECT_DIR/…`를 지원한다. 부모의 작업 디렉터리가 프로젝트 루트라는 정적 해석이며 `cd`에 따른 실행 경로 변화는 확인하지 못한다. 자식 내용·경로·해시가 구성에 반영되고 Git Hook 근거는 자식 파일·줄을 가리킨다. Git Hook 자식은 실패 전파를 증명하지 못하므로 L2 절차 근거까지만 반영한다.

`tests/followup-shell.test.mjs`는 실제 실행 방지, 한 단계 제한, 내용 변경 해시, 주석·echo·printf·here-doc, 외부 경로·심볼릭 링크, 사용자 거절과 Hook 오류 혼동 방지를 확인한다. `if false` 안의 검증·exit 2도 탐지되는 반례를 **한계로 통과시킨다**. 도달성·실제 차단·우회 불가능성을 주장하지 않는다. 임의 `$root` 변수는 확장하지 않으므로 DiceForge `.githooks/pre-commit:6`의 위임은 계속 미인식이다. 이름만으로 check-forbidden.sh를 검증 명령으로 추측하지 않는다.

루브릭 0.5→0.6, 엔진 0.4.2→0.5.0, 수집기 hook 2→3·git_hook 1→2다. 이전 해시 ruleHashes도 보존해 비교 가능한 실제 수정은 유지한다. 루브릭 버전이 다른 축은 모두 `rubric_version_changed`로 비교 불가이며 구조 수준 차이를 구성 개선으로 해석하지 않는다.

## DiceForge 읽기 전용 전후 비교

대상 `~/Documents/DiceForge` HEAD `9b35cfa`, project 범위. 변경 전 커밋 번들과 변경 후 재생성 번들의 prepare만 실행했다. 결과는 `/tmp/hl-followup-before`, `/tmp/hl-followup-final`에만 작성했고 finalize·대상 스크립트·Hook·Git Hook은 실행하지 않았다. 대상 `.git`을 포함한 파일 1,772개의 SHA-256·크기·mtime(ns) 목록이 변경 작업 전후 동일하고 추가·삭제 0, git status는 빈 출력이다. 기존 확정 스냅샷은 입력으로 수정하지 않았다.

| 관측 | 전(0.4.2 / 0.5 / parser 5) | 후(0.5.0 / 0.6 / parser 6) |
|---|---|---|
| 구성 해시 | `0ab0c1ca2944ec5eb3a0a3b6e35550d6c962f21801ded4f783c8ca0c87b14a0c` | 동일 |
| strict-budget | 종료 0, 5,446토큰 | 종료 0, 5,797토큰(여유 203) |
| non-Bash 포괄 오류율 / 표본 | 0 / 72 | 0 / 72 |
| Bash 포괄 오류율 / 표본 | 0.0468 / 171 | 0.0468 / 171 |
| 전체 포괄 오류율 / 표본 | 0.0329 / 243 | 0.0329 / 243 |
| 원인 참고 건수 | 없음 | 전체 unknown 8, 나머지 0; non-Bash 전부 0 |
| SC·VG·ES·TP·CE·CX·AU·SB 구조 수준 | 3·3·3·0·0·2·0·2 | 동일 |
| ES 성숙도 | predicted, 72/500 | 동일 |
| 귀속 / 미귀속 | 131 / 61 | 131 / 61 |
| 스캔 파일 / 줄 / 무관 제외 | 993 / 397,260 / 606 | 994 / 397,300 / 607 |

실행 중 다른 무관 세션이 증가하여 전체 스캔 입력은 동일하지 않다. 귀속 표본·구성 해시·기존 지표가 동일함만 확인하며 성능 개선율은 계산하지 않는다. 기준 main 문서의 991파일·397,105줄과도 같다고 주장하지 않는다. 후 결과의 최대 RSS는 175,587,328B로 200MiB 이하다. 새 해석·리포트는 생성하지 않았다.

로컬 Node 22에서 회귀 151/151 통과(실패·건너뜀 0), 번들 재생성·check-bundle·git diff --check를 확인했다. OS별 CI는 PR head의 Checks에서 확인한다. Windows의 symlink 권한이 없으면 해당 읽기 경계 테스트를 skip으로 표시하며 로컬 성공으로 Windows 수동 검증을 대체하지 않는다.
