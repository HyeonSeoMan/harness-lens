# Subagent 병렬 실행

- 키: `parallel-execution` · what-if 항목: 없음 · 루브릭 0.7.5: TP-L3-51, TP-L3-52, TP-L4-70, TP-L5-70
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
백그라운드 Subagent는 메인 작업과 동시에 실행된다. `background: true`는 Claude가 기다리려 해도 백그라운드 실행을 유지한다(Subagents).

## 적용 조건
- 병렬 작업 절차와 Subagent를 정의한다. 별도 저장소 복사본이 필요하면 `isolation: worktree`를 둔다(Subagents).

## 기대 효과(조건부)
- 메인 대화를 계속하면서 위임 작업을 진행할 수 있다. 실제 소요 시간·토큰 변화는 실측 전에는 주장하지 않는다.

## 부작용
- 완료 결과는 나중에 알림으로 돌아온다. 권한이 필요한 도구 호출은 메인 세션에 승인을 요청한다(Subagents).

## 상호작용(루브릭)
- `background: true`는 TP-L3-51, parallel 역할 절차는 TP-L3-52. 함께면 TP-L4-70이다.
- 같은 background Subagent에 `maxTurns`와 `isolation: worktree`가 있으면 TP-L5-70. 이는 구조 수준이며 성능 점수가 아니다.
- T8(TP↔CE), 한도 없는 Subagent는 T5. 한도는 [subagents](subagents.md)를 따른다.

## 검증 방법
- 정적: 역할·background·maxTurns·isolation이 어느 Subagent에 있는지 확인한다. 분석 중 위임 실행을 시작하지 않는다.
- 실측: 기존 세션의 처리 시간·토큰 집계를 비교한다.

## 반례
- `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`이면 Subagent 완료를 기다린다(Subagents). parallel 역할 이름만으로 실제 동시 실행은 입증되지 않는다.

## 출처
- https://code.claude.com/docs/en/sub-agents (Frontmatter reference, Run subagents in foreground or background, Tools, permissions, and results of background subagents)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.2, 공식 문서 확인).
