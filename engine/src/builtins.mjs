// Claude Code 내장 근거 프로필(evaluation-rubric.md §1.10, 루브릭 0.7).
// 공식 문서에 적힌 기본 제공 기능만 고정 목록으로 둔다. 설치된 Claude Code를 실행하거나 버전·로그인을 추정하지 않으며,
// 실제 세션에서 쓰였다는 관찰도 아니다. 내장 근거는 COM-12로 상한 2이고 L3 이상 결합 규칙에 쓰지 않는다.

export const BUILTIN_CHECKED_AT = '2026-11-30';
export const BUILTIN_CAP = { max: 2, ruleId: 'COM-12' };
const DOCS = 'https://code.claude.com/docs/en';

// exclude(signals)가 true면 그 항목을 넣지 않는다. 수집한 설정이 기능을 끄거나 대체할 수 있으면 보수적으로 뺀다.
export const BUILTIN_PROFILE = [
  {
    ruleId: 'SC-L1-90', axis: 'spec_clarity', slug: 'agents/plan', mechanism: 'procedure', feature: 'Plan 서브에이전트',
    docUrl: `${DOCS}/sub-agents#built-in-subagents`,
    fact: '내장 Plan 서브에이전트: plan 모드에서 계획 전 읽기 전용 조사',
    exclude: (s) => s.envTrue.has('CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS') || s.agentDenied.has('*') || s.agentDenied.has('plan') || s.userAgentNames.has('plan'),
  },
  {
    ruleId: 'VG-L1-90', axis: 'verification_gate_strength', slug: 'skills/code-review', mechanism: 'procedure', feature: '/code-review 번들 Skill',
    docUrl: `${DOCS}/commands#all-commands`,
    fact: '내장 /code-review Skill: 호출 시 변경분 검토(자동 게이트 아님)',
    exclude: (s) => s.bundledDisabled || s.skillDenied.has('*') || s.skillDenied.has('code-review') || s.skillOverridden.has('code-review') || s.userSkillNames.has('code-review'),
  },
  {
    ruleId: 'ES-L1-90', axis: 'execution_stability', slug: 'hooks/default-timeout', mechanism: 'harness_enforced', feature: 'Hook 기본 제한시간',
    docUrl: `${DOCS}/hooks#common-fields`,
    fact: '내장 Hook 기본 timeout(command 600초 등)을 명시 timeout 없는 Hook에 적용',
    exclude: (s) => !s.hooksWithoutTimeout,
  },
  {
    ruleId: 'ES-L1-91', axis: 'execution_stability', slug: 'checkpointing', mechanism: 'harness_enforced', feature: '파일 체크포인트',
    docUrl: `${DOCS}/checkpointing#automatic-tracking`,
    fact: '내장 파일 체크포인트: /rewind로 편집 되돌림(Bash 변경 제외)',
    exclude: (s) => s.envTrue.has('CLAUDE_CODE_DISABLE_FILE_CHECKPOINTING') || s.settingFalse.has('fileCheckpointingEnabled'),
  },
  {
    ruleId: 'TP-L1-90', axis: 'throughput', slug: 'skills/batch', mechanism: 'procedure', feature: '/batch 번들 Skill',
    docUrl: `${DOCS}/commands#all-commands`,
    fact: '내장 /batch Skill: 호출 시 worktree별 background 병렬 작업',
    exclude: (s) => s.bundledDisabled || s.agentDenied.has('*') || s.skillDenied.has('*') || s.skillDenied.has('batch') || s.skillOverridden.has('batch') || s.userSkillNames.has('batch'),
  },
  {
    ruleId: 'CE-L1-90', axis: 'cost_efficiency', slug: 'prompt-caching', mechanism: 'harness_enforced', feature: '자동 프롬프트 캐싱',
    docUrl: `${DOCS}/costs#reduce-token-usage`,
    fact: '내장 자동 프롬프트 캐싱(절감액 미측정)',
    exclude: (s) => [...s.envTrue].some((k) => k.startsWith('DISABLE_PROMPT_CACHING')),
  },
  {
    ruleId: 'CX-L2-90', axis: 'context_efficiency', slug: 'auto-compaction', mechanism: 'harness_enforced', feature: '자동 컨텍스트 압축',
    docUrl: `${DOCS}/costs#reduce-token-usage`,
    fact: '내장 자동 컨텍스트 압축(auto-compaction)',
    exclude: (s) => s.envTrue.has('DISABLE_AUTO_COMPACT') || s.envTrue.has('DISABLE_COMPACT') || s.settingFalse.has('autoCompactEnabled'),
  },
  {
    ruleId: 'AU-L1-90', axis: 'autonomy', slug: 'permissions/default', mechanism: 'harness_enforced', feature: '기본 권한 승인 구분',
    docUrl: `${DOCS}/permissions#permission-system`,
    fact: '내장 기본 권한: 작업 디렉터리 읽기는 자동, Bash·파일 수정·웹은 승인 요청(내장 예외 목록 제외)',
    exclude: (s) => s.permissionDefaultsChanged,
  },
  {
    ruleId: 'SB-L1-90', axis: 'safety_boundary', slug: 'permissions/approval-boundary', mechanism: 'harness_enforced', feature: '기본 도구 승인 경계',
    docUrl: `${DOCS}/permissions#permission-system`,
    fact: '내장 기본 승인 경계: 승인 전 Bash·파일 수정 미실행(도구 호출 한정)',
    exclude: (s) => s.permissionDefaultsChanged,
  },
];
