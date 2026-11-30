# 이벤트 Hook

- 키: `hooks` · what-if 항목: 없음(완료 검증은 `stop-verify-hook`) · 루브릭 0.7.4: 이벤트·명령별 귀속
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
Hook은 Claude Code 수명주기 이벤트에 연결한 핸들러다. `PreToolUse`, `Stop`, `PreCompact` 등 이벤트마다 실행 시점과 차단 동작이 다르다(Hooks).

## 적용 조건
- 설정의 `hooks`에 이벤트와 핸들러를 정의한다. 유효한 `disableAllHooks` 설정과 관리형 정책을 확인한다.

## 기대 효과(조건부)
- 해당 이벤트가 발생하면 등록한 처리를 실행한다. 검증 강제 여부는 이벤트와 반환값에 달려 있다.

## 부작용
- 동기 핸들러는 완료를 기다린다. 시간 제한·실패 동작을 확인해야 한다.

## 상호작용(루브릭)
- 비활성화는 COM-03. 검증 차단은 [verification-loop](verification-loop.md), 압축 전 처리는 [context-compaction](context-compaction.md)을 따른다.

## 검증 방법
- 정적: 이벤트·matcher·명령·차단 표지·timeout과 유효 설정을 확인한다. 분석 중 명령을 실행하지 않는다.

## 반례
- 알림 Hook의 존재만으로 검증 게이트가 생기지 않는다. 종료 코드 2의 효과도 이벤트마다 다르다.

## 출처
- https://code.claude.com/docs/en/hooks (Hook lifecycle, Configuration, Exit code 2 behavior per event, Disable or remove hooks)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.2, 공식 문서 확인).
