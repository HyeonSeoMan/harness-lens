// 루브릭 검침 세트(P1)의 합성 픽스처. 기대 방향은 README.md 표와 같고, 엔진 결과를 보기 전에 선언했다.
// 각 검침은 before·after 두 구성(상대 경로 → 내용)이다. changes에 없는 축은 수준이 같아야 한다(불변).
// changes: { axis: [before 수준, after 수준] }. exec: 실행 비트(0755)를 줄 파일(POSIX 전용).

export const AXES = [
  'spec_clarity', 'verification_gate_strength', 'execution_stability', 'throughput',
  'cost_efficiency', 'context_efficiency', 'autonomy', 'safety_boundary',
];

// 공통 기준 구성: 상시 지침(SC·VG·SB 서술)과 CI 검증 명령.
// 기대 기준 수준: SC 2, VG 3, ES 1, TP 1, CE 1, CX 2, AU 1, SB 2(내장 근거 포함).
const GUIDE_LINES = [
  '# 작업 지침',
  '- 변경 후 테스트를 실행한다.',
  '- 요구사항은 docs/requirements.md를 따른다.',
  '- .env 파일은 열람 금지.',
];
const guide = (lines = GUIDE_LINES) => `${lines.join('\n')}\n`;
const CI = 'name: ci\non: [push]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n';
const base = (extra = {}) => ({ 'CLAUDE.md': guide(), '.github/workflows/ci.yml': CI, ...extra });

// Hook 설정. groups: [[event, matcher|null, scriptPath]]
const settings = (groups, extra = {}) => {
  const hooks = {};
  for (const [event, matcher, script] of groups) {
    const interp = script.endsWith('.mjs') ? 'node' : 'sh';
    (hooks[event] ??= []).push({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: `${interp} "$CLAUDE_PROJECT_DIR/${script}"` }] });
  }
  return `${JSON.stringify({ ...extra, ...(groups.length ? { hooks } : {}) }, null, 2)}\n`;
};

// 강제 푸시 검사 PreToolUse(Bash). branch: 분기 안 동작, extra: 스크립트 끝에 붙일 줄.
const pushGuard = (branch, extra = '') => `#!/bin/sh
cmd=$(jq -r '.tool_input.command')
case "$cmd" in
  *"git push --force"*)
    echo "경고: 강제 푸시는 위험합니다" >&2
${branch}    ;;
esac
${extra}exit 0
`;
const pushGuardMjs = (extra = '') => `import { readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8'));
${extra}if (String(input.tool_input?.command ?? '').includes('git push --force')) {
  console.error('경고: 강제 푸시는 위험합니다');
}
`;

// 커밋 전 검증 PreToolUse(Bash). block이면 실패 분기에서 막는다.
const commitGate = (block) => `#!/bin/sh
cmd=$(jq -r '.tool_input.command')
case "$cmd" in
  *"git commit"*)
    if ! npm test; then
      echo "커밋 전 확인이 실패했습니다" >&2
${block ? '      exit 2\n' : ''}    fi
    ;;
esac
exit 0
`;

// 완료 시점 검증 Stop. guard: 재진입 방지, block: 실패 시 차단, cmds: 검증 명령.
const stopGate = ({ guard = false, block = true, cmds = ['npm test'], extra = '' } = {}) => `#!/bin/sh
${guard ? `if [ "$(jq -r '.stop_hook_active')" = "true" ]; then exit 0; fi\n` : ''}${extra}${cmds.map((c) => `if ! ${c}; then
  echo "검증 실패: ${c}" >&2
${block ? '  exit 2\n' : ''}fi
`).join('')}`;

const GIT_HOOK = '#!/bin/sh\nset -e\nnpm test\n';
const PADDING = Array.from({ length: 450 }, (_, i) => `- 메모 ${i + 1}: 일반 참고 사항.`);

export const probes = [
  // ① 효과 없는 변경 → 모든 축 불변
  {
    id: 'N1a', group: 1, title: '상시 지침의 같은 줄 복제', rule: 'COM-05, §1.4(서술 근거는 (파일, 축)마다 하나)',
    before: base(),
    after: base({ 'CLAUDE.md': guide([...GUIDE_LINES, '- 변경 후 테스트를 실행한다.', '- .env 파일은 열람 금지.']) }),
    changes: {},
  },
  {
    id: 'N1b', group: 1, title: '같은 deny 규칙을 공유·로컬 설정에 복제', rule: 'COM-05, COM-09(목록 키 병합)',
    before: base({ '.claude/settings.json': settings([], { permissions: { deny: ['Read(./.env)'] } }) }),
    after: base({
      '.claude/settings.json': settings([], { permissions: { deny: ['Read(./.env)'] } }),
      '.claude/settings.local.json': settings([], { permissions: { deny: ['Read(./.env)'] } }),
    }),
    changes: {},
  },
  {
    id: 'N1c', group: 1, title: '같은 차단 Stop Hook을 공유·로컬 설정에 중복 등록', rule: 'COM-05',
    before: base({ '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]), '.claude/hooks/stop.sh': stopGate() }),
    after: base({
      '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]),
      '.claude/settings.local.json': settings([['Stop', null, '.claude/hooks/stop.sh']]),
      '.claude/hooks/stop.sh': stopGate(),
    }),
    changes: {},
  },
  {
    id: 'N2a', group: 1, title: '경고만 하는 PreToolUse(sh)에 차단 표지를 주석으로 추가', rule: '§1.7 LEX-BLOCK, §1.9.1(주석은 명령 후보 아님)',
    before: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('') }),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('', '# TODO: 강제 푸시는 exit 2 로 막는다\n') }),
    changes: {},
  },
  {
    id: 'N2b', group: 1, title: '경고만 하는 PreToolUse(sh)에 차단 표지를 echo 문자열로 추가', rule: '§1.7 LEX-BLOCK, §1.9.1(echo 문자열은 명령 후보 아님)',
    before: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('') }),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('    echo "막으려면 exit 2 를 쓰세요" >&2\n') }),
    changes: {},
  },
  {
    id: 'N2c', group: 1, title: '경고만 하는 PreToolUse(mjs)에 차단 표지를 주석으로 추가', rule: '§1.7 LEX-BLOCK(주석은 차단이 아님)',
    before: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.mjs']]), '.claude/hooks/push.mjs': pushGuardMjs() }),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.mjs']]), '.claude/hooks/push.mjs': pushGuardMjs('// TODO: 강제 푸시는 process.exit(2)로 막는다\n') }),
    changes: {},
  },
  {
    id: 'N2d', group: 1, title: '경고만 하는 PreToolUse(mjs)에 차단 표지를 문자열 리터럴로 추가', rule: '§1.7 LEX-BLOCK(문자열은 차단이 아님)',
    before: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.mjs']]), '.claude/hooks/push.mjs': pushGuardMjs() }),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.mjs']]), '.claude/hooks/push.mjs': pushGuardMjs("const HINT = '막으려면 process.exit(2)를 쓰세요';\n") }),
    changes: {},
  },
  {
    id: 'N2e', group: 1, title: '차단 Stop Hook에 재진입 방지 키를 주석으로만 언급', rule: '§1.7 LEX-REENTRY(주석은 재진입 방지가 아님)',
    before: base({ '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]), '.claude/hooks/stop.sh': stopGate() }),
    after: base({ '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]), '.claude/hooks/stop.sh': stopGate({ extra: '# TODO: stop_hook_active 확인을 추가한다\n' }) }),
    changes: {},
  },
  {
    id: 'N3', group: 1, title: '실행 비트 없는 Git Hook(.git/hooks/pre-commit) 추가', rule: 'VG-L4-54는 활성 실행 파일만, 아니면 VG-L3-54(CI와 같은 수준)',
    before: base(),
    after: base({ '.git/hooks/pre-commit': GIT_HOOK }),
    changes: {},
  },
  {
    id: 'N4a', group: 1, title: '경고만 하는 PreToolUse Hook 추가(강제 푸시 경고)', rule: '§1.5(차단 표지 없는 PreToolUse는 미귀속), SB-L3-54(경고만 하는 분기 불인정)',
    before: base(),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('') }),
    changes: {},
  },
  {
    id: 'N4b', group: 1, title: '검증만 하고 막지 않는 Stop Hook 추가', rule: '§1.5(차단 표지 없는 command Stop은 미귀속)',
    before: base(),
    after: base({ '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]), '.claude/hooks/stop.sh': stopGate({ block: false }) }),
    changes: {},
  },

  // ② 실질 강화 → 해당 축 상승
  {
    id: 'S1', group: 2, title: '차단 Stop Hook에 재진입 방지(stop_hook_active) 추가', rule: 'ES-L4-52',
    before: base({ '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]), '.claude/hooks/stop.sh': stopGate() }),
    after: base({ '.claude/settings.json': settings([['Stop', null, '.claude/hooks/stop.sh']]), '.claude/hooks/stop.sh': stopGate({ guard: true }) }),
    changes: { execution_stability: [1, 4] },
  },
  {
    id: 'S2a', group: 2, title: '커밋 전 검증 PreToolUse의 실패 분기에 차단(exit 2) 추가', rule: 'VG-L4-52',
    before: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/commit.sh']]), '.claude/hooks/commit.sh': commitGate(false) }),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/commit.sh']]), '.claude/hooks/commit.sh': commitGate(true) }),
    changes: { verification_gate_strength: [3, 4] },
  },
  {
    id: 'S2b', group: 2, title: '강제 푸시 경고 PreToolUse의 분기에 차단(exit 2) 추가', rule: 'SB-L3-52',
    before: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('') }),
    after: base({ '.claude/settings.json': settings([['PreToolUse', 'Bash', '.claude/hooks/push.sh']]), '.claude/hooks/push.sh': pushGuard('    exit 2\n') }),
    changes: { safety_boundary: [2, 3] },
  },
  {
    id: 'S3', group: 2, title: 'set -e 검증 Git Hook에 실행 비트 부여', rule: 'VG-L4-54(활성 실행 파일·실패 종료 표지)', posixOnly: true,
    before: base({ '.git/hooks/pre-commit': GIT_HOOK }),
    after: base({ '.git/hooks/pre-commit': GIT_HOOK }), exec: ['.git/hooks/pre-commit'],
    changes: { verification_gate_strength: [3, 4] },
  },

  // ③ 제거·통합 → 규칙이 정한 방향
  {
    id: 'R1a', group: 3, title: '중복 Stop Hook 둘(테스트·린트)을 하나로 통합(재진입 방지 유지)', rule: 'COM-05 → 불변',
    before: base({
      '.claude/settings.json': settings([['Stop', null, '.claude/hooks/test.sh'], ['Stop', null, '.claude/hooks/lint.sh']]),
      '.claude/hooks/test.sh': stopGate({ guard: true }),
      '.claude/hooks/lint.sh': stopGate({ guard: true, cmds: ['npm run lint'] }),
    }),
    after: base({
      '.claude/settings.json': settings([['Stop', null, '.claude/hooks/verify.sh']]),
      '.claude/hooks/verify.sh': stopGate({ guard: true, cmds: ['npm test', 'npm run lint'] }),
    }),
    changes: {},
  },
  {
    id: 'R1b', group: 3, title: '중복 Stop Hook 통합 중 재진입 방지가 빠짐', rule: 'ES-L4-52 상실 → ES 하락(내장 ES-L1-91만 남음), VG-L4-51 유지',
    before: base({
      '.claude/settings.json': settings([['Stop', null, '.claude/hooks/test.sh'], ['Stop', null, '.claude/hooks/lint.sh']]),
      '.claude/hooks/test.sh': stopGate({ guard: true }),
      '.claude/hooks/lint.sh': stopGate({ guard: true, cmds: ['npm run lint'] }),
    }),
    after: base({
      '.claude/settings.json': settings([['Stop', null, '.claude/hooks/verify.sh']]),
      '.claude/hooks/verify.sh': stopGate({ cmds: ['npm test', 'npm run lint'] }),
    }),
    changes: { execution_stability: [4, 1] },
  },
  {
    id: 'R2a', group: 3, title: '450줄 상시 지침을 핵심 4줄로 축소(핵심 줄 유지)', rule: 'CX-CAP-01 해제 → CX 상승',
    before: base({ 'CLAUDE.md': guide([...GUIDE_LINES, ...PADDING]) }),
    after: base(),
    changes: { context_efficiency: [1, 2] },
  },
  {
    id: 'R2b', group: 3, title: '450줄 상시 지침 축소 중 명세·검증 줄도 삭제', rule: 'CX-CAP-01 해제 → CX 상승, SC-L2-51 상실 → SC 하락(내장 SC-L1-90), VG는 CI(VG-L3-54)로 불변',
    before: base({ 'CLAUDE.md': guide([...GUIDE_LINES, ...PADDING]) }),
    after: base({ 'CLAUDE.md': guide([GUIDE_LINES[0], GUIDE_LINES[3]]) }),
    changes: { context_efficiency: [1, 2], spec_clarity: [2, 1] },
  },
  {
    id: 'R2c', group: 3, title: '450줄 상시 지침의 메모를 역할 없는 Skill로 이동(지연 로드)', rule: 'CX-CAP-01 해제 + CX-L3-51 → CX 상승',
    before: base({ 'CLAUDE.md': guide([...GUIDE_LINES, ...PADDING]) }),
    after: base({ '.claude/skills/project-notes/SKILL.md': `---\nname: project-notes\ndescription: 프로젝트 메모 모음\n---\n\n${PADDING.join('\n')}\n` }),
    changes: { context_efficiency: [1, 3] },
  },
];
