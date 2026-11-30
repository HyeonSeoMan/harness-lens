// what-if 루브릭 재계산(engine-cli.md §4.10, PRD FR-07(c)): 기술 카탈로그 정합성, 가상 구성 재계산, 사전 계산 상한, CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect } from '../engine/src/collect.mjs';
import { RUBRIC_VERSION } from '../engine/src/constants.mjs';
import { computeAxes, computeTensions, knowledgeBaseKeys } from '../engine/src/rubric.mjs';
import { PUBLIC_TAGS, TECHNIQUE_CATALOG } from '../engine/src/technique-catalog.mjs';
import { WHATIF_COMBINATION_LIMIT, isCombinationRule, precomputeWhatIf, runWhatIf, simulate, whatIfBase, whatIfOptions, whatIfTableMismatch } from '../engine/src/whatif.mjs';
import { analyze, bundle, engine, exampleInterpretation, fixture, makeProject, readJson, repoRoot, tempDir } from './helpers.mjs';

const rubricText = readFileSync(path.join(repoRoot, 'skills/harness-analyze/references/evaluation-rubric.md'), 'utf8');

function setup(t, files = {}) {
  const base = tempDir('hl-whatif-');
  const project = path.join(base, 'project');
  mkdirSync(project);
  t.after(() => rmSync(base, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries(files)) {
    const dest = path.join(project, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  }
  return { base, project, configDir: path.join(base, 'empty') };
}

function baseOf(projectRoot, { builtins = false, configDir } = {}) {
  const col = collect({ projectRoot, scope: 'project', configDir: configDir ?? path.join(projectRoot, '..', 'empty'), skillDir: path.dirname(path.dirname(bundle)), builtins });
  const wb = whatIfBase(col, { scope: 'project' });
  return { col, wb };
}

const axisOf = (r, axis) => r.axes.find((a) => a.axis === axis);

test('카탈로그: 루브릭 버전이 엔진과 같고, 단일 근거 규칙만 쓰며, 공개 태그·공식 문서 출처만 쓴다', () => {
  assert.equal(TECHNIQUE_CATALOG.rubricVersion, RUBRIC_VERSION, '루브릭을 올리면 카탈로그를 검토하고 함께 올린다');
  const ids = TECHNIQUE_CATALOG.techniques.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, ['stop-verify-hook', 'review-subagent', 'permissions-deny', 'sandbox', 'agents-max-turns', 'model-routing']);
  for (const t of TECHNIQUE_CATALOG.techniques) {
    assert.ok(t.grants.length || t.transform, `${t.id}: 근거나 변환이 있어야 한다`);
    for (const g of t.grants) {
      assert.ok(rubricText.includes(`| ${g.ruleId} |`), `${g.ruleId}가 루브릭 ${RUBRIC_VERSION}에 있다`);
      assert.ok(!isCombinationRule(g.ruleId), `${g.ruleId}: 결합 규칙은 엔진이 계산한다`);
      assert.ok(!/-L\d-9\d$/.test(g.ruleId), '내장 근거 규칙(COM-12)은 체크박스 대상이 아니다');
      for (const k of Object.keys(g.tags)) assert.ok(PUBLIC_TAGS.includes(k), `${t.id}: 공개 계약 밖 태그 ${k}`);
    }
    assert.ok(t.sources.length && t.sources.every((s) => s.grade === 'official' && s.url.startsWith('https://code.claude.com/docs/en/') && s.checkedAt === TECHNIQUE_CATALOG.checkedAt));
    assert.ok(t.assumptions.length);
  }
});

test('수집한 deny·sandbox 설정은 분석 KB와 what-if KB에 같은 키로 연결된다', (t) => {
  const p = setup(t, {
    '.claude/settings.json': JSON.stringify({ permissions: { deny: ['Bash(rm *)'] }, sandbox: { enabled: true } }),
  });
  const { col, wb } = baseOf(p.project, { configDir: p.configDir });
  const keys = knowledgeBaseKeys(col);
  const options = whatIfOptions(wb).techniques;
  for (const id of ['permissions-deny', 'sandbox']) {
    const option = options.find((x) => x.id === id);
    assert.equal(option.present, true);
    const technique = TECHNIQUE_CATALOG.techniques.find((x) => x.id === id);
    assert.equal(technique.kbKey, id);
    assert.ok(keys.includes(technique.kbKey));
  }
});

test('귀속 규칙: 재진입 방지가 있는 같은 Stop Hook은 VG-L4-51과 별도 근거 ES-L4-52를 만든다(카탈로그 grants와 일치)', (t) => {
  const p = setup(t, {
    '.claude/settings.json': JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash .claude/hooks/verify.sh' }] }] } }),
    '.claude/hooks/verify.sh': '#!/usr/bin/env bash\nif [ "$(jq -r .stop_hook_active)" = "true" ]; then exit 0; fi\nnpm test || exit 2\n',
  });
  const { col } = baseOf(p.project, { configDir: p.configDir });
  const hook = col.components.find((c) => c.kind === 'hook');
  const evs = col.evidence.filter((e) => e.componentId === hook.id && e.primaryAxis);
  assert.deepEqual(evs.map((e) => [e.primaryAxis, e.ruleIds[0], e._tags.family]).sort(), [
    ['execution_stability', 'ES-L4-52', 'reentry'],
    ['verification_gate_strength', 'VG-L4-51', 'hook'],
  ]);
  const grants = TECHNIQUE_CATALOG.techniques.find((x) => x.id === 'stop-verify-hook').grants;
  assert.deepEqual(grants.map((g) => [g.primaryAxis, g.ruleId, g.family]).sort(), evs.map((e) => [e.primaryAxis, e.ruleIds[0], e._tags.family]).sort());
  // 이 Hook은 이미 있으므로 체크박스는 "현재 구성"으로 표시된다.
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  assert.equal(whatIfOptions(wb).techniques.find((x) => x.id === 'stop-verify-hook').present, true);
});

for (const name of ['harness-before', 'harness-after']) {
  test(`빈 가상 변경은 현재 분석과 같다(${name})`, () => {
    const { col, wb } = baseOf(fixture(name), { builtins: true, configDir: tempDir('hl-cfg-') });
    const axes = computeAxes(col, { scope: 'project' });
    const tensions = computeTensions(col, axes).map((x) => x.tensionId);
    const r = simulate(wb);
    assert.deepEqual(r.axes.map((a) => [a.axis, a.level, a.ruleId, a.capRuleIds]), axes.map((a) => [a.axis, a.level, a.source.ruleId, a.source.capRuleIds]));
    assert.deepEqual(r.tensions, tensions);
    // 여러 번 재계산해도 기준 근거가 오염되지 않는다(computeAxes의 결합 규칙 ID 덧붙임).
    assert.deepEqual(simulate(wb), r);
  });
}

test('골든: 빈 프로젝트에 기술 묶음 하나씩 켜면 해당 규칙 수준이 된다', (t) => {
  const p = setup(t);
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const expect = {
    'stop-verify-hook': [['verification_gate_strength', 4, 'VG-L4-51'], ['execution_stability', 4, 'ES-L4-52']],
    'review-subagent': [['verification_gate_strength', 3, 'VG-L3-51']],
    'permissions-deny': [['safety_boundary', 3, 'SB-L3-53']],
    sandbox: [['safety_boundary', 4, 'SB-L4-51']],
    'model-routing': [['cost_efficiency', 3, 'CE-L3-51']],
  };
  for (const [id, rows] of Object.entries(expect)) {
    const r = simulate(wb, { add: [id] });
    for (const [axis, level, ruleId] of rows) assert.deepEqual([axisOf(r, axis).level, axisOf(r, axis).ruleId], [level, ruleId], id);
    const others = r.axes.filter((a) => !rows.some(([axis]) => axis === a.axis));
    assert.ok(others.every((a) => a.level === 0), `${id}: 다른 축은 그대로`);
  }
  assert.deepEqual(simulate(wb, { add: ['review-subagent'] }).tensions, ['T2', 'T5']);
  assert.deepEqual(simulate(wb, { add: ['stop-verify-hook'] }).tensions, ['T1', 'S2']);
  // Subagent가 없으면 maxTurns는 적용 대상이 없다고 밝힌다.
  const none = simulate(wb, { add: ['agents-max-turns'] });
  assert.deepEqual(none.notApplicable, ['agents-max-turns']);
  assert.ok(none.axes.every((a) => a.level === 0));
});

test('조합: 리뷰어+maxTurns는 T5를 해소하고, 결합 규칙으로 정해진 수준은 combination으로 표시한다', (t) => {
  const p = setup(t, { '.claude/agents/explorer.md': '---\nname: explorer\ndescription: explore the codebase\n---\nbody\n' });
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const combo = simulate(wb, { add: ['review-subagent', 'agents-max-turns'] });
  // Subagent 2개(explorer·가상 reviewer)가 모두 maxTurns → ES-L4-54(결합).
  const es4 = axisOf(combo, 'execution_stability');
  assert.deepEqual([es4.level, es4.ruleId, es4.combination], [4, 'ES-L4-54', true]);
  assert.ok(!combo.tensions.includes('T5'));
  assert.ok(simulate(wb, { add: ['review-subagent'] }).tensions.includes('T5'));
  // 단독 maxTurns는 Subagent 하나라 ES-L3-51(3)에 머문다.
  assert.deepEqual([axisOf(simulate(wb, { add: ['agents-max-turns'] }), 'execution_stability').level], [3]);
  // 실패 Hook(ES-L4-51) + 재진입 방지(ES-L4-52) → ES-L5-70.
  const q = setup(t, { '.claude/settings.json': JSON.stringify({ hooks: { PostToolUseFailure: [{ hooks: [{ type: 'command', command: 'echo failed' }] }] } }) });
  const es = axisOf(simulate(baseOf(q.project, { configDir: q.configDir }).wb, { add: ['stop-verify-hook'] }), 'execution_stability');
  assert.deepEqual([es.level, es.ruleId, es.combination], [5, 'ES-L5-70', true]);
});

test('조합 결과는 단독 결과의 합이 아니다: CLI 결과는 조합과 항목별 단독을 나란히 두고 합산 아님을 적는다', (t) => {
  const p = setup(t, {
    '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'npm test || exit 2' }] }] } }),
  });
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const hook = whatIfOptions(wb).components.find((c) => c.kind === 'hook');
  const r = runWhatIf(wb, { add: ['stop-verify-hook'], remove: [] });
  const vg = r.combined.axes.find((a) => a.axis === 'verification_gate_strength');
  assert.deepEqual([vg.current.level, vg.current.ruleId, vg.virtual.level, vg.virtual.ruleId, vg.virtual.combination], [4, 'VG-L4-52', 5, 'VG-L5-70', true]);
  assert.deepEqual(r.singles, [], '항목이 하나면 단독 결과를 따로 내지 않는다');
  const two = runWhatIf(wb, { add: ['stop-verify-hook'], remove: [hook.componentId] });
  assert.equal(two.singles.length, 2);
  assert.deepEqual(two.singles.map((s) => s.item), [{ add: 'stop-verify-hook' }, { remove: hook.componentId }]);
  // 조합: 차단 Hook을 빼고 Stop Hook을 넣으면 4. 단독: 넣기만 5, 빼기만 0(내장 제외). 4 ≠ 5 + (0 − 4).
  const comboVg = two.combined.axes.find((a) => a.axis === 'verification_gate_strength').virtual.level;
  const singleVg = two.singles.map((s) => s.axes.find((a) => a.axis === 'verification_gate_strength').virtual.level);
  assert.deepEqual([comboVg, ...singleVg], [4, 5, 0]);
  assert.ok(two.notes.some((n) => n.code === 'combination_not_sum' && n.message.startsWith('단독 합 ≠ 조합')));
  assert.ok(two.notes.some((n) => n.code === 'additive_bias' && /추가 방향으로 오르기 쉽다/.test(n.message)));
  assert.ok(two.notes.some((n) => n.code === 'structural_prediction' && /실측 아님/.test(n.message)));
  assert.ok(two.notes.some((n) => n.code === 'verify_after_apply' && /스냅샷/.test(n.message)));
});

test('끄기: 구성 요소를 빼면 그 근거 전체가 빠지고, 상시 로드 줄 수도 줄어 CX-CAP-01이 풀린다', (t) => {
  const p = setup(t, {
    'CLAUDE.md': `${Array.from({ length: 450 }, (_, i) => `line ${i}`).join('\n')}\n`,
    '.claude/skills/fork/SKILL.md': '---\nname: fork\ndescription: forked helper\ncontext: fork\n---\nbody\n',
  });
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const cur = axisOf(simulate(wb), 'context_efficiency');
  assert.deepEqual([cur.level, cur.capRuleIds], [1, ['CX-CAP-01']]);
  const claude = whatIfOptions(wb).components.find((c) => c.kind === 'instructions');
  const off = axisOf(simulate(wb, { remove: [claude.componentId] }), 'context_efficiency');
  assert.deepEqual([off.level, off.ruleId, off.capRuleIds], [3, 'CX-L3-51', []]);
});

test('제거 대칭: 끈 구성 요소에만 있던 근거와 제거로 해소된 트리거를 함께 낸다', (t) => {
  const p = setup(t, {
    '.claude/agents/reviewer.md': '---\nname: reviewer\ndescription: code reviewer\n---\nbody\n',
    '.claude/agents/reviewer2.md': '---\nname: reviewer2\ndescription: second code reviewer\nmaxTurns: 5\n---\nbody\n',
    '.mcp.json': JSON.stringify({ mcpServers: { docs: { command: 'npx', args: ['docs-mcp'] } } }),
  });
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const comps = whatIfOptions(wb).components;
  const reviewer = comps.find((c) => c.name === 'reviewer');
  const mcp = comps.find((c) => c.kind === 'mcp_server');
  // reviewer(maxTurns 없음)를 빼면 T5가 해소된다. VG-L3-51은 reviewer2에도 있으므로 "여기에만 있는 근거"가 아니다.
  const r = runWhatIf(wb, { remove: [reviewer.componentId] });
  assert.ok(r.combined.tensions.resolved.includes('T5'));
  assert.ok(r.combined.removedOnly.every((e) => !e.ruleIds.includes('VG-L3-51')));
  // MCP 서버를 빼면 규칙 없는 선언 근거가 고유 근거로 남고, T10이 해소된다.
  const m = runWhatIf(wb, { remove: [mcp.componentId] });
  assert.deepEqual(m.combined.removedOnly.map((e) => [e.componentId, e.axis, e.ruleIds]), [[mcp.componentId, null, []]]);
  assert.match(m.combined.removedOnly[0].fact, /MCP 서버 'docs'/);
  assert.deepEqual(m.combined.tensions.resolved, ['T10']);
  // 두 리뷰어를 모두 빼면 VG-L3-51은 남은 곳이 없어 고유 근거가 된다.
  const both = runWhatIf(wb, { remove: [reviewer.componentId, comps.find((c) => c.name === 'reviewer2').componentId] });
  assert.ok(both.combined.removedOnly.some((e) => e.ruleIds.includes('VG-L3-51')));
  // 추가만 한 가상 구성에는 고유 근거 제거가 없다.
  assert.deepEqual(runWhatIf(wb, { add: ['sandbox'] }).combined.removedOnly, []);
});

test('조합표 버전 가드: 루브릭·카탈로그 버전이 다르면 표시하지 않는다', () => {
  const table = { rubricVersion: TECHNIQUE_CATALOG.rubricVersion, catalogVersion: TECHNIQUE_CATALOG.catalogVersion };
  assert.equal(whatIfTableMismatch(table, { rubricVersion: RUBRIC_VERSION }), null);
  assert.equal(whatIfTableMismatch(table, { rubricVersion: '0.6' }), 'rubric_version_mismatch');
  assert.equal(whatIfTableMismatch({ ...table, catalogVersion: '0.0' }, { rubricVersion: RUBRIC_VERSION }), 'catalog_version_mismatch');
  assert.equal(whatIfTableMismatch(null, { rubricVersion: RUBRIC_VERSION }), 'missing');
});

test('disableAllHooks가 켜져 있으면 가상 Hook 근거도 무력화된다(COM-03)', (t) => {
  const p = setup(t, { '.claude/settings.json': JSON.stringify({ disableAllHooks: true }) });
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const r = simulate(wb, { add: ['stop-verify-hook'] });
  assert.equal(axisOf(r, 'verification_gate_strength').level, 0);
  assert.equal(axisOf(r, 'execution_stability').level, 0);
});

test('읽지 못한 출처가 있으면 가상 수준을 정하지 않고 판정 불가로 둔다(COM-01)', () => {
  const ev = { id: 'e1', componentId: 'c1', primaryAxis: 'verification_gate_strength', mechanism: 'harness_enforced', ruleIds: ['VG-L4-51'], void: null, levelCap: null, secondaryAxes: [], _tags: { origin: 'project_shared' } };
  const wb = { scope: 'project', evidence: [ev], components: [{ id: 'c1', kind: 'hook', origin: 'project_shared', name: 'h' }], sources: [{ path: '.claude/settings.local.json', status: 'unreadable' }], alwaysLoadedLines: 0, hooksDisabled: false, selfComponentId: null };
  const r = simulate(wb, { add: ['sandbox'] });
  assert.ok(r.axes.every((a) => a.level === null && a.levelStatus === 'unknown' && a.ruleId === null));
});

test('사전 계산: 단독은 모두, 기술 묶음 조합은 모두, 구성 요소 2개 조합은 상한 안에서만 넣는다', () => {
  const { wb } = baseOf(fixture('harness-after'), { builtins: true, configDir: tempDir('hl-cfg-') });
  const pre = precomputeWhatIf(wb);
  const nT = TECHNIQUE_CATALOG.techniques.length;
  const nC = pre.options.components.length;
  assert.ok(nC > 0);
  assert.equal(pre.items.length, nT + nC);
  assert.equal(pre.singles.length, nT + nC);
  assert.equal(pre.coverage.limit, WHATIF_COMBINATION_LIMIT);
  assert.equal(pre.coverage.techniqueCombinationsComplete, true);
  const techniqueCombos = 2 ** nT - 1 - nT;
  const pairs = nT * nC + (nC * (nC - 1)) / 2;
  assert.equal(pre.coverage.componentPairsTotal, pairs);
  assert.equal(pre.coverage.componentPairsIncluded, Math.min(pairs, WHATIF_COMBINATION_LIMIT - techniqueCombos));
  assert.equal(Object.keys(pre.combinations).length, pre.coverage.included);
  assert.ok(pre.coverage.included <= WHATIF_COMBINATION_LIMIT);
  // 표의 조합은 직접 재계산한 결과와 같다.
  const key = '0,3';
  const direct = simulate(wb, { add: [pre.items[0][1], pre.items[3][1]] });
  assert.deepEqual(pre.outcomes[pre.combinations[key]].axes.map((a) => [a[0], a[1]]), direct.axes.map((a) => [a.level, a.ruleId]));
  // 결정론과 크기(리포트 예산): 같은 입력이면 같은 바이트, 수십 KB 이하.
  assert.equal(JSON.stringify(precomputeWhatIf(wb)), JSON.stringify(pre));
  assert.ok(Buffer.byteLength(JSON.stringify(pre)) < 64 * 1024, `${Buffer.byteLength(JSON.stringify(pre))} bytes`);
  // 상한이 작으면 기술 묶음 조합도 잘리고 그 사실이 coverage에 남는다.
  const small = precomputeWhatIf(wb, { limit: 10 });
  assert.equal(small.coverage.included, 10);
  assert.equal(small.coverage.techniqueCombinationsComplete, false);
  assert.equal(small.coverage.componentPairsIncluded, 0);
});

test('구성 요소 40개의 사전 계산은 2초·조합표 64KB 미만이다', (t) => {
  const files = {};
  for (let i = 0; i < 40; i++) files[`.claude/agents/a${i}.md`] = `---\nname: a${i}\ndescription: reviewer ${i}\nmodel: sonnet\n---\nbody\n`;
  const p = setup(t, files);
  const { wb } = baseOf(p.project, { configDir: p.configDir });
  const t0 = performance.now();
  const pre = precomputeWhatIf(wb);
  const ms = performance.now() - t0;
  assert.equal(pre.options.components.length, 40);
  assert.equal(pre.coverage.included, WHATIF_COMBINATION_LIMIT);
  assert.ok(ms < 2000, `${ms}ms`);
  const bytes = Buffer.byteLength(JSON.stringify(pre));
  assert.ok(bytes < 64 * 1024, `${bytes} bytes`);
});

test('CLI whatif: --list, 조합 재계산, 잘못된 ID는 사용법 오류이며 아무 파일도 쓰지 않는다', (t) => {
  const p = setup(t, { '.claude/settings.json': JSON.stringify({ permissions: { allow: ['Bash(npm test)'] } }) });
  const run = (...args) => engine(['whatif', '--project', p.project, '--json', ...args], { configDir: p.configDir });
  const list = run('--list');
  assert.equal(list.code, 0, list.stderr);
  assert.equal(list.json.techniques.length, 6);
  const settings = list.json.components.find((c) => c.kind === 'settings');
  const r = run('--add', 'permissions-deny,sandbox', '--remove', settings.componentId);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(r.json.applied, { add: ['permissions-deny', 'sandbox'], remove: [settings.componentId] });
  const sb = r.json.combined.axes.find((a) => a.axis === 'safety_boundary');
  assert.deepEqual([sb.virtual.level, sb.virtual.ruleId, sb.changed], [4, 'SB-L4-51', true]);
  assert.equal(r.json.singles.length, 3);
  assert.equal(run('--add', 'nope').code, 2);
  assert.equal(run('--remove', 'c_000000000000').code, 2);
  assert.equal(run().code, 2);
  assert.ok(!existsSync(path.join(p.project, '.harness-lens')), '결과 디렉터리를 만들지 않는다');
});

test('prepare가 조합표를 run에 쓰고 finalize가 스냅샷 폴더로 옮긴다. 압축 인벤토리(LLM 입력)에는 넣지 않는다', (t) => {
  const p = makeProject('harness-before');
  t.after(p.cleanup);
  const r = analyze({ project: p.project, out: p.out, now: '2026-11-30T09:00:00Z', interpretation: exampleInterpretation('harness-before') });
  assert.equal(r.fin.code, 0, r.fin.stdout);
  const runPath = path.dirname(r.prep.json.compactInventoryPath);
  const table = readJson(path.join(runPath, 'whatif.json'));
  assert.deepEqual([table.rubricVersion, table.catalogVersion], [RUBRIC_VERSION, TECHNIQUE_CATALOG.catalogVersion]);
  assert.deepEqual(readJson(path.join(p.out, 'snapshots', r.fin.json.snapshotId, 'whatif.json')), table);
  assert.doesNotMatch(readFileSync(r.prep.json.compactInventoryPath, 'utf8'), /stop-verify-hook|whatIf|combinations/);
  assert.doesNotMatch(JSON.stringify(readJson(r.fin.json.analysisPath)), /stop-verify-hook/);
  // 조합표의 현재 결과는 분석의 축과 같다.
  const analysis = readJson(r.fin.json.analysisPath);
  assert.deepEqual(table.outcomes[table.current].axes.map((a) => [a[0], a[1]]), analysis.engine.axes.map((a) => [a.level, a.source.ruleId]));
});
