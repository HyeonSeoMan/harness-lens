# 지식 베이스

PRD 10장의 항목 형식(개념, 적용 조건, 기대 효과, 부작용, 상호작용, 검증 방법, 출처, 발표일, 확인일, 근거 수준, 반례, 변경 이력)을 따르는 기술별 문서다. 메인테이너가 공식 문서 근거로만 관리하고 루브릭 버전과 함께 갱신한다. 기대 효과는 조건부로만 적고 성능 수치를 주장하지 않는다.

분석 시에는 대상 하네스에 존재하는 구성 요소의 항목(`knowledgeBaseKeys`)만 로드한다.

| 문서 | 키 | what-if 항목 | 규칙 |
|---|---|---|---|
| [verification-loop.md](verification-loop.md) | `verification-loop` | `stop-verify-hook` | VG-L4-51, ES-L4-52 |
| [independent-review.md](independent-review.md) | `independent-review` | `review-subagent` | VG-L3-51 |
| [subagents.md](subagents.md) | `subagents` | `agents-max-turns` | ES-L3-51, ES-L4-54 |
| [model-routing.md](model-routing.md) | `model-routing` | `model-routing` | CE-L3-51 |
| [permissions-deny.md](permissions-deny.md) | `permissions-deny` | `permissions-deny` | SB-L3-53 |
| [sandbox.md](sandbox.md) | `sandbox` | `sandbox` | SB-L4-51 |
| [hooks.md](hooks.md) | `hooks` | 없음 | 이벤트·명령별 귀속 |
| [skills.md](skills.md) | `skills` | 없음 | CX-L3-51, CX-L3-52 |
| [mcp.md](mcp.md) | `mcp` | 없음 | 서버 선언은 축 수준에 직접 귀속하지 않음 |
| [context-compaction.md](context-compaction.md) | `context-compaction` | 없음 | CX-L4-52 |
| [parallel-execution.md](parallel-execution.md) | `parallel-execution` | 없음 | TP-L3-51, TP-L3-52, TP-L4-70, TP-L5-70 |

현재 엔진이 선택하는 11개 키와 카탈로그의 모든 `kbKey`에 대응하는 문서가 있다. `permissions-deny`·`sandbox`는 무력화되지 않은 해당 설정 근거가 있을 때 분석 키에도 포함한다. 문서의 공식 동작 설명과 루브릭의 정적 판정은 구분하며, 구성의 존재만으로 실제 성과를 단정하지 않는다.
