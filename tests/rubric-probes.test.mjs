// 루브릭 검침 세트(P1): 효과 없는 변경은 불변, 실질 강화는 상승, 제거·통합은 규칙 방향인지 확인한다.
// 기대는 tests/fixtures/rubric-probes/README.md 표에 사전 선언했다. 다르면 고치지 않고 KNOWN_GAPS에 올린다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect } from '../engine/src/collect.mjs';
import { computeAxes } from '../engine/src/rubric.mjs';
import { AXES, probes } from './fixtures/rubric-probes/cases.mjs';
import { bundle, tempDir } from './helpers.mjs';

// 기대와 다른 엔진 결과(known-gap). 키는 검침 ID, 값은 관찰한 차이.
// 0.7.1: N2c·N2d·N2e(주석·문자열 속 표지)를 엔진과 루브릭 §1.7에서 고쳐 비었다.
const KNOWN_GAPS = {};

function levelsOf(files, exec = []) {
  const base = tempDir('hl-probe-');
  try {
    const project = path.join(base, 'project');
    mkdirSync(project);
    for (const [rel, text] of Object.entries(files)) {
      const dest = path.join(project, rel);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, text);
    }
    for (const rel of exec) chmodSync(path.join(project, rel), 0o755);
    const col = collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)) });
    return Object.fromEntries(computeAxes(col, { scope: 'project' }).map((a) => [a.axis, a.level]));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const expected = (p, i) => Object.fromEntries(AXES.map((axis) => [axis, p.changes[axis]?.[i]]));
const GROUP = { 1: '효과 없음', 2: '실질 강화', 3: '제거·통합' };

for (const p of probes) {
  const skip = p.posixOnly && process.platform === 'win32' ? 'Windows는 Git Hook 실행 비트를 확인하지 않는다' : false;
  test(`${p.id} [${GROUP[p.group]}] ${p.title}`, { skip, todo: KNOWN_GAPS[p.id] ?? false }, () => {
    const before = levelsOf(p.before);
    const after = levelsOf(p.after, p.exec);
    const want = { before: expected(p, 0), after: expected(p, 1) };
    for (const axis of AXES) {
      if (p.changes[axis]) {
        assert.equal(before[axis], want.before[axis], `${axis} before (${p.rule})`);
        assert.equal(after[axis], want.after[axis], `${axis} after (${p.rule})`);
      } else {
        assert.equal(after[axis], before[axis], `${axis}는 불변이어야 한다 (${p.rule})`);
      }
    }
  });
}

test('공통 기준 구성의 수준이 README 선언과 같다', () => {
  assert.deepEqual(levelsOf(probes.find((p) => p.id === 'N3').before), {
    spec_clarity: 2, verification_gate_strength: 3, execution_stability: 1, throughput: 1,
    cost_efficiency: 1, context_efficiency: 2, autonomy: 1, safety_boundary: 2,
  });
});
