# sandbox 켜기

- 키: `sandbox` · what-if 항목: `sandbox` · 루브릭 0.7.2: SB-L4-51
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
설정의 `sandbox.enabled: true`로 Claude가 실행하는 셸 명령에 OS가 강제하는 경계를 둔다. 쓰기는 작업 디렉터리·사용자별 임시 디렉터리·추가한 디렉터리로 제한되고, 네트워크는 허용 도메인(초기값 비어 있음)을 확인하는 로컬 프록시를 거친다. 기본값은 꺼짐이다(Sandboxing).

## 적용 조건
- macOS, Linux, WSL2. 네이티브 Windows에서는 sandbox 없이 실행된다(Sandboxing).
- 우선순위가 높은 설정 출처가 같은 키를 덮지 않는다(루브릭 COM-09).

## 기대 효과(조건부)
- 셸 명령의 파일·네트워크 접근이 명령 텍스트와 무관하게 제한된다. 자동 허용을 켜면 sandbox 안에서 실행되는 명령은 승인 요청 없이 실행된다(Sandboxing).

## 부작용
- sandbox 안에서 실패하는 명령이 생긴다. Claude는 `dangerouslyDisableSandbox`로 sandbox 밖 재시도를 요청할 수 있고, `allowUnsandboxedCommands: false`로 끌 수 있다(Sandboxing).

## 상호작용(루브릭)
- 관리형 SB 근거(SB-L4-53)와 함께면 SB-L5-70(5).

## 검증 방법
- 정적: 유효 설정의 `sandbox.enabled`, `excludedCommands`, `allowUnsandboxedCommands`, `failIfUnavailable`.

## 반례
- 범위는 셸 명령뿐이다. "Claude의 파일 도구, MCP 서버, Hook은 sandbox 밖에서 실행된다"(Sandboxing).
- 플랫폼이 지원하지 않거나 시작 시 의존성 확인이 실패하면 기본적으로 sandbox 없이 실행된다. `sandbox.failIfUnavailable: true`면 시작을 중단한다(Sandboxing).
- `excludedCommands`에 든 명령은 "전체 접근 권한으로" 실행된다(Sandboxing).

## 출처
- https://code.claude.com/docs/en/sandboxing (격리 범위, 지원 OS, 설정 키, 재시도·제외·실패 시 동작)
- https://code.claude.com/docs/en/settings (설정 파일과 우선순위)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.1, 카탈로그 0.1).
- 2026-11-30: 카탈로그 kbKey와 유효 규칙 기반 분석 키 연결(루브릭 0.7.2).
