# 작업별 모델 라우팅

- 키: `model-routing` · what-if 항목: `model-routing` · 루브릭 0.7.1: CE-L3-51
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
Subagent·Skill의 `model` 필드로 작업마다 다른 모델을 쓴다. Subagent `model`은 `sonnet`, `opus`, `haiku`, `fable`, 전체 모델 ID, `inherit`를 받는다. 생략하면 Subagent 모델 순서에 따르며, 기본적으로 시작한 대화와 같은 모델로 실행된다(Subagents).

## 적용 조건
- 작업을 난이도별로 나눌 수 있다. 공식 문서의 별칭 설명: `haiku`는 "단순 작업", `sonnet`은 "일상 코딩 작업", `opus`는 "복잡한 추론 작업"(Model configuration).
- `inherit`가 아닌 값을 하나 이상 정한다(CE-L3-51 조건).

## 기대 효과(조건부)
- 공식 문서는 Subagent로 "Haiku 같은 더 빠르고 저렴한 모델로 작업을 보내 비용을 통제"할 수 있다고 하고(Subagents), "단순한 Subagent 작업에는 `model: haiku`"를 권한다(Costs). 실제 비용 변화는 실측 전에는 주장하지 않는다.

## 부작용
- 저가 모델을 어려운 작업에 쓰면 재작업이 늘 수 있다(루브릭 T9 근거, Costs는 단순 작업에 한정해 권장).

## 상호작용(루브릭)
- 리뷰 역할 Subagent를 `haiku`로 두면 T9(CE↔VG).
- 고비용 도구 차단 Hook(CE-L4-52)과 함께면 CE-L5-70(5).

## 검증 방법
- 정적: Subagent·Skill frontmatter의 `model` 값.
- 실측: 세션 기록의 모델별 토큰 집계를 도입 전후 스냅샷으로 비교한다.

## 반례
- 모든 Subagent에 같은 상위 모델을 지정하면 구조 수준은 3이지만 비용 절감은 없다.
- `CLAUDE_CODE_SUBAGENT_MODEL` 등 다른 경로로 모델이 정해지면 frontmatter만으로 실제 모델을 알 수 없다.

## 출처
- https://code.claude.com/docs/en/sub-agents (`model` 값, 기본 모델 순서, 비용 통제)
- https://code.claude.com/docs/en/model-config (별칭별 용도)
- https://code.claude.com/docs/en/costs (단순 Subagent 작업에 `model: haiku`)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.1, 카탈로그 0.1).
