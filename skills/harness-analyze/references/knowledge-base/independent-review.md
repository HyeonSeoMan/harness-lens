# 리뷰 서브에이전트 (독립 리뷰)

- 키: `independent-review` · what-if 항목: `review-subagent` · 루브릭 0.7.4: VG-L3-51
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
`.claude/agents/`에 리뷰 역할 Subagent를 정의해 구현과 다른 컨텍스트에서 변경을 검토하게 한다. Subagent는 "자체 컨텍스트 창, 별도 시스템 프롬프트, 도구 접근, 독립 권한"으로 실행된다(Subagents).

## 적용 조건
- 리뷰 기준을 Subagent 프롬프트에 적을 수 있다.
- 호출은 자동 게이트가 아니다. Claude는 "작업이 Subagent 설명과 맞으면 위임"하며, 사용자가 이름으로 호출할 수도 있다(Subagents).

## 기대 효과(조건부)
- 리뷰가 메인 대화와 분리된 컨텍스트에서 이뤄진다. 결함 발견 효과는 리뷰 기준과 호출 빈도에 달려 있으며 실측 전에는 주장하지 않는다.

## 부작용
- Subagent는 "자체 요청을 보내며 메인 대화와 같은 사용 한도에 포함"된다(Subagents). 별도 모델 호출이다(루브릭 T2).
- fork가 아닌 Subagent는 "새로 시작해 컨텍스트를 모으는 시간이 필요할 수 있다"(Subagents).

## 상호작용(루브릭)
- T2(VG↔CE) 트리거. `maxTurns`가 없으면 T5.
- 리뷰 역할의 `model`이 `haiku`면 T9(CE↔VG).
- 수준 3(procedure)이다. 강제 차단이 필요하면 완료 차단 Hook([verification-loop](verification-loop.md))과 함께 쓴다.

## 검증 방법
- 정적: `.claude/agents/*.md`에 리뷰 역할 정의와 `description`이 있는지.
- 실측: 세션 기록에서 해당 Subagent 호출 횟수를 본다. 호출이 없으면 구조 수준만 있고 효과는 미확인이다.

## 반례
- 정의만 있고 호출되지 않으면 검증 효과가 없다.
- 구현 에이전트와 같은 기준·같은 모델로 리뷰하면 같은 누락을 반복할 수 있다.

## 출처
- https://code.claude.com/docs/en/sub-agents (컨텍스트 분리, 위임 방식, 사용 한도, 지연)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.1, 카탈로그 0.1).
