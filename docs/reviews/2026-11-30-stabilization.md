# 안정화 기록: 인벤토리 여유, 샘플 리포트, 내장 근거 재확인

확인일: 2026-11-30. 기준 커밋: main `8077ef7`(#31, 루브릭 0.7). 엔진 0.6.0 → 0.6.1. 루브릭 번호는 0.7 그대로이고, 내장 근거 제외 조건만 정정했다.

## ① 압축 인벤토리 여유 (PRD §11.1 압축 정책)

[0.7 기록](2026-11-30-rubric-0.7.md)에서 DiceForge는 비교를 포함하면 5,964토큰으로 6,000 상한까지 여유가 거의 없었다. 오늘 다시 재 보니 세션이 늘어 비교 없이도 5,990이었고, 비교를 포함하면 세션 참고 집계 `sessions.tokens`(실측 토큰 세부)까지 생략한 뒤에야 5,887이 됐다.

### 바꾼 것

- 새 무손실 단계 `object_rows`를 추가했다. 기존 무손실 생략으로도 5,400 목표를 넘으면, **fact를 줄이기 전에** 키가 반복되는 객체 배열을 배열 행으로 접는다. 열 이름은 `compaction.rows`에 한 번만 적는다. 대상 배열은 `inventory.components`, `evidence`, `axes`, `tensionCandidates`, `sessions.axisMetrics`, `limitations`다.
- 값, 중첩 객체, 배열 순서는 그대로 둔다. 그래서 근거 ID, 규칙, fact, 실측 수치가 바뀌지 않고, `readSourceRefs`의 구성 요소 인덱스도 행 인덱스와 같다. 행 끝의 빈 값은 잘라 두며, `null`이나 잘린 값은 키가 없다는 뜻이다. 이는 기존 생략 규칙과 같다.
- 단계 순서는 다음과 같다. 기본 생략 → 기존 무손실 생략 → `object_rows` → fact 축별 상위 N개 → 설명 속성·내장 fact 생략 → (6,000을 넘을 때만) 세션 참고 집계 생략. `object_rows`가 켜지면 그 뒤 단계에도 모두 적용된다. 크기가 목표 안이면 접지 않으므로, 작은 하네스의 입력 모양은 바뀌지 않는다.
- 복원 규칙은 [engine-cli.md §12](../spec/engine-cli.md)에 공개했다. LLM이 읽는 방법은 [analysis-protocol.md §2.2](../../skills/harness-analyze/references/analysis-protocol.md)에 있다. 테스트는 공개 규칙대로 행을 객체로 되돌린 뒤 원본과 비교한다.

### 측정 (DiceForge, 결과 디렉터리는 작업 공간 밖 임시 경로, 대상 프로젝트 쓰기 없음)

같은 시점, 같은 세션 기록에서 두 엔진 번들을 비교했다. 비교 포함 측정은 각 엔진으로 첫 분석을 확정한 직후의 재분석이다.

| 경우 | 0.6.0 (#31) | 0.6.1 (이 변경) |
|---|---|---|
| 비교 없음 | 5,990 (fact 축당 1, 설명 속성·내장 fact 생략) | **5,300** (fact 축당 1, 설명 속성·내장 fact 유지) |
| 비교 포함 | 5,887 (위에 더해 **`sessions.tokens` 생략**) | **5,256** (설명 속성·내장 fact 생략, 세션 집계 전부 유지) |

- 두 경우 모두 5,400 목표 안에 들었고, 6,000 상한까지 700토큰 이상 남는다.
- 실측 토큰 세부(`sessions.tokens`)는 더 이상 잘리지 않는다.
- `object_rows`만의 효과는 비교 포함 기준으로 약 1,150토큰이다(무손실 생략 직후 7,344 → 6,193).
- 남은 손실은 fact 생략 30개(축당 1개만 남김)다. 이 근거들도 ID·경로·규칙은 남고, 정식 인벤토리와 스냅샷에는 fact 전부가 남는다. 근거 수가 더 늘면 다시 목표를 넘을 수 있다. 그때는 기존 규칙대로 설명 속성을 먼저 줄이고, 마지막으로 세션 참고 집계를 줄인다.

## ② 샘플 프로젝트 리포트

- `examples/sample-project/build-report.mjs`로 0.7 분석을 다시 돌렸다.
- 레이더는 첫 분석 2·3·3·1(실측 2)·1·2(실측 3)·4·3, 재분석 2·4·4·1(실측 1)·1·2(실측 3)·4·3이다. #31 스크린샷과 README 설명(VG·ES 3→4, TP 실측 2→1, TP·CE는 내장 1)과 같다.
- 샘플 압축 인벤토리는 약 4,900토큰이라 행 접기가 적용되지 않는다. 그래서 리포트 내용은 바뀌지 않는다.
- 엔진 버전 표기(0.6.0 → 0.6.1)가 리포트 머리말과 바닥글에 나오므로 스크린샷을 다시 찍었다. 휴대폰 2번째 구간은 픽셀이 같아 바뀌지 않았다.

## ③ 내장 근거 9개 공식 문서 재확인

아래 공식 문서를 다시 읽었다(2026-11-30). 확인한 문장만 반영했다.

| 규칙 | 결과 | 출처 |
|---|---|---|
| SC-L1-90 Plan | 설명 일치(plan 모드 연구용, 읽기 전용 도구, Write·Edit 거부). **누락 제외 조건:** `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1`이 내장 Explore·Plan을 제거한다(v2.1.198 이상). 제외 조건에 추가했다 | https://code.claude.com/docs/en/sub-agents#built-in-subagents |
| VG-L1-90 /code-review | 일치(번들 Skill, 변경분 정확성 버그 검토, 같은 이름 사용자 Skill이 대체) | https://code.claude.com/docs/en/commands#all-commands, https://code.claude.com/docs/en/skills#bundled-skills |
| TP-L1-90 /batch | 일치(5~30개 단위, 단위마다 격리된 worktree의 background 서브에이전트) | https://code.claude.com/docs/en/commands#all-commands |
| ES-L1-90 Hook 기본 timeout | 일치(command·http·mcp_tool 600, prompt 30, agent 60). 설명 보강: UserPromptSubmit·PreModelSwitch·PostModelSwitch에서는 30, MessageDisplay에서는 10이고, `async: true` command Hook에는 timeout을 적용하지 않는다 | https://code.claude.com/docs/en/hooks#common-fields |
| ES-L1-91 체크포인트 | 일치(파일 편집 도구 변경 추적, `/rewind`, Bash만 바꾼 파일 미추적). 끄는 방법: `CLAUDE_CODE_DISABLE_FILE_CHECKPOINTING`, `fileCheckpointingEnabled` | https://code.claude.com/docs/en/checkpointing#automatic-tracking, https://code.claude.com/docs/en/env-vars, https://code.claude.com/docs/en/settings-reference |
| CE-L1-90 프롬프트 캐싱 | 일치(자동). `DISABLE_PROMPT_CACHING`과 `_FABLE`·`_HAIKU`·`_OPUS`·`_SONNET` 변형이 있다. 모델별 변형 하나로도 빼는 현재 규칙은 보수적이라 유지했다 | https://code.claude.com/docs/en/costs#reduce-token-usage, https://code.claude.com/docs/en/env-vars |
| CX-L2-90 자동 압축 | 일치(한도 근처에서 오래된 기록 요약). `DISABLE_AUTO_COMPACT`, `DISABLE_COMPACT`, `autoCompactEnabled` | https://code.claude.com/docs/en/costs#reduce-token-usage, https://code.claude.com/docs/en/env-vars |
| AU-L1-90·SB-L1-90 기본 권한 | 표 일치(작업 디렉터리 안 읽기는 승인 불필요, Bash·파일 수정·웹 가져오기·웹 검색은 승인 필요, 각각 내장 예외 있음). **불일치:** `defaultMode: acceptEdits`는 파일 수정과 일부 파일 시스템 명령을 자동 승인한다. 그런데도 "파일 수정은 승인 요청" 근거를 남기고 있었다. 제외 조건에 `acceptEdits`를 추가했다. 프로젝트·로컬 설정의 `auto`·`bypassPermissions`는 적용되지 않는다는 문장도 다시 확인했다(COM-11 유지) | https://code.claude.com/docs/en/permissions#permission-system, https://code.claude.com/docs/en/permissions#permission-modes, https://code.claude.com/docs/en/settings |

- 상한은 모두 2(COM-12)이고, 내장 2는 CX 하나다. 문서와 어긋나는 점이 없어 바꾸지 않았다.
- `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS`와 `skillOverrides` 값 목록은 이번 조회에서 원문 문장으로 다시 읽지 못했다. env-vars·settings-reference 요약에서만 확인했다. 두 조건 모두 기능을 빼는 쪽(보수적)이라 그대로 두고, 이 사실만 기록한다.
- 정정은 루브릭 변경 이력 "0.7 (2026-11-30 정정)"에 적었다. 해당 설정이 있는 구성에서만 그 내장 근거가 빠진다. 그 축에 사용자 근거가 없으면 수준이 1→0이 된다.

## 원칙 확인

- 임의 점수 없음: 새 압축 단계는 표현만 바꾸고 수준 계산에 관여하지 않는다. 내장 정정은 문서 문장에 근거한 제외 조건뿐이다.
- Read Only: 대상 프로젝트에는 쓰지 않았고, 결과 디렉터리는 임시 경로다.
- 성능 예산: 전체 테스트(성능 예산 포함)가 통과했다. DiceForge `prepare`는 약 3.8초다.
