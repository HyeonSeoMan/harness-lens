# 지식 베이스

PRD 10장의 항목 형식(개념, 적용 조건, 기대 효과, 부작용, 상호작용, 검증 방법, 출처, 발표일, 확인일, 근거 수준, 반례, 변경 이력)을 따르는 기술별 문서다. 메인테이너가 공식 문서 근거로만 관리하고 루브릭 버전과 함께 갱신한다. 기대 효과는 조건부로만 적고 성능 수치를 주장하지 않는다.

분석 시에는 대상 하네스에 존재하는 구성 요소의 항목(`knowledgeBaseKeys`)만 로드한다.

| 문서 | 키 | what-if 항목 | 규칙 |
|---|---|---|---|
| [verification-loop.md](verification-loop.md) | `verification-loop` | `stop-verify-hook` | VG-L4-51, ES-L4-52 |
| [independent-review.md](independent-review.md) | `independent-review` | `review-subagent` | VG-L3-51 |
| [subagents.md](subagents.md) | `subagents` | `agents-max-turns` | ES-L3-51, ES-L4-54 |
| [model-routing.md](model-routing.md) | `model-routing` | `model-routing` | CE-L3-51 |
| [permissions-deny.md](permissions-deny.md) | 없음 | `permissions-deny` | SB-L3-53 |
| [sandbox.md](sandbox.md) | 없음 | `sandbox` | SB-L4-51 |

키가 없는 두 문서는 카탈로그(`engine/src/technique-catalog.mjs`)의 `kbKey`가 `null`이라 분석 시 자동으로 로드되지 않는다. 나머지 키(`hooks`, `skills`, `mcp`, `context-compaction`, `parallel-execution`)의 문서는 아직 없으며, 분석 프로토콜은 없는 항목을 건너뛴다.
