# Skill 지연 로드와 실행 문맥

- 키: `skills` · what-if 항목: 없음 · 루브릭 0.7.2: CX-L3-51, CX-L3-52
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
Skill은 `SKILL.md`의 frontmatter와 본문으로 구성된다. 일반 세션에서는 설명 목록을 읽고 호출할 때 본문을 로드한다(Skills).

## 적용 조건
- 프로젝트 `.claude/skills/<name>/SKILL.md` 등에 정의한다. `description`으로 사용 조건을 적는다.
- `disable-model-invocation: true`는 모델의 자동 호출을 막는다. `context: fork`는 별도 Subagent 문맥에서 실행한다.

## 기대 효과(조건부)
- 본문을 필요할 때 로드할 수 있다. 별도 문맥 실행은 메인 대화와 작업 문맥을 분리한다. 토큰 절감량은 단정하지 않는다.

## 부작용
- 호출한 본문은 이후 턴에도 문맥에 남는다. 설명 목록도 문맥을 사용하며 예산 초과 시 일부 설명이 빠진다.

## 상호작용(루브릭)
- 역할 없는 Skill은 CX-L3-51, `context: fork`는 CX-L3-52. 역할·모델 근거는 별도 귀속한다.
- 격리 위임과 출력 상한을 결합하면 CX-L5-70, 격리·요약에는 T6가 있다.

## 검증 방법
- 정적: frontmatter·역할·본문 크기·참조 파일을 확인한다. Skill을 호출하거나 스크립트를 실행하지 않는다.

## 반례
- 긴 본문을 자주 호출하면 지연 로드만으로 문맥 사용량을 줄였다고 할 수 없다. 자동 호출을 막으면 해당 설명도 모델 문맥에 들어가지 않는다.

## 출처
- https://code.claude.com/docs/en/skills (Frontmatter reference, Control who invokes a skill, Skill content lifecycle, Skill descriptions are cut short, Run skills in a subagent)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.2, 공식 문서 확인).
