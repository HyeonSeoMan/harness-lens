// 루브릭 0.7.1: JS·TS·Python Hook 스크립트의 주석·문자열 리터럴 속 표지와 셸 주석 속 stop_hook_active는
// 차단·재진입 근거가 아니다(검침 N2c·N2d·N2e). 진짜 차단·재진입은 그대로 인정하는지(양성)도 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { blockingExports, collect } from '../engine/src/collect.mjs';
import { scriptCode } from '../engine/src/lexicon.mjs';
import { diffAnalyses } from '../engine/src/diff.mjs';
import { RUBRIC_VERSION } from '../engine/src/constants.mjs';
import { bundle, readJson, repoRoot, tempDir } from './helpers.mjs';

const INTERP = { mjs: 'node', ts: 'node', py: 'python3', sh: 'sh', rb: 'ruby', go: 'go run' };

// 스크립트 하나를 event Hook으로 등록하고 그 Hook 구성 요소의 속성을 돌려준다. extra: 함께 둘 파일.
function hookOf(event, file, text, extra = {}) {
  const base = tempDir('hl-071-');
  try {
    const project = path.join(base, 'project');
    const ext = file.split('.').pop();
    const files = {
      '.claude/settings.json': JSON.stringify({ hooks: { [event]: [{ ...(event === 'PreToolUse' ? { matcher: 'Bash' } : {}), hooks: [{ type: 'command', command: `${INTERP[ext]} "$CLAUDE_PROJECT_DIR/.claude/hooks/${file}"` }] }] } }),
      [`.claude/hooks/${file}`]: text,
      ...extra,
    };
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
      writeFileSync(path.join(project, rel), body);
    }
    const col = collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)), builtins: false });
    const hook = col.components.find((c) => c.kind === 'hook');
    const reentry = col.evidence.find((e) => e.ruleIds.includes('ES-L4-52'));
    return { block: hook.attributes.blockingMarker, reentry: hook.attributes.reentryGuard, reentryLine: reentry?.line ?? null };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const READ = "import { readFileSync } from 'node:fs';\nconst input = JSON.parse(readFileSync(0, 'utf8'));\n";

test('0.7.1 JS 주석·문자열 리터럴 속 종료 호출은 차단 표지가 아니다', () => {
  for (const body of [
    '// 강제 푸시는 process.exit(2)로 막는다\n',
    '/* process.exitCode = 2 */\n',
    "const HINT = '막으려면 process.exit(2)를 쓰세요';\n",
    'const HINT = "exit 2";\n',
    'console.error(`process.exit(2)`);\n',
  ]) assert.equal(hookOf('PreToolUse', 'push.mjs', READ + body).block, false, body);
});

test('0.7.1 JS 코드의 종료 호출과 출력 표지는 여전히 차단이다(양성)', () => {
  for (const body of [
    "if (input.tool_input.command.includes('git push --force')) process.exit(2);\n",
    "const url = 'https://example.com'; // 참고\nif (input.x) { process.exitCode = 2; }\n",
    "console.log(JSON.stringify({ decision: 'block', reason: '강제 푸시' }));\n",
    "process.stdout.write('{\"decision\": \"block\"}');\n",
    "console.log(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny' } }));\n",
  ]) assert.equal(hookOf('PreToolUse', 'push.mjs', READ + body).block, true, body);
  assert.equal(hookOf('PreToolUse', 'push.ts', "if (cmd.includes('--force')) process.exit(2);\n").block, true);
});

test('0.7.1 Python 주석·문자열 속 sys.exit(2)는 차단이 아니고 코드·JSON 출력은 차단이다', () => {
  const head = 'import json, sys\ndata = json.load(sys.stdin)\n';
  for (const body of ['# sys.exit(2)로 막는다\n', 'HINT = "sys.exit(2)"\n', '"""\nsys.exit(2)\n"""\n']) {
    assert.equal(hookOf('PreToolUse', 'push.py', head + body).block, false, body);
  }
  for (const body of ["if '--force' in data['tool_input']['command']:\n    sys.exit(2)  # 막는다\n", "print(json.dumps({'decision': 'block'}))\n"]) {
    assert.equal(hookOf('PreToolUse', 'push.py', head + body).block, true, body);
  }
});

test('0.7.1 주석 속 stop_hook_active는 재진입 방지가 아니다(sh·mjs·py)', () => {
  const sh = '#!/bin/sh\n# TODO: stop_hook_active 확인을 추가한다\nif ! npm test; then exit 2; fi\n';
  assert.deepEqual(hookOf('Stop', 'stop.sh', sh), { block: true, reentry: false, reentryLine: null });
  assert.equal(hookOf('Stop', 'stop.sh', '#!/bin/sh\nnpm test || exit 2 # stop_hook_active 미확인\n').reentry, false);
  assert.equal(hookOf('Stop', 'stop.mjs', `${READ}// stop_hook_active\nprocess.exit(2);\n`).reentry, false);
  assert.equal(hookOf('Stop', 'stop.py', 'import sys\n# stop_hook_active\nsys.exit(2)\n').reentry, false);
});

test('0.7.1 코드의 stop_hook_active는 문자열 키여도 재진입 방지다(양성)', () => {
  const sh = '#!/bin/sh\n# 재진입 방지\nif [ "$(jq -r \'.stop_hook_active\')" = "true" ]; then exit 0; fi\nif ! npm test; then exit 2; fi\n';
  assert.deepEqual(hookOf('Stop', 'stop.sh', sh), { block: true, reentry: true, reentryLine: 3 });
  const heredoc = "#!/bin/sh\ncat <<EOF\n안내\nEOF\nACTIVE=$(jq -r '.stop_hook_active')\nnpm test || exit 2\n";
  assert.equal(hookOf('Stop', 'stop.sh', heredoc).reentry, true);
  assert.equal(hookOf('Stop', 'stop.mjs', `${READ}if (input.stop_hook_active) process.exit(0);\nprocess.exit(2);\n`).reentryLine, 3);
  assert.equal(hookOf('Stop', 'stop.mjs', `${READ}if (input['stop_hook_active']) process.exit(0);\n`).reentry, true);
  assert.equal(hookOf('Stop', 'stop.py', "import json, sys\nif json.load(sys.stdin).get('stop_hook_active'):\n    sys.exit(0)\n").reentry, true);
});

test('0.7.1 import한 파일도 문자열 속 종료 호출은 차단 export로 보지 않는다', () => {
  assert.deepEqual([...blockingExports("export function warn() { console.error('process.exit(2)'); }\nexport function block() { process.exit(2); }\n")], ['block']);
  assert.deepEqual([...blockingExports("export const out = () => console.log(JSON.stringify({ decision: 'block' }));\n")], ['out']);
  const lib = { '.claude/hooks/lib.mjs': "export function warn(m) { console.error(m, 'process.exit(2)'); }\nexport function block() { process.exit(2); }\n" };
  assert.equal(hookOf('PreToolUse', 'push.mjs', "import { warn } from './lib.mjs';\nwarn('x');\n// block()\n", lib).block, false);
  assert.equal(hookOf('PreToolUse', 'push.mjs', "import { block } from './lib.mjs';\nblock();\n", lib).block, true);
});

test('0.7.1 scriptCode는 지운 자리를 공백으로 채워 위치와 줄 수를 지킨다', () => {
  const src = "a(); // x\nconst s = 'p//q'; /* y\nz */ b();\n";
  const { code, syntax } = scriptCode(src, 'js');
  assert.equal(code.length, src.length);
  assert.equal(syntax.split('\n').length, src.split('\n').length);
  assert.match(code, /'p\/\/q'/);
  assert.doesNotMatch(syntax, /p\/\/q|x|y/);
  assert.match(syntax, /b\(\);/);
});

test('0.7 → 0.7.1은 패치 차이여도 모든 축 비교 불가다', () => {
  assert.notEqual(RUBRIC_VERSION, '0.7');
  const cur = readJson(path.join(repoRoot, 'examples/analysis.example.json'));
  const old = structuredClone(cur);
  old.rubricVersion = '0.7';
  const d = diffAnalyses(old, cur);
  assert.equal(d.comparability, 'limited');
  assert.ok(d.axisDeltas.every((a) => !a.comparable && a.reason === 'rubric_version_changed'));
  assert.deepEqual(d.componentChanges, []);
});
