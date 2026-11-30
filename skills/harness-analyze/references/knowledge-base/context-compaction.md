# 컨텍스트 압축과 PreCompact Hook

- 키: `context-compaction` · what-if 항목: 없음 · 루브릭 0.7.2: CX-L4-52
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
Claude Code는 한도 근처에서 대화를 요약한다. `PreCompact` Hook은 압축 직전에 실행되며 `manual`·`auto` matcher로 구분한다(Hooks, How Claude Code works).

## 적용 조건
- 압축 전 처리가 필요하면 유효 설정에 `PreCompact`를 둔다. 자동 압축 자체와 Hook 존재는 별도 사실이다.

## 기대 효과(조건부)
- 차단하지 않고 종료 코드 0으로 끝나면 stdout이 압축 요약 지침으로 쓰인다(Hooks). 보존 품질은 별도 검토한다.

## 부작용
- 요약 과정에서 이전의 상세 지시가 빠질 수 있다. 지속 규칙은 `CLAUDE.md`에 둔다(How Claude Code works).

## 상호작용(루브릭)
- PreCompact 존재는 CX-L4-52, 비활성화는 COM-03. 격리·요약의 세부 손실은 T6다.

## 검증 방법
- 정적: 이벤트·matcher·명령과 비활성화 설정을 확인한다. 분석 중 Hook을 실행하지 않는다.
- 실측: 기존 세션의 압축 횟수·문맥 사용량을 비교한다.

## 반례
- Hook 존재만으로 필수 정보 보존이 입증되지 않는다. 압축을 차단하면 한도 오류 회복 상황에서는 현재 요청이 실패할 수 있다(Hooks).

## 출처
- https://code.claude.com/docs/en/hooks#precompact (실행 시점, matcher, stdout, 차단 동작)
- https://code.claude.com/docs/en/how-claude-code-works#when-context-fills-up (요약과 상세 지시 손실, 지속 규칙)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.2, 공식 문서 확인).
