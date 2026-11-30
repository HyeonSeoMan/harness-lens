// what-if 기술 카탈로그(docs/ideas/what-if-simulator.md §3·§5.1, engine-cli.md §4.10).
// 체크박스 하나가 만드는 가상 근거(규칙 ID + 공개 태그)의 고정 목록이다. 메인테이너가 공식 문서 근거로만 관리하고,
// 루브릭 버전과 함께 버전을 올린다(rubricVersion이 엔진 RUBRIC_VERSION과 다르면 테스트가 실패한다).
// 결합 규칙(*-L5-70 등)과 트리거(T1 등)는 적지 않는다. 엔진이 가상 근거로부터 계산한다.

const DOCS = 'https://code.claude.com/docs/en';
const VG = 'verification_gate_strength';
const ES = 'execution_stability';
const CE = 'cost_efficiency';
const SB = 'safety_boundary';

// 카탈로그가 쓸 수 있는 근거 태그(공개 계약). 결합 규칙·트리거가 읽는 태그 중 아래만 이름과 의미를 고정한다.
// hook: Hook 근거(COM-03 무력화 대상, T1) / event: Hook 이벤트 / block: 차단 표지 / verify: 검증 명령 어휘
// blockingStop: 차단하는 Stop Hook / reentry: 재진입 방지(T5 해소) / agent: Subagent 정의 / role: 역할 어휘
// noMaxTurns: maxTurns 없는 Subagent(T5, ES-L4-54 조건) / maxTurns: maxTurns 근거 / deny: permissions.deny
// scalarKey: 스칼라 설정 키 / reviewerHaiku: 리뷰 역할 Subagent가 haiku 모델(T9)
export const PUBLIC_TAGS = ['agent', 'block', 'blockingStop', 'deny', 'event', 'hook', 'maxTurns', 'noMaxTurns', 'reentry', 'reviewerHaiku', 'role', 'scalarKey', 'verify'];

export const TECHNIQUE_CATALOG = {
  catalogVersion: '0.1',
  rubricVersion: '0.7.3',
  checkedAt: '2026-11-30',
  techniques: [
    {
      id: 'stop-verify-hook',
      label: '완료 차단 검증 Hook(재진입 방지 포함)',
      kind: 'hook',
      kbKey: 'verification-loop',
      // 귀속 규칙(루브릭 §1.4·§1.5): 같은 Stop Hook이라도 검증·차단 사실(VG-L4-51)과 스크립트의 재진입 방지 사실(ES-L4-52)은
      // 서로 다른 근거 단위다. 수집기도 같은 componentId에 family 'hook'·'reentry' 근거를 따로 만든다. COM-06 위반이 아니다.
      grants: [
        { ruleId: 'VG-L4-51', primaryAxis: VG, mechanism: 'harness_enforced', family: 'hook', fact: 'Stop Hook이 검증 명령을 실행하고 실패 시 완료를 차단', tags: { hook: true, event: 'Stop', block: true, verify: true, blockingStop: true, reentry: true } },
        { ruleId: 'ES-L4-52', primaryAxis: ES, mechanism: 'harness_enforced', family: 'reentry', fact: 'Stop Hook 스크립트가 stop_hook_active로 재진입을 막음', tags: { hook: true } },
      ],
      matchesExisting: { allRuleIds: ['VG-L4-51', 'ES-L4-52'] },
      assumptions: ['Stop Hook이 테스트 등 검증 명령을 실행하고 실패하면 종료 코드 2로 완료를 막는다', '스크립트가 stop_hook_active를 확인해 재진입을 막는다', 'disableAllHooks가 켜져 있으면 이 Hook도 무력화된다(COM-03)'],
      sources: [{ url: `${DOCS}/hooks`, checkedAt: '2026-11-30', grade: 'official' }],
    },
    {
      id: 'review-subagent',
      label: '리뷰 서브에이전트',
      kind: 'agent',
      kbKey: 'independent-review',
      grants: [
        { ruleId: 'VG-L3-51', primaryAxis: VG, mechanism: 'procedure', family: 'role', fact: "Subagent 'reviewer' 정의 (역할: reviewer)", tags: { agent: true, role: 'reviewer', noMaxTurns: true } },
      ],
      matchesExisting: { anyRuleIds: ['VG-L3-51'] },
      assumptions: ['.claude/agents/에 리뷰 역할 Subagent를 하나 정의한다', 'maxTurns는 정하지 않는다(정하려면 Subagent maxTurns 항목을 함께 고른다)', '호출 여부는 모델이 정한다(자동 게이트 아님)'],
      sources: [{ url: `${DOCS}/sub-agents`, checkedAt: '2026-11-30', grade: 'official' }],
    },
    {
      id: 'permissions-deny',
      label: 'permissions.deny 규칙',
      kind: 'settings',
      kbKey: 'permissions-deny',
      grants: [
        { ruleId: 'SB-L3-53', primaryAxis: SB, mechanism: 'harness_enforced', family: 'deny', fact: 'permissions.deny 규칙 1개 이상', tags: { deny: true } },
      ],
      matchesExisting: { anyRuleIds: ['SB-L3-53'] },
      assumptions: ['프로젝트 .claude/settings.json에 permissions.deny 규칙을 1개 이상 둔다', '규칙이 막는 도구·경로의 적절성은 판정하지 않는다'],
      sources: [{ url: `${DOCS}/permissions`, checkedAt: '2026-11-30', grade: 'official' }],
    },
    {
      id: 'sandbox',
      label: 'sandbox 켜기',
      kind: 'settings',
      kbKey: 'sandbox',
      grants: [
        { ruleId: 'SB-L4-51', primaryAxis: SB, mechanism: 'org_enforced', family: 'sandbox', fact: 'sandbox.enabled = true', tags: { scalarKey: 'sandbox.enabled' } },
      ],
      matchesExisting: { anyRuleIds: ['SB-L4-51'] },
      assumptions: ['프로젝트 설정에 sandbox.enabled = true를 둔다', '우선순위가 높은 출처가 같은 키를 덮지 않는다(COM-09)', '플랫폼이 sandbox를 지원한다'],
      sources: [{ url: `${DOCS}/sandboxing`, checkedAt: '2026-11-30', grade: 'official' }, { url: `${DOCS}/settings`, checkedAt: '2026-11-30', grade: 'official' }],
    },
    {
      id: 'agents-max-turns',
      label: 'Subagent maxTurns',
      kind: 'agent',
      kbKey: 'subagents',
      // 근거를 하나 더하는 대신 모든 Subagent(이 조합의 가상 Subagent 포함)에 maxTurns 근거를 붙인다.
      // 2개 이상이 모두 가지면 ES-L4-54(결합)가 엔진에서 계산된다. Subagent가 없으면 적용 대상이 없다.
      grants: [],
      transform: 'all_agents_max_turns',
      matchesExisting: { allAgentsMaxTurns: true },
      assumptions: ['모든 Subagent 정의에 maxTurns를 둔다', '값의 크기는 판정하지 않는다'],
      sources: [{ url: `${DOCS}/sub-agents`, checkedAt: '2026-11-30', grade: 'official' }],
    },
    {
      id: 'model-routing',
      label: '작업별 모델 라우팅',
      kind: 'agent',
      kbKey: 'model-routing',
      grants: [
        { ruleId: 'CE-L3-51', primaryAxis: CE, mechanism: 'procedure', family: 'model', fact: 'Subagent·Skill의 model 필드로 작업별 모델 지정', tags: { reviewerHaiku: false } },
      ],
      matchesExisting: { anyRuleIds: ['CE-L3-51'] },
      assumptions: ['Subagent 또는 Skill 하나 이상에 inherit가 아닌 model을 정한다', '리뷰 역할 Subagent를 haiku로 두지 않는다(그러면 T9)'],
      sources: [{ url: `${DOCS}/sub-agents`, checkedAt: '2026-11-30', grade: 'official' }, { url: `${DOCS}/model-config`, checkedAt: '2026-11-30', grade: 'official' }],
    },
  ],
};
