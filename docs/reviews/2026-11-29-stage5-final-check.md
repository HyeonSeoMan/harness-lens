# 5단계 최종 확인 — Item 97 (2026-11-29)

기준은 최신 main `081c087`(#26까지 병합), 엔진 **0.4.2**, 루브릭 **0.5**, 세션 파서 **5**, 실측 집계 **2**다. 대상은 `~/Documents/DiceForge` HEAD `9b35cfa`이며 구성 해시는 `sha256:0ab0c1ca2944ec5eb3a0a3b6e35550d6c962f21801ded4f783c8ca0c87b14a0c`다. 아래 수준·대역은 엔진 결과이며 별도 점수를 만들지 않았다. LLM 해석·finalize·새 리포트 생성은 수행하지 않았다.

## 1. 완료 조건과 읽기 전용 실행

| Item 97 확인 항목 | 결과 | 근거·한계 |
|---|---|---|
| 세션 포함 압축 인벤토리 ≤ 6,000 | **통과: 5,446토큰, 여유 554** | `prepare --strict-budget --json` 종료 0. UTF-8 바이트 기반 엔진 추정이며 실제 토크나이저 측정은 아니다. 5,400 여유 목표보다 46 높지만 실패 상한 이내다 |
| 1회차 결함 15건·백로그 A/B/C/F/G 잔여 확인 | 확인 완료 | §2·§3. 선택 개선·측정 정의의 잔여 한계를 완료 항목과 구분했다 |
| 안전 경계·SC 및 루브릭 0.5 | 확인 완료 | SB **1 → 2**, SC **3 → 3**. §4의 기준 변경에 따른 재평가이며 구성 개선량이 아니다 |
| CI·Git hooks 구성 요소 수집 | 통과 | CI 1개·Git Hook 2개. 설정 수집이며 대상 CI의 성공이나 우회 불가능성을 입증하지 않는다(§5) |
| macOS·Linux·Windows CI | 통과 | 기준 main의 CI 5개 작업 모두 성공, Windows POSIX 권한 단언 1개 건너뜀(§6) |
| 비차단 후속 후보 정리 | 확인 완료 | §7. 발견 사항은 수정하지 않고 파일·줄·재현 결과를 기록했다 |
| 대상·기존 1·2회차 스냅샷 보존 | 통과 | 대상 `.git` 포함 1,775개 파일과 스냅샷 루트 5개 파일의 SHA-256·크기·mtime(ns)가 실행 전후 동일. 추가·삭제 0, 대상 git status 빈 출력 |

```sh
node skills/harness-analyze/scripts/harness-lens.mjs prepare \
  --project ~/Documents/DiceForge --scope project \
  --out /private/tmp/hl-stage5-final.LlUk6Y/out --strict-budget --json
```

실행 시각은 `2026-11-29T13:24:01Z`, run은 `20261129T132401Z-0ab0c1ca`다. 출력·검증 스크립트·로그는 대상 밖 `/private/tmp/hl-stage5-final.LlUk6Y`에만 두었다(임시 자료이며 배포 산출물이 아님). 기존 `~/Documents/harness-lens-runs/DiceForge/snapshots/20261127T102221Z-0ae31e0e`와 `20261128T140600Z-0ab0c1ca`는 읽기만 했다. 비교 반례도 이 두 analysis.json의 임시 사본 또는 메모리 복사본에서 실행했다. 대상 코드·Hook·Git Hook·검증 스크립트는 실행하지 않았다.

| 이번 실행 관측 | 값 |
|---|---|
| 세션 | available, 991파일·397,105줄, 건너뜀 0 |
| 귀속 / 미귀속 / 무관 제외 | 131 / 61 / 604세션 |
| 엔진 prepare / 최대 RSS | 3,554ms / 172,425,216B(약 164.4MiB) |
| 압축 | fact 축별 1개, fact 25개 생략. 근거 ID·규칙·축 지표 유지. 세션 참고 집계 5종(tokens·contextPerTurn·toolUsage·dedup·clientVersions) 유지 |
| 재분석·LLM 토큰 | 새 임시 결과 루트에 이전 확정 분석이 없어 재분석 시간은 unmeasured. LLM 해석을 수행하지 않아 1회 LLM 토큰도 unmeasured |

과거 실행의 7,361·6,673·5,970토큰과는 엔진·세션 입력이 달라 동일 입력의 감소율로 해석하지 않는다.

## 2. 1회차 결함 15건의 최종 상태

번호는 [최초 결함표](2026-11-27-diceforge-defects.md)를 따른다. 요청에서 말한 **“#7 도구 오류율”은 백로그 B7 / 최초 결함 #6**이다. 최초 결함 #7인 지식 문서 부재도 별도 행으로 보존했다. 과거 “해결됨”을 그대로 복사하지 않고 이번 출력·현 코드·후속 PR을 대조했다.

| # | 항목 | 최종 상태 | 현재 근거·남은 사유 |
|---|---|---|---|
| 1 | exit 2·decision block 미탐지 | 해결 | #15. PreToolUse·UserPromptSubmit은 `blockingMarker=true`, `blockingMarkerVia=import`, Stop은 script. 공용 lib.mjs가 paths에 포함된다. 정적 표지 탐지이며 실제 차단 보장은 아님 |
| 2 | elephant reviewer 오분류 | 해결 | #15. `diceforge-elephant` role은 null. 이름 우선·설명 부정절 제외 규칙 유지 |
| 3 | 구조 수준과 실측 범위 혼동 | 해결 | #16. 구조 수준·실측 대역·대역 범위 구분. ES 구조 3, 표본 72/500으로 predicted. CX 구조 2·실측 대역 3·대역 범위 2–3 |
| 4 | CE 실측인데 unconfigured | 해결 | #15. 캐시 적중은 참고 지표, CE predicted·`band_metric_undefined`. 대역 미정은 설계상 잔여이며 실측 완료를 주장하지 않음 |
| 5 | 컨텍스트 창 크기 미보정 | 해결 | #15. CX-M-02, `context_p90_window_ratio=0.2325`, 대역 3. 미지 모델은 보류 정책 |
| 6 / B7 | 도구 오류율의 Bash·차단·거절 혼입 | **부분 / 잔여** | Bash 분리는 #15로 해결: non-Bash 0/72, Bash 0.0468/171, 전체 0.0329/243. 그러나 non-Bash의 `is_error`도 Hook 차단·사용자 거절·실제 도구 실패 원인을 나누지 않는다(`engine/src/sessions.mjs:721`, `session-metrics.mjs:339`). 원인별 신뢰 가능한 기록 형식 확인이 남아 있음. ES는 아직 predicted |
| 7 | knowledgeBaseKeys 파일 부재·경고 없음 | **선택 후속 / 현 정책상 정상** | hooks·independent-review·skills·verification-loop 키에 대응하는 문서는 없고 배포본은 README뿐. 키는 필수 설치 목록이 아니라 주제이며 없는 항목은 건너뛴다. #17 검토에서 설치 누락 경고로 바꾸지 않기로 정리했다. 콘텐츠 확충은 남음 |
| 8 | 인벤토리 6,000 초과 | 해결(이번 입력) | #14·#19·#25 압축 후 이번 strict-budget 5,446. 입력 증가 시 실패 상한 6,000 유지. 임의 상한 인상 없음 |
| 9 | 위치별 지표 인용 불가 | 해결 | #15. `bot_weighted_share=0.3333`, `worker_weighted_share=0.5806`가 axisMetrics에 있음. finding 재작성·재검증은 이번 범위에서 하지 않음 |
| 10 | 미귀속에 다른 프로젝트 혼입 | 해결 | #12·#19 PRD 정리. 미귀속 61과 무관 제외 604가 분리됨 |
| 11 | 역할(해석) 전부 — | 해결 | #9의 `id` 조회 수정 유지. 기존 2회차에서 역할 표시 확인. 이번에는 새 해석·화면 검증을 만들지 않음 |
| 12 | 투자 축의 실측 누락·제목 | **부분** | #9·#16 실측 병기 유지. `engine/src/report/client.mjs:466` 제목은 여전히 “투자한 축”. “구조상 투자한 축” 제목 권고가 남음 |
| 13 | 모델 접힘·범례 중복·direct | 해결 | #16. 모델 수 표시·목록 범례·작업 경로 일치 라벨 유지. 접힌 표 자체는 정상 동작 |
| 14 | file://·JS 의존 | **선택 후속 / 미해결** | `engine/src/render.mjs:33`은 여전히 JS 안내문만 사전 표시한다. #25로 analysis.json 안내 경로는 고쳤지만 정적 축 표·요약 폴백은 없음. 자동화 도구의 file:// 제약과 독립 HTML 자체 동작을 구분해야 하며 이번에는 브라우저 실행을 다시 하지 않음 |
| 15 | 프로토콜 agent·out·빈 evidenceIds | 해결 | #10·#17·#25. `claude-code`, 동일 out 사용, measured 빈 evidenceIds, 스키마 읽기 허용·direction 열거값 모두 명시 |

## 3. 백로그 A/B/C/F/G와 2회차 잔여

기준 목록은 [2회차 검토 §3](2026-11-28-diceforge-second-run.md#3-백로그-abcfg)다. 이번에는 분석 문장을 다시 작성하지 않았으므로 해석 품질을 새로 판정하지 않는다.

| 백로그 | 최종 상태 | 해결 근거 또는 남은 사유 |
|---|---|---|
| A1·A2 | 해결 | 공용 헬퍼 수집·역할 오분류는 §2 #1·#2 |
| A3 | 해결(이번 입력) | §1 strict-budget 통과 |
| A4 fact 원문 발췌 | 정책 명확화 완료, 원문 발췌 자체는 유지 | `collect.mjs:290` 발췌 160자, `collect.mjs:239` fact 200자 및 비밀정보 제거. 프로토콜 §1-4(`analysis-protocol.md:30`)는 해석에 옮겨 적지 말고 ID로 참조하도록 명시한다. 발췌 전면 제거는 현 정책이 아니며 이번 출력에도 AGENTS.md 발췌가 있음 |
| A5 | 선택 후속 / 정상 정책 유지 | §2 #7. 2회차의 단순 “미해결” 표기를 #17 재검토에 맞춰 정정 |
| B6·B8·B9 | 해결 | 미귀속 분리·모델 창 비율·캐시 참고 지표화 |
| B7 | 부분 | Bash 분리는 해결, 차단·거절 원인 분리는 남음(§2 #6) |
| B10·B11·B12·B14 | 해결 | 척도·범위·정적 문자열 탐지·실측 창 라벨 유지. 상한 3–3에 “더 높을 수 있음”을 붙이던 N7도 #25 수정 |
| B13 | 해결 | #25 N2: 귀속된 봇까지 분석 구간 토큰에 포함하고 대상 밖 cwd는 미측정 사유를 표시. `client.mjs:355`도 기록·귀속 조건을 명시. 대상 밖 분석 토큰의 자동 측정 한계는 유지 |
| C15·C16·C17·C19 | 해결 | agent·out·Skill 경로 대체 규칙·120줄/키별 분할 읽기 유지 |
| C18 | 해결 | #25 N9. 프로토콜 74행에 Skill 스키마 열람 허용·원본 5개 제한 제외, 108행에 finding direction 열거값. 2회차 표의 N11 연결은 N9가 맞음 |
| F 첫 화면·CI/PR 문구·사유 코드·서브에이전트·컨텍스트 점·창 구분 | 해결 유지 | #16·#22 및 2회차 화면 근거. 이번에는 코드·기존 자료 대조로 확인 |
| F 레이더 이전 스냅샷 겹침 | 해결 | #25 N5: 축별 comparable일 때만 이전 점·선을 그림 |
| F 득실 후보 누락 | 프로토콜 보강 완료 | #22 전체 후보 검토·생략 사유 요구 유지. 후보 ID 노출의 가독성(N11)은 §7 잔여 |
| F 다크·390px 모바일 | #18에서 확인 완료, 일부 잔여 | 다크·가로 넘침·한글 세로 쪼개짐 해결. 라이트 `?` 대비 2.75:1 잔여. 이번에는 재촬영하지 않았음 |
| G 역할·비용 실측선·direct·범례·모델별 접힘 | 해결 유지 | §2 #4·#11·#13 및 #16 |
| G 투자·포기 | 부분 | 실측 병기는 해결, 구조 기준 제목 권고는 남음(§2 #12) |
| N1–N9 | #25 반영 완료 | [수정 검토](2026-11-28-diceforge-second-run-fixes.md). N8은 TP 작업 표본 9/20, 시간 중앙 152,637ms; AU 지표 표본 9이되 성숙도는 도구 호출 195/500 유지. 집계 정의 2·AU-M-02 유지 |
| N10 | #26 해결 | §4. SC와 별도 SB 근거 |
| N11·N12 | 가독성 후속 / 정상 데이터 | N11 후보 ID 가독성은 남음. N12의 컨텍스트 관측일 제한은 원본 보존·귀속 메인 스레드 관측 조건이며 결함으로 단정하지 않음 |

## 4. 안전 경계·SC와 기준 변경

| 축 | #25 엔진 0.4.1 / 루브릭 0.4 | 이번 0.4.2 / 루브릭 0.5 | 근거 |
|---|---|---|---|
| SC | 3, SC-L3-01 | **3, SC-L3-01** | `ev_b99eeb171bea` 유지 |
| SB | 1, SB-L1-01 | **2, SB-L2-04** | 같은 PreToolUse 구성 요소 `c_0ce71c024d0e`에 별도 보호 사실 `ev_ca83da9f8aa0` 추가 |

직전 엔진과 동일 구성의 전후 검증은 [#26 검토](2026-11-28-rubric-05-safety-hook.md)에 있다. 이번 출력에서도 같은 구성 해시·근거 ID를 확인했다. 보호 경로 입력·상수 목록·비교/차단 분기의 **정적 패턴**이며 죽은 코드 도달성·실제 실행 성공·설정 해제 또는 다른 경로의 우회를 증명하지 않는다. 관리형 정책에 의한 SB 3이나 “우회 불가능”으로 올리지 않는다. SB는 `session_format_unconfirmed`로 predicted다. 루브릭 0.4→0.5는 `rubric_version_changed`로 8축 모두 비교 불가이며 수준 차이를 성과 점수로 쓰지 않는다.

## 5. CI·Git Hook 수집 결과

| 경로 | kind / origin | 이번 속성·축 근거 |
|---|---|---|
| `.github/workflows/ci.yml` | ci / project_shared | `executionResultsCollected=false`, `active=false`(실행 확인 아님). 78행에 VG-L2-04 근거 `ev_7bf52825690e` |
| `.githooks/commit-msg` | git_hook / project_local | `active=true`, `executionResultsCollected=false`. 구성 존재 근거만 있고 SC/VG 명령 근거 없음 |
| `.githooks/pre-commit` | git_hook / project_local | `active=true`, `executionResultsCollected=false`. 구성 존재 근거만 있고 SC/VG 명령 근거 없음. 6행 외부 sh 위임·12행 check-task-paths 어휘 한계는 §7 |

로컬 hooksPath·실행 비트로 활성 경로를 확인한 결과다. SC·VG 실측은 계속 `needs_ci_pr_results`이며 이 표는 DiceForge CI 실행 통과를 주장하지 않는다. 실제 1→2회차 사본을 최신 번들의 `diff`로 재비교하면 **removed 1·modified 3·unknown 11**, CI 1·Git Hook 2는 unknown이다. 과거에 존재했던 설정을 새로 수집했으므로 added로 세지 않는 #25 처리를 확인했다.

## 6. OS와 검증

기준 main `081c087`의 [CI run 46267154399](https://github.com/HyeonSeoMan/harness-lens/actions/runs/46267154399)는 2026-11-29 13:23Z에 5개 작업 모두 성공했다. GitHub 커넥터의 commit workflow 조회는 PR 이벤트만 반환하여 main push 실행이 비어 있었으므로 `gh run list/view --log`로 실제 push 실행·각 작업 로그를 확인했다.

| 환경·검사 | 결과 |
|---|---|
| macOS 27.2.1 arm64, 로컬 Node 22.22.1 | 전체 144/144 통과, 실패·건너뜀 0 |
| Linux ubuntu-latest, Node 20 | CI 144/144, 실패 0 |
| Linux ubuntu-latest, Node 22 | CI 144/144, 실패 0 |
| macos-latest, Node 22 | CI 144/144, 실패 0 |
| windows-latest, Node 22 | CI 총 144, 통과 143, 실패 0, 건너뜀 1(POSIX chmod 단언) |
| 번들 일치 | 기준 main CI 성공, 이번 로컬 `npm ci && npm run check-bundle` 성공 |

이 문서 PR에서도 같은 CI를 확인한다(PR Checks가 해당 head의 결과다). Windows 실제 세션·수동 설치→브라우저 열기 미검증은 #18에서 남긴 한계 그대로이며 CI 성공으로 대체 주장하지 않는다.

## 7. 비차단 후속 후보·반례

줄 번호는 별도 표시가 없으면 main `081c087` 기준이다. 아래는 **이번 문서 PR에서 수정하지 않는다**. #18·#22·#25 검토 권고를 포함하며 후속 우선순위나 새 점수를 부여하지 않았다.

| 후보 | 파일:줄 | 현 상태·재현·후속 범위 |
|---|---|---|
| plugin origin 문서 일치 | `docs/spec/engine-cli.md:332`, `engine/src/collect.mjs:413` | 과거 권고의 engine-cli 325행은 현재 332행. 문서 표는 origin=plugin으로 보이지만 enabledPlugins 구성 요소는 설정 파일의 project_shared/user 등 origin을 상속한다. 이름만 식별·내부 미수집 설명은 #22로 반영됐고 출처 의미를 더 정확히 맞출 필요가 있음 |
| 중복 제거 문구 | `engine/src/report/client.mjs:346`, `engine/src/session-metrics.mjs:174` | assistant 줄·고유 응답·synthetic/API 오류 제외를 화살표 한 줄로 표시해 모든 차이가 중복 제거인 것처럼 읽힐 수 있음. 숫자 오류로 단정하지 말고 제외와 dedup의 문구를 구분할 후보 |
| 축 표본 문구 | `engine/src/report/client.mjs:329`, `engine/src/report/client.mjs:334` | 첫 sessions 단위 축의 current를 “프로젝트·워커 세션” 개수로 표시. 현재 첫 축 TP=9 작업 세션이며 CX=28과 다름. 공통 창의 전체 표본처럼 보이지 않도록 지표별 표본임을 명시할 후보 |
| 잘못 붙인 루브릭 0.4의 diff 반례 | `engine/src/diff.mjs:20`, `engine/src/diff.mjs:57` | 원본 1회차(실제 rubric 0.2)의 **복사본**에 0.4만 붙이고 2회차와 CLI diff하면 CI 1·Git Hook 2가 unknown→added, SC 1→3도 comparable=true가 됨. 원본 버전에서는 모두 rubric_version_changed로 비교 불가. 스냅샷 메타데이터가 사실과 다를 때의 한계이며 정상 원본의 #25 회귀로 혼동하지 않음 |
| rubricVersion 누락 내부 오류 | `engine/src/diff.mjs:20`, `engine/src/store.mjs:81`, `engine/src/cli.mjs:621` | 같은 임시 1회차 사본에서 rubricVersion만 삭제하면 CLI diff 종료 **1**·“내부 오류”, error.json에 undefined의 split TypeError. 필수 필드 없는 잘못된 입력이지만 읽기 경계에서 버전/스키마 오류로 처리할 후속 후보. collectorVersions가 없는 구형 자료 경로에서 재현 |
| sh 스크립트로 위임하는 Git Hook | `engine/src/collect.mjs:812`, `~/Documents/DiceForge/.githooks/pre-commit:6` | 허용된 검증 명령 패턴만 본다. `"$root/scripts/check-forbidden.sh" --staged` 같은 위임을 검증 명령으로 인정하지 않고 해당 sh 본문을 추적하지 않음. 구성 요소 수집은 됐지만 VG 근거는 없음. 무제한 스크립트 실행·추적 없이 범위 정책부터 정할 일 |
| #19 pre-commit SC 어휘 누락 | `~/Documents/DiceForge/.githooks/pre-commit:12`, `engine/src/lexicon.mjs:24`, `engine/src/collect.mjs:815` | `node "$root/scripts/check-task-paths.mjs"`는 spec/prd/acceptance/requirements/명세에 맞지 않아 SC 명령 근거가 안 생김. 존재 조건의 task-spec 문자열만으로 SC를 주지 않는 수정은 정상. 실제 검사 의미와 어휘 사이의 잔여 미탐이며 임의 SC 승격은 하지 않음 |
| 도구 오류 원인 구분 | `engine/src/sessions.mjs:721` | §2 #6/B7. non-Bash에서도 차단·거절·실패 분리가 남음 |
| 정적 요약 폴백 | `engine/src/render.mjs:33` | §2 #14. JSON 안내 경로 수정은 완료, JS 없이 볼 축 표·요약은 없음 |
| 투자 제목·후보 ID 가독성 | `engine/src/report/client.mjs:466`, `skills/harness-analyze/references/analysis-protocol.md:104` | 구조 기준 제목 권고와 N11의 생략 후보 c_… ID 노출이 남음. 원본 해석·스냅샷을 수정하지 않음 |
| 라이트 대비·Windows 수동 검증 | `engine/src/report/style.mjs:7`, `engine/src/report/style.mjs:79`, `engine/src/cli.mjs:548` | #18의 라이트 ? 2.75:1·Windows 실제 브라우저/세션 미확인 후속. 이번에 새 GUI 검증을 했다고 주장하지 않음 |

Item 97의 최종 확인·잔여 목록화는 완료했다. 유지보수 후보·설계상 측정 한계는 위 표에 남기며, 실제 데이터와 기준이 없는 성능/품질 점수나 새 LLM 해석은 추가하지 않았다.
