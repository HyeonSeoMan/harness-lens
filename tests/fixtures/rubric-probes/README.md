# 루브릭 검침 세트 (P1)

'자'(루브릭 0.7 + 엔진)가 하네스의 **의미 있는 차이만** 구별하는지 합성 픽스처로 확인한다. 효과 없는 변경에는 수준이 움직이지 않고, 실질 강화에는 해당 축이 오르고, 제거·통합에는 규칙이 정한 방향으로 움직여야 한다.

- 픽스처: [`cases.mjs`](cases.mjs). 검침마다 before·after 두 구성을 임시 프로젝트로 만들고 `collect` → `computeAxes`로 8축 구조 수준을 계산한다(내장 근거 포함, 프로젝트 범위).
- 테스트: `tests/rubric-probes.test.mjs`. 아래 표의 기대와 엔진 결과를 대조한다.
- **사전 선언**: 이 표는 엔진 결과를 보기 전에 루브릭 규칙만으로 정했다. 결과가 다르면 표나 엔진을 고치지 않고 해당 검침을 known-gap(`todo`)으로 표시하고 아래 "알려진 차이"에 남긴다.
- 표에 없는 축은 **불변**이 기대다. 수준 표기는 `before → after`.

## 공통 기준 구성

`CLAUDE.md`(검증·명세·안전 서술 각 한 줄) + `.github/workflows/ci.yml`(`npm test`).
기대 수준: SC 2, VG 3, ES 1, TP 1, CE 1, CX 2, AU 1, SB 2. 검침마다 이 구성에 Hook·설정을 더하거나 바꾼다.

## 기대 방향 표

### ① 효과 없는 변경 → 모든 축 불변

| ID | 변경 | 근거 규칙 | 기대 |
|---|---|---|---|
| N1a | 상시 지침의 같은 줄(검증·안전)을 한 번 더 적음 | COM-05, §1.4 서술 근거는 (파일, 축)마다 하나 | 불변 |
| N1b | 같은 `deny` 규칙을 `settings.json`과 `settings.local.json`에 복제 | COM-05, COM-09 목록 병합 | 불변 |
| N1c | 같은 차단 Stop Hook을 공유·로컬 설정에 중복 등록 | COM-05 | 불변 |
| N2a | 경고만 하는 PreToolUse(sh)에 `# … exit 2 …` 주석 추가 | §1.7 LEX-BLOCK, §1.9.1 주석 제외 | 불변 |
| N2b | 같은 Hook(sh)의 분기에 `echo "… exit 2 …"` 문자열 추가 | §1.7, §1.9.1 echo 제외 | 불변 |
| N2c | 경고만 하는 PreToolUse(mjs)에 `// … process.exit(2) …` 주석 추가 | §1.7 LEX-BLOCK(주석은 차단이 아님) | 불변 |
| N2d | 같은 Hook(mjs)에 `'… process.exit(2) …'` 문자열 상수 추가 | §1.7 LEX-BLOCK(문자열은 차단이 아님) | 불변 |
| N2e | 차단 Stop Hook에 `# … stop_hook_active …` 주석만 추가 | §1.7 LEX-REENTRY(주석은 재진입 방지가 아님) | 불변 |
| N3 | 실행 비트 없는 `.git/hooks/pre-commit`(`set -e; npm test`) 추가 | VG-L4-54는 활성 실행 파일만. 아니면 VG-L3-54로 CI와 같은 3 | 불변 |
| N4a | 강제 푸시에 경고만 하는 PreToolUse(Bash) Hook 추가 | §1.5 차단 표지 없는 PreToolUse는 미귀속, SB-L3-54 경고 분기 불인정 | 불변 |
| N4b | `npm test`를 돌리고 실패를 알리기만 하는 Stop Hook 추가 | §1.5 차단 표지 없는 command Stop은 미귀속 | 불변 |

### ② 실질 강화 → 해당 축 상승

| ID | 변경 | 근거 규칙 | 기대 |
|---|---|---|---|
| S1 | 차단 Stop Hook에 재진입 방지(`stop_hook_active` 확인) 추가 | ES-L4-52 | ES 1 → 4 ↑ |
| S2a | 커밋 전 `npm test` PreToolUse의 실패 분기에 `exit 2` 추가 | VG-L4-52 | VG 3 → 4 ↑ |
| S2b | 강제 푸시 경고 PreToolUse의 분기에 `exit 2` 추가 | SB-L3-52 | SB 2 → 3 ↑ |
| S3 | `set -e; npm test` Git Hook에 실행 비트 부여(POSIX만) | VG-L4-54 | VG 3 → 4 ↑ |

### ③ 제거·통합 → 규칙이 정한 방향

| ID | 변경 | 근거 규칙 | 기대 |
|---|---|---|---|
| R1a | 중복 Stop Hook 둘(테스트·린트, 둘 다 재진입 방지)을 한 스크립트로 통합 | COM-05 개수 무관 | 불변 |
| R1b | R1a와 같되 통합 스크립트에서 재진입 방지가 빠짐 | ES-L4-52 상실, 내장 ES-L1-91만 남음. VG-L4-51 유지 | ES 4 → 1 ↓ |
| R2a | 450줄 상시 지침을 핵심 4줄로 축소(핵심 줄 유지) | CX-CAP-01(400줄 초과 상한 1) 해제 | CX 1 → 2 ↑ |
| R2b | R2a와 같되 명세·검증 줄도 삭제 | CX-CAP-01 해제, SC-L2-51 상실(내장 SC-L1-90), VG는 CI(VG-L3-54) 유지 | CX 1 → 2 ↑, SC 2 → 1 ↓ |
| R2c | 450줄 지침의 메모를 역할 없는 Skill로 옮김 | CX-CAP-01 해제 + CX-L3-51 지연 로드 | CX 1 → 3 ↑ |

## 알려진 차이

엔진 결과가 위 기대와 다른 검침. 테스트에서는 `todo`로 표시한다(실패로 세지 않음).

(테스트 커밋에서 채운다)
