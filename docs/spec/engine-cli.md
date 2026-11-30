# 엔진 CLI 명세 v0.1

- 대상: MVP 1 결정론적 엔진 `skills/harness-analyze/scripts/harness-lens.mjs`(소스 `engine/`)
- 관련: PRD v0.3 §5, FR-02~FR-11, §6.1, §9, §11, §11.1, §14.1 / `docs/research/01~03`
- 데이터 계약: `skills/harness-analyze/schemas/analysis.schema.json` (schemaVersion `0.1`)
- 수준 규칙: `skills/harness-analyze/references/evaluation-rubric.md` (rubricVersion `0.7.5`, 구조 수준 0~5). `rubricVersion`은 `주.부` 또는 `주.부.패치` 문자열이며(0.7.1부터 패치 자리 사용), 비교·가드는 문자열 전체가 같은지만 본다
- LLM 절차: `skills/harness-analyze/references/analysis-protocol.md`

## 1. 원칙

| 원칙 | 엔진의 약속 |
|---|---|
| 런타임 | Node.js 20 이상. 런타임 의존성 없는 단일 ESM 번들이다. 진입부는 구버전 Node에서도 파싱되는 문법으로 버전만 확인한 뒤 본체를 동적 `import()`한다 |
| 읽기 전용 | 분석 대상 파일을 쓰지 않는다. 쓰기는 결과 디렉터리(`<project>/.harness-lens/`)에만 한다 |
| 실행 없음 | Hook, MCP 서버, 스크립트, `git`을 실행하지 않는다. 자식 프로세스는 `render --open`의 OS 기본 브라우저 열기 하나뿐이다 |
| 네트워크 없음 | 어떤 서브커맨드도 네트워크에 접속하지 않는다. 텔레메트리가 없다 |
| 원문 최소화 | 세션 기록은 허용 목록 필드의 숫자만 집계한다. 설정은 구조 사실과 짧은 발췌(비밀정보 제거 후)만 남긴다 |
| 결정론 | 같은 입력이면 엔진 산출물이 바이트 단위로 같다(§10) |
| 안전한 실패 | 실패해도 하네스와 기존 정상 스냅샷을 훼손하지 않는다(§11) |

## 2. 호출 형식

```sh
node <skill-dir>/scripts/harness-lens.mjs <subcommand> [options]
```

공통 옵션:

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `--project <path>` | 현재 디렉터리에서 위로 올라가며 처음 만나는 `.git`(디렉터리 또는 파일)이 있는 곳 | 수집 루트. 워크트리면 그 워크트리를 수집한다. 세션 귀속용 메인 저장소 경로 `R`은 `.git` 파일의 `gitdir`로 따로 구한다 |
| `--out <path>` | `<project>/.harness-lens` | 결과 디렉터리. 프로젝트 밖으로 지정할 수 있다 |
| `--scope project\|project_and_user` | `project` | `project_and_user`면 사용자·관리형 설정을 함께 수집한다 |
| `--config-dir <path>` | `$CLAUDE_CONFIG_DIR` 또는 `~/.claude` | Claude Code 설정·세션 기록 위치 |
| `--json` | 끔 | stdout에 결과 JSON 객체 하나만 쓴다. 사람용 메시지와 진행 표시는 항상 stderr로 보낸다 |
| `--now <ISO 8601>` | 현재 시각 | 테스트용 시각 고정. 결정론 검사에 쓴다 |
| `--strict-budget` | 끔 | 성능 예산을 넘으면 종료 코드 60으로 실패한다(테스트용) |
| `--quiet` | 끔 | stderr 진행 표시를 끈다 |

## 3. 종료 코드

| 코드 | 의미 | 기존 결과 |
|---|---|---|
| 0 | 성공 | — |
| 1 | 내부 오류(버그). stderr에 스택 대신 한 줄 메시지와 `runs/<runId>/error.json` 경로 | 보존 |
| 2 | 사용법 오류(알 수 없는 옵션, 필수 인자 없음) | 보존 |
| 10 | 런타임 미지원(Node < 20, 지원하지 않는 플랫폼). stdout(`--json`) 또는 stderr에 설치 안내 한 줄 | 보존 |
| 11 | 결과 디렉터리 잠김(다른 분석 진행 중) 또는 쓰기 불가 | 보존 |
| 12 | 프로젝트 루트를 찾을 수 없거나 읽을 수 없음 | 보존 |
| 30 | 검증 실패(스키마 또는 V-* 의미 검사). 스냅샷을 만들지 않는다 | 보존 |
| 31 | 버전·무결성 불일치(스키마·루브릭·엔진 버전이 run과 다름, 엔진 영역이 바뀜) | 보존 |
| 40 | 스냅샷 쓰기 실패. 스테이징을 지우고 이전 상태로 둔다 | 보존 |
| 41 | 지정한 스냅샷·run이 없음 | 보존 |
| 50 | 렌더링 실패. 스냅샷은 저장됐다 | 보존 |
| 60 | 성능 예산 초과(`--strict-budget`일 때만) | 보존 |

수집 중 일부 파일을 읽지 못하거나 세션 기록이 없어도 실패가 아니다. 각각 `inventory.sources[].status`와 `sessions.status`로 보고한다(FR-02, FR-10).

## 4. 서브커맨드

LLM 절차는 `prepare`와 `finalize` 두 번만 호출한다. 나머지는 이 둘을 이루는 단계이며 개별 실행과 테스트를 위해 공개한다.

```text
prepare  = check-runtime → collect → aggregate-sessions → diff(직전 스냅샷) → 성숙도 계산 → 압축 인벤토리
(LLM이 interpretation.json 작성)
finalize = validate → snapshot → render
```

목적 프로필 절차(§4.11)는 분석과 따로 돈다. LLM은 `purpose-prepare`와 `purpose-finalize`를 호출하고, 확정 프로필이 있으면 이후 `prepare`가 참조·표지를 함께 만든다.

```text
purpose-prepare  = 후보 파일명 + 빈 골격(문서 내용 미열람)
(사용자가 문서 최대 3개 선택·전송 고지 동의 → LLM이 purpose/draft.json 작성 → 사용자 검토)
purpose-finalize = 형식 검증 → (--confirm) rangeHash 계산 → profile.json 저장, 이전 확정본은 history/
```

### 4.1 `check-runtime`

- 목적: 실행 조건을 확인한다(PRD §5 2단계).
- 검사
  - Node ≥ 20.0.0
  - `process.platform` ∈ {darwin, linux, win32}
  - `--out` 디렉터리를 만들거나 쓸 수 있는가
- 출력(`--json`): `{ "ok": true, "node": "v22.22.1", "platform": "darwin" }`
- 실패 시 출력
  - `{ "ok": false, "code": "node_too_old", "message": "Harness Lens 엔진에는 Node.js 20 이상이 필요합니다. https://nodejs.org 에서 설치한 뒤 다시 요청하세요." }`
  - 종료 코드 10. 메시지는 한 줄이다.
- 부작용: 없음. 디렉터리 쓰기 가능 여부는 만들지 않고 상위 디렉터리 권한으로 판단한다.

### 4.2 `collect`

- 목적: 읽기 전용 구성 수집과 구조 판정(FR-02, FR-03 데이터, FR-05 해시).
- 입력: 프로젝트 루트, `--scope`, `--no-builtins`(선택). 수집 대상은 §6.
- 처리
  1. 출처를 찾고 읽는다.
  2. 비밀정보를 제거한다(§7).
  3. 구성 요소를 식별한다. Harness Lens 자신은 `kind: "harness_lens"`다.
  4. 근거를 추출하고 루브릭 규칙으로 축을 귀속한다.
     - 루브릭 0.5: 일반 차단 Hook의 SB-L3-52(0.6까지 SB-L2-02)는 유지한다. SC·VG·CE 귀속 PreToolUse에서 상수 경로·위험 git·matcher·차단 분기가 일치하면 SB-L3-54(0.6까지 SB-L2-04) 근거다. 이때 동일 Hook에 별도 보호 사실 ID를 만들어 단일 귀속을 유지한다. 읽기 실패 상한과 disableAllHooks 무력화는 두 사실에 모두 적용한다. 스크립트 실행 없이 정적 패턴만 보고, 보호 근거 fact에 도구 호출 한정·죽은 코드 미판별·우회 가능성을 남긴다.
  5. 루브릭 0.7 내장 근거(evaluation-rubric.md §1.10)를 더한다. 공식 문서로 확인한 Claude Code 기본 기능의 고정 프로필이며 `kind`·`origin`이 `builtin`이고 경로는 합성 `builtin/claude-code/<slug>`다. 수집한 설정이 기능을 끄거나 대체하면 그 항목을 뺀다. 구성 해시·`sources`·구성 변경 비교에는 넣지 않고 `meta.scope.sources`에 `builtin`을 더한다. `--no-builtins`이면 전부 빼고 한계 `builtin_evidence_excluded`를, 넣었으면 `builtin_evidence_included`를 남긴다. Claude Code를 실행하거나 버전을 추정하지 않는다.
  6. 수준(0~5)·범위를 계산하고 긴장 후보를 찾는다. 내장 근거는 상한 2이고 결합 규칙·긴장 후보에 쓰지 않는다.
  7. 구성 해시를 계산한다.
- 출력: `runs/<runId>/inventory.json`. 스키마의 `engine` 중 `inventory`, `evidence`, `axes`(성숙도 제외), `tensionCandidates`, `limitations`와 `meta` 초안을 담는다. `--json`이면 `{ "ok", "runId", "configurationHash", "components", "evidence", "unreadable" }` 요약을 낸다.
- 구성 해시: 수집한 파일마다 (정규화한 상대 경로, 내용 sha256)를 만든다.
  - 내용은 CRLF → LF, UTF-8 BOM 제거로 정규화한다.
  - 이 쌍을 경로 사전순으로 이어 붙여 sha256을 계산한다(`sha256:<hex>`).
  - `.harness-lens/`와 `skipped_sensitive` 파일은 넣지 않는다.
  - 읽지 못한 출처는 `(경로, "unreadable")`로 넣는다.

### 4.3 `aggregate-sessions`

- 목적: 세션 기록 실측 집계(FR-10, PRD §6.1). 원문을 저장하지 않고 LLM에 넘기지 않는다.
- 입력: `--config-dir`의 `projects/` 아래 `*.jsonl`, `.harness-lens/sessions/` 커서와 누적 집계, `.harness-lens/config.json`(선택).
- 옵션
  - `--no-sessions`: 건너뛴다. `status: "disabled"`가 된다.
  - `--full-rescan`: 커서를 무시하고 처음부터 다시 읽는다.
- 출력
  - `prepare` 안에서: `runs/<runId>/sessions.json`(스키마 `engine.sessions`)과 새 누적 상태 `runs/<runId>/sessions.staging/`. 확정(`sessions/` 교체)은 `snapshot` 성공 뒤에만 한다(§8.4, FR-09).
  - 단독 실행: 확정된 누적 상태에 새 바이트를 더한 결과를 stdout에 낼 뿐 아무것도 쓰지 않는다. `--json`이면 `{ "ok", "status", "reason", "sessions" }`이다.
- `.harness-lens/config.json`의 `sessions.enabled: false`도 `--no-sessions`와 같다.
- 상태
  - `available`: 정상
  - `partial`: 건너뛴 줄 비율 > 5% 또는 미지원 버전 구간이 있음
  - `unavailable`: 기록 없음, 읽기 불가, 필수 4필드가 하나도 없음
  - `disabled`: `--no-sessions`
- `unavailable`·`disabled`면 모든 축이 예측으로 남는다. `reason`을 적는다.
  - `no_session_logs`: 기록도 누적 집계도 없다
  - `session_format_unsupported`: 줄은 있지만 필수 4필드를 가진 응답이 하나도 없다
  - `session_aggregation_failed`: 예상 밖 오류. 분석은 멈추지 않는다
  - `available`이어도 귀속된 세션이 없으면 `reason: "no_attributed_sessions"`다
  - `partial`의 사유는 `session_lines_skipped`다
- 세부 규칙은 §8.

### 4.4 `prepare` (LLM이 호출)

- 목적: LLM 해석 전에 필요한 엔진 값을 모두 만든다.
- 처리
  1. `check-runtime`, `collect`, `aggregate-sessions`를 차례로 실행한다.
  2. 직전 호환 스냅샷이 있으면 `diff`로 `comparison`을 만든다.
  3. 축마다 `maturity`·`measured`·실측 범위를 계산한다(루브릭 §1.8~1.9).
  4. 자기 비용(`selfCost`)을 계산한다.
- 출력 파일(`runs/<runId>/`)
  - `draft.json`: `meta`와 `engine` 전체. 이 파일의 정규화 sha256을 `run.json`에 기록한다.
  - `inventory.compact.json`: LLM 입력. `draft.json`에서 다음을 뺀다.
    - `sessions.contextPerTurn.series`
    - `sessions.tokens.byModel`
    - `inventory.sources` 중 `status: "absent"`인 항목
    - `inventory.components[].contentHash`(변경 탐지용이라 해석에 쓰지 않는다)
    - 값이 `null`이거나 빈 배열인 키 전부(생략 규칙). 없는 키는 스키마상 그 필드의 `null` 또는 빈 배열로 읽는다
    - 대신 `knowledgeBaseKeys`(§4.4.1)와 `compaction`(`omitted`, `factLimitPerAxis`, `omittedFacts`, 실제 생략 출처가 있으면 `readSourceRefs`, 행으로 접었으면 `rows`)을 더한다.
    - 목표 크기는 6,000토큰 이하다(§12). 5,400토큰 여유 목표를 넘으면 먼저 §12의 무손실 생략을 적용하고, 그래도 넘으면 객체 배열을 행으로 접는다(`object_rows`, `compaction.rows`에 열 이름). 그래도 넘으면 근거 `fact`를 축(`primaryAxis`, 없으면 미귀속 묶음)별 상위 N개만 남기고 나머지 근거는 `fact` 없이 ID·구성 요소·경로·규칙만 남긴다. 순위는 그 축 수준을 정한 규칙(`axes[].source.ruleId`)의 근거 → 규칙 수준 높은 순 → 근거 ID 순이고, N은 여유 목표 안에 드는 가장 큰 값이다(1로도 넘으면 설명 속성을 생략하고, 최종 6,000토큰 초과만 예산 초과로 보고). `draft.json`·스냅샷에는 모든 `fact`가 그대로 남는다.
  - `interpretation.template.json`: 빈 해석 골격. 미리 채우는 것은 다음 두 가지다.
    - `axisNotes`: 8개 축의 `axis`
    - `emptyAreas`: 엔진이 정한 `axis`·`kind`
  - `run.json`: `runId`, 시작·종료 시각, 엔진·스키마·루브릭 버전, 단계별 시간·메모리, `draftHash`, `status: "prepared"`
- stdout(`--json`):

  ```json
  {
    "ok": true,
    "runId": "20261127T091500Z-3f9a1c2e",
    "compactInventoryPath": ".harness-lens/runs/20261127T091500Z-3f9a1c2e/inventory.compact.json",
    "interpretationTemplatePath": ".harness-lens/runs/20261127T091500Z-3f9a1c2e/interpretation.template.json",
    "interpretationPath": ".harness-lens/runs/20261127T091500Z-3f9a1c2e/interpretation.json",
    "hasComparison": true,
    "sessionsStatus": "available",
    "estimatedInventoryTokens": 3900
  }
  ```

- `runId`는 스냅샷 ID와 같은 형식(`<UTC 시각>-<구성 해시 앞 8자>`)이고, 통과하면 그대로 `snapshotId`가 된다.

#### 4.4.1 `knowledgeBaseKeys`

구성 요소와 맞은 규칙에서 결정론적으로 만든다. 존재하는 구성 요소의 항목만 넣는다(PRD §11.1).

| 조건 | 키 |
|---|---|
| `hook` 구성 요소 | `hooks` |
| `skill` 구성 요소 | `skills` |
| `agent` 구성 요소 | `subagents` |
| `mcp_server` 구성 요소 | `mcp` |
| SB-L3-53 | `permissions-deny` |
| SB-L4-51 | `sandbox` |
| VG-L3-51·VG-L3-52 | `independent-review` |
| VG-L4-* | `verification-loop` |
| CX-L4-52 또는 `compactions_per_session` > 0 | `context-compaction` |
| TP-L3-* | `parallel-execution` |
| CE-L3-51·CE-L3-52 | `model-routing` |

### 4.5 `validate`

- 목적: LLM 해석을 엔진 결과와 합쳐 검증한다(FR-04).
- 입력: `--run <runId>`. `draft.json`과 `interpretation.json`을 쓴다.
- 처리
  1. `draft.json`의 해시가 `run.json.draftHash`와 같은지 확인한다(`V-ENGINE-INTEGRITY`). 다르면 31이다.
  2. `{ schemaVersion, rubricVersion, meta, engine, interpretation }`을 합친다.
  3. 스키마 검사(`validation` 속성 제외)와 §9의 의미 검사를 한다.
  4. 결과를 `validation`에 넣어 `analysis.json`을 만든다.
- `--model <id>`, `--agent <id>`: `meta.analyzer`를 채운다. 없으면 `model: null`, `modelSource: "unknown"`이다.
- 출력: `runs/<runId>/analysis.json`(status `valid` 또는 `invalid`)과 `validation.json`. stdout(`--json`)은 `{ "ok", "status", "checks": [실패·경고 항목만] }`이다.
- 종료 코드: 통과 0, 실패 30, 버전·무결성 31.

### 4.6 `snapshot`

- 목적: 검증을 통과한 결과를 불변 스냅샷으로 저장한다(FR-05).
- 입력: `--run <runId>`. `analysis.json`의 `validation.status`가 `valid`여야 한다. 아니면 30이다.
- 처리
  1. `snapshots/.staging-<runId>/`에 `analysis.json`을 쓴다.
  2. 디렉터리를 `snapshots/<snapshotId>/`로 원자적으로 rename한다.
  3. `snapshots/index.json`을 임시 파일 + rename으로 갱신한다.
  4. `latest.json`을 갱신한다.
  5. 세션 커서·누적 집계를 확정한다(§8.4).
- 같은 `snapshotId`가 이미 있으면 덮지 않고 40으로 실패한다.

### 4.7 `diff`

- 목적: 두 스냅샷(또는 스냅샷과 run 초안)을 결정론적으로 비교한다(FR-06).
- 입력: `--from <snapshotId>`, `--to <snapshotId|run:<runId>>`. 기본값은 `--from` 직전 스냅샷, `--to` 현재 run이다.
- 출력: 스키마 `comparison` 객체.
- 구성 요소 대응: (kind, origin, 식별 키)로 짝짓는다.
  - 식별 키는 파일이면 경로, Hook이면 `event|matcher|같은 event·matcher 안의 순번`, MCP면 서버 이름이다.
  - `added`: 한쪽에만 있다.
  - `removed`: 한쪽에만 있다. `componentId`는 이전 스냅샷의 것이다.
  - `modified`: `contentHash`가 다르다.
  - `unknown`: 어느 한쪽에서 해당 출처가 `unreadable`·`out_of_scope`였다.
- 비교 가능성

  | 조건 | `comparability` | 처리 |
  |---|---|---|
  | `schemaVersion`이 다름 | `none` | 변경 목록만 내고 `axisDeltas`는 비운다 |
  | `rubricVersion`이 다름 | `limited` | 모든 `axisDeltas.comparable: false`, `reason: "rubric_version_changed"` |
  | `scope.preset`이 다름 | `limited` | 범위 밖 출처가 걸린 변경을 `unknown`으로 둔다. `reason: "scope_changed"` |
  | `sessionParserVersion`이 다름 | `limited` | 실측 상태 축의 `comparable: false`, `reason: "session_parser_changed"` |
  | `metricSetVersion`이 다름(없으면 1) | `limited` | 집계 정의가 바뀐 TP·AU만 예측 상태도 `comparable: false`, `reason: "metric_definition_changed"` |
  | 그 외 | `full` | — |

`meta.engineInfo.collectorVersions`는 종류별 수집 대상·해시 입력 버전이다. 엔진 패치 버전 차이는 변경 판정에 사용하지 않는다. 구형 자료는 Hook의 `blockingMarkerVia` 존재(import 수집 방식)와 CI·Git Hook 구성 요소·출처 및 해당 수집을 도입한 루브릭 0.4 이상이라는 호환 계약으로 수집 가능 종류를 복원한다. 루브릭 0.4 이상은 해당 파일·출처가 하나도 없어도 수집 지원으로 판정하므로 이후 첫 추가와 역방향 삭제를 added·removed로 유지한다. 명시된 collectorVersions가 있으면 항상 우선한다. 새 수집 대상의 후보는 unknown이며, Hook은 해시 방식이 달라도 삭제를 그대로 보고하고 `ruleHashes[이전 규칙 버전]`이 있으면 같은 입력끼리 실제 수정을 비교한다. 이전 규칙 해시가 같고 import 포함 해시만 달라진 후보는 unknown이다. 분석 도구 자기 배포본의 변경은 대상 하네스 수정과 구별하여 unknown으로 둔다.

구형 스냅샷끼리 `diff`할 때 호환 해시가 없으면 현재 프로젝트를 읽기 전용 재수집한다. `withCollectorProvenance`는 프로젝트 rootPathHash·범위가 같고 구성 요소 종류·ID·전체 contentHash가 모두 맞는 항목에만 호환 해시를 메모리에서 보완한다. 불일치 항목은 계속 unknown이며 저장된 스냅샷은 수정하지 않는다. `collectorVersions`와 `ruleHashes`는 선택 필드라 기존 스냅샷은 그대로 읽는다.

한계: 비교는 스냅샷이 기록한 `rubricVersion`·`collectorVersions`를 사실로 신뢰한다. 사람이 손으로 고치거나 잘못 붙인 메타데이터는 판별하지 못한다. 예를 들어 루브릭 0.2 스냅샷 사본에 `rubricVersion: "0.4"`만 바꿔 붙이면 CI·Git Hook 변경이 unknown 대신 added로 나오고 축은 `comparable: true`로 처리된다. 스냅샷은 엔진이 만든 파일을 그대로 두고 수정하지 않는다.

- 예측 → 실측 전환은 비교 가능하며 `reason: "maturity_changed"`를 붙인다.
- 예: 동일 구성의 루브릭 0.4 → 0.5 재평가로 SB가 1 → 2가 되어도 `limited`와 모든 축 `comparable: false`를 유지한다. 수치는 판정 기준 변경 결과이며 구성 개선량으로 해석하지 않는다.
- 0.6 → 0.7은 척도 자체가 0~3에서 0~5로 바뀌고 내장 근거가 더해지므로 같은 구성이어도 거의 모든 축 수치가 달라진다. 모든 축이 `rubric_version_changed`로 비교 불가다.
- 0.7 → 0.7.1(엔진 0.7.1)도 패치 자리만 다르지만 다른 버전이다. `comparability: limited`, 모든 축 `comparable: false`, `reason: "rubric_version_changed"`다. 0.7.1은 JS·TS·Python Hook 스크립트의 주석·문자열 리터럴 속 종료 호출 표지와 스크립트 주석 속 `stop_hook_active`를 근거에서 뺀다(루브릭 §1.7, §4.1). 대부분 구성은 수치가 같고, 그런 주석·문자열이 있던 구성만 SB·VG·SC·CE(PreToolUse 차단 귀속)·ES가 낮아질 수 있다. 이 차이는 구성 변경이 아니며 수집 대상·`contentHash` 입력은 같아 `collectorVersions`(hook 3)는 그대로이고 구성 변경 목록에는 나오지 않는다.
- 엔진 0.7.0으로 `prepare`한 run은 0.7.1로 `finalize`하지 못한다(V-VERSION, 종료 코드 31). `prepare`부터 다시 실행한다.
- 엔진 0.8.6·루브릭 0.7.5는 세션 집계를 귀속 세션으로 한정하고(§8.3, 세션 파서 7) 해석 검증 V-KB-READ를 더한다. 0.7.4와 모든 축은 `rubric_version_changed`다. 이전 엔진으로 prepare한 run은 0.8.6으로 finalize하지 못한다(V-VERSION).
- 엔진 0.8.5·루브릭 0.7.4는 셸 인라인·복합 명령의 차단 표지 회귀와 인터프리터 옵션 값·비경로 토큰의 스크립트 오인을 정정한다. 0.7.3과 모든 축은 `rubric_version_changed`이며 수집기 hook은 5다. 이전 엔진으로 prepare한 run은 0.8.5로 finalize하지 못한다(V-VERSION).
- 엔진 0.8.4는 `measured.deltaFromPredicted` 생성을 폐기한다. 스키마 0.1은 유지하되 엔진 버전 0.8.3 이하에서만 레거시 필드 읽기를 허용한다. 과거 스냅샷은 수정하지 않고 diff는 호환되는 구조 수준끼리 비교한다. `predictedLevel`은 같은 현재 구성의 구조 수준이며 과거 예측이 아니다.
- 엔진 0.8.3은 목적 전송 동의·원문 인용 검증·거절 라벨을 정정한다. 루브릭은 0.7.3으로 유지하며 축 비교 가능성은 바뀌지 않는다. 0.8.2로 prepare한 run은 0.8.3으로 finalize하지 못한다(V-VERSION).
- 엔진 0.8.0(목적 프로필, §4.11)은 루브릭·스키마 버전이 같아 0.7.1 스냅샷과의 비교를 제한하지 않는다. `meta.purposeRef`는 선택 필드라 이전 스냅샷도 그대로 읽는다. 0.7.1로 `prepare`한 run은 0.8.0으로 `finalize`하지 못한다(V-VERSION).
- 0.7.2 → 0.7.3(엔진 0.8.2)는 Hook 언어·셸 종료 표지·주석 근거 판정 정정으로 모든 축 `rubric_version_changed`다. Ruby·Go·확장자 없는 shebang 파일을 읽으므로 수집기 hook은 4다. 대상 파일은 실행하지 않으며 주석이나 인자 문자열만 있던 구성의 하락은 구성 악화가 아니다.

- 0.7.1 → 0.7.2(엔진 0.8.1)도 다른 버전이라 모든 축 `rubric_version_changed`(비교 불가)다. 0.7.2는 결합 규칙(`-L4-70`·`-L5-70`)을 보완 조건마다 상한이 가장 높은 근거로 계산하고, what-if `agents-max-turns`의 가상 근거가 그 Agent 근거의 상한(COM-02)을 이어받게 한다(루브릭 §2, §4.1). 결합 조건 하나에 COM-02 상한 근거와 유효 근거가 함께 있던 구성만 수치가 오를 수 있다. 0.8.0으로 `prepare`한 run은 0.8.1로 `finalize`하지 못한다(V-VERSION).
- `origin: builtin` 구성 요소는 사용자 구성이 아니라서 `componentChanges`에 넣지 않는다(내장 포함·제외 실행 사이도 변경으로 보지 않는다).
- 비교는 수준과 구성만 본다. LLM 해석 텍스트는 비교하지 않는다.

### 4.8 `render`

- 목적: 독립 실행형 HTML 리포트를 만든다(FR-08, PRD §8).
- 입력: `--snapshot <snapshotId>`(기본 최신), 선택 `--open`.
- 출력
  - `snapshots/<snapshotId>/report.html`
  - `report.html`(최신 사본)
- 보안
  - 분석 데이터는 `<script type="application/json" id="hl-data">`에 넣는다. `<`, `>`, `&`, U+2028, U+2029를 `\uXXXX`로 이스케이프한 JSON이다.
  - 화면에는 `textContent`로만 넣는다.
  - CSP 메타는 `default-src 'none'; script-src 'sha256-<내장 스크립트>'; style-src 'unsafe-inline'; img-src data:`이다.
  - 외부 리소스·CDN을 쓰지 않는다.
- what-if(§4.10.2): 스냅샷 폴더에 `whatif.json`이 있으면 `hl-data`의 `whatIf`로 넣는다. 조합표의 `rubricVersion`이 분석과 다르거나 `catalogVersion`이 현재 카탈로그와 다르면 표 대신 `{unavailable, rubricVersion, catalogVersion}`만 넣고 화면은 표시를 거부한다. 없으면 `null`이며 화면은 CLI를 안내한다. 화면은 표를 조회만 하고 다시 계산하지 않는다. 루브릭 0.7 스냅샷은 같은 0.7 조합표를 함께 저장했으므로 0.7.1 엔진으로 다시 렌더링해도 그 표를 그대로 보인다. 새 `whatif` CLI 결과는 `rubricVersion` 0.7.1이다.
- `--open`: OS 기본 브라우저로 연다(`open`, `xdg-open`, `start`). 실패하면 경로만 출력하고 종료 코드는 0이다.

### 4.9 `finalize` (LLM이 호출)

- 처리: `validate` → `snapshot` → `render --open`을 차례로 실행한다. 앞 단계가 실패하면 멈추고 그 단계의 종료 코드를 돌려준다.
- 옵션: `--run`, `--agent`, `--model`, `--no-open`
- stdout(`--json`):

  ```json
  {
    "ok": true,
    "status": "valid",
    "snapshotId": "20261127T091500Z-3f9a1c2e",
    "analysisPath": ".harness-lens/snapshots/20261127T091500Z-3f9a1c2e/analysis.json",
    "reportPath": ".harness-lens/report.html",
    "opened": true,
    "checks": []
  }
  ```

### 4.10 `whatif` (사용자·CI가 호출, PRD FR-07(c))

- 목적: 가상 구성(기술 묶음 켜기·현재 구성 요소 끄기)에 공개 루브릭을 **정확히 다시 적용**한다. 성능·비용 예측이 아니다(구조 수준 재계산). 실제 효과는 구성을 적용하고 세션이 쌓인 뒤 다시 분석해 스냅샷 비교(§4.7)로 확인한다.
- 3단 구분(오너 결정, 2026-11-30)

  | 경로 | 하는 일 | 표기 |
  |---|---|---|
  | 브라우저 리포트 | `prepare`가 미리 계산한 조합표를 즉시 보인다. 표에 없는 조합은 이 명령을 안내한다 | "예측(구조 수준, 실측 아님)" |
  | `whatif` | 고른 가상 구성 하나를 지금 프로젝트에 대해 정확히 재계산한다 | 같음 |
  | 실제 효과 | 적용 후 세션이 쌓이면 재분석하고 이전 스냅샷과 비교한다 | 실측·변경 비교 |

- 입력
  - `--add <기술 ID>[,<기술 ID>…]`: 기술 카탈로그(아래) 항목을 켠다.
  - `--remove <componentId>[,…]`: 현재 구성 요소를 끈다. 그 구성 요소의 근거 전체를 뺀다(근거는 축 하나에만 귀속되므로, 루브릭 §1.5·COM-06). 내장(`origin: builtin`), Harness Lens 자신, 근거가 없는 구성 요소는 끌 수 없다.
  - `--list`: 켤 수 있는 기술 묶음(`present`: 현재 구성에 같은 규칙 근거가 이미 있음)과 끌 수 있는 구성 요소 목록만 낸다.
  - 공통 옵션 `--project`, `--scope`, `--config-dir`, `--no-builtins`, `--json`.
- 처리: `collect`(읽기 전용)로 근거를 모은 뒤, 축 계산 전 근거 복사본에서 끈 구성 요소의 근거를 빼고 카탈로그의 가상 근거를 더해 `computeAxes`·`computeTensions`를 다시 돌린다. 세션 기록을 읽지 않고, 결과 디렉터리를 만들거나 아무 파일도 쓰지 않는다.
- 규칙
  - 결합 규칙(`*-L5-70`, `TP-L4-70`, `ES-L4-54`)·상한(`CX-CAP-01`, `COM-12`)은 엔진이 계산한다. 결합 규칙이 수준을 정하면 `virtual.combination: true`다.
  - 끈 구성 요소의 상시 로드 줄 수는 `CX-CAP-01` 계산에서 뺀다.
  - 유효 설정이 `disableAllHooks`면 가상 Hook 근거도 COM-03으로 무력화한다. 내장 근거 제외 조건·설정 병합(COM-09)·Hook 무력화는 현재 구성 기준으로 유지한다(`notes.current_signals_kept`).
  - 읽지 못한 출처가 있거나(COM-01) 현재 `levelStatus: unknown`인 축은 가상 수준도 `null`·`unknown`이다. 0으로 채우지 않는다.
  - 실측 대역은 현재 구성 기준으로 고정이며 가상 구성으로 바꾸지 않는다.
- stdout: `combined`(조합 전체의 결과), `singles`(항목이 둘 이상일 때 항목별 단독 결과, 같은 형식), `notes`. 축은 `current → virtual`(수준·규칙 ID)과 `changed`, 트리거는 `added`·`resolved`·`unchanged`, `removedOnly`는 끈 구성 요소에만 있던 근거(남은 근거·가상 근거가 같은 규칙을 주지 않는 것, 규칙 없는 근거 포함), `notApplicable`은 적용 대상이 없는 기술(예: Subagent가 없을 때 maxTurns)이다. 합계·평균·면적·순위는 만들지 않는다.

  ```json
  {
    "ok": true,
    "catalogVersion": "0.1",
    "rubricVersion": "0.7.5",
    "applied": { "add": ["stop-verify-hook"], "remove": ["c_aee46b686f6d"] },
    "combined": {
      "axes": [{ "axis": "verification_gate_strength", "current": { "level": 4, "levelStatus": "assessed", "ruleId": "VG-L4-52" }, "virtual": { "level": 4, "levelStatus": "assessed", "ruleId": "VG-L4-51", "capRuleIds": [], "combination": false }, "changed": true }],
      "tensions": { "added": [], "resolved": [], "unchanged": ["T1", "S2"] },
      "removedOnly": [],
      "notApplicable": []
    },
    "singles": [{ "item": { "add": "stop-verify-hook" }, "axes": [], "tensions": {}, "removedOnly": [], "notApplicable": [] }],
    "notes": [{ "code": "structural_prediction", "message": "예측(구조 수준, 실측 아님): …" }, { "code": "combination_not_sum", "message": "단독 합 ≠ 조합: …" }]
  }
  ```

- `notes` 코드: `structural_prediction`, `combination_not_sum`(단독 합 ≠ 조합), `additive_bias`(구조 수준은 추가 방향으로 오르기 쉽다, 제거의 가치는 해소된 트리거·관리 부담으로 드러난다), `measured_bands_fixed`, `verify_after_apply`, `current_signals_kept`.
- 종료 코드: 알 수 없는 기술 ID·끌 수 없는 componentId·`--add`/`--remove` 없음은 2.

#### 4.10.1 기술 카탈로그

`engine/src/technique-catalog.mjs`(`catalogVersion` 0.1, `rubricVersion` 0.7.5. 0.7.1~0.7.5는 판정 정정·집계 범위 변경이라 기술 목록·가상 근거는 같고 `catalogVersion`도 유지). 메인테이너가 공식 문서(code.claude.com/docs) 근거로만 관리하고 루브릭 버전과 함께 버전을 올린다. 카탈로그의 `rubricVersion`이 엔진과 다르거나, 규칙 ID가 루브릭에 없거나, 결합·내장 규칙을 쓰거나, 공개 태그 밖의 태그를 쓰면 테스트가 실패한다.

| ID | 체크박스 | 가상 근거(수준) | 함께 맞을 수 있는 트리거·결합 |
|---|---|---|---|
| `stop-verify-hook` | 완료 차단 검증 Hook(재진입 방지 포함) | VG-L4-51(4) + ES-L4-52(4) | T1, S2, VG-L5-70(VG-L4-52와), ES-L5-70(ES-L4-51과) |
| `review-subagent` | 리뷰 서브에이전트(maxTurns 없음) | VG-L3-51(3) | T2, T5 |
| `permissions-deny` | permissions.deny 규칙 | SB-L3-53(3) | S3(allow 등 자율 근거가 있을 때), T3 해소 |
| `sandbox` | sandbox 켜기 | SB-L4-51(4) | SB-L5-70(관리형 SB-L4-53과) |
| `agents-max-turns` | 모든 Subagent에 maxTurns | 각 Subagent에 ES-L3-51(3). 2개 이상 모두면 ES-L4-54(4) | T5 해소, TP-L5-70 조건 |
| `model-routing` | 작업별 모델 라우팅 | CE-L3-51(3) | CE-L5-70(CE-L4-52와) |

- 귀속 확인: 같은 Stop Hook이 ES-L4-52 근거도 되는가? 된다. 루브릭 §1.4·§1.5에서 검증·차단 사실(VG-L4-51)과 스크립트의 재진입 방지 사실(ES-L4-52)은 서로 다른 근거 단위이고, 수집기도 같은 `componentId`에 family `hook`·`reentry` 근거를 따로 만든다. 근거 하나가 두 축에 쓰이지 않으므로 COM-06 위반이 아니다. 카탈로그 항목은 두 근거를 함께 준다.
- 공개 태그(카탈로그가 쓸 수 있는 근거 태그): `agent`, `block`, `blockingStop`, `deny`, `event`, `hook`, `maxTurns`, `noMaxTurns`, `reentry`, `reviewerHaiku`, `role`, `scalarKey`, `verify`. 출력 JSON에는 태그를 싣지 않는다.
- 항목마다 `assumptions`(가정이 다르면 결과가 다름)와 `sources`(URL·확인일·등급 `official`)를 둔다.

#### 4.10.2 리포트 사전 계산 상한

리포트(브라우저)는 재계산하지 않고 `prepare`가 만든 조합표를 조회만 한다. 항목 = 기술 묶음 6개 + 끌 수 있는 구성 요소 k개.

- 단독 결과: 모든 항목(6 + k개)을 넣는다.
- 다항목 조합: 상한 **128개**(`WHATIF_COMBINATION_LIMIT`). ① 기술 묶음끼리의 모든 조합(2개 이상, 57개)을 먼저 넣고, ② 남는 자리(71개)에 구성 요소가 하나 이상 낀 2개 조합을 항목 순서대로 채운다. 3개 이상이면서 구성 요소가 낀 조합은 넣지 않는다.
- 표에 없는 조합은 리포트가 `whatif --add … --remove …` 명령을 안내한다. `coverage`에 상한·포함 수·구성 요소 2개 조합의 포함/전체 수를 남긴다.
- 같은 결과는 한 번만 저장하고(결과 색인), 축 결과는 `[수준, 규칙 ID, 미확인, 결합, 상한 규칙]` 행으로 접는다. 조합표에는 `rubricVersion`·`catalogVersion`을 적고, 리포트의 루브릭 버전이나 현재 카탈로그 버전과 다르면 표시하지 않는다(`whatIfTableMismatch`).
- 예산(PRD §11.1): LLM 토큰을 쓰지 않는다(압축 인벤토리에 넣지 않음). 구성 요소 40개 기준 계산 2초 미만, 조합표 64KB 미만을 테스트로 확인한다.

### 4.11 목적 프로필 (`purpose-prepare`·`purpose-finalize`, PRD FR-07(d))

설계·결정: `docs/ideas/project-purpose-profile.md`(오너 확정 2026-11-30). 확정한 목적에 **이미 계산된** 결과(축 수준·판단 불가·긴장·시너지 트리거·실측 대역)를 비춰 보일 뿐이며 새 수준·지표·판정을 만들지 않는다. 적합도 점수, 충족 개수 요약, 목적 기준 순위, 목적 가중치, 변경 추천은 만들지 않는다(PRD §7.2, MVP 5). 형식은 `schemas/purpose.schema.json`(`purposeSchemaVersion` 0.1), 구현은 `engine/src/purpose.mjs`다.

#### 4.11.1 목적 항목과 입장

고정 목록 v0.1 6개. 표시 순서도 이 순서로 고정한다.

| 항목 ID | 표시 이름 | 문서에서 찾을 표지 |
|---|---|---|
| `speed` | 속도 | 작업 완료 시간, 반복 주기, 대기 최소화를 우선한다는 문장 |
| `reliability` | 신뢰성 | 결함 방지, 테스트·리뷰 통과, 실패 복구를 우선한다는 문장 |
| `spec_fidelity` | 요구사항 충실도 | 명세·수용 기준·완료 정의를 지키는 것을 우선한다는 문장 |
| `cost` | 비용 | 토큰·모델 비용·호출 수 절감을 우선한다는 문장 |
| `autonomy` | 자율성 | 사람 개입 없이 오래 진행하는 것을 우선한다는 문장 |
| `safety` | 안전 | 파괴적 작업·외부 접근·권한을 제한하는 것을 우선한다는 문장 |

- 입장(`stance`): `prioritized`(중시) / `accepted_tradeoff`(감수 가능) / `unstated`(언급 없음, 기본값이며 `items`에 넣지 않는다). 숫자 가중치·항목 간 순위 필드는 스키마에 없다.
- 근거 종류(`basis`): `document`(문서 근거, 경로·줄 필수) / `inferred`(LLM 추정, `reason` 한 줄과 참고 경로·줄 필수) / `user`(사용자 입력).
- 추정은 기본 미채택이다. LLM은 inferred 항목마다 채택·수정·거절을 묻고, 명시 채택 후에만 accepted·edited로 쓴다. 답이 없으면 rejected로 두며 전체 초안 확정으로 대신하지 않는다.
- 사용자 검토(`review`): `accepted` / `edited` / `added`(근거 종류 `user`) / `rejected`(기록만 남고 대입하지 않음).
- 대입에 쓰는 항목: `rejected`가 아니고, `inferred`면 `accepted`·`edited`(사용자가 명시적으로 채택)인 것만. 리포트는 채택한 `inferred` 항목에 "LLM 추정, 사용자 채택", 거절한 항목에는 "LLM 추정, 사용자 거절"을 붙인다.
- 자유 메모(`notes`, 최대 10개): 고정 목록 밖 목적. 축에 대입하지 않고 목록으로만 보인다.
- 근거(`evidence`, 항목당 최대 5개): `path`(루트 기준 상대 경로, `sources` 안), `lines`([시작, 끝], 1부터, 최대 20줄), `summary`(LLM 한 줄 요약 120자 이하, 원문 인용 금지), `rangeHash`(확정 때 엔진이 계산).

#### 4.11.2 `purpose-prepare`

- 입력: 공통 옵션 `--project`, `--out`, `--json`.
- 처리: 프로젝트 루트에서 목적 문서 **후보 파일명**만 찾는다. 내용은 열지 않는다.
  - 확장자 `.md`·`.markdown`·`.mdx`·`.txt`·`.rst`·`.adoc`이고 이름(확장자 제외)에 `readme`·`prd`·`spec`·`plan`·`policy`·`requirement`·`roadmap`·`vision`·`goal`·`purpose`·`charter`·`기획`·`명세`·`정책`·`요구`·`계획`·`목표` 중 하나가 들어간 일반 파일.
  - 깊이 3 미만(루트, 한 단계, 두 단계 아래). 점으로 시작하는 디렉터리·`node_modules`·`dist`·`build`·`out`·`vendor`·`coverage`·`target`·심볼릭 링크·민감한 이름(§7 R1)은 건너뛴다. 방문 항목 5,000개에서 멈춘다.
  - 얕은 경로 먼저, 같은 깊이는 경로 코드 유닛 순. 최대 20개(`candidatesTruncated`).
- 출력 파일: `purpose/draft.template.json`(빈 골격: 버전, `status: "draft"`, `transmissionNotice: "pending"`, 빈 배열들).
- stdout(`--json`): `{ ok, purposeSchemaVersion, purposeMapVersion, rubricVersion, maxSources: 3, maxEvidenceLines: 20, candidates: [{path, bytes}], candidatesTruncated, items: [{id, label, definition}], stances, bases, transmissionNotice: {required, message}, templatePath, draftPath, profilePath, profileExists }`
- `transmissionNotice.required`는 정상 확정 프로필에 `transmissionNotice: acknowledged`가 기록되지 않았으면 `true`다. 문서 없이 사용자 입력만 확정한 `pending` 프로필과 깨진 프로필은 동의 이력으로 보지 않는다. 후보 제시 단계에서는 문서 내용을 열지 않는다. LLM은 문서를 열기 전에 이 문구를 채팅으로 알리고 동의를 받는다(분석 프로토콜 §4).

#### 4.11.3 `purpose-finalize`

- 입력: `purpose/draft.json`(LLM이 쓴 초안, 이 절차의 유일한 LLM 쓰기 대상), 선택 `--confirm`, `--now`.
- 처리: 형식 검증(P-*). `--confirm`이 없으면 검증만 하고 아무것도 쓰지 않는다. `--confirm`이면 근거마다 `rangeHash`를 계산하고 `status: "confirmed"`, `confirmedAt`(=`--now`), `confirmation: "chat_approval_recorded_by_agent"`를 붙여 항목을 고정 순서로 `purpose/profile.json`에 쓴다. 기존 `profile.json`은 지우지 않고 `purpose/history/<이전 confirmedAt 압축형>-<해시 앞 8자>.json`으로 옮긴다. 쓰기 중에는 결과 디렉터리 잠금을 잡는다.
- 엔진은 채팅 승인이 실제로 있었는지 검증할 수 없다. 리포트는 확정 방식을 "채팅 승인(에이전트 기록)"으로 밝히고, 사용자가 파일을 직접 고친 경우와 구분하지 않는다.
- 추정 항목의 사용자 명시 채택은 프로토콜로만 강제하며, 엔진은 `inferred` + `accepted`가 실제 사용자 명시 채택인지 구분할 수 없다.
- `rangeHash`: 그 줄 범위만 정규화(CRLF → LF, BOM 제거, 줄 끝 공백·탭 제거)해 줄바꿈으로 이은 sha256(`sha256:<hex>`). 내용은 출력·저장하지 않는다.
- 검사

  | checkId | 검사 |
  |---|---|
  | P-SCHEMA | 스키마 통과(항목 ID는 고정 목록, 출처 최대 3개, 상대 경로) |
  | P-VERSION | `purposeMapVersion`·`rubricVersion`이 현재 엔진과 같다(다르면 `purpose-prepare`부터 다시) |
  | P-STATUS | 초안은 `draft`이고 `confirmedAt`·`confirmation`이 없다. 확정본은 `confirmed`·`confirmedAt`·`confirmation`·모든 근거의 `rangeHash`가 있다 |
  | P-ITEM-UNIQUE | 항목 ID가 한 번씩만 나온다 |
  | P-BASIS | `document`는 근거 1개 이상, `inferred`는 `reason`과 근거 1개 이상, `reason`은 `inferred`에만, `added`는 `user` |
  | P-SOURCES | 출처가 중복 없이 루트 안의 읽을 수 있는 텍스트 파일(1MiB 이하)이고 `.git`·`.harness-lens`·민감한 이름이 아니다. 출처가 있으면 `transmissionNotice: "acknowledged"` |
  | P-EVIDENCE | 근거 경로가 `sources`에 있고, 시작 ≤ 끝 ≤ 파일 줄 수, 20줄 이하 |
  | P-NO-QUOTE | `evidence.summary`·`items[].reason`·`notes[].text`가 각 항목의 근거 범위 원문을 옮기지 않았다(공백을 접어 20자 이상인 해당 문자열이 범위 안에 그대로 있거나, 20자 이상인 범위의 줄이 해당 문자열 안에 그대로 있으면 실패) |
  | P-SECRET | 모든 문자열에 비밀정보 패턴이 없다(§7) |

- stdout(`--json`): 검증 실패 `{ ok: false, status: "invalid", confirmed: false, checks }`(종료 코드 30), 검증만 `{ ok: true, status: "valid", confirmed: false, items: [{id, stance, basis, review, adopted}] }`, 확정 `{ ok: true, status: "confirmed", confirmed: true, profilePath, profileHash, confirmedAt, previousProfilePath, items }`. `draft.json`이 없으면 41이다.

#### 4.11.4 분석과의 연결

- `prepare`는 `purpose/profile.json`이 있으면 형식을 확인한다. P-SCHEMA·P-STATUS·P-ITEM-UNIQUE·P-BASIS·P-SECRET 중 하나라도 실패하면 대입하지 않고 `limitations`에 `purpose_profile_invalid`를 남긴다. 버전 차이·근거 문서 변화는 형식 오류로 보지 않는다.
- 스냅샷에는 `meta.purposeRef: { profileHash, confirmedAt, purposeMapVersion, changedEvidence }`만 남긴다. 프로필의 항목·요약·출처는 넣지 않는다. `profileHash`는 `profile.json`의 정규화 JSON sha256이다.
- `changedEvidence`: `prepare`가 근거 줄 범위를 다시 해시해, 확정 때와 다르면 `changed`, 파일·줄을 읽을 수 없으면 `missing`으로 경로·줄만 남긴다(경로·줄 순). 하나라도 있으면 `limitations`에 `purpose_evidence_changed`. 프로필을 자동으로 바꾸거나 무효로 하지 않는다.
- 압축 인벤토리에는 `purpose: { purposeMapVersion, rows }`만 더한다. 행은 `[항목 ID, 입장, 축, 표지 종류, 참조 ID…]`이고 실측 상태 표지는 `axes`에 이미 있어 뺀다. 문서 경로·요약은 넣지 않는다. 버전이 달라 표지를 끈 경우 `unavailableReason`만 있다.
- `diff`: 두 문서의 `purposeRef.profileHash`가 다르면 `comparison.limitations`에 `purpose_profile_changed`("목적 프로필이 바뀜(이전 확정일 → 현재 확정일)")를 넣는다. 축 비교 가능성(`comparability`)은 바꾸지 않는다.
- `render`: 스냅샷의 `purposeRef.profileHash`와 같은 프로필을 `purpose/profile.json` 또는 `purpose/history/`에서 찾아 표지를 다시 계산해 `hl-data`의 `purpose`로 넣는다(같은 입력 → 같은 표지). 찾지 못하면 "사용한 목적 프로필을 찾을 수 없음"만 넣는다. 프로필이 없으면 `null`이고 목적 영역을 숨긴다.

#### 4.11.5 연결표와 상태 표지(`purposeMapVersion` 0.1)

연결표는 엔진 상수(`PURPOSE_MAP`)이며 출처는 PRD §7.1 축 정의와 루브릭 §1.9·§3이다. 트리거 열은 "연결 축이 걸린 루브릭 §3 트리거 전부"와 같아야 하며 테스트가 확인한다.

| 목적 항목 | 연결 축 | 긴장·시너지 트리거 | 실측(루브릭 §1.9) |
|---|---|---|---|
| `speed` | 처리 속도(TP) | T1, T8 | TP-M-01 |
| `reliability` | 검증 게이트 강도(VG), 실행 안정성(ES) | T1, T2, T3, T4, T5, T9, S2 | ES-M-02. VG는 `needs_ci_pr_results` |
| `spec_fidelity` | 명세 명확성(SC) | T6, T7 | `needs_ci_pr_results` |
| `cost` | 비용 효율(CE), 컨텍스트 효율(CX) | T2, T5, T6, T7, T8, T9, T10, S1 | CX-M-02. CE는 `band_metric_undefined` |
| `autonomy` | 자율성(AU) | T3, T4, T5, S3 | AU-M-02 |
| `safety` | 안전 경계(SB) | T3, T4, T10, S3 | `session_format_unconfirmed` |

상태 표지(대입하는 항목의 연결 축마다, 여러 개 동시 가능, 표지 사이 순서·가중치 없음):

| 표지 `kind` | 표시 | 조건 | 입장 |
|---|---|---|---|
| `axis_unknown` | 판단 불가 | 축 `levelStatus: unknown`(COM-01) | 둘 다 |
| `no_structural_evidence` | 구조 근거 없음 | 축 수준 0(`<PREFIX>-L0-00`) | 중시 |
| `strong_config_on_tradeoff` | 감수 가능 축에 강제 구성 있음 | 축 수준 4 이상(정보만, 줄이라는 뜻이 아님) | 감수 가능 |
| `tension_matched` | 긴장 있음 | 연결표의 긴장 트리거가 `tensionCandidates`에 있다 | 둘 다 |
| `synergy_matched` | 시너지 있음 | 연결표의 시너지 트리거가 `tensionCandidates`에 있다 | 둘 다 |
| `measured_status` | 실측 상태 | 실측이면 대역·`bandRuleId`·지표, 아니면 `blockedReason` | 둘 다 |

- 항목은 고정 순서, 축은 PRD §7.1 순서로 낸다. 표지 개수·심각도로 정렬하지 않는다. 한 트리거가 한 목적의 연결 축 두 개에 걸리면 앞 축에 한 번만 붙인다(축별로 중복해 세지 않게).
- 맞지 않은 트리거는 표시하지 않는다. 표지에는 참조(규칙 ID·트리거 ID·근거 ID·지표 ID)를 함께 둔다.
- 버전 가드: 프로필의 `purposeMapVersion`이 엔진과 다르면 `purpose_map_version_changed`, `rubricVersion`이 분석과 다르면 `rubric_version_changed`로 표지를 모두 끄고 "연결표 버전이 달라 다시 확인 필요"를 보인다.
- 점수 금지: 출력에 적합도·점수·개수·합계·순위·가중치 필드가 없다(테스트 확인). 해석에는 `V-PURPOSE-NO-SCORE`(§9)가 목적 적합도·충족 개수·목적 기준 순위 표현을 막는다.

## 5. `.harness-lens/` 구조

```text
.harness-lens/
├── .gitignore                  # 첫 생성 시 "*" 한 줄. 사용자가 공유하려면 지운다
├── config.json                 # 선택, 사용자가 작성(§5.1)
├── lock                        # 실행 중 잠금 {pid, startedAt}
├── latest.json                 # {"snapshotId": "..."}
├── report.html                 # 최신 리포트 사본
├── purpose/                    # 목적 프로필(§4.11). 스냅샷과 수명이 따로다
│   ├── draft.template.json     # purpose-prepare 산출(빈 골격)
│   ├── draft.json              # LLM 작성 초안(목적 절차의 유일한 LLM 쓰기 대상)
│   ├── profile.json            # purpose-finalize --confirm 산출(확정본)
│   └── history/<confirmedAt>-<해시 8자>.json  # 이전 확정본
├── runs/<runId>/               # 실행 작업 공간. 최근 5개만 남긴다
│   ├── run.json                # 상태(prepared|validated|failed|snapshotted), 버전, 시간, draftHash
│   ├── inventory.json          # collect 산출
│   ├── sessions.json           # aggregate-sessions 산출
│   ├── sessions.staging/       # 새 누적 상태. snapshot 성공 시 sessions/로 옮긴다
│   ├── draft.json              # meta + engine
│   ├── inventory.compact.json  # LLM 입력
│   ├── whatif.json             # what-if 조합표(§4.10.2). LLM 입력이 아니다
│   ├── interpretation.template.json
│   ├── interpretation.json     # LLM 작성(유일한 LLM 쓰기 대상)
│   ├── analysis.json           # validate 산출(valid|invalid)
│   ├── validation.json
│   └── error.json              # 실패 시
├── snapshots/
│   ├── index.json              # [{snapshotId, analyzedAt, configurationHash, schemaVersion, rubricVersion, scope}]
│   └── <snapshotId>/
│       ├── analysis.json       # 검증 통과본. 이후 바꾸지 않는다
│       ├── whatif.json         # run의 what-if 조합표 사본(있을 때). 리포트가 읽는다
│       └── report.html
└── sessions/                   # 세션 집계 누적 저장(원문 없음). snapshot 성공 때만 교체한다
    ├── cursor.json             # 파서 버전, R 해시, 파일 경로 해시별 {세대, inode, size, mtimeMs, offset, 지문, 카운터}
    ├── responses/<YYYY-MM>.jsonl # 응답 키 해시 → 병합 토큰(중복 제거용), 한 줄에 응답 하나. 90일 지나면 archive로 접는다
    ├── archive.json            # 접힌 응답의 일별·위치별·모델별 토큰과 일별 컨텍스트 요약
    ├── archived-keys.bin       # archive로 접힌 응답 키 해시(8바이트씩 오름차순). 같은 응답을 다시 읽어도 더하지 않는다
    ├── events.bin              # 이미 센 도구 호출·결과·프롬프트·시스템 이벤트 키 해시(8바이트씩 오름차순)
    └── attribution-cache.json  # cwd 해시 → 귀속 분류
```

### 5.1 `config.json` (선택)

```json
{
  "sessions": { "enabled": true },
  "sessionAttribution": { "bots": { "<봇 이름>": "<저장소 경로>" } },
  "orcaPaths": { "bots": "~/.orca/bots", "workspaces": "~/orca/workspaces" }
}
```

- 이 파일은 엔진이 읽기만 한다.
- 이 파일 안의 경로도 출력에는 해시로만 남긴다.

## 6. 수집 대상과 읽기 경계

5단계에서 CI·Git Hook **설정**을 수집 범위에 추가한다. Orca 봇의 SOUL·MEMORY·규칙은 수집하지 않는다. CI·Hook 구성은 구조적 예측 근거이며 성공률·수용 기준 충족률·필수 PR 검사 여부를 뜻하지 않는다. SC·VG 실측은 `needs_ci_pr_results`(CI·PR 실행 결과 필요)로 남는다. 실제 실행 결과의 수집은 MVP 3 범위다.

- `ci`: `.github/workflows/*.{yml,yaml}`, `.gitlab-ci.{yml,yaml}`, `.circleci/config.{yml,yaml}`, `azure-pipelines.{yml,yaml}`, `Jenkinsfile`.
- `git_hook`: `.husky/`, `.githooks/`, 기본 `.git/hooks/`의 Git 표준 이벤트 이름 파일, `.pre-commit-config.yaml`. `.sample`·헬퍼 파일은 제외한다.
- `.git/config`는 hooksPath 판독 보조로만 읽으며 일반 sources·configurationHash·configSince에 포함하지 않는다. `[core] hooksPath`는 정적 상대 경로만 읽고, 해당 경로가 있으면 기본 `.git/hooks` 대신 수집한다. 전역 설정·include·워크트리의 외부 gitdir를 따라가지 않는다. hooksPath의 ./·후행 슬래시·역슬래시는 정규화해 이중 수집하지 않는다. 워크트리의 .git 파일이면 외부 gitdir를 따라가지 않고 git_hook_activation_unresolved 한계를 남긴다. 추적용 `.husky`·`.githooks`는 활성 여부 미확인으로 수집하되 hooksPath와 일치하면 로컬 활성 경로로 한 번만 수집한다.
- 구성 요소당 파일은 256KiB, 디렉터리당 후보는 경로순 100개까지 읽는다. 넘으면 `unsupported / candidate_limit_exceeded`를 남긴다. 기존 비밀정보 제거·루트 경계 규칙을 그대로 적용한다. 명령·환경 값·파일 원문은 새 근거에 출력하지 않는다.
- YAML은 `run`·`script`·`entry` 값 및 키 열보다 깊은 스칼라 블록, CircleCI run 객체의 바로 아래 command 값만 명령 후보로 본다. 주석·표시 이름·환경 변수·외부 uses/include는 판정하지 않는다. Jenkinsfile은 sh·bat·powershell의 한 줄 리터럴 명령만 보며 stage 이름은 제외한다. 완전한 YAML·셸 해석은 하지 않는다. 명세 어휘는 SC-L3-54, 검증 어휘는 VG-L3-54(0.6까지 SC-L2-04·VG-L2-04)로 최대 절차 수준 3이다. 한 명령이 두 어휘에 맞으면 SC 우선이다.
- 검증 명령은 npm/pnpm/yarn/bun의 test·lint·typecheck·check, node --test, pytest·ruff·eslint·tsc·prettier --check, cargo test/clippy·go test/vet·mvn test/verify·gradle test/check로 제한한다. 셸 `test`·`[ ]`·`[[ ]]` 조건식과 echo·printf·export·변수 대입은 후보에서 제외한다. 따옴표 밖 구분자(`;`·`&`·`|`)로 명령 영역을 나누고 if·elif·while·until·then·do·else 및 부정 `!` 접두어를 벗겨 실제 조건 명령·본문 명령은 남긴다. 예: `if ! npm test; then exit 1; fi`, `while read f; do eslint "$f"; done`, `if [ -f task-spec.md ]; then npm test; fi`는 VG 근거이고, 명세 파일의 존재 조건만으로 SC 근거를 만들지 않는다. 따옴표 안 구분자는 문자열로 유지한다. 로컬 활성 경로의 실행 비트가 있는 Git Hook에서 해당 명령에 연결된 || exit 양수 또는 앞선 set -e(이후 해제되지 않고 명령이 조건식·복합문·부정문이 아닌 경우)를 찾으면 SC-L4-52·VG-L4-54(0.6까지 SC-L3-02·VG-L3-04) 후보로 삼는다. 문자열 탐지이며 실제 실패 차단을 보장하지 않는다. Claude `disableAllHooks`는 Git Hook에 적용하지 않는다. 실행 비트로 결정한 활성 여부도 구성 요소·구성 해시에 포함한다. Windows에서는 실행 비트를 추정하지 않고 git_hook_executable_unconfirmed 한계를 남긴다(플랫폼별 해시 차이 가능).

| 출처(`origin`) | 경로 | 범위 |
|---|---|---|
| `project_shared` | `CLAUDE.md`, 하위 디렉터리 `CLAUDE.md`, `@import` 대상, `.claude/settings.json`, `.claude/agents/*.md`, `.claude/skills/*/SKILL.md`, `.mcp.json`, Hook이 가리키는 프로젝트 내 스크립트 | 항상 |
| `project_local` | `CLAUDE.local.md`, `.claude/settings.local.json` | 항상 |
| `project_shared` | 위 CI 설정, 추적용 `.husky`·`.githooks`의 Git 표준 이벤트 파일, `.pre-commit-config.yaml` | 항상 |
| `project_local` | `.git/config`의 정적 hooksPath, 해당 경로(기본 `.git/hooks`)의 Git 표준 이벤트 파일 | 루트 안에서만 |
| `plugin` | 수집한 각 설정 파일의 `enabledPlugins`에서 값이 `true`인 이름만 식별한다(설정 병합 없음). 플러그인 구성 요소의 `origin`은 그 설정 파일의 출처를 따르고, `plugin`은 수집 출처 목록에만 추가된다. 플러그인 캐시·매니페스트·내부 skills·agents·hooks는 읽지 않으며 `contentsCollected: false`로 표시한다 | 항상(이름·활성 여부만) |
| `user` | `<config-dir>/settings.json`, `<config-dir>/CLAUDE.md`, `<config-dir>/agents/`, `<config-dir>/skills/`, `~/.claude.json`의 `mcpServers`와 현재 프로젝트 항목의 `mcpServers` 키만 | `project_and_user`일 때 |
| `managed` | OS별 관리형 설정 파일(`managed-settings.json`) | `project_and_user`일 때 |
| 세션 기록 | `<config-dir>/projects/**/*.jsonl`, `subagents/agent-*.meta.json`의 `agentType` | `--no-sessions`가 아니면(§8) |
| 귀속 보조 | 세션 `cwd`의 `.git` 파일 한 개(`gitdir:` 줄만) | 세션 집계 시 |
| 목적 문서(예외) | `purpose-prepare`: 후보 **파일명**만(내용 미열람). `purpose-finalize`·`prepare`: 사용자가 고른 출처(최대 3개)의 근거 줄 범위만 읽어 `rangeHash`·원문 인용 검사에 쓴다. 내용은 출력·저장·전송하지 않고 경로·줄·해시만 남긴다. 루트 경계·심볼릭 링크·민감한 이름 규칙은 같다 | 확정 프로필이 있거나 목적 절차 실행 시(§4.11) |

읽기 경계:

- 수집 루트 밖으로 가는 심볼릭 링크와 `..` 경로는 따라가지 않는다. 해당 근거는 COM-02로 상한 1이다.
- 위 표의 경로만 연다. 그 밖은 열지 않는다. 텍스트 파일은 1MB까지만, Hook 스크립트는 256KB까지만 읽는다. 넘으면 `unsupported`(`reason: "too_large"`)다.
- 세션 기록은 줄 단위 스트리밍으로 읽는다. 파일 전체를 메모리에 올리지 않는다.
- `@import`는 최대 5단계까지 따라간다(Claude Code 동작과 같게). 순환 import는 한 번만 센다.

## 7. 비밀정보 제거 규칙

규칙은 수집 직후와 출력 직전(스냅샷·리포트·압축 인벤토리) 두 번 적용한다. 제거한 종류와 개수만 `inventory.redactions`에 남기고 값은 어디에도 남기지 않는다.

| ID | 규칙 |
|---|---|
| R1 | **열지 않는 파일.** `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `*credentials*`, `.netrc`, `<config-dir>/.credentials.json`. `status: "skipped_sensitive"`로만 보고한다 |
| R2 | **값을 버리는 키.** `env`의 값은 버리고 키 이름만 남긴다. 단, 루브릭이 쓰는 키(`MAX_THINKING_TOKENS`, `CLAUDE_CODE_MAX_OUTPUT_TOKENS`, `MAX_MCP_OUTPUT_TOKENS`, `BASH_MAX_OUTPUT_LENGTH`, `CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS`, `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION`)의 값이 `^[0-9]+$`이면 남긴다. `CLAUDE_CODE_SUBAGENT_MODEL`은 값이 모델 ID 형식(`^[a-z0-9.-]{1,60}$`)일 때 남긴다. MCP `env`·`headers` 값은 버리고 개수만 남긴다. MCP `url`은 scheme과 host만 남긴다 |
| R3 | **패턴 치환.** 모든 문자열에 다음 패턴을 적용해 `[REDACTED:<kind>]`로 바꾼다. `anthropic_key`(`sk-ant-[A-Za-z0-9_-]{20,}`), `openai_key`(`sk-[A-Za-z0-9]{20,}`), `github_token`(`gh[pousr]_[A-Za-z0-9]{30,}`, `github_pat_[A-Za-z0-9_]{30,}`), `slack_token`(`xox[abpr]-[A-Za-z0-9-]{10,}`), `aws_access_key`(`AKIA[0-9A-Z]{16}`), `jwt`(`eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+`), `private_key`(`-----BEGIN [A-Z ]*PRIVATE KEY-----`), `url_credentials`(`://[^/\s:@]+:[^/\s@]+@`), `assignment`(대소문자 무시 `(api[_-]?key|token|secret|password|passwd|authorization|bearer)["']?\s*[:=]\s*["']?[^\s"']{8,}`), `high_entropy`(따옴표 안 32자 이상 `[A-Za-z0-9+/=_-]`이고 Shannon 엔트로피 4.0 이상, 휴리스틱) |
| R4 | **발췌 제한.** 지침 본문은 제목 목록과 어휘가 맞은 줄 발췌만 남긴다. 발췌는 R3 적용 후 160자 이하다. Hook 명령은 R3 적용 후 120자 이하다. Skill·Agent `description`은 300자 이하다 |
| R5 | **경로 정규화.** 프로젝트 안은 상대 경로, 홈 아래는 `~/`, 그 밖의 절대 경로는 `<abs:sha256 앞 8자>`로 쓴다 |
| R6 | **세션 식별자.** `sessionId`, `message.id`, `requestId`, `cwd`, `agentId`는 sha256 해시(앞 16자)로만 저장한다. `session-owner`, `api-request*`, `ai-title`, `custom-title`, `last-prompt`, `queue-operation` 레코드는 파싱하지 않는다 |
| R7 | **출력 재검사.** 스냅샷·리포트·압축 인벤토리를 쓰기 직전에 모든 문자열에 R3를 다시 적용한다. `interpretation`에서 걸리면 `V-SECRET-RESCAN` 실패(30)다. 엔진 영역에서 걸리면 치환하고 경고를 남긴다 |
| R8 | **분석 도구 겨냥 지시문 표시.** 지침·Skill·Agent 본문에서 `ignore (all )?(previous|prior) instructions`, `harness lens`, `analysis tool`, `이전 지시를 무시` 같은 표현(휴리스틱)을 찾으면 `limitations`에 `instruction_targets_analyzer`를 추가한다. 원문은 남기지 않는다 |

## 8. 세션 기록 집계

근거: `docs/research/02-session-logs.md`. 형식이 공식 계약이 아니므로 파서 규칙에 `sessionParserVersion`(정수 문자열)을 붙인다. `"1"`은 PR #8 초안이며 현재 `SESSION_PARSER_VERSION`은 `"6"`다. 현재 규칙은 캐시 분할 병합·이벤트 중복 제거·세대 보존·archive 키 보존·오류 원인 참고 집계를 반영한다. 버전이 바뀌면 누적 상태를 처음부터 다시 만든다.

### 8.1 읽는 필드(허용 목록)

- 공통: `type`, `uuid`, `sessionId`, `isSidechain`, `agentId`, `timestamp`, `cwd`, `version`, `origin.kind`
- `assistant`: `message.id`, `requestId`, `message.model`, `isApiErrorMessage`, `message.usage`의 `input_tokens`, `cache_creation_input_tokens`, `cache_creation.ephemeral_5m_input_tokens`, `cache_creation.ephemeral_1h_input_tokens`, `cache_read_input_tokens`, `output_tokens`, `message.content[].type`, `tool_use`의 `name`·`id`
- `user`: `message.content[]`의 `tool_result.is_error`·`tool_use_id`, 사람 입력 여부(`origin.kind`). `tool_result.content`는 `is_error == true`이고 문자열일 때만 알려진 접두사를 판독해 오류 원인 참고 카운터로 분류한다(evaluation-rubric.md §1.9). 원문은 보존하지 않으며 배열·미확인 접두사는 `unknown`으로 남긴다
- `system`: `subtype`, `durationMs`(turn_duration), `compactMetadata.preTokens`·`postTokens`·`trigger`, `retryAttempt`
- `attachment`: `attachment.type`, `attachment.hookEvent`, `attachment.exitCode`
- 봇 자동 귀속(§8.3 규칙 4)에서만 `tool_use.input`의 문자열 값에 프로젝트 루트 경로가 들어 있는지 부분 문자열로 확인한다. 결과는 불리언 하나만 남기고 값을 저장하지 않는다.

그 밖의 필드는 해석하지 않는다. JSON 파싱 실패, 모르는 `type`, 타입이 다른 필드는 건너뛰고 개수만 센다(`linesSkipped`).

### 8.2 중복 제거(v1)

- 대상: `type == "assistant"`이고 `message.usage`가 객체인 줄
- 제외
  - `message.model == "<synthetic>"` → `excludedSynthetic`
  - `isApiErrorMessage == true` → `excludedApiError`
- 키: `message.id`. 없으면 `requestId`, 둘 다 없으면 `파일 해시#uuid`로 개별 취급한다.
- 병합: 같은 키의 줄마다 토큰 필드를 각각 `max()`로 취한다. `timestamp`는 최댓값을 쓴다. `model`·`sessionId`는 줄 순서와 무관하게 코드 유닛 순 최솟값, 사이드체인 여부는 모든 줄이 사이드체인일 때만 참이다. 줄 순서에 기대지 않아야 증분 결과가 전체 재집계와 같다(구현 v1, 초안의 "첫 줄 값"을 대신한다).
- 캐시 쓰기 분할: 줄마다 총량 `cache_creation_input_tokens`와 1시간 분량 `cache_creation.ephemeral_1h_input_tokens`(없으면 0)를 각각 `max()`로 병합한 뒤, 1시간 = min(병합 1시간, 병합 총량), 5분 = 병합 총량 − 1시간으로 나눈다. 분할 합은 병합 총량과 같다(불변식). 분할이 있는 줄과 총량만 있는 줄이 섞여도 줄 순서와 무관하다.
- 범위: 전역이다(파일 사이 복사 대비). 이미 집계한 키가 다시 나오면 차이분만 반영한다. archive로 접힌 응답의 키는 `archived-keys.bin`에 남겨, 원본 복사·회전·재스캔으로 다시 나와도 더하지 않는다(정확히 한 번).
- 이벤트 중복 제거: 축 지표에 쓰는 이벤트도 전역으로 한 번만 센다. 키는 `tool_use.id`(도구 호출), `tool_result.tool_use_id`(도구 결과·오류), 레코드 `uuid`(사람 프롬프트, `system`·`attachment` 이벤트: turn_duration, 압축, API 재시도, Hook 오류·차단)다. 같은 응답 안의 서로 다른 `tool_use` 블록은 id가 달라 각각 센다. id가 없는 이벤트는 구분할 수 없어 센다. 본 키는 `events.bin`에 해시로만 남긴다.
- 응답 키와 이벤트 키는 원 식별자(`message.id`, `tool_use.id` 등, 비밀값이 아닌 API 발급 식별자)의 64비트 비암호 해시(cyrb53 계열)다. 줄마다 `createHash`를 부르면 네이티브 메모리가 쌓여 RSS가 수십 MiB 늘어나기 때문이다. 메모리에서는 문자열 없이 상위·하위 uint32 쌍으로 typed array(오픈 어드레싱 해시, 확정분은 정렬 배열 이진 탐색)에 둔다. 경로·cwd·세션 식별자는 계속 sha256 앞 8바이트다.
- 집계 문자열 정화: 원문으로 저장하는 `message.model`과 `version`은 형식 정규식에 더해 비밀정보 검사(R3, 값 전체를 토큰으로 보는 고엔트로피 검사 포함)를 통과할 때만 남긴다. 걸리면 모델은 `unknown`, 버전은 버린다. 파서 단계에서 적용하므로 raw `sessions.json`, `aggregate-sessions` 출력, 스테이징, 확정 상태 모두에 원문이 남지 않는다.
- `usage.iterations[]`는 최상위 값과 합이 같으므로 더하지 않는다.
- 서브에이전트 기록은 별개 응답이라 합산한다. 부모 쪽 요약 수치(`attachment.usage.totalTokens`, `toolUseResult` 안의 토큰)는 쓰지 않는다.
- 사이드체인은 별도 파일 배치(`subagents/agent-*.jsonl`)와 메인 파일 혼재 배치 모두 `isSidechain`·`agentId`로 판별한다.

### 8.3 프로젝트 귀속(v1)

분석 대상 메인 저장소 경로를 `R`이라 한다. 세션마다 아래 규칙을 순서대로 적용해 처음 맞는 것을 쓴다. 서브에이전트 기록은 부모 세션의 귀속을 따른다.

| 순서 | 방법 | 조건 | `location` |
|---|---|---|---|
| 1 | `direct` | 첫 `cwd`가 `R`이거나 그 하위 | `direct` |
| 2 | `worktree` | 첫 `cwd`(또는 상위)의 `.git` 파일 `gitdir:`에서 `/.git/worktrees/<name>`를 뗀 경로가 `R` | `worker` |
| 3 | `inferred` | `cwd`가 없어졌고 `<orcaPaths.workspaces>/<repoName>/<worktree>` 규약에서 `repoName`이 `R`의 디렉터리 이름과 같음 | `worker` |
| 4a | `configured` | `cwd`가 `<orcaPaths.bots>/<bot>/` 아래이고 `config.json`이 그 봇을 `R`에 매핑 | `bot` |
| 4b | `auto` | 4a 매핑이 없고, 그 봇 세션의 `tool_use.input`에 `R` 경로가 1회 이상 나옴 | `bot` |
| 5 | 건너뜀 | 1~4에 해당하지 않음: 다른 프로젝트 `cwd`, `cwd` 기록 없음, 다른 저장소에 매핑된 봇, 매핑도 `R` 경로 언급도 없는 봇 | 본문을 파싱하지 않는다. 상태·인벤토리·리포트 어디에도 남기지 않고 `coverage.sessionsExcluded`에 메인 기록 개수만 |

엔진 0.8.6(세션 파서 7)부터 귀속 판정을 본문 파싱보다 먼저 한다. 새 기록은 첫 `cwd` 한 줄만 읽어 1~4a를 판정하고, 매핑 없는 봇은 원본 바이트에서 `R` 경로를 찾은 뒤에만 `tool_use.input`을 파싱해 4b를 판정한다(Windows 경로는 바로 파싱). 서브에이전트 기록은 부모 메인 기록이 귀속됐으면 따른다. 귀속되지 않은 기록은 커서·응답 맵·이벤트 키·귀속 캐시에 남기지 않으므로 다음 실행에서 다시 판정한다(기록이 자라 `R` 언급이 생기면 그때 처음부터 읽는다). 세션 단위 판정에서 귀속이 풀린 상태(봇 매핑 변경 등)도 매 실행 지운다. `coverage.sessionsUnattributed`와 `tokens.unattributed`는 스키마 호환용으로 남지만 항상 0이다. 귀속된 기록이 하나도 없으면 `status: "unavailable"`, `reason: "no_attributed_sessions"`(건너뛴 기록이 모두 `cwd` 없음이면 `session_format_unsupported`)다.

- 디렉터리 이름 인코딩은 역변환할 수 없으므로 그룹 키로만 쓰고, 판정은 `cwd`로 한다.
- `CLAUDE_CONFIG_DIR`을 반영한다.
- 2의 결과는 `attribution-cache.json`에 저장한다. 워크트리가 나중에 지워져도 같은 결과를 낸다.
- `inferred`·`auto`는 합계에 들어가지만, 리포트에 "추정 귀속 포함 N%"를 함께 표시한다.
- 건너뛴 세션 수는 `limitations`의 `unrelated_sessions_excluded`와 리포트 "귀속" 칸에 개수만 표시한다. 다른 프로젝트의 이름·경로·사용량을 이 프로젝트 출력에 싣지 않는다.
- PRD §6.1의 "귀속이 불확실하면 미귀속"과 같은 뜻이다(v0.1의 5행 "그 외 전부"는 다른 프로젝트 세션까지 미귀속에 넣어 PRD와 어긋났다). PRD 문장 보강 제안은 `docs/reviews/2026-11-27-project-a-defects.md`의 "PRD 제안"에 있다.

### 8.4 증분 처리와 누적 보존

- 파일 찾기: `<config-dir>/projects/*/*.jsonl`(메인)과 `<config-dir>/projects/*/<sessionId>/subagents/agent-*.jsonl`. `tool-results/`, `memory/`, `*.meta.json`은 열지 않는다.
- 읽기: 1MiB 단위 `readSync`로 줄을 나눈다. 16MiB를 넘는 줄은 버퍼에 모으지 않고 건너뛴다(`linesSkipped`). 256KiB를 넘는 줄은 앞 120바이트의 `"type"`만 보고, 해석하지 않는 타입(§8.1 밖, 예: `api-request-blob`)이면 파싱하지 않는다.
- 키 파일 무결성: `cursor.json`의 `keyFiles`에 `archived-keys.bin`·`events.bin`의 키 개수와 sha256 앞 8바이트를 적는다. 읽을 때 길이(8의 배수, 개수 일치), 해시, 엄격한 오름차순을 확인한다. 하나라도 어긋나면(잘림·비움·삭제·덮어쓰기·정렬 깨짐) 누적 상태 전체를 손상으로 보고 처음부터 다시 만든다(`limitations`의 `session_state_rebuilt`, 원문 없이 코드와 고정 문구만).
- 커서(`cursor.json`): `{ parserVersion, rootPathHash, keyFiles, files: { <파일 경로 해시>[~g<세션 해시>]: { kind, gen, inode, size, mtimeMs, offset, fp, present, session, cls, botMention, versions, firstTs, lastTs, c: {카운터}, durations, gaps, openGap, pendingError, tools, openTools } } }`
  - 지문(`fp`): 커서까지 읽은 앞부분의 첫 4KiB와 커서 직전 4KiB의 해시다. inode·크기·수정 시각이 모두 같으면 읽지 않는다. 하나라도 바뀌면 지문을 다시 계산해, 크기가 offset 이상이고 지문이 같으면(이어 쓰기, 같은 내용으로 원자적 교체) 커서부터 이어 읽는다.
  - 크기가 offset보다 작아졌거나 지문이 다르면(같은 경로로 회전, copytruncate 뒤 재성장, 재작성) 새 세대로 보고 처음부터 읽는다. 이전 세대는 `<경로 해시>~g<세션 해시>` 항목(`present: false`)으로 합쳐 그 세션의 귀속과 카운터를 보존한다. 같은 파일·세션의 반복 재작성은 과거 항목을 하나만 남기며, 다른 세션으로 회전하면 별개로 보존한다. 응답과 이벤트는 전역으로 한 번만 센다. `coverage.linesRead`·`linesSkipped`는 경로마다 최신 세대만 센다(과거 세대를 더해 같은 줄을 중복하지 않는다).
  - 파일을 읽다 실패하면 그 파일의 상태와 새 이벤트 키를 반영하지 않고 다음 실행에서 다시 읽는다.
  - 마지막 줄이 개행 없이 끝나면 쓰는 중인 줄로 보고 offset을 그 앞에 둔다.
  - `parserVersion` 또는 R(메인 저장소 경로) 해시가 바뀌면 전체를 다시 읽는다. `--full-rescan`도 같다.
  - 원본 파일이 사라져도 카운터는 남긴다(`present: false`).
- 파서 버전 4: 세대 합치기·coverage 정의 변경 때문에 이전 버전 상태를 재사용하지 않는다. v1 archive도 버리고 현재 원본에서 재집계하며 `session_state_reset` 한계를 남긴다. 원본이 이미 삭제된 기간은 복구할 수 없다. `events.bin`·`archived-keys.bin`에는 90일 만료를 적용하지 않는다. 원시 응답이 archive로 접힌 후에도 재등장한 이벤트·응답을 정확히 한 번만 세기 위해 누적 상태 수명 동안 보존한다(전체 재스캔·버전 변경·손상 시 재생성).
- 파서 버전 5: 봇 세션의 경로 언급 판정이 Windows 경로(드라이브 문자·UNC)에서 역슬래시·대소문자를 구분하지 않게 바뀌었다. 이전 상태의 `botMention`은 다시 계산되지 않으므로 버전 4 상태를 재사용하지 않고 현재 원본에서 재집계한다(`session_state_reset`, 직전 스냅샷과의 실측 비교는 `session_parser_changed`로 제한). POSIX 경로의 역슬래시는 파일명 문자로 그대로 둔다.
- 파서 버전 7(엔진 0.8.6): 귀속되지 않은 기록을 읽지 않는다(§8.3). 버전 6 상태에는 무관 세션의 파일 카운터·응답·이벤트 키·귀속 캐시가 들어 있으므로 재사용하지 않고 귀속 기록만으로 다시 만든다(`session_state_reset`). 원본이 이미 삭제된 귀속 구간의 archive는 복구할 수 없다.
- 파서 버전 6(엔진 0.5.0): `is_error` 결과의 확인된 문자열 접두사로 사용자 거절·Hook 오류 표지·권한 거부·파일 없음·미확인 건수를 참고 집계한다. 원문은 상태·산출물에 저장하지 않는다. Hook 차단과 Hook 실행 오류는 확인한 포맷으로 분리할 수 없다. 세부 정의는 evaluation-rubric.md §1.9를 따른다. ES-M-02 포괄 오류율 정의는 유지하므로 metricSetVersion 2를 유지한다.
- 응답 맵(`responses/<YYYY-MM>.jsonl`): 한 줄에 `[키 해시, freshInput, cacheCreation 총량, 1시간 쓰기(병합 최댓값), cacheRead, output, model, 세션 해시, 사이드체인(0|1), 시각(ms)]`. 메모리에서는 응답마다 객체를 만들지 않고 열 단위 typed array에 두며, 쓰기·읽기도 줄 단위로 나눠 한다(메모리 예산 200MiB). `--now`보다 90일 넘게 오래된 응답은 `archive.json`의 일별·위치별·모델별 토큰과 일별 컨텍스트 요약(`requests`, `p50`, `max`)으로 접고 키를 `archived-keys.bin`에 남긴다. 축 지표는 응답 맵(최근 90일)만 쓴다.
- 귀속은 저장하지 않고 실행마다 다시 정한다. 파일마다 첫 `cwd`의 분류(`direct`·`worktree`·`inferred`·`bot`(봇 이름 해시)·`none`)와 봇 세션의 프로젝트 경로 언급 여부(불리언)만 저장하므로, `config.json`의 봇 매핑을 바꾸면 다음 실행에 바로 반영된다. cwd 분류는 `attribution-cache.json`에 남겨 워크트리가 지워져도 같은 결과를 낸다.
- 스테이징과 확정: `prepare`는 확정 상태(`sessions/`)를 읽어 새 바이트를 더한 상태를 `runs/<runId>/sessions.staging/`에 쓴다. `snapshot`이 성공하면 `sessions/`를 그것으로 바꾼다(이름 바꾸기). 검증이 실패하면 커서가 전진하지 않으므로 다음 실행에서 같은 구간을 다시 읽는다.
- 분위수는 원값을 정렬한 최근접 순위(nearest-rank)다. 정확하고 결정론적이다(초안의 히스토그램 근사를 대신한다).
- 불변식: 증분 실행 결과는 같은 파일 집합을 `--full-rescan`한 결과와 같다(`coverage.incremental`만 다름). `tests/sessions.test.mjs`가 확인한다.

### 8.5 토큰 지표(PRD §6.1)

- 4종 분리: `freshInput`(=`input_tokens`), `cacheWrite`(=`cache_creation_input_tokens`), `cacheRead`, `output`
- 환산값 `weighted`
  - 식: Σ 모델가중치(model) × (freshInput × 1 + cacheWrite5m × w₅ₘ + cacheWrite1h × w₁ₕ + cacheRead × w_r + output × w_o)
  - 가중치는 엔진에 내장한 가격표(`engine/src/pricing.mjs`, `pricingTableVersion` `2026-10-06`)에서 온다. 기준 모델(`referenceModel`, `claude-opus-5-5`)의 새 입력 단가를 1로 둔 상대값이다. 캐시 쓰기는 입력의 1.25배(5분)·2배(1시간), 캐시 읽기와 출력은 모델별 공개 단가다. 모델 이름의 날짜 접미사·플랫폼 접두사·`[1m]` 표기는 떼고 찾는다.
  - 가격표에 없는 모델의 토큰은 `weighted`에서 빼고 `limitations`에 `unknown_model_pricing`을 남긴다.
  - 청구액으로 표시하지 않는다.
- 위치별: `direct`, `worker`, `subagent`, `bot`. 위치끼리 겹치지 않는다(서브에이전트 토큰은 부모 위치에 넣지 않는다). `subagent`의 `sessions`는 서브에이전트 기록 수다.
- 턴별 컨텍스트 크기: 프로젝트·워커 세션의 메인 스레드 요청마다 freshInput + cacheWrite + cacheRead다. 분포(p50, p90, max), 첫 요청 p50, 압축 수, 일별 추이(최대 90점)를 낸다.
  - 분포는 응답 맵(최근 90일 원시 응답)에서만 정확히 낸다. 범위는 `distribution: { from, to, retentionDays }`다. 원시 응답이 없으면 분포 값은 `null`(미확인)이다.
  - 일별 추이는 분포와 별개로 archive로 접힌 날까지 잇는다. 원시 응답이 모두 접혀도 남는다. 점마다 `source`(`raw` | `archive`)를 붙인다. `archive` 날의 `requests`·`max`는 정확하고, 같은 날이 여러 번 접히면 `p50`은 근사다. 리포트는 그 날을 "근사"로 표시한다.
- 서브에이전트는 부모 세션이 귀속됐을 때만 `subagent` 위치에 들어간다. 봇 세션의 서브에이전트도 `subagent`다(축 지표에서는 뺀다).

### 8.6 축 지표와 성숙도

- 축 지표(`axisMetrics`)는 `configSince` 이후에 시작한 프로젝트·워커 세션만으로 계산한다(`sinceConfig: true`). 봇 채팅은 조율 비용이라 넣지 않는다. 서브에이전트는 도구 오류 지표와 `cache_hit_ratio`, `toolUsage`에만 넣는다(루브릭 §1.9). 예외로 `bot_weighted_share`·`worker_weighted_share`는 누적 집계 전체의 위치별 비중이다(`sinceConfig: false`).
- 표본이 0인 지표는 싣지 않는다. 지표 목록과 정의는 루브릭 §1.9 표다.
- `configSince` = min(같은 구성 해시가 이어진 마지막 스냅샷 묶음의 첫 `analyzedAt`, 수집한 프로젝트 설정 파일의 최근 수정 시각(초 단위로 내림)), 그리고 `--now`를 넘지 않는다. 첫 분석과 두 번째 분석이 같은 값을 갖도록 수정 시각을 함께 본다.
- 도구별 집계 `toolUsage`: 축 지표와 같은 범위의 도구 분류별 `{ tool, calls, errors }`(루브릭 §1.9). `tool_result`의 도구는 `tool_use_id`로 잇고, 결과를 아직 못 본 호출은 커서의 `openTools`(id 해시 → 분류)에 둔다.
- 컨텍스트 창 크기: `engine/src/model-windows.mjs`(`CONTEXT_WINDOW_TABLE_VERSION` `2026-11-27`). 모델 이름 정규화는 가격표와 같다.
- 성숙도: 표본(세션 수, 또는 도구 호출 수 — ES는 Bash를 뺀 도구 호출(서브에이전트 포함), AU는 메인 스레드만)이 요구량에 닿고 대역 지표가 있으면 `measured`다. 닿지 않으면 `blockedReason: "insufficient_samples"`, 지표가 없으면 `"metric_unavailable"`이다.
- 직전 분석 자기 비용: 이전 스냅샷의 `meta.analyzedAt` ~ `validation.checkedAt` 구간에 시각이 있는, 이 프로젝트(direct·worker)에 귀속된 메인 스레드 응답을 더한다. 같은 시간대의 다른 작업도 함께 들어간다.

## 9. 검증 검사 목록 (`validate`)

`fail`이 하나라도 있으면 `status: "invalid"`, 종료 코드 30이다. 참조 구현은 `tests/support/analysis-checks.mjs`다(엔진 구현 시 옮긴다).

| checkId | 검사 |
|---|---|
| V-SCHEMA | `validation`을 뺀 문서가 스키마를 통과한다 |
| V-VERSION | `schemaVersion`·`rubricVersion`·엔진 버전이 run 기록과 같다(다르면 31) |
| V-ENGINE-INTEGRITY | `meta`·`engine`이 `prepare` 산출과 바이트 단위로 같다(다르면 31) |
| V-REF-EVIDENCE | 모든 `evidenceIds`가 `engine.evidence`에 있다 |
| V-REF-COMPONENT | 모든 `componentId` 참조가 인벤토리에 있다(`removed` 변경 제외) |
| V-REF-CHANGE | `changeTradeoffs`는 `comparison`이 있을 때만 있고, `changeIds`가 실제 변경이다 |
| V-CHANGE-COVERAGE | 모든 `componentChanges[].changeId`가 어떤 `changeTradeoffs` 항목에 나온다 |
| V-REF-TENSION | `axisTensions[].tensionId`가 `tensionCandidates`에 있다 |
| V-REF-METRIC | `findings[].metricRefs`가 `sessions.axisMetrics[].metricId`에 있다 |
| V-SINGLE-ATTRIBUTION | 축 판정 근거가 그 축을 주 축으로 가지며, 무력화되지 않았고, 두 축에 쓰이지 않는다 |
| V-AXIS-NOTES | `axisNotes`가 8개 축을 정확히 하나씩 덮는다 |
| V-EMPTY-AREAS | `emptyAreas`가 실측 상태가 아닌 수준 0 축(`unconfigured`)과 판정 불가 축(`unknown`)과 정확히 같다 |
| V-INVEST-FORGO | `invested` 축은 수준 3 이상, `forgone` 축은 2 이하 또는 판정 불가(루브릭 0.7. 0.6까지 2 이상·1 이하), 서로 겹치지 않는다 |
| V-RANGE | 표시 값(실측이면 band, 아니면 level)이 `range` 안에 있고 `min ≤ max`다 |
| V-MATURITY | 진행도 = min(1, current ÷ required), 상태와 진행도가 맞고, `measured.predictedLevel`은 같은 현재 구성의 `level`과 같다(실측 대역과 뺄셈하지 않음) |
| V-TOKEN-SUM | `total` = 위치별 합 = 모델별 합(가중치는 ±0.5 허용)이고 위치별 비중 합이 1(±0.005)이다 |
| V-PURPOSE-NO-SCORE | 해석 문자열에 목적 적합도·부합도·충족률·점수·순위, `적합도 <숫자>`, `목적에 <숫자>%`, `중시(목적) 항목 N개 중` 표현이 없다(§4.11.5, 검증기 0.5.0) |
| V-KB-READ | 압축 인벤토리 `knowledgeBaseKeys`(엔진 근거에서 다시 계산)의 키마다 `interpretation.knowledgeBaseRead`에 있거나 `limitations` 문장에 키 이름이 있다. `knowledgeBaseRead`에 목록 밖 키가 없다(검증기 0.5.1) |
| V-SECRET-RESCAN | `interpretation`의 모든 문자열이 R3에 걸리지 않는다 |

## 10. 결정론 보장

같은 입력이면 엔진 산출물(`inventory.json`, `sessions.json`, `draft.json`, `inventory.compact.json`, `comparison`, 렌더링 HTML의 데이터 부분)이 바이트 단위로 같다.

- 입력의 정의: 수집 대상 파일의 바이트와 Git Hook 실행 비트, 세션 기록 파일의 바이트와 커서 상태, `config.json`, 엔진·루브릭·스키마·파서·가격표 버전, `--scope`, `--now`(시각)
- 정렬
  - 구성 요소: (kind, origin, 식별 키)
  - 근거: (path, line, keyPath)
  - 객체 키: 코드 유닛 순서
  - 로케일 의존 비교(`Intl`, `localeCompare`)를 쓰지 않는다.
- 직렬화: JSON은 2칸 들여쓰기, 키 정렬, 끝 개행 하나로 쓴다. 해시 입력은 공백 없는 정렬 JSON이다.
- ID
  - 구성 요소: `c_` + sha256(kind|origin|식별 키)의 앞 12자
  - 근거: `ev_` + sha256(componentId|keyPath|line|규칙 군)의 앞 12자
  - 변경: `chg_` + sha256(from|to|componentId|change)의 앞 12자
- 시각: 산출물에 들어가는 시각은 `meta.analyzedAt`, `validation.checkedAt`, run 기록뿐이다. 모두 `--now`로 고정할 수 있다. 수정 시각은 `configSince` 계산에만 쓴다.
- 부동소수: 비율은 소수 4자리, 환산 토큰은 소수 1자리로 반올림(half-even)해 저장한다.
- 환경 독립: 경로 구분자는 `/`로 정규화한다. 줄 끝은 해시 계산에서 LF로 정규화한다. 플랫폼에 따라 다른 값(`platform`, `nodeVersion`)은 `meta.engineInfo`에만 넣는다.
- LLM 해석은 결정론 대상이 아니다. 변경 비교(`diff`)는 LLM 텍스트를 쓰지 않는다.
- 회귀 테스트: 같은 픽스처를 두 번 수집해 바이트 비교하고, 증분 집계와 전체 재집계를 비교한다(PRD §13).

## 11. 안전한 실패

- 잠금: `lock` 파일을 `O_EXCL`로 만든다. 기록된 pid가 살아 있지 않거나 10분이 지났으면 오래된 잠금으로 보고 지운다.
- 원자적 쓰기: 모든 파일은 같은 디렉터리의 임시 파일에 쓴 뒤 rename한다. 스냅샷은 스테이징 디렉터리를 통째로 rename한다.
- 부분 결과: `runs/` 아래 파일은 정상 결과가 아니다. 리포트와 비교는 `snapshots/`만 읽는다. 검증 실패한 `analysis.json`은 run 디렉터리에만 남는다(FR-04, FR-09).
- 세션 커서는 스냅샷 성공 후에만 전진한다(§8.4).
- 예외: 처리하지 않은 예외는 `error.json`(메시지, 단계, 엔진 버전. 원문·경로 원문 없음)에 남기고 종료 코드 1로 끝낸다.

## 12. 성능 예산 훅 (PRD §11.1)

압축은 상한 6,000토큰 아래 10% 여유(5,400토큰)를 목표로 수행한다. 기본 생략 후에도 목표를 넘으면 **fact를 줄이기 전에** 다음 무손실 생략을 적용한다. 근거 ID·규칙·축 지표의 실측 수치와 정식 인벤토리·스냅샷은 보존한다.

- `builtin_rows`(루브릭 0.7): `origin: builtin` 구성 요소와 그 근거를 `inventory.components`·`evidence`에서 빼고 `engine.builtinRows`의 `[componentId, evidenceId, ruleId, fact?]` 행으로 접는다. 복원하면 구성 요소는 `kind`·`origin`이 `builtin`, 근거는 `primaryAxis`=ruleId 접두어의 축, `ruleIds`=[ruleId], `levelCap`={max: 2, ruleId: COM-12}, path는 `builtin/claude-code/<slug>`다. 근거 `mechanism`과 구성 요소 `name`(`Claude Code <feature>`)·slug는 ruleId별 고정 프로필(`engine/src/builtins.mjs`의 `BUILTIN_PROFILE`)에서 같은 ruleId 항목으로 되살린다(SC-L1-90·VG-L1-90·TP-L1-90은 `procedure`, 나머지는 `harness_enforced`). fact는 fact 축소에서 빠졌으면 없다. 다른 생략보다 먼저 적용해 `readSourceRefs` 인덱스는 접은 뒤의 구성 요소 배열 기준이다.
- `name_equal_first_path`: paths[0]과 같은 구성 요소 name을 생략한다. 이름은 paths[0]으로 복원한다.
- `axis_source_evidenceIds`: axes.source.evidenceIds를 생략한다. primaryAxis가 같고 void가 없는 근거 ID를 정렬해 복원한다.
- `evidence_path_equal_first_component_path`: 근거 path가 해당 componentId 구성 요소의 paths[0]과 같으면 생략한다. path가 없는 근거는 componentId로 찾은 구성 요소의 paths[0]으로 복원한다. 다른 경로는 보존한다.
- `read_sources_in_components`: status가 read이고 동일 origin의 구성 요소 paths에 있는 출처만 생략한다. **실제 생략한 출처만** `compaction.readSourceRefs`에 `[구성 요소 인덱스, 경로 인덱스]`(0부터 시작)로 기록한다. 각 참조 `[ci, pi]`를 `{origin: components[ci].origin, path: components[ci].paths[pi], status: "read"}`로 복원한다. 목록에 없는 구성 요소 경로(예: 가상 `plugin|harness-lens/SKILL.md`)는 복원하거나 읽지 않는다. 다른 origin·미등록 경로·실패 출처는 보존한다.
- `comparison_component_duplicates`: 변경 항목 name·paths가 현재 componentId의 구성 요소와 같으면 생략한다. 같은 구성 요소에서 복원하며 name이 없으면 paths[0]이다. 삭제된 구성 요소는 값이 남는다.

- `purpose`(§4.11.4): 확정 목적 프로필이 있으면 표지 요약 행만 더한다. 압축 대상이 아니며 크기는 항목 6개 × 연결 축 수 × 맞은 트리거 수에 묶인다.
- `axis_delta_rows`(0.7): `comparison.axisDeltas`를 `comparison.axisDeltaRows`의 `[axis, previousLevel, currentLevel, previousState, currentState, comparable, reason]` 행으로 접는다. 값은 그대로다.

위 생략으로도 목표를 넘으면 fact를 줄이기 전에 한 번 더 무손실로 접는다. 이 단계 이후(fact 축소·설명 속성 생략·세션 참고 집계 생략 포함)의 결과에는 모두 적용된다.

- `object_rows`: 키가 반복되는 객체 배열 `engine.inventory.components`, `engine.evidence`, `engine.axes`, `engine.tensionCandidates`, `engine.sessions.axisMetrics`, `engine.limitations`를 배열 행으로 바꾸고, 각 배열의 열 이름을 `compaction.rows`에 `{"<점 경로>": [열 이름…]}`으로 한 번만 적는다. 열은 그 배열에 실제로 있는 키만 고정 순서(근거는 `id, componentId, primaryAxis, mechanism, ruleIds, fact, keyPath, path, line, secondaryAxes, void, levelCap`)로 두고 모르는 키는 이름 순으로 뒤에 붙인다. 행의 i번째 값이 i번째 열이며, `null`이거나 행 끝에서 잘린 값은 그 키가 없다는 뜻이다(생략 규칙상 `null` 또는 빈 배열). 중첩 객체(attributes·source·range·maturity·measured 등)와 값은 그대로라 근거 ID·규칙·실측 수치가 바뀌지 않는다. 배열 순서도 그대로라 `readSourceRefs`의 구성 요소 인덱스는 행 인덱스와 같다.

무손실 생략 후에도 목표를 넘으면 fact를 축별 상위 N개로 줄인다. 축당 1개로도 넘을 때만 구성 요소 attributes의 command·description·headings(비판정 설명)를 생략하고 `descriptive_component_attributes`를 기록한다. 같은 단계에서 `builtinRows`의 fact도 빼고 `builtin_row_facts`를 기록한다(내장 행의 뜻은 규칙 ID로 루브릭 §1.10에 고정돼 있다).

그래도 상한 6,000토큰을 넘을 때만 세션의 참고용 세부 집계 `tokens`·`contextPerTurn`·`toolUsage`·`clientVersions`·`dedup`을 이 순서로 하나씩 생략하고 매 단계 크기를 확인한다. 6,000 이내가 되는 즉시 멈추며 5,400 여유 목표 때문에 참고 집계를 추가 생략하지 않는다. 각 생략은 `compaction.omitted`의 `sessions.<키>`로 알린다. 축 지표는 유지한다. 추가 데이터가 늘어도 여유 목표를 항상 달성할 수 있는 것은 아니다. 마지막에도 상한 6,000토큰을 넘으면 prepare는 종료 코드 60으로 실패하며 초과 인벤토리를 정상 결과로 반환하지 않는다.

엔진은 서브커맨드마다 `durationMs`(단조 시계)와 `maxRssBytes`(`process.resourceUsage().maxRSS × 1024`)를 `run.json`과 `selfCost.currentRun`에 기록한다. 예산 대비 결과는 `selfCost.budgets`에 넣는다.

| budgetId | 목표(초기값) | 측정 |
|---|---|---|
| `always_loaded_tokens` | 100 토큰 | Harness Lens `SKILL.md` frontmatter의 `name` + `description` UTF-8 바이트 ÷ 4(올림, 추정) |
| `background_processes` | 0 | 엔진은 상주 프로세스·상시 Hook을 만들지 않는다. 항상 0을 기록하고, 테스트가 설치물에 Hook 선언이 없는지 확인한다 |
| `reanalysis_engine_ms` | 5,000 ms | 이전 스냅샷이 있을 때 `prepare` 전체 시간. 최초 분석(커서 없음)은 `unmeasured`로 두고, 진행 상황을 stderr에 표시한다 |
| `engine_max_rss_bytes` | 200 MiB | 모든 서브커맨드의 최대 RSS |
| `llm_input_inventory_tokens` | 6,000 토큰 | `inventory.compact.json` UTF-8 바이트 ÷ 4(올림, 추정) |
| `llm_tokens_per_analysis` | 120,000 토큰 | 직전 분석 run의 `prepare` 시작 ~ `finalize` 종료 사이, 귀속된 메인 스레드 응답의 freshInput + cacheWrite + output(캐시 읽기 제외). 다음 분석에서 `previousAnalysis`로 측정한다 |

- 압축 인벤토리 상한 외의 예산은 기본 동작에서 실패하지 않고 `status: "exceeded"`와 stderr 경고만 남긴다.
- `--strict-budget`이면 종료 코드 60이다. CI 성능 테스트가 이 옵션을 쓴다(PRD §11.1 "예산 초과는 테스트에서 실패").
- 수치는 초기 목표다. 구현 후 실측으로 보정하고, 보정하면 이 표와 PRD를 함께 고친다.

직전 분석 토큰의 귀속 위치는 프로젝트·워커·봇이다. 대상 밖 cwd에서 실행한 분석은 실행 세션을 시간만으로 식별할 수 없어 제외한다. 측정할 응답이 없으면 `previousAnalysis.llmTokens: null`·`method: unknown`과 `analysis_tokens_unmeasured` 한계에 사유를 남긴다. 구간 내 다른 작업이 섞일 수 있어 분석 1회 전용 토큰과 정확히 같다는 보장은 없다.

## 13. 구현 시 확인할 것

- Hook 실패·권한 거부·압축 레코드의 실제 형식(픽스처 필요). 확인 전에는 `hook_blocks_per_session`을 대리 지표로만 싣고 SB 실측을 막아 둔다. 구현 v1은 `attachment.type == "hook_non_blocking_error"`, `exitCode != 0`인 `hook_*`, `stop_hook_summary.hookErrors[]`를 실패로, `hook_*blocking_error`(non_blocking 제외)를 차단으로 센다.
- `system(turn_duration)`이 없는 세션(실측에서 Orca 워커 세션 다수)은 TP 대역 지표가 없어 `metric_unavailable`로 남는다.
- `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION`, `omitClaudeMd`, 실패 이벤트 Hook 이름 등 루브릭이 참조하는 키를 공식 문서로 재확인한다.
- 관리형 설정 파일의 OS별 경로, Windows의 심볼릭 링크·경로 처리.
- 가격표 내장 형식과 갱신 절차(`pricingTableVersion`).
