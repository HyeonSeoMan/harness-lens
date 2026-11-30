# Subagent 실행 한도 (maxTurns)

- 키: `subagents` · what-if 항목: `agents-max-turns` · 루브릭 0.7.1: ES-L3-51, ES-L4-54
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음
- 범위: 이 문서는 Subagent 기술 중 `maxTurns`만 다룬다. 리뷰 역할은 [independent-review](independent-review.md), 모델 지정은 [model-routing](model-routing.md).

## 개념
Subagent frontmatter의 `maxTurns`는 "Subagent가 멈추기 전 최대 에이전트 턴 수"다. 한도에 닿으면 출력이 부분 결과로 표시되어 돌아오고 Claude가 이어서 재개할 수 있다(Subagents, v2.1.246 이상).

## 적용 조건
- 각 Subagent 정의에 `maxTurns`를 둔다. 필드 이름은 표와 정확히 같아야 하며, 모르는 필드는 오류 없이 무시된다(Subagents).
- 값의 적절성은 판정하지 않는다.

## 기대 효과(조건부)
- 한 Subagent 실행의 턴 수에 상한이 생긴다. 비용·안정성 변화는 실측 전에는 주장하지 않는다.

## 부작용
- 한도가 작업보다 작으면 부분 결과가 돌아오고 재개가 필요하다.

## 상호작용(루브릭)
- T5(AU↔CE·ES)를 해소한다(`maxTurns` 없는 Subagent가 트리거).
- Subagent 1개면 ES-L3-51(3), 2개 이상이 모두 가지면 ES-L4-54(4).
- Subagent가 없으면 적용 대상이 없다.

## 검증 방법
- 정적: `.claude/agents/*.md` frontmatter에 `maxTurns`(camelCase)가 있는지.
- 실측: 세션 기록에서 부분 결과로 끝난 Subagent 실행 수.

## 반례
- 오탈자(`max_turns` 등)는 무시되어 한도가 없다.
- 한도가 매우 크면 구조 수준은 오르지만 실제 제한 효과는 거의 없다.

## 출처
- https://code.claude.com/docs/en/sub-agents (frontmatter 표의 `maxTurns`, 필드 이름 규칙)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.1, 카탈로그 0.1).
