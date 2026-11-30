// 루브릭 0.7: 구조 수준 0~5, Claude Code 내장 근거(origin=builtin, 상한 2), 최상위 결합 규칙(L5-70).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect } from '../engine/src/collect.mjs';
import { computeAxes, computeTensions, knowledgeBaseKeys } from '../engine/src/rubric.mjs';
import { diffAnalyses } from '../engine/src/diff.mjs';
import { reportClient } from '../engine/src/report/client.mjs';
import { compactInventory } from '../engine/src/cli.mjs';
import { BUILTIN_PROFILE } from '../engine/src/builtins.mjs';
import { bundle, engine, readJson, tempDir } from './helpers.mjs';

function setup(t) {
  const base = tempDir('hl-07-');
  const project = path.join(base, 'project');
  mkdirSync(project);
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const write = (rel, text) => {
    const dest = path.join(project, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  };
  const run = (builtins = true) => {
    const col = collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)), builtins });
    return { col, axes: Object.fromEntries(computeAxes(col, { scope: 'project' }).map((a) => [a.axis, a])) };
  };
  return { base, project, out: path.join(base, 'out'), write, run };
}
const levels = (axes) => Object.fromEntries(Object.entries(axes).map(([k, a]) => [k, a.level]));
const builtinRules = (col) => col.evidence.filter((e) => e._tags.builtin).map((e) => e.ruleIds[0]).sort();

test('빈 프로젝트도 내장 근거로 대부분 1~2이며, 내장은 origin=builtin·합성 경로·상한 2로 구분된다', (t) => {
  const p = setup(t);
  const { col, axes } = p.run();
  assert.deepEqual(levels(axes), {
    spec_clarity: 1, verification_gate_strength: 1, execution_stability: 1, throughput: 1,
    cost_efficiency: 1, context_efficiency: 2, autonomy: 1, safety_boundary: 1,
  });
  // Hook이 없으면 Hook 기본 timeout(ES-L1-90)은 넣지 않는다. 실행 안정성은 체크포인트(ES-L1-91)다.
  assert.deepEqual(builtinRules(col), ['AU-L1-90', 'CE-L1-90', 'CX-L2-90', 'ES-L1-91', 'SB-L1-90', 'SC-L1-90', 'TP-L1-90', 'VG-L1-90']);
  for (const c of col.components.filter((x) => x.kind === 'builtin')) {
    assert.equal(c.origin, 'builtin');
    assert.match(c.paths[0], /^builtin\/claude-code\//);
    assert.match(c.attributes.docUrl, /^https:\/\/code\.claude\.com\/docs\/en\//);
    assert.equal(c.attributes.checkedAt, '2026-11-30');
  }
  for (const e of col.evidence.filter((x) => x._tags.builtin)) assert.deepEqual(e.levelCap, { max: 2, ruleId: 'COM-12' });
  assert.ok(col.origins.includes('builtin'));
  // 내장 근거는 사용자 구성이 아니므로 구성 해시를 바꾸지 않는다.
  assert.equal(p.run(false).col.configurationHash, col.configurationHash);
});

test('--no-builtins는 내장 근거를 빼고 0이 그대로 나오며 한계에 그 사실을 남긴다', (t) => {
  const p = setup(t);
  const { axes } = p.run(false);
  assert.ok(Object.values(axes).every((a) => a.level === 0 && a.source.ruleId.endsWith('-L0-00')));
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', '2026-11-30T09:00:00Z', '--no-sessions', '--no-builtins', '--json']);
  assert.equal(prep.code, 0, prep.stderr);
  const draft = readJson(path.join(path.dirname(prep.json.compactInventoryPath), 'draft.json'));
  assert.ok(draft.engine.limitations.some((l) => l.code === 'builtin_evidence_excluded'));
  assert.ok(!draft.engine.inventory.components.some((c) => c.origin === 'builtin'));
  const withBuiltins = engine(['prepare', '--project', p.project, '--out', p.out, '--now', '2026-11-30T09:00:01Z', '--no-sessions', '--json']);
  const d2 = readJson(path.join(path.dirname(withBuiltins.json.compactInventoryPath), 'draft.json'));
  assert.ok(d2.engine.limitations.some((l) => l.code === 'builtin_evidence_included' && l.message.includes('내장(사용자 구성 아님)')));
  assert.equal(d2.rubricVersion, '0.7.1');
  assert.ok(d2.meta.scope.sources.includes('builtin'));
});

test('기능을 끄거나 대체하는 수집 설정이 있으면 해당 내장 근거를 보수적으로 뺀다', (t) => {
  const p = setup(t);
  p.write('.claude/settings.json', JSON.stringify({
    disableBundledSkills: true,
    autoCompactEnabled: false,
    env: { DISABLE_PROMPT_CACHING: '1', CLAUDE_CODE_DISABLE_FILE_CHECKPOINTING: 'true' },
    permissions: { deny: ['Agent'], allow: ['Bash'] },
  }));
  const { col, axes } = p.run();
  assert.deepEqual(builtinRules(col), []);
  assert.equal(axes.spec_clarity.level, 0);
  assert.equal(axes.safety_boundary.level, 3, 'deny 자체는 사용자 근거 SB-L3-53');
  // 개별 대체: 같은 이름 사용자 Skill·skillOverrides·Skill(batch) deny
  p.write('.claude/settings.json', JSON.stringify({ skillOverrides: { 'code-review': 'off' }, permissions: { deny: ['Skill(batch)'] } }));
  assert.deepEqual(builtinRules(p.run().col), ['AU-L1-90', 'CE-L1-90', 'CX-L2-90', 'ES-L1-91', 'SB-L1-90', 'SC-L1-90']);
  p.write('.claude/settings.json', '{}');
  p.write('.claude/agents/plan.md', '---\nname: plan\ndescription: 계획\n---\n');
  assert.ok(!builtinRules(p.run().col).includes('SC-L1-90'), '사용자 Plan Agent가 내장 Plan을 대체한다');
});

test('명시 timeout 없는 활성 Hook에만 Hook 기본 timeout 내장 근거를 붙이고 disableAllHooks면 뺀다', (t) => {
  const p = setup(t);
  const hooks = (h) => JSON.stringify({ hooks: { Notification: [{ hooks: [{ type: 'command', command: 'echo hi', ...h }] }] } });
  p.write('.claude/settings.json', hooks({}));
  assert.ok(builtinRules(p.run().col).includes('ES-L1-90'));
  p.write('.claude/settings.json', hooks({ timeout: 5 }));
  assert.ok(!builtinRules(p.run().col).includes('ES-L1-90'));
  p.write('.claude/settings.json', JSON.stringify({ disableAllHooks: true, ...JSON.parse(hooks({})) }));
  assert.ok(!builtinRules(p.run().col).includes('ES-L1-90'));
});

test('bypassPermissions·인자 없는 Bash allow는 기본 권한 경계 내장 근거를 지운다(프로젝트 bypass는 COM-11로 무효라 유지)', (t) => {
  const p = setup(t);
  p.write('.claude/settings.json', JSON.stringify({ permissions: { allow: ['Bash(*)'] } }));
  assert.ok(!builtinRules(p.run().col).some((r) => r === 'AU-L1-90' || r === 'SB-L1-90'));
  p.write('.claude/settings.json', JSON.stringify({ permissions: { defaultMode: 'bypassPermissions' } }));
  assert.ok(builtinRules(p.run().col).includes('SB-L1-90'));
});

test('검수 권고 ②: 경로 제한 없는 Edit·Write·넓은 Bash allow는 권한 내장 근거를 빼고, 좁은 allow는 유지한다', (t) => {
  const p = setup(t);
  const perm = (rules) => { p.write('.claude/settings.json', JSON.stringify({ permissions: { allow: rules } })); return builtinRules(p.run().col); };
  for (const broad of [['Edit'], ['Write(**)'], ['Edit(/**)'], ['Bash'], ['Read', 'Bash( * )']]) {
    const rules = perm(broad);
    assert.ok(!rules.includes('AU-L1-90') && !rules.includes('SB-L1-90'), `${broad}: ${rules}`);
  }
  for (const narrow of [['Edit(src/**)'], ['Write(./docs/*.md)'], ['Bash(npm test)', 'Read']]) {
    const rules = perm(narrow);
    assert.ok(rules.includes('AU-L1-90') && rules.includes('SB-L1-90'), `${narrow}: ${rules}`);
  }
});

test('공식 문서 재확인: acceptEdits는 파일 수정을 자동 승인해 권한 내장 근거를 빼고, Explore·Plan 해제 변수는 내장 Plan을 뺀다', (t) => {
  const p = setup(t);
  p.write('.claude/settings.json', JSON.stringify({ permissions: { defaultMode: 'acceptEdits' } }));
  const rules = builtinRules(p.run().col);
  assert.ok(!rules.includes('AU-L1-90') && !rules.includes('SB-L1-90'), rules.join());
  assert.ok(rules.includes('SC-L1-90'));
  p.write('.claude/settings.json', JSON.stringify({ env: { CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: '1' } }));
  const rules2 = builtinRules(p.run().col);
  assert.ok(!rules2.includes('SC-L1-90'));
  assert.ok(rules2.includes('AU-L1-90') && rules2.includes('SB-L1-90'));
  assert.equal(p.run().axes.spec_clarity.level, 0, '내장 Plan이 빠지면 사용자 근거 없는 명세 축은 0이다');
});

// 합성 근거로 결합 규칙만 확인한다(근거 개수가 아니라 서로 다른 보완 사실의 결합).
const ev = (id, axis, rule, tags = {}) => ({ id, componentId: tags.componentId ?? `c_${id}`, primaryAxis: axis, ruleIds: [rule], void: null, levelCap: tags.cap ?? null, _tags: { origin: 'project_shared', ...tags } });
// computeAxes는 결합 규칙 ID를 근거에 기록하므로 호출마다 근거를 복제한다.
const levelOf = (evidence, axis) => computeAxes({ evidence: structuredClone(evidence), sources: [], alwaysLoaded: { lines: 0 } }, { scope: 'all' }).find((a) => a.axis === axis);

test('L5-70 결합 규칙: 축마다 두 보완 사실이 모두 있을 때만 5이고, 한쪽만이면 4에 머문다', () => {
  const cases = [
    ['spec_clarity', [ev('a', 'spec_clarity', 'SC-L4-51'), ev('b', 'spec_clarity', 'SC-L3-53')], 'SC-L5-70'],
    ['verification_gate_strength', [ev('a', 'verification_gate_strength', 'VG-L4-51'), ev('b', 'verification_gate_strength', 'VG-L4-52')], 'VG-L5-70'],
    ['execution_stability', [ev('a', 'execution_stability', 'ES-L4-51'), ev('b', 'execution_stability', 'ES-L4-52')], 'ES-L5-70'],
    ['cost_efficiency', [ev('a', 'cost_efficiency', 'CE-L3-51'), ev('b', 'cost_efficiency', 'CE-L4-52')], 'CE-L5-70'],
    ['context_efficiency', [ev('a', 'context_efficiency', 'CX-L3-52'), ev('b', 'context_efficiency', 'CX-L4-51')], 'CX-L5-70'],
    ['safety_boundary', [ev('a', 'safety_boundary', 'SB-L4-51'), ev('b', 'safety_boundary', 'SB-L3-53', { origin: 'managed' })], 'SB-L5-70'],
  ];
  for (const [axis, list, rule] of cases) {
    const a = levelOf(list, axis);
    assert.deepEqual([a.level, a.source.ruleId], [5, rule], axis);
    const half = levelOf([list[0]], axis);
    assert.ok(half.level <= 4, `${axis} 한쪽만`);
    // 같은 사실을 여러 개 늘려도 5가 되지 않는다(COM-05).
    assert.ok(levelOf([list[0], { ...list[0], id: 'z', componentId: 'c_z' }], axis).level <= 4, `${axis} 개수`);
  }
  // 상한(COM-02)이 걸린 근거로는 결합해도 그 상한을 넘지 않는다.
  const capped = levelOf([ev('a', 'execution_stability', 'ES-L4-51', { cap: { max: 1, ruleId: 'COM-02' } }), ev('b', 'execution_stability', 'ES-L4-52')], 'execution_stability');
  assert.equal(capped.level, 4);
});

test('AU-L5-70은 인자 없는 Bash가 없는 allow·ask·Notification Hook이 모두 있어야 한다', () => {
  const allow = ev('a', 'autonomy', null, { a: true, family: 'allow' });
  allow.ruleIds = [];
  const ask = { ...ev('b', 'autonomy', null, { b: 'ask' }), ruleIds: [] };
  const notif = { ...ev('c', 'autonomy', null, { b: 'notification' }), ruleIds: [] };
  assert.deepEqual([levelOf([allow, ask, notif], 'autonomy').level, levelOf([allow, ask, notif], 'autonomy').source.ruleId], [5, 'AU-L5-70']);
  assert.equal(levelOf([allow, ask], 'autonomy').level, 4);
  const bare = { ...allow, _tags: { ...allow._tags, bareBash: true } };
  assert.equal(levelOf([bare, ask, notif], 'autonomy').level, 4);
});

test('TP-L4-70·TP-L5-70: parallel 절차와 background Agent, 그 Agent의 maxTurns·worktree 격리', () => {
  const parallel = ev('p', 'throughput', 'TP-L3-52');
  const bg = ev('g', 'throughput', 'TP-L3-51', { componentId: 'c_agent' });
  assert.equal(levelOf([bg], 'throughput').level, 3);
  assert.deepEqual([levelOf([parallel, bg], 'throughput').level, levelOf([parallel, bg], 'throughput').source.ruleId], [4, 'TP-L4-70']);
  const turns = ev('t', 'execution_stability', 'ES-L3-51', { componentId: 'c_agent' });
  const iso = ev('i', 'execution_stability', 'ES-L3-52', { componentId: 'c_agent' });
  assert.deepEqual([levelOf([parallel, bg, turns, iso], 'throughput').level, levelOf([parallel, bg, turns, iso], 'throughput').source.ruleId], [5, 'TP-L5-70']);
  // 다른 Agent의 격리는 그 background Agent의 보완이 아니다.
  assert.equal(levelOf([parallel, bg, turns, { ...iso, componentId: 'c_other' }], 'throughput').level, 4);
});

test('내장 근거는 결합 규칙·긴장 후보에 쓰이지 않고 상한 2를 넘지 않는다', () => {
  const b = (id, axis, rule) => ev(id, axis, rule, { builtin: true, origin: 'builtin', cap: { max: 2, ruleId: 'COM-12' } });
  assert.equal(levelOf([b('a', 'execution_stability', 'ES-L4-51'), b('b', 'execution_stability', 'ES-L4-52')], 'execution_stability').level, 2);
  const col = { evidence: [b('c', 'context_efficiency', 'CX-L2-90'), { ...b('d', 'autonomy', 'AU-L1-90'), _tags: { builtin: true, a: true, bareBash: true } }], sources: [], alwaysLoaded: { lines: 0 } };
  assert.deepEqual(computeTensions(col, computeAxes(col, { scope: 'all' })), []);
});

test('재번호 회귀: S2·지식 베이스 키는 옛 L3(새 L4) 검증 근거와 옛 L2(새 L3) 병렬 근거에만 맞는다', () => {
  const run = (evidence) => {
    const col = { evidence: structuredClone(evidence), sources: [], alwaysLoaded: { lines: 0 }, components: [] };
    return { tensions: computeTensions(col, computeAxes(col, { scope: 'all' })).map((x) => x.tensionId), keys: knowledgeBaseKeys(col) };
  };
  assert.ok(!run([ev('r', 'verification_gate_strength', 'VG-L3-51')]).tensions.includes('S2'), 'reviewer(절차 3)는 S2가 아니다');
  assert.ok(run([ev('s', 'verification_gate_strength', 'VG-L4-51')]).tensions.includes('S2'));
  assert.ok(run([ev('s', 'verification_gate_strength', 'VG-L4-51')]).keys.includes('verification-loop'));
  assert.ok(!run([ev('r', 'verification_gate_strength', 'VG-L3-51')]).keys.includes('verification-loop'));
  assert.ok(run([ev('p', 'throughput', 'TP-L3-52')]).keys.includes('parallel-execution'));
  assert.ok(!run([ev('n', 'throughput', 'TP-L2-51')]).keys.includes('parallel-execution'));
});

test('0.6 → 0.7은 모든 축 비교 불가이며 내장 구성 요소는 구성 변경으로 세지 않는다', (t) => {
  const p = setup(t);
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', '2026-11-30T09:00:00Z', '--no-sessions', '--json']);
  const cur = readJson(path.join(path.dirname(prep.json.compactInventoryPath), 'draft.json'));
  const old = structuredClone(cur);
  old.rubricVersion = '0.6';
  old.engine.inventory.components = old.engine.inventory.components.filter((c) => c.origin !== 'builtin');
  const d = diffAnalyses(old, cur);
  assert.equal(d.comparability, 'limited');
  assert.ok(d.axisDeltas.every((a) => !a.comparable && a.reason === 'rubric_version_changed'));
  assert.deepEqual(d.componentChanges, []);
});

test('리포트: 0~5 눈금, 여섯 단계 이름, 내장(사용자 구성 아님) 표시', (t) => {
  const p = setup(t);
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', '2026-11-30T09:00:00Z', '--no-sessions', '--json']);
  const tpl = readJson(prep.json.interpretationTemplatePath);
  tpl.summary = ['최소 해석'];
  tpl.axisNotes = tpl.axisNotes.map((n) => ({ ...n, rationale: '엔진 규칙 결과', counterexamples: ['정적 분석 한계'] }));
  tpl.currentTradeoffs.investForgo.summary = '최소 해석';
  tpl.currentTradeoffs.emptyAreas = tpl.currentTradeoffs.emptyAreas.map((e) => ({ ...e, meaning: '근거 없음', howToConfirm: '설정 확인' }));
  writeFileSync(prep.json.interpretationPath, JSON.stringify(tpl));
  const fin = engine(['finalize', '--project', p.project, '--out', p.out, '--run', prep.json.runId, '--now', '2026-11-30T09:00:00Z', '--no-open', '--json']);
  assert.equal(fin.code, 0, fin.stdout);
  const analysis = readJson(fin.json.analysisPath);
  const nodes = [];
  const mk = (tag, text = null) => {
    const n = { tag, attrs: {}, children: [], text, setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.children.push(c); return c; } };
    Object.defineProperty(n, 'textContent', { get() { return this.text ?? this.children.map((c) => c.textContent).join(''); }, set(v) { this.children = []; this.text = String(v); } });
    nodes.push(n);
    return n;
  };
  const app = mk('main');
  const prev = globalThis.document;
  globalThis.document = {
    getElementById: (id) => (id === 'hl-data' ? { textContent: JSON.stringify({ analysis }) } : id === 'app' ? app : null),
    createElement: (tag) => mk(tag), createElementNS: (_ns, tag) => mk(tag), createTextNode: (x) => mk('#text', x),
  };
  try { reportClient(); } finally { globalThis.document = prev; }
  const text = app.children.map((c) => c.textContent).join('');
  const rings = nodes.filter((n) => n.attrs.class === 'ringlabel').map((n) => n.textContent);
  assert.deepEqual(rings, ['1', '2', '3', '4', '5']);
  assert.match(text, /수준 2 명시적 지침/);
  assert.match(text, /수준 1 기본 지원/);
  assert.match(text, /내장 근거로 결정\(사용자 구성 아님\)/);
  assert.match(text, /내장\(사용자 구성 아님\)/);
  assert.match(text, /구조 수준\(0~5\)/);
  assert.doesNotMatch(text, /\(최대 2\)/);
});

test('검수 권고 ①: 읽지 못한 출처가 있으면 내장 근거로 수준을 정하지 않고 판정 불가를 유지한다(COM-01)', () => {
  const b = (id, axis, rule) => ev(id, axis, rule, { builtin: true, origin: 'builtin', cap: { max: 2, ruleId: 'COM-12' } });
  const run = (evidence, sources) => Object.fromEntries(computeAxes({ evidence: structuredClone(evidence), sources, alwaysLoaded: { lines: 0 } }, { scope: 'all' }).map((a) => [a.axis, a]));
  const evidence = [b('a', 'autonomy', 'AU-L1-90'), ev('u', 'verification_gate_strength', 'VG-L4-51')];
  const axes = run(evidence, [{ path: '.claude/settings.json', status: 'unreadable' }]);
  assert.equal(axes.autonomy.levelStatus, 'unknown');
  assert.equal(axes.autonomy.level, null);
  assert.equal(axes.autonomy.source.ruleId, null);
  assert.deepEqual(axes.autonomy.source.evidenceIds, ['a'], '내장 근거는 참고로 남는다');
  assert.equal(axes.autonomy.range.max, 5);
  // 사용자 근거로 정해진 축은 그대로 평가한다.
  assert.deepEqual([axes.verification_gate_strength.levelStatus, axes.verification_gate_strength.level], ['assessed', 4]);
  // 읽지 못한 출처가 없으면 내장 근거로 1이다.
  assert.deepEqual([run(evidence, []).autonomy.level, run(evidence, []).autonomy.source.ruleId], [1, 'AU-L1-90']);
});

test('검수 권고 ④: CX-CAP-01은 내장 자동 압축(CX-L2-90)도 1로 낮추고, 400줄 이하면 2를 유지한다', () => {
  const cx = (lines, evidence) => computeAxes({ evidence: structuredClone(evidence), sources: [], alwaysLoaded: { lines } }, { scope: 'all' }).find((a) => a.axis === 'context_efficiency');
  const builtin = [ev('c', 'context_efficiency', 'CX-L2-90', { builtin: true, origin: 'builtin', cap: { max: 2, ruleId: 'COM-12' } })];
  const capped = cx(401, builtin);
  assert.deepEqual([capped.level, capped.source.ruleId, capped.source.capRuleIds], [1, 'CX-L2-90', ['CX-CAP-01']]);
  const free = cx(400, builtin);
  assert.deepEqual([free.level, free.source.capRuleIds], [2, []]);
  // 사용자 근거 3이 함께 있어도 상한 1이다.
  assert.equal(cx(401, [...builtin, ev('u', 'context_efficiency', 'CX-L3-52')]).level, 1);
});

// 공개한 복원 규칙(engine-cli.md §12 `builtin_rows`)으로 내장 구성 요소·근거를 되살린다.
function restoreBuiltinRows(compact) {
  const prefixAxis = { SC: 'spec_clarity', VG: 'verification_gate_strength', ES: 'execution_stability', TP: 'throughput', CE: 'cost_efficiency', CX: 'context_efficiency', AU: 'autonomy', SB: 'safety_boundary' };
  return (compact.engine.builtinRows ?? []).map(([componentId, id, ruleId, fact]) => ({
    componentId, id, ruleIds: [ruleId], primaryAxis: prefixAxis[ruleId.split('-')[0]], levelCap: { max: 2, ruleId: 'COM-12' }, ...(fact === undefined ? {} : { fact }),
    mechanism: BUILTIN_PROFILE.find((b) => b.ruleId === ruleId).mechanism,
  }));
}

test('검수 권고 ④: builtinRows는 원래 내장 근거로 복원되고, builtin_row_facts 단계에서는 fact만 빠진다', (t) => {
  const p = setup(t);
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', '2026-11-30T09:00:00Z', '--no-sessions', '--json']);
  assert.equal(prep.code, 0, prep.stderr);
  const draft = readJson(path.join(path.dirname(prep.json.compactInventoryPath), 'draft.json'));
  const builtinIds = new Set(draft.engine.inventory.components.filter((c) => c.origin === 'builtin').map((c) => c.id));
  const expected = draft.engine.evidence.filter((e) => builtinIds.has(e.componentId))
    .map((e) => ({ componentId: e.componentId, id: e.id, ruleIds: e.ruleIds, primaryAxis: e.primaryAxis, levelCap: e.levelCap, fact: e.fact, mechanism: e.mechanism }));
  assert.ok(expected.length > 0);
  const pick = (list) => list.map(({ componentId, id, ruleIds, primaryAxis, levelCap, fact, mechanism }) => ({ componentId, id, ruleIds, primaryAxis, levelCap, fact, mechanism }));

  // 무손실 단계에서 줄어드는 중복(이름 = 첫 경로)으로만 목표를 넘겨 fact 축소 없이 builtin_rows를 적용시킨다.
  const padded = structuredClone(draft);
  const longPath = `docs/${'p'.repeat(12000)}.md`;
  padded.engine.inventory.components.push({ id: 'c_pad', kind: 'instruction', origin: 'project_shared', name: longPath, paths: [longPath] });
  const compact = JSON.parse(compactInventory(padded, []));
  assert.ok(compact.compaction.omitted.includes('builtin_rows'));
  assert.ok(!compact.compaction.omitted.includes('builtin_row_facts'));
  assert.ok(!(compact.engine.inventory.components ?? []).some((c) => builtinIds.has(c.id)));
  assert.deepEqual(pick(restoreBuiltinRows(compact)), expected);
  // 구성 요소 name·경로도 ruleId의 고정 프로필에서 되살린다.
  for (const [componentId, , ruleId] of compact.engine.builtinRows) {
    const b = BUILTIN_PROFILE.find((x) => x.ruleId === ruleId);
    const c = draft.engine.inventory.components.find((x) => x.id === componentId);
    assert.deepEqual([c.name, c.paths], [`Claude Code ${b.feature}`, [`builtin/claude-code/${b.slug}`]]);
  }

  // 비판정 설명으로 예산을 넘기면 마지막 단계에서 내장 행의 fact도 뺀다. 나머지 열은 그대로 복원된다.
  const big = structuredClone(draft);
  big.engine.inventory.components.push({ id: 'c_big', kind: 'instruction', origin: 'project_shared', paths: ['CLAUDE.md'], attributes: { description: '설명'.repeat(12000) } });
  const lean = JSON.parse(compactInventory(big, []));
  assert.ok(lean.compaction.omitted.includes('builtin_row_facts'));
  assert.ok(lean.engine.builtinRows.every((r) => r.length === 3));
  assert.deepEqual(pick(restoreBuiltinRows(lean)), expected.map((e) => ({ ...e, fact: undefined })));
});
