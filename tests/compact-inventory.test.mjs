// 압축 인벤토리 생략 규칙과 예산(engine-cli.md §4.4, §12; 대상 프로젝트 A 결함 #8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { compactInventory } from '../engine/src/cli.mjs';
import { engine, makeProject, readJson } from './helpers.mjs';

const NOW = '2026-11-27T09:00:00Z';
const tokens = (text) => Math.ceil(Buffer.byteLength(text, 'utf8') / 4);

// 공개한 행 접기 복원 규칙(engine-cli.md §12 `object_rows`): compaction.rows[경로]의 열 순서로 행을 객체로 되돌린다.
// 행에 없거나 null인 열은 키를 만들지 않는다(생략 규칙상 없는 키 = null·빈 배열).
function expandRows(compact) {
  for (const [name, columns] of Object.entries(compact.compaction?.rows ?? {})) {
    const keys = name.split('.');
    const parent = keys.slice(0, -1).reduce((o, k) => o[k], compact);
    const last = keys.at(-1);
    parent[last] = parent[last].map((row) => Object.fromEntries(columns.map((k, i) => [k, row[i]]).filter(([, v]) => v !== undefined && v !== null)));
  }
  return compact;
}

function hasNullOrEmpty(v) {
  if (Array.isArray(v)) return v.some(hasNullOrEmpty);
  if (!v || typeof v !== 'object') return false;
  return Object.values(v).some((x) => x === null || (Array.isArray(x) && x.length === 0) || hasNullOrEmpty(x));
}

test('압축 인벤토리: contentHash와 null·빈 배열 키를 빼고, 예산 안이면 fact를 그대로 둔다', (t) => {
  const p = makeProject('harness-after');
  t.after(p.cleanup);
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', NOW, '--json', '--no-sessions']);
  assert.equal(prep.code, 0, prep.stderr);
  const compact = readJson(prep.json.compactInventoryPath);
  const draft = readJson(path.join(path.dirname(prep.json.compactInventoryPath), 'draft.json'));
  assert.ok(compact.engine.inventory.components.every((c) => !('contentHash' in c)));
  assert.ok(draft.engine.inventory.components.every((c) => c.contentHash), '스냅샷(draft)에는 그대로 남는다');
  assert.equal(hasNullOrEmpty(compact), false);
  assert.deepEqual(compact.compaction, { omitted: ['contentHash', 'ruleHashes', 'builtin_component_attributes', 'meta.engineInfo.collectorVersions', 'null_and_empty_array_keys'], omittedFacts: 0 });
  assert.ok(draft.meta.engineInfo.collectorVersions.hook, '비교용 수집 규칙 버전은 스냅샷에만 남는다');
  assert.equal(compact.meta.engineInfo.collectorVersions, undefined);
  assert.equal(compact.engine.evidence.length, draft.engine.evidence.length);
  assert.ok(compact.engine.evidence.every((e) => e.fact));
  assert.ok(prep.json.estimatedInventoryTokens <= 6000);
});

// 근거가 많은 하네스(대상 프로젝트 A 규모)를 흉내 낸 초안.
function bigDraft(perAxis, factBytes) {
  const axesIds = ['spec_clarity', 'execution_stability', 'safety_boundary'];
  const evidence = [];
  let n = 0;
  for (const axis of axesIds) {
    for (let i = 0; i < perAxis; i++) {
      const lvl = i % 4;
      evidence.push({
        id: `ev_${String(n++).padStart(12, '0')}`, componentId: 'c_000000000001', path: 'CLAUDE.md', line: i + 1, keyPath: null,
        fact: `${axis} ${i} ${'가'.repeat(factBytes)}`, mechanism: 'instruction', primaryAxis: axis, secondaryAxes: [],
        ruleIds: [`${axis === 'spec_clarity' ? 'SC' : axis === 'execution_stability' ? 'ES' : 'SB'}-L${lvl}-0${i % 3}`], void: null, levelCap: null,
      });
    }
  }
  const axes = axesIds.map((axis) => ({ axis, level: 3, source: { ruleId: evidence.find((e) => e.primaryAxis === axis && e.ruleIds[0].includes('-L3-')).ruleIds[0], evidenceIds: [], capRuleIds: [] } }));
  return {
    draft: {
      schemaVersion: '0.1', rubricVersion: '0.3', meta: { snapshotId: 'x' },
      engine: {
        inventory: { components: [{ id: 'c_000000000001', kind: 'claude_md', name: 'CLAUDE.md', contentHash: `sha256:${'0'.repeat(64)}`, attributes: { a: null } }], sources: [] },
        evidence, axes, tensionCandidates: [], sessions: { status: 'disabled', contextPerTurn: null, tokens: null }, comparison: null, limitations: [],
        selfCost: { componentId: 'c_000000000001', alwaysLoadedTokens: { value: 1 } },
      },
    },
    evidence,
  };
}

test('압축 인벤토리: 예산을 넘으면 근거 fact를 축별 상위 N개로 줄여 6,000토큰 안에 넣는다(결정론)', () => {
  const { draft } = bigDraft(20, 120);
  const text = compactInventory(draft, []);
  assert.equal(text, compactInventory(draft, []), '같은 입력이면 같은 결과');
  assert.ok(tokens(text) <= 5400, `${tokens(text)}: 10% 여유 목표`);
  const c = expandRows(JSON.parse(text));
  const N = c.compaction.factLimitPerAxis;
  assert.ok(N >= 1 && N < 20);
  assert.equal(c.engine.evidence.length, 60, '근거는 빠지지 않고 fact만 생략한다');
  for (const axis of ['spec_clarity', 'execution_stability', 'safety_boundary']) {
    const list = c.engine.evidence.filter((e) => e.primaryAxis === axis);
    const kept = list.filter((e) => e.fact);
    assert.equal(kept.length, N, axis);
    // 축 수준을 정한 규칙의 근거가 먼저 남는다.
    const decisive = draft.engine.axes.find((a) => a.axis === axis).source.ruleId;
    assert.ok(kept.some((e) => e.ruleIds.includes(decisive)));
    assert.ok(list.every((e) => e.id && e.path && e.ruleIds.length), 'ID·경로·규칙은 남는다');
  }
  assert.equal(c.compaction.omittedFacts, 60 - 3 * N);
  // 자르지 않으면 예산을 넘는 입력이다(자르기가 실제로 필요했다).
  const full = expandRows(JSON.parse(text));
  const facts = new Map(draft.engine.evidence.map((e) => [e.id, e.fact]));
  full.engine.evidence.forEach((e) => { e.fact = facts.get(e.id); });
  assert.ok(tokens(`${JSON.stringify(full)}\n`) > 6000);
});

test('N1: 커진 인벤토리의 중복 경로·read 출처를 복원 가능하게 압축해 추가 데이터 여유를 확보한다', () => {
  const { draft } = bigDraft(20, 120);
  const comp = draft.engine.inventory.components[0];
  comp.origin = 'project_shared';
  comp.paths = ['.claude/skills/project-with-long-name/requirements/SKILL.md', '.claude/helpers/other.mjs'];
  comp.name = comp.paths[0];
  draft.engine.inventory.components.push({ id: 'c_plugin', kind: 'harness_lens', origin: 'plugin', paths: ['harness-lens/SKILL.md'], attributes: {} });
  draft.engine.inventory.sources = [
    { path: comp.paths[0], origin: comp.origin, status: 'read' },
    { path: comp.paths[0], origin: 'user', status: 'out_of_scope', reason: 'user_scope_not_collected' },
    { path: '.claude/helpers/unlisted.mjs', origin: comp.origin, status: 'read' },
  ];
  draft.engine.evidence.forEach((e) => { e.path = comp.paths[0]; });
  draft.engine.evidence[0].path = comp.paths[1];
  draft.engine.evidence[1].path = '.claude/helpers/unlisted.mjs';
  draft.engine.sessions.axisMetrics = [{ metricId: 'test_metric', value: 0.4, sampleSize: 24, models: 'm'.repeat(7500) }];
  const original = structuredClone(draft);
  const text = compactInventory(draft, []);
  const compact = expandRows(JSON.parse(text));
  assert.ok(compact.compaction.omitted.includes('evidence_path_equal_first_component_path'));
  assert.equal(text, compactInventory(draft, []), '추가 압축도 결정론적');
  assert.ok(compact.compaction.omitted.includes('read_sources_in_components'));
  assert.ok(tokens(text) <= 5400, `${tokens(text)}`);
  const restored = compact.engine.evidence.map((e) => ({ ...e, path: e.path ?? compact.engine.inventory.components.find((c) => c.id === e.componentId).paths[0] }));
  assert.deepEqual(restored.map((e) => [e.id, e.path, e.ruleIds]), original.engine.evidence.map((e) => [e.id, e.path, e.ruleIds]));
  assert.deepEqual(compact.engine.inventory.sources, original.engine.inventory.sources.slice(1), '다른 출처·미등록 경로는 유지');
  const restoredSources = compact.compaction.readSourceRefs.map(([ci, pi]) => {
    const c = compact.engine.inventory.components[ci];
    return { path: c.paths[pi], origin: c.origin, status: 'read' };
  });
  assert.deepEqual(restoredSources, original.engine.inventory.sources.slice(0, 1), '실제 생략한 출처만 복원하며 가상 plugin 경로는 포함하지 않는다');
  assert.deepEqual(compact.engine.sessions.axisMetrics, original.engine.sessions.axisMetrics);
  assert.deepEqual(draft, original, '추가 압축은 원본 전체를 보존');
  // 최종 단계에 이미 도달한 뒤에도 300토큰의 데이터 증가를 상한 안에서 수용한다.
  draft.engine.sessions.axisMetrics.push({ metricId: 'growth', value: 'x'.repeat(1200), sampleSize: 30 });
  assert.ok(tokens(compactInventory(draft, [])) <= 6000);
  assert.deepEqual(original.engine.evidence, draft.engine.evidence, '원본 근거 보존');
});

test('검수 권고: 5,400~6,000토큰 구간은 무손실 중복 제거를 먼저 하여 fact 전부를 유지한다', () => {
  const { draft } = bigDraft(10, 30);
  const comp = draft.engine.inventory.components[0];
  comp.paths = ['.claude/skills/long-project-name/requirements-and-acceptance-checks/SKILL.md'];
  comp.name = comp.paths[0];
  draft.engine.evidence.forEach((e) => { e.path = comp.paths[0]; });
  const base = compactInventory(draft, []);
  assert.equal(expandRows(JSON.parse(base)).compaction.omittedFacts, 0);
  draft.meta.padding = 'x'.repeat((5700 - tokens(base)) * 4);
  const uncompressedSize = tokens(JSON.stringify({ ...expandRows(JSON.parse(base)), meta: draft.meta }));
  assert.ok(uncompressedSize > 5400 && uncompressedSize < 6000, `${uncompressedSize}`);
  const text = compactInventory(draft, []);
  const c = expandRows(JSON.parse(text));
  assert.ok(tokens(text) <= 5400, `${tokens(text)}`);
  assert.equal(c.compaction.omittedFacts, 0);
  assert.deepEqual(c.engine.evidence.map((e) => e.fact), draft.engine.evidence.map((e) => e.fact));
  assert.ok(c.compaction.omitted.includes('evidence_path_equal_first_component_path'));
  assert.ok(!c.compaction.omitted.includes('descriptive_component_attributes'));
});

test('실측 요약이 커 fact 최소치로도 넘으면 설명 속성·재구성 가능한 중복만 생략한다', () => {
  const { draft } = bigDraft(4, 40);
  const comp = draft.engine.inventory.components[0];
  comp.paths = ['CLAUDE.md'];
  comp.attributes = { description: '설명'.repeat(5000), command: 'npm test', headings: ['title'], active: false };
  draft.engine.axes.forEach((a) => { a.source.evidenceIds = draft.engine.evidence.filter((e) => e.primaryAxis === a.axis).map((e) => e.id); });
  draft.engine.sessions.axisMetrics = [{ metricId: 'example_metric', value: 0.4, sampleSize: 24 }];
  const original = structuredClone(draft);
  const text = compactInventory(draft, []);
  const compact = expandRows(JSON.parse(text));
  assert.ok(tokens(text) <= 6000);
  assert.ok(compact.compaction.omitted.includes('descriptive_component_attributes'));
  assert.equal(compact.engine.inventory.components[0].name, undefined);
  assert.deepEqual(compact.engine.inventory.components[0].attributes, { active: false });
  assert.ok(compact.engine.axes.every((a) => !('evidenceIds' in a.source)));
  assert.deepEqual(compact.engine.sessions.axisMetrics, original.engine.sessions.axisMetrics);
  assert.deepEqual(compact.engine.evidence.map((e) => e.id), original.engine.evidence.map((e) => e.id));
  assert.deepEqual(draft, original, '정식 인벤토리·스냅샷은 바꾸지 않는다');
});

test('N1: 비교 중복·세션 참고 집계를 줄인 마지막 단계도 예산 검사, 필수 데이터는 보존', () => {
  const { draft } = bigDraft(4, 40);
  const c = draft.engine.inventory.components[0];
  c.paths = ['CLAUDE.md']; c.name = 'CLAUDE.md';
  draft.engine.comparison = { componentChanges: [{ componentId: c.id, changeId: 'ch_1', change: 'modified', name: c.name, paths: c.paths }] };
  draft.engine.sessions.tokens = { total: { freshInput: 7 }, byLocation: 'x'.repeat(30000) };
  draft.engine.sessions.contextPerTurn = { description: 'x'.repeat(30000) };
  draft.engine.sessions.axisMetrics = [{ metricId: 'real_metric', value: 0.4, sampleSize: 24 }];
  const text = compactInventory(draft, []);
  const compact = expandRows(JSON.parse(text));
  assert.ok(tokens(text) <= 6000);
  assert.ok(compact.compaction.omitted.includes('sessions.tokens'));
  assert.ok(compact.compaction.omitted.includes('sessions.contextPerTurn'));
  assert.deepEqual(compact.engine.sessions.axisMetrics, draft.engine.sessions.axisMetrics);
  assert.deepEqual(compact.engine.comparison.componentChanges[0], { componentId: c.id, changeId: 'ch_1', change: 'modified' });
  draft.meta.irreducible = 'x'.repeat(30000);
  assert.throws(() => compactInventory(draft, []), /6,000토큰 상한/);
});

test('검수 권고: 마지막 단계가 6,000 상한 안이면 5,400 목표를 넘어도 세션 참고 집계를 생략하지 않는다', () => {
  const { draft } = bigDraft(4, 40);
  const comp = draft.engine.inventory.components[0];
  comp.paths = ['CLAUDE.md'];
  comp.attributes = { description: '설명'.repeat(5000), active: false };
  draft.engine.sessions.tokens = { total: { freshInput: 7 }, note: '' };
  const base = tokens(compactInventory(draft, []));
  draft.engine.sessions.tokens.note = 'x'.repeat((5700 - base) * 4);
  const text = compactInventory(draft, []);
  const c = expandRows(JSON.parse(text));
  assert.ok(tokens(text) > 5400 && tokens(text) <= 6000, `${tokens(text)}`);
  assert.ok(c.compaction.omitted.includes('descriptive_component_attributes'));
  assert.ok(!c.compaction.omitted.some((x) => x.startsWith('sessions.')));
  assert.deepEqual(c.engine.sessions.tokens, draft.engine.sessions.tokens);
});

test('안정화: 무손실 생략으로도 목표를 넘으면 fact를 줄이기 전에 객체 배열을 열 이름 한 번의 행으로 접는다', () => {
  const { draft } = bigDraft(35, 15);
  draft.engine.sessions.axisMetrics = [{ axis: 'spec_clarity', metricId: 'm1', value: 0.25, unit: 'ratio', sampleSize: 24, sinceConfig: true }, { axis: 'safety_boundary', metricId: 'm2', value: 0, unit: 'ratio', sampleSize: 3 }];
  draft.engine.limitations = [{ code: 'example_limit', message: '예시 한계' }];
  const original = structuredClone(draft);
  const text = compactInventory(draft, []);
  assert.equal(text, compactInventory(draft, []), '행 접기도 결정론적');
  const raw = JSON.parse(text);
  assert.ok(tokens(text) <= 5400, `${tokens(text)}`);
  assert.ok(raw.compaction.omitted.includes('object_rows'));
  assert.equal(raw.compaction.omittedFacts, 0, '행 접기로 목표 안에 들면 fact를 하나도 생략하지 않는다');
  assert.deepEqual(raw.compaction.rows['engine.evidence'].slice(0, 5), ['id', 'componentId', 'primaryAxis', 'mechanism', 'ruleIds']);
  assert.ok(raw.engine.evidence.every(Array.isArray));
  assert.ok(raw.engine.evidence.every((r) => r.at(-1) !== null), '행 끝의 빈 값은 잘라 둔다');
  const c = expandRows(JSON.parse(text));
  // 복원하면 근거 ID·규칙·fact·실측 수치가 원본과 같다.
  assert.deepEqual(c.engine.evidence.map((e) => [e.id, e.componentId, e.primaryAxis, e.mechanism, e.ruleIds, e.fact, e.line]),
    original.engine.evidence.map((e) => [e.id, e.componentId, e.primaryAxis, e.mechanism, e.ruleIds, e.fact, e.line]));
  assert.deepEqual(c.engine.sessions.axisMetrics, original.engine.sessions.axisMetrics);
  assert.deepEqual(c.engine.limitations, original.engine.limitations);
  assert.deepEqual(c.engine.axes.map((a) => [a.axis, a.level, a.source.ruleId]), original.engine.axes.map((a) => [a.axis, a.level, a.source.ruleId]));
  // 행으로 접지 않았다면 목표를 넘었다(접기가 실제로 필요했다).
  delete c.compaction.rows;
  assert.ok(tokens(`${JSON.stringify(c)}\n`) > 5400);
  assert.deepEqual(draft, original, '정식 인벤토리·스냅샷은 바꾸지 않는다');
});
