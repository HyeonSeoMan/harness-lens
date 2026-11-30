# permissions.deny 규칙

- 키: `permissions-deny` · what-if 항목: `permissions-deny` · 루브릭 0.7.5: SB-L3-53
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
설정의 `permissions.deny`로 도구 호출을 막는다. 규칙은 "deny, ask, allow 순으로 평가되고 처음 맞는 규칙이 결과를 정하며", "allow 규칙은 deny 규칙에 예외를 만들 수 없다"(Permissions).

## 적용 조건
- 막을 도구·경로를 규칙 문법으로 적을 수 있다. 도구 이름만 적으면 도구가 컨텍스트에서 빠지고, `Bash(rm *)` 같은 범위 규칙은 맞는 호출만 막는다(Permissions).
- 규칙이 막는 대상의 적절성은 판정하지 않는다.

## 기대 효과(조건부)
- 맞는 호출이 승인 없이 실행되지 않는다. PreToolUse Hook이 `"allow"`를 돌려줘도 맞는 deny 규칙이 호출을 막는다(Permissions).

## 부작용
- 도구 이름 전체를 막으면 그 도구를 쓰는 작업이 불가능해진다.

## 상호작용(루브릭)
- (a) 넓은 자율 근거가 함께 있으면 S3(SB→AU) 시너지, deny가 없을 때 맞는 T3(AU↔VG·SB)를 해소한다.

## 검증 방법
- 정적: 유효 설정(병합 후)의 `permissions.deny` 개수와 패턴.
- 범위 확인: Bash 인자 패턴이 우회 형태(경로 지정, `sh -c`)까지 막는지 사람이 검토한다.

## 반례
- 공식 문서: "명령 인자를 제한하려는 Bash 권한 패턴은 취약하다", deny·ask 규칙은 "Claude가 보통 만드는 호출을 다루며 프로그램 주변의 보안 경계가 아니다". 경로 지정이나 `sh -c` 안의 같은 프로그램은 맞지 않는다(Permissions).
- 명령 텍스트와 무관한 파일·네트워크 강제가 필요하면 sandbox를 함께 쓰라고 안내한다([sandbox](sandbox.md)).

## 출처
- https://code.claude.com/docs/en/permissions (평가 순서, 도구 전체·범위 규칙, Bash 규칙 한계, Hook과의 우선순위)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.1, 카탈로그 0.1).
- 2026-11-30: 카탈로그 kbKey와 유효 규칙 기반 분석 키 연결(루브릭 0.7.2).
