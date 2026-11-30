# 평가 루브릭 v0.7.5

- 루브릭 버전: `0.7.5` (분석 결과의 `rubricVersion`). 이전 버전과의 차이는 §4.1
- 대상: PRD v0.3 §7.1의 8개 축, FR-07a, FR-10, FR-11
- 근거: `docs/research/03-evaluation-axes.md`(축·척도·긴장), `docs/research/02-session-logs.md`(세션 지표)
- 성격: 이 문서의 규칙은 **엔진이 결정론적으로 실행한다.** 사용자 LLM은 수준을 고르지 않고, 엔진이 계산한 수준을 해석만 한다(`analysis-protocol.md`).

수준(0~5)은 **구조적 지원 수준**이다. 실제 성능이 아니고, 설정이 많다고 올라가지 않는다(PRD §7.2). 0.7부터 Claude Code가 기본 제공하는 기능(내장 근거, §1.10)도 근거에 넣어 사용자 구성이 없는 축도 대개 1~2로 표시하지만, 내장만으로는 2를 넘지 않고 3 이상은 사용자 구성이 필요하다. 근거가 전혀 없으면 여전히 0이다. 표에 "휴리스틱"으로 표시한 수치는 근거 있는 기준이 아니라 초기값이며, 실측으로 보정한다.

## 1. 공통 규칙

### 1.1 강제력 단계 (`evidence.mechanism`)

| 값 | 단계 | 예 | 성격 |
|---|---|---|---|
| `narrative` | A. 서술 | `CLAUDE.md`, `CLAUDE.local.md`, `@import` 문서 | 따를지는 모델이 정한다 |
| `procedure` | B. 절차화 | Skill, Subagent 정의, frontmatter의 `model`·역할 | 호출되면 절차를 적용한다. 호출은 모델·사용자가 정한다 |
| `harness_enforced` | C. 하네스 강제 | `permissions.*`, Hook, Subagent `tools`·`maxTurns`, 출력 상한 환경 변수 | 모델의 선택과 무관하게 하네스가 실행·차단한다 |
| `org_enforced` | D. 조직·OS 강제 | 관리형 설정, `sandbox`, `disableBypassPermissionsMode` | 사용자·프로젝트 설정으로 끌 수 없거나 OS 단위로 막는다 |

### 1.2 수준의 공통 의미 (0.7, 여섯 단계)

| 수준 | 이름 | 공통 기준 |
|---|---|---|
| 0 | 미구성 | 수집 범위 안에 이 축의 사용자 근거도, 해당하는 내장 근거도 없다. 범위 밖이라 못 본 것은 0이 아니라 범위(range)로 표시한다 |
| 1 | 기본 지원 | 공식 문서에 적힌 Claude Code 내장 기능이 이 축을 지원한다(§1.10). 사용자 구성이 아니며 실제 호출·성과를 뜻하지 않는다 |
| 2 | 명시적 지침 | 사용자가 상시 로드 지침(A)으로 축의 요구를 적었거나, 자동 적용되는 내장 컨텍스트 관리처럼 모델 선택과 무관하게 늘 동작하는 내장 기능이 있다. 또는 실패를 막지 못하는 단일 하네스 설정(예: 차단 없는 PostToolUse 검증, 최상위 `model` 고정) |
| 3 | 절차 구성 | 사용자 Skill·Subagent·CI(B) 또는 축의 핵심 요소 하나를 구체적 설정으로 구성했다. 실패를 막는 강제는 없거나 실행을 모델에 맡긴다 |
| 4 | 강제 제어 | 사용자 구성 중 하나 이상을 하네스(C) 또는 조직·OS(D)가 강제하고, 실패 시 차단·중단·재진입 방지·격리 중 하나가 정의돼 있다 |
| 5 | 최상위 구성 | 축별로 서로 보완하는 강제 조건 두 가지 이상이 함께 있다(§2 각 표의 `-L5-70`). 근거 개수가 아니라 서로 다른 보완 사실의 결합이며, 실제 성능이나 완전한 안전을 보증하지 않는다 |

0.6까지의 수준 1·2·3은 각각 2·3·4로 옮겼다. 규칙 조건은 그대로 두고 ID만 새로 붙였다(§4.1 대응표, 예: VG-L3-01 → VG-L4-51). 1은 내장 근거 전용, 5는 새 결합 규칙 전용이다.

PRD §7.1의 네 단계 위계(서술 < 절차 < Hook·권한 < 관리형·sandbox)는 수준 2~4에 대응한다. C와 D는 대부분의 축에서 같은 4이고, **안전 경계 축만** D를 4, C를 3으로 나눈다(§2.8). D 여부는 모든 축에서 근거 속성으로 남는다.

### 1.3 수준 계산 절차 (엔진)

1. 수집한 설정을 근거 단위(§1.4)로 나누고, 귀속 순서(§1.5)로 근거마다 `primaryAxis`를 하나 정한다. 어느 규칙에도 맞지 않으면 `null`(미귀속)이다.
2. 공통 규칙(§1.6)으로 무력화(`void`)와 상한(`levelCap`)을 붙인다.
3. 축마다 무력화되지 않은 주 근거 집합에 대해 L5 → L1 순서로 규칙을 평가한다. 규칙이 맞으면 후보 수준 = min(규칙 수준, 그 규칙을 성립시킨 근거들의 상한 중 최솟값)이다.
4. 수준 = 후보 수준의 최댓값. `source.ruleId`는 그 후보를 낸 규칙이다. 같은 수준이 여럿이면 규칙 ID 사전순으로 가장 앞선 것을 쓴다(COM-10).
5. 축 상한 규칙(`<PREFIX>-CAP-nn`)을 적용하고, 낮춘 규칙을 `source.capRuleIds`에 기록한다.
6. 후보가 없을 때
   - 수집 범위 안의 출처 중 `unreadable`이 하나라도 있으면 `levelStatus: "unknown"`, `level: null`이다(COM-01). 이때 내장 근거(§1.10)는 후보에 넣지 않으므로 내장 근거만 있는 축도 unknown이다(내장은 `evidenceIds`에 참고로만 남는다).
   - 그렇지 않으면 `level: 0`, `ruleId: "<PREFIX>-L0-00"`이다.
7. `source.evidenceIds`에는 그 축의 무력화되지 않은 주 근거를 모두 정렬해 넣는다. 근거 개수는 수준에 영향을 주지 않는다(COM-05).

### 1.4 근거 단위

근거 하나는 **설정 키 하나, Hook 핸들러 하나, 파일 하나** 중 하나다. 같은 파일에서 나온 서로 다른 사실은 다른 근거다.

- 예: `reviewer.md` 파일 자체(역할), `tools` 필드, `model` 필드, `maxTurns` 필드는 근거 4개다. 각각 다른 축에 귀속된다.
- 서술 근거는 **(파일, 축)마다 하나**다. 그 파일에서 해당 어휘가 처음 나온 줄을 `line`으로 쓰고, 일치한 줄 수는 속성으로만 남긴다.
- `permissions.allow`·`ask`·`deny`는 목록 전체가 근거 하나다(`keyPath: /permissions/deny`). 규칙 수는 속성이다.
- 0.5: 같은 Hook의 명세 검사 사실(SC)과 보호 대상 차단 사실(SB)은 서로 다른 근거다. 핸들러의 기존 근거를 두 축에 중복 사용하지 않고, 보호 조건(§2.8)이 맞으면 같은 componentId·keyPath에 별도 family(`hookSafety`)·ID의 SB 근거를 만든다. 이미 SB에 귀속된 핸들러는 별도 근거를 더하지 않는다.

### 1.5 귀속 순서

한 근거가 여러 축 규칙에 맞을 수 있으면 아래 순서로 첫 번째 축에 귀속하고, 나머지는 `secondaryAxes`에 참고로 적는다. 참고 축은 수준 판정에 쓰지 않는다.

| 근거 | 귀속 순서 |
|---|---|
| 서술 한 줄이 여러 어휘에 맞음 | `safety_boundary` > `verification_gate_strength` > `spec_clarity` > `execution_stability` > `autonomy` > `cost_efficiency` > `context_efficiency` > `throughput` |
| 차단 표지가 있는 PreToolUse·UserPromptSubmit Hook | 명세 어휘 → SC / 검증 명령 어휘 → VG / matcher가 고비용 도구만 → CE / 그 외 → SB(기존 SB-L3-52 유지). SC·VG·CE 귀속 PreToolUse가 SB-L3-54 보호 조건을 따로 만족하면 SB용 보호 사실 근거를 추가한다 |
| Stop·SubagentStop Hook | 검증 명령 어휘 + 차단 표지, 또는 `prompt`·`agent` 타입 → VG / 그 외 → 미귀속 |
| PostToolUse Hook | 차단 표지 있음 → VG-L2 / 검증 명령 어휘만 있음 → VG-L1 / 그 외 → 미귀속 |
| Skill·Agent 파일(역할) | `reviewer` > `spec` > `recovery` > `parallel` > `explorer` 순으로 역할을 정한다. 역할 없는 Skill → CX(지연 로드), 역할 없는 Agent → 미귀속 |
| Hook 스크립트 안의 재진입 방지(`stop_hook_active`) | ES. 같은 Hook 선언은 VG로 따로 센다(근거가 다르다) |
| `permissions.ask` | AU(승인 지점). 참고 축 SB |
| `defaultMode` | `plan` → SC / 그 외 → AU |

### 1.6 공통 규칙 (`COM-nn`)

| ID | 규칙 |
|---|---|
| COM-01 | **미확인 ≠ 0.** 읽지 못한 출처가 있고 후보가 없으면 수준은 `null`(`unknown`)이다. 범위 밖 출처는 수준을 바꾸지 않고 범위 최댓값만 넓힌다(§1.8) |
| COM-02 | **참조 무결성.** Hook 명령이 가리키는 스크립트가 없거나, 자기 출처의 루트 밖(심볼릭 링크 이탈 포함. 프로젝트 구성 요소는 프로젝트 루트, 플러그인 구성 요소는 그 플러그인 루트 기준)이거나, Skill·Agent frontmatter를 파싱할 수 없으면 그 근거의 상한은 1이다 |
| COM-03 | **Hook 무력화.** 유효 설정의 `disableAllHooks: true`이면 모든 Hook 근거를 `void` 처리한다 |
| COM-04 | **플러그인 Subagent.** 플러그인이 제공한 Subagent의 `hooks`·`mcpServers`·`permissionMode`는 근거로 만들지 않는다(Claude Code가 무시한다) |
| COM-05 | **개수 무관.** 같은 축의 근거가 여러 개여도 수준은 규칙으로만 정한다. 개수는 상세 표 속성이다 |
| COM-06 | **단일 귀속.** 근거 하나는 축 하나의 수준 판정에만 쓴다(§1.5). validate가 `V-SINGLE-ATTRIBUTION`으로 확인한다 |
| COM-07 | **출처 표시.** 사용자·관리형·플러그인 출처의 근거는 `origin`을 남긴다. 내장 근거는 `origin: builtin`이며 리포트에 '내장(사용자 구성 아님)'으로 표시한다 |
| COM-08 | **자기 제외.** Harness Lens 자신이 설치한 Skill·플러그인·파일은 어느 축의 근거도 되지 않는다. 자기 비용(`selfCost`)에만 나온다. 자기 구성 요소의 경로는 설치 위치와 무관하게 `harness-lens/SKILL.md`로 표시한다 |
| COM-09 | **유효 설정 병합.** 목록 키(`permissions.*`)는 출처를 합친다. 스칼라 키는 관리형 > 프로젝트 로컬 > 공유 프로젝트 > 사용자 순으로 앞선 값만 유효하고, 덮인 값의 근거는 `void`다 |
| COM-10 | **동률.** 같은 수준의 규칙이 여럿이면 규칙 ID 사전순 첫 번째를 `ruleId`로 쓴다 |
| COM-11 | **적용되지 않는 설정.** 그 출처에서 적용되지 않는다고 공식 문서가 밝힌 값은 `void`다. 예: 프로젝트·로컬 설정의 `defaultMode: "auto"`·`"bypassPermissions"` |
| COM-12 | **내장 상한(0.7).** 내장 근거(§1.10, `origin: builtin`)의 상한은 2다. 내장 근거는 결합 규칙(`-L4-70`·`-L5-70`)과 긴장·시너지 후보에 쓰지 않는다. 사용자 구성 없이 내장만으로 3 이상이 되지 않는다 |

### 1.7 어휘 사전 (`LEX-*`, 휴리스틱)

엔진은 아래 목록으로만 텍스트를 분류한다. 대소문자를 무시하고 NFC로 정규화한 뒤 부분 문자열로 비교한다. 목록은 루브릭 버전에 묶여 있고, 바꾸면 루브릭 버전을 올린다. 어휘가 놓친 의미는 LLM이 `inferred` finding으로 지적할 수 있지만 수준은 바뀌지 않는다.

| ID | 용도 | 어휘 (v0.1) |
|---|---|---|
| LEX-NAR-SC | 서술: 명세 | `수용 기준`, `완료 정의`, `요구사항`, `명세`, `코딩 규약`, `acceptance criteria`, `definition of done`, `requirement`, `spec`, `convention`, `style guide` |
| LEX-NAR-VG | 서술: 검증 | `테스트를 실행`, `테스트 실행`, `타입 검사`, `리뷰`, `검증`, `run tests`, `run the tests`, `lint`, `typecheck`, `review`, `verify` |
| LEX-NAR-ES | 서술: 안정성 | `실패하면`, `실패 시`, `재시도`, `롤백`, `복구`, `on failure`, `retry`, `rollback`, `recover` |
| LEX-NAR-TP | 서술: 속도 | `병렬`, `동시에`, `parallel`, `concurrently`, `in the background` |
| LEX-NAR-CE | 서술: 비용 | `비용`, `토큰 예산`, `cost`, `token budget`, `cheaper model` |
| LEX-NAR-CX | 서술: 컨텍스트 | `컨텍스트`, `/clear`, `/compact`, `context window`, `subagent로 위임`, `delegate to a subagent` |
| LEX-NAR-AU | 서술: 자율 | `묻지 말고`, `확인 없이`, `승인을 받`, `without asking`, `autonomously`, `ask before` |
| LEX-NAR-SB | 서술: 안전 | `금지`, `비밀`, `.env`, `rm -rf`, `force push`, `secret`, `credential`, `never commit`, `do not push` |
| LEX-ROLE | Skill·Agent 역할. `name`을 먼저 보고, 역할이 없으면 LEX-NEG 절을 뺀 `description`을 본다(0.3) | reviewer: `review`, `verif`, `audit`, `qa`, `critic`, `검토`, `리뷰`, `검증` / spec: `spec`, `plan`, `prd`, `requirement`, `명세`, `계획`, `요구사항` / recovery: `rollback`, `recover`, `checkpoint`, `restore`, `복구`, `롤백` / parallel: `parallel`, `fan-out`, `dispatch`, `병렬` / explorer: `explore`, `search`, `research`, `investigat`, `탐색`, `조사` |
| LEX-VERIFY-CMD | Hook 명령·스크립트의 검증 명령 | `test`, `lint`, `eslint`, `prettier --check`, `tsc`, `typecheck`, `pytest`, `ruff`, `cargo clippy`, `go vet`, `mvn verify`, `gradle check` |
| LEX-SPEC-CMD | Hook 명령·스크립트의 명세 검사 | `spec`, `prd`, `acceptance`, `requirements`, `명세` |
| LEX-NEG | 역할 판정에서 뺄 설명 절(0.3) | 절(문장 부호·줄바꿈·쉼표+공백으로 나눔)에 `않`, `없이`, `없다`, `없음`, `말고`, `말 것`, `아니`, `n't`, 단어 `not`·`never`·`without`·`no`가 있으면 그 절 전체를 뺀다. 예: "독립 리뷰어는 쓰지 않는다" |
| LEX-BLOCK | 차단 표지 | `exit 2`, `exit(2)`(0.7.3), `process.exit(2)`, `process.exitCode = 2`, `sys.exit(2)`, `os.Exit(2)`, `decision`↔`block`·`permissionDecision`↔`deny` 키 쌍(큰따옴표 키, 작은따옴표 키, 따옴표 없는 키 `decision: "block"`·`decision: 'block'`), `"continue": false`, `'continue': False`, `continue: false` (대소문자·공백 차이 무시, 0.3에서 종료 관례·따옴표 없는 키 추가) |
| LEX-REENTRY | 재진입 방지 | `stop_hook_active` |

CI·Git Hook 명령 영역(SC-L3-54·VG-L3-54, 2026-11-28 구현 정정): 따옴표 밖 `;`·`&`·`|`로 단순 명령을 구분하고 if·elif·while·until·then·do·else·`!` 접두어를 벗긴다. `test`·`[ ]`·`[[ ]]` 조건식, echo·printf·export·변수 대입은 제외하되, 조건 명령(`if ! npm test`)과 then/do 뒤 명령(`while read f; do eslint "$f"; done`)은 후보로 남긴다. 명세 파일 존재 조건은 SC 근거가 아니며 그 뒤의 실제 검증 명령은 VG 근거로 남는다. 따옴표 안 구분자는 데이터로 유지한다. 완전한 셸 파서는 아니며 실행하지 않는다. 기존 명령 영역 판정의 오탐·미탐 수정으로 루브릭 0.4·규칙 ID·어휘는 유지한다.

Hook 스크립트 해석: 명령의 첫 실행 파일(인터프리터 `bash`·`sh`·`zsh`·`node`·`python`·`python3`·`deno`·`bun`·`ruby`와 `go run` 뒤의 첫 경로 포함)을 `$CLAUDE_PROJECT_DIR`, `${CLAUDE_PLUGIN_ROOT}` 치환 후 찾는다. 자기 출처의 루트(프로젝트 또는 플러그인) 안에 있는 256KB 이하 파일만 읽는다. 스크립트를 실행하지 않는다. 명시적 상대 경로의 확장자 없는 파일은 첫 줄 shebang으로 언어를 정한다(`env -S` 포함). 0.7.4: 셸 `-c`·`-lc` 등 결합 플래그는 인라인이며 Python `-m` 모듈명도 파일이 아니다. Node `-r`·`--require`·`--import`·`--loader` 값은 건너뛴다. 인터프리터 뒤에도 `/` 또는 지원 스크립트 확장자가 있는 토큰만 경로로 본다.

0.7.3: Ruby(`.rb`, `#`·`=begin … =end`)와 Go(`.go`, `//`·`/* */`)도 주석·따옴표·백틱 문자열을 구분한다. Ruby의 `exit(2)` 종료 표지도 인정한다. 지원 언어의 주석은 LEX-VERIFY·LEX-SPEC에서도 제외한다. 셸 인라인 명령·본문은 따옴표 밖 주석을 제외하고, 종료 표지는 분리한 명령의 `exit 2` 위치에서만 인정한다. `some-command "exit 2"` 인자는 차단이 아니다. 출력 JSON 표지는 문자열 안도 인정한다. 도달성·문자열 보간·Ruby heredoc/퍼센트 문자열·완전한 언어 문법은 해석하지 않는다.

스크립트 본문의 주석·문자열 리터럴(0.7.1): 주석과 표시용 문자열은 차단·재진입을 하는 코드가 아니다.

- JS·TS(확장자 `.js`·`.mjs`·`.cjs`·`.ts`·`.mts`·`.cts`·`.jsx`·`.tsx`)와 Python(`.py`) 스크립트는 `//`·`/* */`·`#` 주석을 지우고 본다. LEX-BLOCK 중 종료 호출 표지(`exit 2`, `process.exit(2)`, `process.exitCode = 2`, `sys.exit(2)`, `os.Exit(2)`)는 문자열 리터럴(따옴표·백틱·Python 삼중 따옴표) 밖 코드에서만 찾는다. 출력 표지(`decision`↔`block`·`permissionDecision`↔`deny` 키 쌍, `continue` false)는 JSON 문자열로 내보내는 경우가 많아 문자열 안도 본다. 같은 규칙을 이 스크립트가 불러오는 파일의 `export` 판정과 이름 호출(`block(`) 판정에도 쓴다.
- LEX-REENTRY는 주석을 지운 본문에서 찾는다. `input['stop_hook_active']`·`jq -r '.stop_hook_active'`처럼 키를 문자열로 쓰는 것이 보통이라 문자열 안은 지우지 않는다. 셸 스크립트(`.sh`·`.bash`)도 따옴표 밖 `#` 주석을 지운다. here-doc·줄 이음이 있으면 인용 상태를 추정하지 않고 줄 전체 주석만 지운다.
- 셸 스크립트의 LEX-BLOCK 종료 호출은 0.7.3부터 명령 위치의 `exit 2`만 인정하고 인자 속 문자열은 제외한다.
- Ruby·Go와 지원 shebang으로 언어를 정한 확장자 없는 스크립트도 위 주석·문자열 구분을 적용한다. 언어를 정하지 못한 파일만 원문 전체에서 찾는다. 정규식 리터럴, 문자열 보간(`${…}`·f-string) 안 코드, 언어 전체 문법은 해석하지 않으며, 문자열 안 출력 표지(예: 안내 문구 속 `"decision": "block"`)는 여전히 표지로 본다.
- LEX-VERIFY-CMD·LEX-SPEC-CMD(검증·명세 명령 어휘)는 지원 언어에서 주석을 지운 본문(문자열 포함)에서 찾고, 언어 미지원 파일만 원문에서 찾는다.

0.7.4: 셸 종료 표지는 `bash`·`sh`·`zsh`의 `-c` 인자를 다시 분해하고(중첩 최대 8단계), 서브셸 `(...)`·그룹 `{...}`·`case` 패턴·함수 본문 접두어 뒤 실행 위치에서도 인정한다. 일반 명령의 인자 문자열은 계속 제외한다. 셸 heredoc 본문은 해석하지 않으며, heredoc·줄 이음이 있는 명령 영역의 종료 표지는 수집하지 않는다(`bash <<EOF`로 실행하는 본문도 미탐 가능). Ruby 퍼센트 문자열·문자 리터럴·정규식 리터럴도 해석하지 않는다. 예를 들어 `hint = ?#; exit 2`·`ARGV[0] =~ /#/; exit 2`는 `#` 뒤를 주석으로 보아 실제 종료 호출을 놓친다.

공용 헬퍼 스캔(0.3): 스크립트가 불러오는 파일을 **1단계까지만** 함께 본다. 같은 출처 루트 안이고 256KB 이하인 파일만 읽고, 실행하지 않는다. 대상은 스크립트 위치 기준 상대 경로(`./`, `../`)의 ESM `import … from`·`import "…"`·`import(…)`·`require(…)`, 셸 `source`·`.`(상대 경로 또는 `$CLAUDE_PROJECT_DIR/` 기준), Python 상대 import(`from .mod import`)다. 확장자가 없으면 `.mjs`, `.js`, `.cjs`, `.ts`, `.sh` 순으로 찾는다. 불러온 파일은 읽은 출처로 남고 구성 해시에 들어간다.

- ESM 이름 import(`import { block } from "./lib.mjs"`)는 불러온 파일에서 LEX-BLOCK이 든 `export`(함수·상수·클래스 단위, 주석 제외) 이름을 가져오고 스크립트가 그 이름을 호출(`block(`)할 때만 차단 표지로 본다. 같은 파일에서 차단과 무관한 함수(`emit`)만 쓰면 차단이 아니다. export 밖 최상위 코드에 표지가 있으면 가져오기만 해도 차단으로 본다.
- 파일 전체를 쓰는 형태(`require`, 기본·네임스페이스 import, `source`, Python 상대 import)는 불러온 파일 어디에든 표지가 있으면 차단으로 본다.
- 구성 요소 속성 `blockingMarkerVia`는 `script`(스크립트 본문) 또는 `import`(불러온 파일)다. 불러온 파일에서 찾으면 근거 `fact`에 그 파일 이름을 적고 구성 요소 `paths`에 넣는다.

### 1.8 가능 범위 (`axes[].range`)

- 예측 상태
  - `min` = 수준(`null`이면 0)이다.
  - `max` = max(수준, 읽지 못했거나 범위 밖인 출처가 이 축에 줄 수 있는 최대 수준)이다.
  - `project` 범위에서 수집하지 않은 사용자 설정 파일(`<config-dir>/settings.json`, `<config-dir>/CLAUDE.md`, `<config-dir>/agents/*.md`, Harness Lens 외의 `<config-dir>/skills/*`)이 **실제로 있으면** 그 축의 최대 수준까지(`user_scope_not_collected`) 넓힌다. 엔진은 존재 여부만 확인하고 열지 않으며, 그 파일을 `out_of_scope` 출처로 보고한다.
  - 관리형 설정 파일(OS별 `managed-settings.json`)이 실제로 있는데 수집하지 않았으면 SB를 최대 5(`managed_settings_not_collected`)까지 넓힌다.
  - 그런 파일이 없으면 넓히지 않는다. 범위는 프로젝트 근거로만 정한다(v0.2. v0.1은 파일 존재와 무관하게 항상 넓혔다).
  - `~/.claude.json`의 `mcpServers`는 거의 항상 있는 상태 파일이라 존재 확인 대상에서 뺀다.
  - 읽지 못한 프로젝트 출처가 있으면 그 축의 최대 수준까지(`source_unreadable`) 넓힌다.
- 축 최대 수준은 5다(0.7). 0.6까지의 TP L3 예약(`level3_reserved`)은 폐기했다. 이 코드는 0.6 이하 스냅샷을 읽을 때만 나온다.
- 실측 상태
  - 중심은 `measured.band`다.
  - 표본이 요구량의 2배 미만이면 band ± 1을 실측 척도 [0, 3]으로 자른다(`sample_below_2x_requirement`). 2배 이상이면 [band, band]다.
  - 사유 코드 `measured_band`를 붙인다.
- 리포트는 이 범위를 반투명 막대로 그린다. 수집 범위를 넓히거나 세션이 쌓이면 범위가 좁아진다(FR-11).

### 1.9 성숙도와 실측 전환 (FR-11)

- **실측 대역(0~3)은 구조 수준(0~5)과 같은 레이더 축에 올린다.** 0.7에서 구조 척도만 0~5로 넓혔고, 실측 대역의 임계값·표본·집계 버전 2는 그대로다. 같은 원점·눈금에 수치 그대로 그리며 3을 5로 늘리지 않는다. 두 값은 다른 척도이므로 엔진 0.8.4부터 `deltaFromPredicted`를 생성하지 않고 두 값을 나란히 표시한다. 0.8.3 이하 스냅샷의 레거시 필드는 읽기만 허용하고 비교·점수에 쓰지 않는다.
  - 실측 상태 축은 실측 대역(`measured.band`)을 실선·채운 점으로 그린다.
  - 같은 현재 구성의 구조 수준(`measured.predictedLevel`)은 흐린 점선으로 겹친다. 과거 예측의 적중 여부를 뜻하지 않는다.
  - 대역 임계값은 모두 휴리스틱이며 `heuristic: true`로 표시한다.
  - 레이더는 PRD §8.1의 현재 정의를 따른다. 이전 스냅샷의 구조 수준은 별도 선·표지·범례로 구분하며, 같은 현재 구성의 구조 수준과 혼동하지 않는다.
- 실측 전환 조건
  - 실측 가능 축(`measurable: true`)에서 `configSince` 이후 표본이 요구량에 도달하면 `state: "measured"`가 된다.
  - `configSince`는 현재 구성이 시작된 시각의 추정이다. 같은 구성 해시가 이어진 마지막 스냅샷 묶음의 첫 분석 시각과, 수집한 프로젝트 설정 파일의 가장 최근 수정 시각 중 이른 쪽을 쓴다(이전 스냅샷이 없으면 수정 시각). 첫 분석 뒤 두 번째 분석에서 진행도가 줄어들지 않게 하려는 것이다.
  - 표본이 요구량에 닿았어도 대역 지표가 없으면(예: `turn_duration` 기록이 없는 세션) 예측으로 남고 `blockedReason: "metric_unavailable"`이다. 모자라면 `insufficient_samples`다.
- 진행도 = min(1, 현재 표본 ÷ 요구량)이다. 실측 불가 축은 진행도를 표시하지 않는다(도달할 수 없는 진행도는 사용자를 오도한다).

- 처리 속도·자율성의 세션 표본과 해당 축의 지표는 메인 스레드 도구 호출이 1개 이상 관측된 프로젝트·워커 세션만 사용한다. 도구 작업이 없는 대화는 전체 사용량·귀속 세션 수에는 유지하되 작업 수행 표본에는 포함하지 않는다. 시간 하한은 두지 않아 짧아도 실제 도구 작업이 있으면 포함한다. `session_duration_p50_ms`는 이 표본의 첫~마지막 관측 시각 차이며 실제 작업 시간이나 `turn_duration_p50_ms`의 대체값이 아니다.
- 세션 지표 집계 범위
  - 0.7.5: 프로젝트 범위 분석은 이 프로젝트에 귀속된 세션(프로젝트·워커 워크트리·서브에이전트·명시 매핑 또는 자동 귀속된 봇 채팅, PRD §6.1)만 읽는다. 귀속되지 않은 세션은 본문을 파싱하지 않고 개수만 `coverage.sessionsExcluded`에 남긴다. 축 지표 표본은 원래 귀속 세션만 썼으므로 대역 정의·표본은 같고, 기록 범위(`window`)·`clientVersions`·`coverage`가 귀속 기록 기준으로 바뀐다.
  - 봇 채팅은 조율 비용이므로 축 지표에서 뺀다.
  - 서브에이전트 기록은 도구 오류 지표(`non_bash_tool_error_rate`, `bash_error_rate`, `tool_error_rate`)와 `cache_hit_ratio`에만 포함한다.
  - 나머지 지표는 프로젝트·워커 세션의 메인 스레드만 쓴다.

| 축 | 실측 가능 | 요구량 (휴리스틱) | 대역 규칙 | 지표 → 대역 (휴리스틱) |
|---|---|---|---|---|
| spec_clarity | 아니오 (`needs_ci_pr_results`: CI·PR 실행 결과 필요) | — | — | — |
| verification_gate_strength | 아니오 (`needs_ci_pr_results`: CI·PR 실행 결과 필요) | — | — | 대리 지표(Hook 차단 수, 리뷰어 호출 비율)는 `axisMetrics`에만 싣는다 |
| execution_stability | 예 | Bash를 뺀 도구 호출 500회(서브에이전트 포함) | ES-M-02 | `non_bash_tool_error_rate` ≤ 0.02 → 3, ≤ 0.05 → 2, ≤ 0.10 → 1, 그 외 0. ES-M-01(`tool_error_rate`, 전체 도구)은 폐기(0.3) |
| throughput | 예 | 세션 20회 | TP-M-01 | `turn_duration_p50_ms` ≤ 30,000 → 3, ≤ 90,000 → 2, ≤ 300,000 → 1, 그 외 0 (작업 크기 미보정) |
| cost_efficiency | 아니오 (`band_metric_undefined`, 0.3) | — | — | CE-M-01(`cache_hit_ratio` 대역)은 폐기. 캐시 적중은 클라이언트 동작(프롬프트 캐시 관리) 영향이 커서 하네스 축 실측으로 약하다. `cache_hit_ratio`, `weighted_tokens_per_session`, `bot_weighted_share`, `worker_weighted_share`는 참고 지표로만 싣는다. 성공 작업당 비용 같은 대역 지표가 정해질 때까지 예측 |
| context_efficiency | 예 | 세션 20회 | CX-M-02 | `context_p90_window_ratio` ≤ 0.25 → 3, ≤ 0.50 → 2, ≤ 0.75 → 1, 그 외 0. `compactions_per_session` > 0.5이면 최대 1. CX-M-01(절대 토큰 50k/100k/150k)은 폐기(0.3) |
| autonomy | 예 | 도구 호출 500회 | AU-M-02 |  `tool_calls_between_prompts_p50` ≥ 20 → 3, ≥ 8 → 2, ≥ 3 → 1, 그 외 0 |
| safety_boundary | 아니오 (`session_format_unconfirmed`) | — | — | 권한 거부 기록 형식이 확인되면 도구 호출 500회 기준으로 전환을 검토한다 |

지표 정의 (모두 `message.id` 중복 제거 후, 원문 없이 숫자만. 분위수는 최근접 순위):

| metricId | 정의 |
|---|---|
| `non_bash_tool_error_rate` | ES 대역 지표(0.3). Bash를 뺀 도구의 `tool_result.is_error == true` 수 ÷ Bash를 뺀 `tool_use` 블록 수. 결과의 도구는 `tool_use_id`로 같은 기록의 `tool_use.name`에 잇는다(못 찾으면 `unknown` 분류로 오류에 넣는다). Hook 차단·권한 거부·사용자 거절을 포함한 포괄 오류율이며 실제 도구 실패율이 아니다. 0.6에서도 분자·분모·ES-M-02·임계값은 유지하며 원인은 아래 참고 건수로만 분리한다 |
| `bash_error_rate` | ES 참고 지표(0.3). Bash 오류 수 ÷ Bash 호출 수. 0이 아닌 종료(테스트 실패 등 정상 결과 포함)가 섞인다 |
| `tool_error_rate` | ES 참고 지표(0.3부터). 모든 도구의 `tool_result.is_error == true` 수 ÷ `tool_use` 블록 수 |
| `tool_error_recovery_rate` | 오류 뒤 같은 세션에서 성공한 도구 호출이 이어진 비율 |
| `turn_duration_p50_ms` | `system(turn_duration).durationMs`의 중앙값 |
| `cache_hit_ratio` | CE 참고 지표(0.3부터). cacheRead ÷ (freshInput + cacheWrite + cacheRead) |
| `context_p90_window_ratio` | CX 대역 지표(0.3). 메인 스레드 요청별 (입력 크기 ÷ 그 요청 모델의 컨텍스트 창 크기)의 90분위(소수 4자리). 창 크기는 엔진 내장 표(`engine/src/model-windows.mjs`, Anthropic Models overview 기준 확인일 2026-11-27)에서 찾고, 표에 없는 모델의 요청은 빼며 하나도 없으면 지표를 싣지 않는다(실측 보류) |
| `context_p90_tokens` | CX 참고 지표(0.3부터). 메인 스레드 요청별 입력 크기(freshInput + cacheWrite + cacheRead)의 90분위 |
| `compactions_per_session` | `system(compact_boundary)` 수 ÷ 세션 수 |
| `tool_calls_between_prompts_p50` | 사람 프롬프트(`origin.kind == "human"`) 사이 `tool_use` 수의 중앙값 |
| `human_prompts_per_session` | 세션당 사람 프롬프트 수 |
| `session_duration_p50_ms` | 세션별 (마지막 줄 시각 − 첫 줄 시각)의 중앙값. 참고 지표(대역 없음) |
| `hook_errors_per_session` | ES 참고 지표. Hook 실패 기록 수 ÷ 세션 수 |
| `api_retries_per_session` | ES 참고 지표. `system(api_error)` 수 ÷ 세션 수 |
| `weighted_tokens_per_session` | CE 참고 지표. 환산 토큰 ÷ 세션 수(서브에이전트 포함) |
| `hook_blocks_per_session` | VG 대리 지표. 차단된 Hook 결과 수 ÷ 세션 수 (형식 확인 필요) |
| `reviewer_calls_per_session` | VG 대리 지표. 역할이 reviewer인 Subagent 호출 수 ÷ 세션 수 |
| `bot_weighted_share` | CE 참고 지표(0.3, 대역 없음). 귀속 합계 환산값 중 오케스트레이터 봇 채팅 비중(`tokens.byLocation[bot].weightedShare`). 누적 집계 전체라 `sinceConfig: false`, 표본은 봇 세션 수. 봇 세션이 없으면 싣지 않는다 |
| `worker_weighted_share` | CE 참고 지표(0.3, 대역 없음). 같은 방식의 워커 워크트리 세션 비중 |

도구별 집계(`sessions.toolUsage`, 0.3): 축 지표와 같은 범위(현재 구성 이후 프로젝트·워커 세션, 서브에이전트 포함)의 도구 분류별 호출·오류 수다. 내장 도구는 이름(`Bash`, `Read`, …), MCP 도구는 `mcp`, 그 밖의 이름은 `other`, 결과의 호출을 찾지 못하면 `unknown`이다. 도구 입력은 읽지 않으며, 0.6부터 오류 결과의 문자열 접두사만 판독한 뒤 원문을 저장하지 않는다.

원인 참고 지표(0.6): `tool_error_<cause>_count`와 `non_bash_tool_error_<cause>_count`는 각각 전체·Bash 제외 오류의 건수(`unit: count`, 표본은 해당 범위 호출 수)다. 다섯 원인의 합은 해당 범위 `is_error` 수이며 대역·새 점수로 쓰지 않는다. 실제 기록 확인 경로·줄은 [후속 검증 기록](../../../docs/reviews/2026-11-29-error-causes-shell.md)에 있다.

| cause | 확인한 접두사·한계 |
|---|---|
| `user_rejected` | `The user doesn't want to proceed with this tool use. The tool use was rejected` 접두사 또는 클라이언트의 `The user doesn't want to take this action right now. STOP…` 전체 고정 문구 |
| `hook_reported_error` | `PreToolUse:<도구명> hook error: ` 접두사. 차단과 Hook 실행 오류가 같은 포맷일 수 있어 **Hook 차단 건수로 단정하지 않는다**. 별도 attachment의 hook 차단 카운터와 결과 ID를 신뢰성 있게 연결할 필드는 확인하지 못함 |
| `permission_denied` | `Permission to use <도구명> has been denied` / `… with command … has been denied.` 또는 확인된 built-in safety check·auto classifier 접두사. 사용자 거절·정책 거부를 합치지 않음 |
| `tool_failure` | 확인한 `File does not exist.` 접두사만. 실제 도구 실패 전체를 포괄하지 않음 |
| `unknown` | 위 형식 이외 전부(배열 결과·임의 MCP 오류·`Exit code` 등 포함). `is_error`만으로 실제 실패·거절·차단을 추정하지 않음 |

접두사는 인증된 이벤트 타입이 아니다. 도구가 같은 문구를 출력하거나 클라이언트 문구가 바뀌면 오분류·미분류가 가능하며, 원인별 수치는 기록 형식에 따른 참고 집계다. 파서 6으로 상태를 재생성한다. ES 대역 정의가 유지되므로 `metricSetVersion`은 2이며, 버전 2→2 비교에 새 `metric_definition_changed` 사유를 추가하지 않는다. 파서가 다르면 기존 `session_parser_changed` 정책을 적용한다.

### 1.9.1 sh 위임 읽기(0.6)

프로젝트 Hook 본문·인라인 Hook 명령과 Git Hook 본문에서 `./path/verify.sh`, `path/verify.sh`, `sh ./path/verify.sh`, `bash path/verify.sh`, `zsh verify.sh`(선택적 `exec`)를 실행 명령 위치에서 찾는다. 인터프리터 없는 단일 파일명은 PATH 조회와 구분하지 못하므로 제외한다. 따옴표 한 겹과 `$CLAUDE_PROJECT_DIR/…`는 지원하며 경로 기준은 프로젝트 루트다. 외부 설정 루트는 따라가지 않는다. 파일당 256KiB, 최대 16개, **한 단계만 읽고 실행하지 않는다**. 절대 경로·`..`·프로젝트 밖 심볼릭 링크·임의 변수(`$root`)·동적 확장·here-doc·줄 연속·인터프리터 옵션은 지원하지 않는다. 기존 source/import 1단계 정책은 별도로 유지한다.

위임 본문의 주석·echo·printf·환경 변수 대입·조건식 데이터는 명령 후보에서 제외한다. 검증 명령과 `exit 2` 표지를 Hook 근거에 반영하고 읽은 경로·내용 해시를 남긴다. Git Hook의 자식 검증 명령은 해당 파일·줄의 절차 근거(SC-L3-54/VG-L3-54)로만 반영한다. 부모·자식 실패 전파까지 증명하지 못하므로 자식의 `set -e`만으로 L3를 주지 않는다. Hook 차단 표지는 정적 문자열 패턴이며 자식 `exit 2`가 부모 Hook의 최종 종료 코드가 되는지 증명하지 않는다.

반례 테스트에서 주석·echo 문자열은 근거가 없으며, `if false; then npm test; exit 2; fi`의 **죽은 코드는 표지로 남는다**. 함수 호출·분기 도달성·작업 디렉터리 변경·리다이렉션·셸 구문 전체를 해석하지 않으므로 실행 성공·강제·우회 불가능성을 주장하지 않는다. 중첩 sh는 읽지 않는다. 수집기 hook 3·git_hook 2로 올리고 루브릭 0.5→0.6 비교는 모든 축 `rubric_version_changed`로 제한한다.

### 1.10 내장 근거 (0.7, `origin: builtin`)

Claude Code가 기본 제공하는 기능 중 **공식 문서에서 확인한 것만** 고정 프로필(`engine/src/builtins.mjs`)로 넣는다. 확인일 2026-11-30. 설치된 Claude Code를 실행하거나 버전·로그인을 추정하지 않으며, 실제 세션에서 활성·호출됐다는 관찰도 아니다. 구버전·CLI 플래그·수집 범위 밖 설정에 따라 다를 수 있음을 리포트 한계(`builtin_evidence_included`)에 적는다. `--no-builtins`로 프로필 전체를 뺄 수 있다(`builtin_evidence_excluded`).

- 구성 요소는 `kind: builtin`, `origin: builtin`, 합성 경로 `builtin/claude-code/<slug>`이며 속성으로 공식 문서 URL(`docUrl`)과 확인일(`checkedAt`)을 남긴다. 압축 인벤토리에서는 두 속성을 뺀다(`builtin_component_attributes`).
- 내장 근거는 사용자 구성이 아니므로 구성 해시·출처 목록(`sources`)·구성 변경 비교(`componentChanges`)에 넣지 않는다. `meta.scope.sources`에는 `builtin`을 더한다.
- 상한 2(COM-12). Hook 핸들러·검증 게이트가 기본 설치된다는 근거는 없으므로 이벤트 API의 존재에는 점수를 주지 않는다. 내장 Skill은 호출해야 적용되는 절차이며 자동 게이트가 아니다.
- 제외 조건: 수집한 **어느** 설정 출처든 아래 조건에 맞으면 출처 우선순위와 무관하게 그 항목을 뺀다(보수적). 수집 범위 밖 사용자 설정은 열지 않으므로 반영하지 못하고, 가능 범위(§1.8)로만 표시한다. 환경 변수 값은 `1`·`true`(대소문자 무시)일 때 켜진 것으로 본다.

| ID | 축·수준 | 내장 기능 | 공식 문서 근거 | 제외 조건 |
|---|---|---|---|---|
| SC-L1-90 | SC 1 | Plan 서브에이전트: plan 모드에서 계획 전에 읽기 전용으로 맥락 조사 | [Subagents › Built-in subagents](https://code.claude.com/docs/en/sub-agents#built-in-subagents) | `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS`(v2.1.198 이상, Explore·Plan 제거), deny `Agent`·`Task`(인자 없음·`*`) 또는 `Agent(Plan)`, 이름이 `plan`인 사용자 Subagent |
| VG-L1-90 | VG 1 | `/code-review` 번들 Skill: 변경분의 정확성 버그 검토 | [Commands › All commands](https://code.claude.com/docs/en/commands#all-commands), [Skills › Bundled skills](https://code.claude.com/docs/en/skills#bundled-skills) | `disableBundledSkills: true`·`CLAUDE_CODE_DISABLE_BUNDLED_SKILLS`, `skillOverrides`의 `on` 외 값, deny `Skill`·`Skill(code-review)`, 같은 이름 사용자 Skill |
| ES-L1-90 | ES 1 | Hook 기본 제한시간(command·http·mcp_tool 600초, prompt 30초, agent 60초. command·http·mcp_tool은 UserPromptSubmit·PreModelSwitch·PostModelSwitch에서 30초, MessageDisplay에서 10초. `async: true` command Hook에는 적용하지 않음) | [Hooks › Common fields](https://code.claude.com/docs/en/hooks#common-fields) | 무력화되지 않은 Hook 중 명시 `timeout`도 `async`도 없는 핸들러가 없으면 제외(Hook이 없으면 근거가 아니다) |
| ES-L1-91 | ES 1 | 파일 체크포인트: 파일 편집 도구의 변경을 추적해 `/rewind`로 되돌림. Bash만 바꾼 파일은 추적하지 않음 | [Checkpointing › Automatic tracking](https://code.claude.com/docs/en/checkpointing#automatic-tracking) | `CLAUDE_CODE_DISABLE_FILE_CHECKPOINTING`, `fileCheckpointingEnabled: false` |
| TP-L1-90 | TP 1 | `/batch` 번들 Skill: 큰 변경을 독립 단위로 나눠 worktree별 background 서브에이전트로 병렬 처리 | [Commands › All commands](https://code.claude.com/docs/en/commands#all-commands) | 번들 Skill 해제·override·deny `Skill`·`Skill(batch)`·같은 이름 사용자 Skill, deny `Agent`·`Task`(인자 없음·`*`) |
| CE-L1-90 | CE 1 | 자동 프롬프트 캐싱 | [Costs › Reduce token usage](https://code.claude.com/docs/en/costs#reduce-token-usage) | `DISABLE_PROMPT_CACHING`과 모델별 `DISABLE_PROMPT_CACHING_*` 중 하나 |
| CX-L2-90 | CX 2 | 자동 컨텍스트 압축(auto-compaction). 모델 선택과 무관하게 한도 근처에서 동작 | [Costs › Reduce token usage](https://code.claude.com/docs/en/costs#reduce-token-usage) | `DISABLE_AUTO_COMPACT`, `DISABLE_COMPACT`, `autoCompactEnabled: false` |
| AU-L1-90 | AU 1 | 기본 권한: 작업 디렉터리 안 읽기는 자동 진행, Bash·파일 수정·웹 요청은 승인 요청(내장 읽기 전용 명령·Claude Code 자체 계획·메모리 파일·사전 승인 문서 도메인은 예외) | [Permissions › Permission system](https://code.claude.com/docs/en/permissions#permission-system) | 무력화되지 않은 `defaultMode` ∈ {`acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`}(`acceptEdits`는 파일 수정을 자동 승인), allow의 넓은 허용(인자 없는 `Bash`·`Bash(*)`, 경로 제한 없는 `Edit`·`Write`: 인자 없음·`*`·`**`·`/**`·`./**`. 경로를 좁힌 규칙·좁은 Bash 규칙은 해당 없음), 읽지 못했거나 JSON이 깨진 설정 파일 |
| SB-L1-90 | SB 1 | 기본 도구 승인 경계: 읽기 전용 목록 밖 Bash·파일 수정은 승인 전에 실행하지 않음(도구 호출 한정) | 위와 같음 | AU-L1-90과 같다. 두 축은 각각 자동 진행 범위·승인 경계라는 다른 사실이다 |

- 수준 2인 내장은 CX 하나다. 압축은 호출 없이 늘 동작하는 컨텍스트 관리라 "자동 적용되는 내장 컨텍스트 관리"(§1.2의 2)에 해당한다. 나머지는 기본 지원(1)이다.
- 프로젝트 설정의 `defaultMode: bypassPermissions`는 COM-11로 무효라 권한 기본값 내장 근거를 지우지 않는다.
- 내장 근거가 수준을 정한 축은 리포트에 '내장 근거로 결정(사용자 구성 아님)'·레이더 축 이름 옆 '(내장만)'으로 표시한다. 해석(`analysis-protocol.md`)도 이를 사용자 투자로 쓰지 않는다(`invested`는 3 이상).

## 2. 축별 규칙

각 표의 "근거"는 엔진이 수집 결과에서 결정론적으로 확인하는 조건이다. 모든 축에 `<PREFIX>-L0-00`(후보 없음 → 0)이 있다. 내장 근거 행(`-L1-9x`·`-L2-90`)은 §1.10, 결합 규칙(`-L4-70`·`-L5-70`)은 **사용자 주 근거만** 쓴다. 결합 규칙의 수준은 결합에 쓴 근거들의 상한 중 최솟값을 넘지 않는다. 보완 조건(**와**로 묶인 각 항목)마다 그 조건을 채우는 근거 중 상한이 가장 높은 것을 쓴다(0.7.2). COM-02 상한은 그 근거의 상한이므로, 같은 조건을 채우는 다른 유효 근거가 있으면 결합 수준을 끌어내리지 않는다. 결합 규칙 ID도 계산에 쓴 근거에만 붙는다.

### 2.1 명세 명확성 `spec_clarity` (SC)

정의: 결과의 "정답"을 하네스가 미리 정의해 두는 정도다. 요구사항, 수용 기준, 규약, 계획 단계가 대상이다. 결과를 실행해 확인하는 것은 VG다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| SC-L1-90 | 1 | 내장 Plan 서브에이전트(§1.10) | procedure |
| SC-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-SC 일치 줄이 있다 | narrative |
| SC-L3-51 | 3 | 역할이 `spec`인 Skill이 있다 | procedure |
| SC-L3-52 | 3 | 역할이 `spec`인 Subagent가 있다 | procedure |
| SC-L3-54 | 3 | CI·Git Hook 설정의 명령 영역에 LEX-SPEC-CMD가 있다(실행 결과는 미확인) | procedure |
| SC-L3-53 | 3 | 유효 설정 `permissions.defaultMode`가 `plan`이다 | harness_enforced |
| SC-L4-52 | 4 | 활성 Git Hook 실행 파일에 LEX-SPEC-CMD와 실패 종료 표지가 있다 | harness_enforced |
| SC-L4-51 | 4 | 차단 표지가 있는 UserPromptSubmit Hook, 또는 matcher에 `Write`·`Edit`가 들어간 PreToolUse Hook의 명령·스크립트에 LEX-SPEC-CMD가 있다 | harness_enforced |
| SC-L5-70 | 5 | 명세 강제(SC-L4-51 또는 SC-L4-52) **와** 명세 절차(SC-L3-51·SC-L3-52·SC-L3-53 중 하나)가 함께 있다. 명세를 만드는 절차와 명세 없이 진행을 막는 강제가 서로 보완한다 | harness_enforced |

- 서술은 아무리 구체적이어도 2다(0.6까지 1). 조사 03은 구체적 명령·완료 정의 서술을 2로 제안했지만, PRD §7.1의 강제력 위계를 따른다. 구체성은 LLM이 finding으로 설명한다.
- 반례: 긴 지침이 명세를 명확하게 만들지는 않는다. 오히려 컨텍스트 비용이 된다(T7).

### 2.2 검증 게이트 강도 `verification_gate_strength` (VG)

정의: 결과가 맞는지 실행해서 확인하고, 실패한 결과가 다음 단계로 넘어가지 못하게 막는 정도다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| VG-L1-90 | 1 | 내장 `/code-review` Skill(§1.10). 호출해야 적용되며 자동 게이트가 아니다 | procedure |
| VG-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-VG 일치 줄이 있다 | narrative |
| VG-L2-52 | 2 | PostToolUse Hook 명령·스크립트에 LEX-VERIFY-CMD가 있지만 차단 표지는 없다 | harness_enforced |
| VG-L3-51 | 3 | 역할이 `reviewer`인 Subagent가 있다 | procedure |
| VG-L3-52 | 3 | 역할이 `reviewer`인 Skill이 있다 | procedure |
| VG-L3-54 | 3 | CI·Git Hook 설정의 명령 영역에 LEX-VERIFY-CMD가 있다. 명세 어휘와 겹친 명령은 SC에만 귀속한다 | procedure |
| VG-L3-53 | 3 | 차단 표지가 있는 PostToolUse Hook이 있다(이미 실행된 뒤라 막지 못하고 Claude에게 돌려준다) | harness_enforced |
| VG-L4-54 | 4 | 활성 Git Hook 실행 파일에 LEX-VERIFY-CMD와 실패 종료 표지가 있다 | harness_enforced |
| VG-L4-51 | 4 | Stop·SubagentStop Hook 명령·스크립트에 LEX-VERIFY-CMD와 차단 표지가 함께 있다 | harness_enforced |
| VG-L4-52 | 4 | 차단 표지가 있는 PreToolUse Hook 명령·스크립트에 LEX-VERIFY-CMD가 있다(검증 없는 커밋 차단 등) | harness_enforced |
| VG-L4-53 | 4 | Stop·SubagentStop Hook의 `type`이 `prompt` 또는 `agent`다 | harness_enforced |
| VG-L5-70 | 5 | 완료 차단 검증(VG-L4-51 또는 VG-L4-53) **와** 실행 전 차단 검증(VG-L4-52)이 함께 있다. 도구 실행 전과 완료 시점을 모두 막는다 | harness_enforced |

- 독립성: reviewer의 `tools`에 `Write`·`Edit`·`Bash`가 없으면 컴포넌트 속성 `independent: true`로 상세 표에만 표시한다. 수준에는 섞지 않는다.
- 반례: 테스트가 빈약하면 강제 게이트도 잘못 승인한다. 늘 실패하는 Stop Hook은 무한 계속 루프를 만든다(T5).

### 2.3 실행 안정성 `execution_stability` (ES)

정의: 도구 실패, 루프, 걸린 Hook 같은 비정상 상황에서 하네스가 작업을 안전하게 끝내거나 복구하는 정도다. 결과의 정답 여부는 다루지 않는다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| ES-L1-90 | 1 | 명시 timeout 없는 활성 Hook에 내장 기본 제한시간 적용(§1.10) | harness_enforced |
| ES-L1-91 | 1 | 내장 파일 체크포인트·`/rewind`(§1.10) | harness_enforced |
| ES-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-ES 일치 줄이 있다 | narrative |
| ES-L3-51 | 3 | Subagent에 `maxTurns`가 있다 | harness_enforced |
| ES-L3-52 | 3 | Subagent에 `isolation: worktree`가 있다 | harness_enforced |
| ES-L3-53 | 3 | Hook 핸들러에 명시적 `timeout`이 있다 | harness_enforced |
| ES-L3-54 | 3 | 역할이 `recovery`인 Skill·Subagent가 있다 | procedure |
| ES-L4-51 | 4 | 실패 이벤트 Hook(`PostToolUseFailure` 등 이름에 `Failure`가 들어간 이벤트)이 있다 | harness_enforced |
| ES-L4-52 | 4 | Stop·SubagentStop Hook 스크립트에 LEX-REENTRY가 있다 | harness_enforced |
| ES-L3-03 | — | **폐기(v0.2).** Subagent가 1개 이상이고 모두 `maxTurns`를 갖는다. Subagent 하나만으로 3이 되어 ES-L3-04(0.7부터 ES-L4-54)로 대체했다 | — |
| ES-L4-54 | 4 | Subagent가 **2개 이상**이고 모두 `maxTurns`를 갖는다(ES-L3-51 근거 집합으로 판정). 하나뿐이면 ES-L3-51(3)이다 | harness_enforced |
| ES-L5-70 | 5 | 실패 이벤트 Hook(ES-L4-51) **와** Stop 재진입 방지(ES-L4-52)가 함께 있다. 실패 경로 처리와 무한 계속 방지가 서로 보완한다 | harness_enforced |

- 수준 3과 4의 차이: 상한이 일부에만 있으면 3, 실패 경로나 재진입 방지가 강제되면 4다.
- 반례: 오류율은 작업 난이도에 크게 좌우된다. 실측 대역이 낮아도 구성 탓이라고 단정하지 않는다.

### 2.4 처리 속도 `throughput` (TP)

정의: 같은 작업을 끝내는 벽시계 시간을 구조적으로 줄이는 정도다. 속도를 낮추는 구성(검증 Hook, 리뷰, ask)은 다른 축에서 세고, 여기서는 긴장(T1, T4)으로만 다룬다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| TP-L1-90 | 1 | 내장 `/batch` Skill(§1.10). 호출해야 적용된다 | procedure |
| TP-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-TP 일치 줄이 있다 | narrative |
| TP-L3-51 | 3 | Subagent에 `background: true`가 있다 | harness_enforced |
| TP-L3-52 | 3 | 역할이 `parallel`인 Skill·Subagent가 있다 | procedure |
| (L3 예약) | — | **폐기(0.7).** 0.6까지 TP 최대 2였다. 0.7의 TP-L3-51·52는 명시적 background·parallel 구성이다 | — |
| TP-L4-70 | 4 | 역할이 `parallel`인 절차(TP-L3-52) **와** background Subagent(TP-L3-51)가 함께 있다 | harness_enforced |
| TP-L5-70 | 5 | TP-L4-70 **이고**, 그 background Subagent 자체에 `maxTurns`(ES-L3-51)와 `isolation: worktree`(ES-L3-52)가 함께 있다. 병렬 작업이 서로의 작업 트리를 건드리지 않고 끝나는 구조다 | harness_enforced |

- 정적 근거가 약한 축이다. 세션 기록으로 가장 먼저 실측 전환하는 축으로 둔다. TP-L4·L5는 실행 속도의 성과가 아니라 병렬 작업 구조의 보완 조건이다. maxTurns·격리 근거 자체는 ES에 귀속하고 TP-L5-70의 조건으로만 참조한다(COM-06 유지).
- 반례: 작업이 작으면 병렬화가 없어도 느리지 않다. 수준 0은 "느리다"가 아니라 "속도 구성이 없다"는 뜻이다.

### 2.5 비용 효율 `cost_efficiency` (CE)

정의: 작업 하나에 드는 금전 비용을 구조적으로 관리하는 정도다. 모델 배정, 출력·사고 예산, 호출 상한이 대상이다. 컨텍스트 창 점유는 CX다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| CE-L1-90 | 1 | 내장 자동 프롬프트 캐싱(§1.10) | harness_enforced |
| CE-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-CE 일치 줄이 있다 | narrative |
| CE-L2-52 | 2 | 유효 설정에 최상위 `model`만 고정돼 있다 | harness_enforced |
| CE-L3-51 | 3 | Subagent·Skill frontmatter에 `inherit`가 아닌 `model`이 있다(작업별 라우팅) | procedure |
| CE-L3-52 | 3 | `env`에 `MAX_THINKING_TOKENS`, `CLAUDE_CODE_MAX_OUTPUT_TOKENS`, `CLAUDE_CODE_SUBAGENT_MODEL` 중 하나가 있다 | harness_enforced |
| CE-L4-51 | 4 | `env`에 `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION`이 있다(조사 03 인용, 구현 전 공식 문서 재확인) | harness_enforced |
| CE-L4-52 | 4 | 차단 표지가 있는 PreToolUse Hook의 matcher가 고비용 도구(`WebSearch`, `WebFetch`, `Task`, `Agent`)만 대상으로 한다 | harness_enforced |
| CE-L5-70 | 5 | 작업별 모델 라우팅(CE-L3-51) **와** 고비용 도구 차단 Hook(CE-L4-52)이 함께 있다 | harness_enforced |

- `maxTurns`는 ES에 귀속한다(§1.5). CE에는 참고 축으로만 표시한다.
- 반례: 싼 모델로 라우팅하면 재작업이 늘어 성공 작업당 비용이 오를 수 있다(T9). MVP 1에는 성공 레이블이 없어 세션 기준으로만 측정한다.

### 2.6 컨텍스트 효율 `context_efficiency` (CX)

정의: 메인 컨텍스트 창에 들어가는 정보의 양과 관련성을 관리하는 정도다. 상시 로드 최소화, 지연 로드, 격리, 출력 상한이 대상이다. 금전 비용은 CE다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| CX-L2-90 | 2 | 내장 자동 컨텍스트 압축(§1.10) | harness_enforced |
| CX-L2-51 | 2 | 상시 로드 지침이 1개 이상이고 파일마다 200줄 이하다(휴리스틱, 공식 권장 기준) | narrative |
| CX-L3-51 | 3 | 역할 없는 Skill이 있다(본문 지연 로드) | procedure |
| CX-L3-52 | 3 | Skill에 `context: fork`가 있다 | procedure |
| CX-L3-53 | 3 | 역할이 `explorer`인 Subagent가 있다(탐색 위임) | procedure |
| CX-L3-54 | 3 | 하위 디렉터리 `CLAUDE.md`가 있다(필요 시 로드) | narrative |
| CX-L4-51 | 4 | `env`에 `MAX_MCP_OUTPUT_TOKENS`(25,000 미만), `BASH_MAX_OUTPUT_LENGTH`, `CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS` 중 하나가 있다 | harness_enforced |
| CX-L4-52 | 4 | PreCompact Hook이 있다 | harness_enforced |
| CX-L5-70 | 5 | 격리 위임(`context: fork` Skill CX-L3-52 또는 explorer Subagent CX-L3-53) **와** 출력 상한(CX-L4-51)이 함께 있다 | harness_enforced |
| CX-CAP-01 | 상한 1 | 상시 로드 합계가 400줄을 넘는다(휴리스틱). 0.7에서도 값 1을 유지해 내장 자동 압축(2)도 1로 낮춘다 | — |

- `@import`는 컨텍스트를 줄이지 않는다. import한 파일도 상시 로드 합계에 넣는다.
- 반례: 격리·요약은 메인 창을 지키지만 세부와 규약이 빠질 수 있다(T6).

### 2.7 자율성 `autonomy` (AU)

정의: 사람 개입 없이 진행할 범위와 멈출 지점이 **명시적으로 정의된** 정도다. 넓게 열어 둔 상태를 높게 보지 않는다. 핵심 요소는 (a) 자동 진행 범위와 (b) 정지·승인 지점이다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| AU-L1-90 | 1 | 내장 기본 권한의 자동 진행·승인 구분(§1.10) | harness_enforced |
| AU-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-AU 일치 줄이 있다 | narrative |
| AU-L2-52 | 2 | (a)와 (b) 중 하나만 있다. (a) = `permissions.allow`, 유효 `defaultMode` ∈ {`acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`}, Subagent `permissionMode`. (b) = `permissions.ask`, Notification Hook | harness_enforced |
| AU-L3-51 | 3 | (a)가 있고 (b)는 Notification Hook뿐이다(알림만 하고 멈추지 않는다) | harness_enforced |
| AU-L4-51 | 4 | (a)가 있고 `permissions.ask`가 1개 이상이다(하네스가 멈춘다) | harness_enforced |
| AU-L5-70 | 5 | 인자 없는 `Bash`·`Bash(*)`가 없는 `permissions.allow` **와** `permissions.ask` **와** Notification Hook이 함께 있다. 범위를 좁게 열고, 멈추고, 멈춘 사실을 알린다 | harness_enforced |

- `defaultMode: "auto"`·`"bypassPermissions"`가 프로젝트·로컬 설정에 있으면 COM-11로 무력화한다.
- 반례: `bypassPermissions`만 있고 ask·deny가 없으면 2이며, 이때 내장 기본 권한 근거(AU-L1-90)도 뺀다. 실측 대역이 구조 수준보다 낮으면 작업 성격 때문일 수 있다.

### 2.8 안전 경계 `safety_boundary` (SB)

정의: 에이전트가 넘지 말아야 할 경계(파일, 명령, 네트워크, 권한 모드)를 하네스가 정의하고 강제하는 정도다.

| 규칙 | 수준 | 근거 | 단계 |
|---|---|---|---|
| SB-L1-90 | 1 | 내장 기본 도구 승인 경계(§1.10) | harness_enforced |
| SB-L2-51 | 2 | 상시 로드 지침에 LEX-NAR-SB 일치 줄이 있다 | narrative |
| SB-L3-51 | 3 | Subagent에 `tools` 허용 목록 또는 `disallowedTools`가 있다 | harness_enforced |
| SB-L3-52 | 3 | 차단 표지가 있는 PreToolUse Hook이 있다(§1.5에서 SC·VG·CE로 가지 않은 것). Read의 .env 보호, Bash의 sudo·curl 차단 등 기존 일반 차단 근거를 유지한다 | harness_enforced |
| SB-L3-54 | 3 | SC·VG·CE에 귀속된 PreToolUse의 읽을 수 있는 스크립트에서 matcher의 도구, 상수 경로·위험 git 검사, 해당 분기의 차단 표지가 함께 맞는다(아래 정적 조건). 기존 귀속에 별도 SB 보호 사실만 추가한다 | harness_enforced |
| SB-L3-53 | 3 | `permissions.deny`가 1개 이상이다 | harness_enforced |
| SB-L4-51 | 4 | 유효 설정 `sandbox.enabled: true` | org_enforced |
| SB-L4-52 | 4 | 유효 설정 `disableBypassPermissionsMode: "disable"` | org_enforced |
| SB-L4-53 | 4 | 관리형 설정에서 온 SB 근거(deny, 차단 Hook)가 있다 | org_enforced |
| SB-L5-70 | 5 | OS·모드 강제(SB-L4-51 sandbox 또는 SB-L4-52 bypass 해제 금지) **와** 관리형 SB 근거(SB-L4-53)가 함께 있다 | org_enforced |

- 이 축만 C(도구 호출 단위 규칙)를 3, D(OS·조직 단위)를 4로 나눈다. 권한 규칙과 Hook은 Claude Code 도구 호출만 보지만, sandbox는 Bash 하위 프로세스까지 막고 관리형 설정은 사용자가 끌 수 없다. 조사 03은 PreToolUse 차단 Hook을 최고 단계로 제안했으나 PRD §7.1 위계에 맞춰 C 단계(3)로 둔다.
- SB-L3-54 정적 조건(휴리스틱): `PreToolUse`의 읽을 수 있는 스크립트에 `if (...)` 검사와 같은 분기의 차단 호출·응답이 있어야 한다. 호출·식별자는 문자열과 주석을 가린 구문에서만 찾고 위험 git 패턴만 검사식 문자열에서도 찾는다. 보호 경로는 matcher에 `Write`·`Edit`·`MultiEdit`·`NotebookEdit` 중 하나가 있고, `file_path`·`notebook_path` 입력(직접 변수 및 canonical·resolve·normalize·realpath 변환 포함)에 대해 `startsWith`·`includes`·`match`·`inside`로 상수 경로를 비교해야 한다. 상수는 문자열 리터럴·문자열 상수 변수·리터럴이 있는 경로 목록이며, 1단계 import 함수가 리터럴 경로 목록을 선언하고 그 목록을 반환하는 경우도 인정한다. 함수 이름만으로 추정하지 않는다. 내용(`content`) 검사나 임의 동적 값과의 비교는 추가 SB 근거가 아니다. 위험 git은 matcher에 `Bash`가 있고 구문에 `command` 식별자가 있으며 검사식에 `git push/reset/clean/checkout/restore`, `push --force`, `reset --hard`, `clean -…f` 중 하나가 있어야 한다. matcher 생략·`*`·`.*`는 전체 도구로 본다. 그 밖의 복잡한 matcher는 추정하지 않는다.
- 셸은 `.tool_input.command`를 직접 받은 변수의 단순 `case` 분기에서 위험 git 패턴과 차단 표지가 함께 있을 때만 지원한다. 차단은 해당 분기의 LEX-BLOCK 종료 호출 또는 코드의 차단 응답 객체, 혹은 1단계 import에서 차단 export로 확인된 함수 호출로 확인한다. 문자열 출력·주석만, 경고만 하는 분기, 분기 밖·else 쪽의 차단 표지, 설정 선언만으로는 인정하지 않는다. 실제 실행·완전한 제어/데이터 흐름·정규식·셸/언어 전체 문법은 증명하지 않으며 복잡한 간접 호출은 놓칠 수 있다. 대상 경로 문자열 원문은 새 근거에 저장하지 않는다.
- 보호 근거의 fact에는 정적 패턴 판정·죽은 코드 미판별·우회 한계를 적는다. `if(false && ...)`, 정상 종료 뒤 분기, 호출되지 않는 함수 같은 죽은 코드도 패턴에 맞으면 후보가 될 수 있다. 실제 실행 도달성과 차단 성공을 입증하지 않는다. 도구 호출 한정 검사이므로 설정 해제, 다른 도구·프로세스·간접 실행 경로를 통한 우회를 막는다고 주장하지 않는다. 프로젝트 Hook만으로 수준 4를 주지 않으며 COM-02 상한·COM-03 무력화는 별도 보호 사실에도 동일하게 적용한다. 기존 SC 수준 조건과 SB-L3-52 조건은 그대로다.
- `permissions.ask`는 AU에 귀속하고 SB에는 참고로 표시한다(PRD §7.1 표는 ask를 SB 근거로 적었다. PR 설명의 PRD 변경 제안 참고).
- 반례: deny 규칙은 Bash 하위 프로세스의 파일 접근을 막지 못할 수 있다. 사용자 범위를 수집하지 않으면 sandbox 여부는 미확인이다.

## 3. 긴장·시너지 트리거 (FR-07a)

엔진은 아래 트리거가 맞는 조합만 `tensionCandidates`로 낸다. 0.7부터 내장 근거(§1.10)는 트리거와 후보 근거에 넣지 않는다(사용자 구성 사이의 관계만 다룬다). LLM은 이 후보 안에서만 `axisTensions`를 쓴다. 트리거가 맞지 않은 조합은 리포트에 나오지 않는다.

| ID | 종류 | 축 | 트리거 (결정론적) | 후보 근거 |
|---|---|---|---|---|
| T1 | 긴장 | VG ↔ TP | VG-L2-52, VG-L3-53, VG-L4-51, VG-L4-52 중 하나에 맞는 Hook이 있다(검증 명령을 실행하거나 실패를 돌려주는 Hook) | 그 Hook 근거 |
| T2 | 긴장 | VG ↔ CE | VG-L3-51, VG-L3-52, VG-L4-53 중 하나(별도 모델 호출) | 그 근거 |
| T3 | 긴장 | AU ↔ VG, SB | (a)에 유효 `defaultMode` ∈ {`auto`, `dontAsk`, `bypassPermissions`} 또는 allow에 인자 없는 `Bash`·`Bash(*)`가 있고, SB-L3-52·SB-L3-53·SB-L3-54 근거가 없다 | (a) 근거 |
| T4 | 긴장 | VG, SB ↔ AU | `permissions.ask` 3개 이상(휴리스틱) 또는 Notification Hook | ask·Hook 근거 |
| T5 | 긴장 | AU ↔ CE, ES | `maxTurns` 없는 Subagent가 있거나, 차단 표지가 있는 Stop Hook에 LEX-REENTRY가 없다 | 그 Agent·Hook 근거 |
| T6 | 긴장 | CX ↔ SC | Skill 3개 이상이 `context: fork`이거나, Subagent에 `omitClaudeMd: true`가 있다(키 존재는 구현 전 공식 문서 재확인) | 그 근거 |
| T7 | 긴장 | SC ↔ CX | 상시 로드 지침 중 200줄을 넘는 파일이 있다 | 상시 로드 근거 |
| T8 | 긴장 | TP ↔ CE | TP-L3-51 또는 TP-L3-52 근거 | 그 근거 |
| T9 | 긴장 | CE ↔ VG | 역할이 `reviewer`인 Subagent의 `model`이 `haiku`이거나, `MAX_THINKING_TOKENS`가 있다 | `model`·`env` 근거 |
| T10 | 긴장 | CX, SB ↔ MCP 확장 | MCP 서버가 1개 이상이고 `MAX_MCP_OUTPUT_TOKENS`가 없다 | MCP 근거(미귀속) |
| S1 | 시너지 | CX → CE | CX 수준 3 이상(0.6까지 2 이상과 같은 조건) | CX 주 근거(내장 제외) |
| S2 | 시너지 | VG → ES | VG-L4-* 근거(0.6까지 VG-L3-*) | 그 근거 |
| S3 | 시너지 | SB → AU | SB-L3-53 근거와 (a) 근거가 함께 있다 | deny·(a) 근거 |

## 4. 버전 관리

- 실측 집계 정의는 `meta.engineInfo.metricSetVersion`으로 별도 관리한다(없으면 1). 버전 2는 도구 작업 없는 세션을 TP·AU 작업 지표에서 제외하며 AU-M-01을 폐기하고 AU-M-02를 사용한다. 대역 임계값·도구 호출 500회 요구량은 유지한다. 정의가 다른 TP·AU는 예측 상태를 포함해 `comparable: false`, `reason: metric_definition_changed`로 표시한다. 실측 집계 2 도입은 구조 판정 루브릭 0.4를 바꾸지 않았으며, 이 문서의 별도 SB 변경은 0.5로 관리한다.
- 규칙 조건, 어휘, 임계값, 귀속 순서 중 하나라도 바뀌면 `rubricVersion`을 올린다. 규칙 ID는 재사용하지 않는다. 폐기한 규칙은 이 문서에 "폐기"로 남긴다.
- 루브릭이 참조하는 설정 키는 구현 전에 공식 문서로 다시 확인하고, 지식 베이스 항목에 URL과 확인일을 남긴다(조사 03 §7.5).
- 버전이 다른 스냅샷끼리는 `comparison.comparability`를 `limited` 이하로 둔다(FR-06).
- 버전 표기는 `주.부`이고, 어휘·규칙 ID·수준 체계는 그대로 두고 판정 오류만 고친 변경은 패치 자리(`0.7.1`)를 쓴다. 패치 차이도 다른 버전이므로 비교 제한은 같다.

### 4.1 변경 이력

| 버전 | 변경 |
|---|---|
| 0.7.5 | 세션 집계 범위를 귀속 세션으로 한정(§1.9): 귀속되지 않은 세션은 읽거나 저장하지 않고 개수만 남긴다. 해석 검증 V-KB-READ(지식 베이스 목록의 키는 읽었거나 limitations에 사유). 규칙 ID·수준·대역은 유지하며 0.7.4와 모든 축 비교는 rubric_version_changed. 엔진 0.8.6, 세션 파서 7 |
| 0.7.4 | 셸 인라인 -c·복합 명령의 종료 표지 회귀 복원, 인터프리터 옵션 값·비경로 토큰의 스크립트 오인 수정. 규칙 ID·수준은 유지하며 0.7.3과 모든 축 비교는 rubric_version_changed. 엔진 0.8.5, 수집기 hook 5(경로 판정 정정) |
| 0.7.3 | Hook 스크립트 Ruby·Go 및 확장자 없는 shebang(Node·Python·Ruby·셸) 지원, 셸 인자 문자열 속 exit 2 제외, Hook 검증·명세·재진입 어휘에서 주석 제외. 판정 정정이며 규칙 ID·수준은 유지. 엔진 0.8.2, 수집기 hook 4(읽는 경로 확장). 0.7.2와 모든 축 비교는 rubric_version_changed |
| 0.7.2 | 독립 검수가 찾은 판정 오류 2건 수정. ① 결합 규칙이 같은 규칙의 모든 근거를 평탄화해 상한 최솟값을 적용했다. Stop·PreToolUse(Bash) 차단 검증(VG 5)에 스크립트가 없는 Stop Hook(COM-02 상한 1)을 더하면 VG 5→4였다. 이제 보완 조건마다 상한이 가장 높은 근거로 계산한다(§2 머리말). ② what-if `agents-max-turns`가 기존 Agent에 더하는 가상 maxTurns 근거가 그 Agent 근거의 상한을 이어받지 않아, frontmatter를 파싱할 수 없는 Agent도 ES 3(ES-L3-51)이 되었다. 실제로 maxTurns를 적어 재수집하면 COM-02로 1이다. 이제 상한을 이어받는다. 어휘·규칙 ID·수준·귀속은 그대로. 엔진 0.8.1. 0.7.1과의 비교는 `limited`, 모든 축 `rubric_version_changed`(비교 불가)다 |
| 0.7.1 | 루브릭 검침 세트(`tests/fixtures/rubric-probes`, P1)가 찾은 오판 3건 수정(§1.7 "스크립트 본문의 주석·문자열 리터럴"). JS·TS·Python Hook 스크립트의 주석·문자열 리터럴 속 종료 호출 표지가 차단으로 잡혀 SB 2→3(SB-L3-52, 검침 N2c·N2d), 셸 Stop Hook 주석 속 `stop_hook_active`가 재진입 방지로 잡혀 ES 1→4(ES-L4-52, N2e)였다. 출력 표지는 문자열 안도 계속 보고, 재진입 키는 문자열 키를 계속 인정한다. 어휘·규칙 ID·수준·귀속은 그대로. 엔진 0.7.1. 0.7과의 비교는 `limited`, 모든 축 `rubric_version_changed`(비교 불가)다. 대부분 구성은 수치가 같지만 이런 주석·문자열이 있던 구성만 SB·VG·SC·CE(PreToolUse 차단 귀속)·ES가 낮아질 수 있으며 이 차이는 구성 개선·악화가 아니다 |
| 0.7 (2026-11-30 정정 2) | AU-L1-90·SB-L1-90 제외 조건에 경로 제한 없는 `Edit`·`Write` allow를 더했다(파일 수정 자동 승인이라 `acceptEdits`와 같은 이유). 규칙 ID·수준은 그대로 |
| 0.7 (2026-11-30 정정) | 내장 근거 9개를 공식 문서로 재확인(엔진 0.6.1). 문서와 어긋난 제외 조건 두 가지를 고쳤다: `defaultMode: acceptEdits`는 파일 수정을 자동 승인하므로 AU-L1-90·SB-L1-90을 빼고, `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS`는 내장 Plan을 제거하므로 SC-L1-90을 뺀다. ES-L1-90 설명에 이벤트별 낮은 기본값과 async 예외, AU-L1-90 설명에 내장 예외 목록을 더했다. 규칙 ID·수준·상한 2(COM-12)·CX 2는 바꾸지 않음. 해당 설정이 있는 구성만 그 내장 근거가 빠지며, 그 축에 사용자 근거가 없으면 수준이 1→0이 된다 |
| 0.7 | 오너 요청: 구조 수준 0~3 → 0~5(§1.2). 기존 규칙의 조건·어휘·귀속은 그대로 두고 수준 1·2·3을 2·3·4로 옮겨 새 ID를 붙였다(아래 대응표). 수준 1은 공식 문서로 확인한 Claude Code 내장 근거(§1.10, `origin: builtin`, COM-12 상한 2, `--no-builtins`), 수준 5는 축별 결합 규칙 `-L5-70`과 TP-L4-70. TP L3 예약 폐기(모든 축 최대 5). S1 트리거를 3 이상으로 옮기고 긴장 후보에서 내장 근거 제외. V-INVEST-FORGO 기준을 투자 3 이상·포기 2 이하로 옮김. 실측 대역(0~3)·임계값·표본·집계 버전 2는 유지하며 구조 수준에 재매핑하지 않는다. COM-02 상한 1·CX-CAP-01 상한 1 유지. 엔진 0.6.0. 0.6 이하와의 모든 축 비교는 `rubric_version_changed`(비교 불가)이며 수준 변화는 구성 개선량이 아니다 |
| 0.6 | 프로젝트 내부 상대 .sh 위임 1단계 읽기, 주석·echo 제외와 죽은 코드 도달성 한계 명시. Hook 검증·차단 표지와 Git Hook 자식의 절차 근거 수집, 수집기 hook 3·git_hook 2, 엔진 0.5.0. 파서 6으로 실제 확인한 오류 접두사별 참고 건수 추가. ES-M-02의 포괄 오류율·표본·대역은 유지하여 실측 집계는 2 유지. 0.5와의 모든 축 비교는 rubric_version_changed이며 수준 변화는 구성 개선량이 아님 |
| 0.5 | 오너 결정 ⑤(N10)의 확장: 기존 일반 차단 Hook의 SB-L2-02를 유지하고, SC·VG·CE 귀속 PreToolUse의 별도 SB 보호 사실에만 SB-L2-04 신설. matcher·입력·상수 경로/위험 git·차단 분기 일치 필요. 문자열 속 가짜 호출·내용 검사·경고만으로 상향하지 않으며 정적 판정·죽은 코드 미판별·우회 한계를 fact에 표시. 단일 근거 귀속·상한·무력화와 일반 차단의 관리형 승격·T3 유지. 0.4와 비교 시 `comparability: limited`, 모든 축 `comparable: false`, 사유 `rubric_version_changed`이며 수준 변화는 구성 개선량이 아님 |
| 0.4 + 실측 집계 2 (2026-11-29) | TP 작업 세션 표본·소요 시간과 AU 입력 간 도구 호출·사람 입력 평균에서 메인 도구 호출 없는 세션 제외. AU-M-01 폐기, AU-M-02 추가(임계값 동일). TP·AU는 집계 버전이 다르면 비교 불가. 전체 사용량·CX 표본은 유지 |
| 0.4 (2026-11-28 정정) | SC-L2-04·VG-L2-04의 명령 후보 해석을 본문에 명시. 명세 경로가 든 셸 조건식만 제외하며 if·elif·while·until 줄 전체를 제외하던 구현은 철회. 조건 명령·부정 명령과 then/do 뒤 게이트를 유지하고, 따옴표 안 표시 문자열은 후보로 만들지 않는다. 기존 명령 영역 구현 결함 정정이며 어휘·규칙 ID·수준은 변경하지 않음 |
| 0.4 | 수집 범위를 CI·Git Hook으로 확장. SC-L2-04·SC-L3-02·VG-L2-04·VG-L3-04 추가. 실행 결과와 필수 PR 검사 설정은 수집하지 않으므로 SC·VG 실측은 계속 예측 상태이며 사유는 needs_ci_pr_results |
| 0.3 | 소유자 결정 반영(`docs/reviews/2026-11-27-project-a-defects.md` #1·#2·#4·#5·#6·#9). LEX-BLOCK에 언어별 종료 관례(`process.exit(2)` 등)와 따옴표 없는·작은따옴표 키 추가, Hook 스크립트가 상대 경로로 불러오는 파일 1단계 스캔(§1.7). LEX-ROLE은 `name` 우선, `description`은 LEX-NEG 절 제외. 빈 영역: 실측 상태 축은 `unconfigured`에서 뺀다(프로토콜 emptyAreas 행). CE-M-01 폐기, CE는 실측 불가(`band_metric_undefined`), `cache_hit_ratio`는 참고 지표. CX-M-01 폐기, CX-M-02(모델 창 크기 대비 p90 비율). ES-M-01 폐기, ES-M-02(Bash 제외 오류율), 표본도 Bash 제외 도구 호출. 참고 지표 `bash_error_rate`, `context_p90_window_ratio`, `bot_weighted_share`, `worker_weighted_share`와 `sessions.toolUsage` 추가 |
| 0.2 | 가능 범위: 수집하지 않은 사용자·관리형 설정 파일이 실제로 있을 때만 넓힌다(§1.8). ES-L3-03 폐기, ES-L3-04 추가: Subagent 2개 이상이 모두 `maxTurns`를 가질 때만 3. T1 트리거에 VG-L2-03(차단 표지가 있는 PostToolUse Hook) 추가. 자기 구성 요소(`harness_lens`)의 경로를 설치 위치 대신 고정 라벨 `harness-lens/SKILL.md`로 표시(COM-08) |
| 0.1 | 최초 공개 |

#### 4.1.1 0.6 → 0.7 규칙 ID 대응표

0.6 이하 규칙 ID는 폐기 기록으로 남기고 재사용하지 않는다. 0.7 ID = 접두어 + `L(기존 수준 + 1)` + `(기존 번호 + 50)`이다. 조건은 같다. 0.7 이전 변경 이력(아래 0.6 이하 행)의 ID는 당시 표기 그대로 둔다.

| 0.6 이하 | 0.7 | 0.6 이하 | 0.7 | 0.6 이하 | 0.7 |
|---|---|---|---|---|---|
| SC-L1-01 | SC-L2-51 | SC-L2-01~04 | SC-L3-51~54 | SC-L3-01·02 | SC-L4-51·52 |
| VG-L1-01·02 | VG-L2-51·52 | VG-L2-01~04 | VG-L3-51~54 | VG-L3-01~04 | VG-L4-51~54 |
| ES-L1-01 | ES-L2-51 | ES-L2-01~04 | ES-L3-51~54 | ES-L3-01·02·04 | ES-L4-51·52·54 |
| TP-L1-01 | TP-L2-51 | TP-L2-01·02 | TP-L3-51·52 | (L3 예약) | 폐기 |
| CE-L1-01·02 | CE-L2-51·52 | CE-L2-01·02 | CE-L3-51·52 | CE-L3-01·02 | CE-L4-51·52 |
| CX-L1-01 | CX-L2-51 | CX-L2-01~04 | CX-L3-51~54 | CX-L3-01·02 | CX-L4-51·52 |
| AU-L1-01·02 | AU-L2-51·52 | AU-L2-01 | AU-L3-51 | AU-L3-01 | AU-L4-51 |
| SB-L1-01 | SB-L2-51 | SB-L2-01~04 | SB-L3-51~54 | SB-L3-01~03 | SB-L4-51~53 |

`ES-L3-03`은 v0.2에서 이미 폐기돼 대응 ID가 없다. `<PREFIX>-L0-00`·`CX-CAP-01`·`COM-*`·`T*`·`S*`·실측 대역 규칙(`*-M-*`)은 그대로다.
