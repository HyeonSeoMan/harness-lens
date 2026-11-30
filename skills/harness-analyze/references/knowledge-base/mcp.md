# MCP 서버 연결

- 키: `mcp` · what-if 항목: 없음 · 루브릭 0.7.5: 서버 선언은 축 수준에 직접 귀속하지 않음
- 근거 수준: 공식 문서(official) · 확인일: 2026-11-30 · 발표일: 문서에 표시 없음

## 개념
MCP는 Claude Code를 외부 도구·데이터 소스에 연결한다. 프로젝트 공유 설정은 루트 `.mcp.json`의 `mcpServers`에 둔다(MCP).

## 적용 조건
- 전송 방식·실행 명령 또는 URL·인증을 구성한다. 연결 상태는 `claude mcp get <name>` 등으로 별도 확인한다.

## 기대 효과(조건부)
- 연결과 권한이 유효하면 서버가 제공하는 도구를 사용할 수 있다. 선언만으로 도구 품질·접속 성공·작업 성과를 주장하지 않는다.

## 부작용
- 외부 서버·인증에 의존한다. 출력이 크면 문맥 부담이 생긴다. 기본 출력 상한은 25,000토큰이다(MCP).

## 상호작용(루브릭)
- MCP 선언은 CX·SB의 참고 근거다. `MAX_MCP_OUTPUT_TOKENS`를 25,000 미만으로 두는 별도 설정은 CX-L4-51이다.

## 검증 방법
- 정적: 서버 선언·전송 방식·환경 변수와 헤더의 개수만 확인하고 비밀 값은 출력하지 않는다. 분석 중 서버를 시작하거나 접속하지 않는다.

## 반례
- 선언된 서버가 인증 실패로 사용 불가능할 수 있다.
- 자체 `anthropic/maxResultSizeChars`를 선언한 도구의 텍스트 결과에는 `MAX_MCP_OUTPUT_TOKENS` 대신 그 상한이 적용된다(MCP).

## 출처
- https://code.claude.com/docs/en/mcp (Installing MCP servers, Server status, Project scope, MCP output limits)

## 변경 이력
- 2026-11-30: 최초 작성(루브릭 0.7.2, 공식 문서 확인).
