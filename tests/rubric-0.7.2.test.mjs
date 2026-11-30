// 루브릭 0.7.2: COM-02 상한은 '그 근거'의 상한이다(독립 검수 차단 2건).
// (1) what-if가 기존 Agent에 붙이는 가상 maxTurns 근거는 그 Agent 근거의 상한을 이어받는다(실제 재수집과 같다).
// (2) 결합 규칙(-L5-70)은 보완 조건마다 상한이 가장 높은 근거를 골라 계산한다. 상한 1 근거가 더해져도 내려가지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect } from '../engine/src/collect.mjs';
import { RUBRIC_VERSION } from '../engine/src/constants.mjs';
import { diffAnalyses } from '../engine/src/diff.mjs';
import { computeAxes } from '../engine/src/rubric.mjs';
import { simulate, whatIfBase } from '../engine/src/whatif.mjs';
import { bundle, readJson, repoRoot, tempDir } from './helpers.mjs';

function collected(files) {
  const base = tempDir('hl-072-');
  try {
    const project = path.join(base, 'project');
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
      writeFileSync(path.join(project, rel), text);
    }
    return collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)), builtins: false });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const axis = (axes, name) => axes.find((a) => a.axis === name);
const agent = (extra) => ({ '.claude/agents/reviewer.md': `---\nname: reviewer\ndescription: 변경을 리뷰한다\n${extra}unsupported YAML line\n---\n리뷰 절차\n` });

test('0.7.2 파싱 불가 Agent에 가상 maxTurns를 더하면 실제 maxTurns 재수집과 같은 ES 수준이다(COM-02 상한 보존)', () => {
  const actual = computeAxes(collected(agent('maxTurns: 5\n')), { scope: 'project' });
  assert.equal(axis(actual, 'execution_stability').level, 1);
  const r = simulate(whatIfBase(collected(agent('')), { scope: 'project' }), { add: ['agents-max-turns'] });
  assert.equal(axis(r.axes, 'execution_stability').level, axis(actual, 'execution_stability').level);
});

const settings = (stop) => JSON.stringify({
  hooks: {
    Stop: [{ hooks: stop.map((command) => ({ type: 'command', command })) }],
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'npm test || exit 2' }] }],
  },
});

test('0.7.2 결합 규칙은 보완 조건마다 유효한 근거를 고른다: 상한 1 Stop Hook이 더해져도 VG 5를 유지한다', () => {
  const both = axis(computeAxes(collected({ '.claude/settings.json': settings(['npm test || exit 2']) }), { scope: 'project' }), 'verification_gate_strength');
  assert.deepEqual([both.level, both.source.ruleId], [5, 'VG-L5-70']);
  const col = collected({ '.claude/settings.json': settings(['npm test || exit 2', 'bash .claude/hooks/missing.sh || exit 2 # npm test']) });
  const capped = col.evidence.filter((e) => e.levelCap?.ruleId === 'COM-02' && e.primaryAxis === 'verification_gate_strength');
  assert.ok(capped.length, '누락 스크립트 Hook 근거는 COM-02 상한 1이다');
  const vg = axis(computeAxes(col, { scope: 'project' }), 'verification_gate_strength');
  assert.deepEqual([vg.level, vg.source.ruleId], [5, 'VG-L5-70']);
  // 결합 규칙 ID는 계산에 쓴(유효한) 근거에만 붙는다.
  assert.ok(capped.every((e) => !e.ruleIds.includes('VG-L5-70')));
});

test('0.7.2 보완 조건의 근거가 모두 상한 1이면 결합 규칙도 상한을 따른다', () => {
  const col = collected({
    '.claude/settings.json': JSON.stringify({
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: 'bash .claude/hooks/missing.sh || exit 2 # npm test' }] }],
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'npm test || exit 2' }] }],
      },
    }),
  });
  const vg = axis(computeAxes(col, { scope: 'project' }), 'verification_gate_strength');
  assert.ok(vg.level < 5, `VG ${vg.level}(${vg.source.ruleId})`);
});

test('0.7.1 → 0.7.2는 패치 차이여도 모든 축 비교 불가다', () => {
  assert.equal(RUBRIC_VERSION, '0.7.2');
  const cur = readJson(path.join(repoRoot, 'examples/analysis.example.json'));
  const old = structuredClone(cur);
  old.rubricVersion = '0.7.1';
  const d = diffAnalyses(old, cur);
  assert.equal(d.comparability, 'limited');
  assert.ok(d.axisDeltas.every((a) => !a.comparable && a.reason === 'rubric_version_changed'));
});
