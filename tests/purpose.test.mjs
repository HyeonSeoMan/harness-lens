// 프로젝트 목적 프로필(engine-cli.md §4.11, 설계 docs/ideas/project-purpose-profile.md):
// 후보 파일명, 초안 검증, 확정·이력, 스냅샷 purposeRef, 근거 문서 변화, 연결표·상태 표지, 점수 금지.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { analyze, engine, exampleInterpretation, makeProject, readJson, readTree } from './helpers.mjs';
import {
  MARKER_KINDS, PURPOSE_ITEMS, PURPOSE_MAP, PURPOSE_MAP_VERSION, adoption, purposeCompactRows, purposeMarkers,
} from '../engine/src/purpose.mjs';
import { AXES, RUBRIC_VERSION } from '../engine/src/constants.mjs';
import { diffAnalyses } from '../engine/src/diff.mjs';
import { runSemanticChecks } from '../engine/src/checks.mjs';

const NOW = '2026-11-30T09:00:00Z';
const DOC_SENTINEL = 'PURPOSE_DOC_SENTINEL_9c1e';
const SUMMARY_SENTINEL = 'SUMMARYSENTINEL';

// 목적 문서 PRD.md(30줄)와 docs/policy.md를 둔 프로젝트. 문서 줄에는 원문 누출 검사용 표지를 넣는다.
function purposeProject() {
  const p = makeProject('harness-before');
  const prd = Array.from({ length: 30 }, (_, i) => `${i + 1}행: 이 문장은 목적 문서 본문이다 ${DOC_SENTINEL}`);
  prd[4] = '신뢰성: 결함을 막는 것이 속도보다 우선한다';
  writeFileSync(path.join(p.project, 'PRD.md'), `${prd.join('\n')}\n`);
  mkdirSync(path.join(p.project, 'docs'), { recursive: true });
  writeFileSync(path.join(p.project, 'docs', 'policy.md'), `# 정책\n파괴적 명령은 사람이 승인한다 ${DOC_SENTINEL}\n`);
  return p;
}

const draftPath = (p) => path.join(p.out, 'purpose', 'draft.json');
const profilePath = (p) => path.join(p.out, 'purpose', 'profile.json');
const ev = (over = {}) => ({ path: 'PRD.md', lines: [5, 6], summary: `결함 방지를 속도보다 앞에 둔다고 적었다 ${SUMMARY_SENTINEL}`, ...over });

function validDraft(over = {}) {
  return {
    purposeSchemaVersion: '0.1',
    purposeMapVersion: PURPOSE_MAP_VERSION,
    rubricVersion: RUBRIC_VERSION,
    status: 'draft',
    transmissionNotice: 'acknowledged',
    sources: [{ path: 'PRD.md', selectedBy: 'user' }, { path: 'docs/policy.md', selectedBy: 'user' }],
    items: [
      { id: 'reliability', stance: 'prioritized', basis: 'document', review: 'accepted', evidence: [ev()] },
      { id: 'speed', stance: 'accepted_tradeoff', basis: 'inferred', review: 'accepted', reason: '속도를 우선한다는 문장은 없고 신뢰성을 앞에 둔다', evidence: [ev()] },
      { id: 'safety', stance: 'prioritized', basis: 'document', review: 'edited', evidence: [{ path: 'docs/policy.md', lines: [2, 2], summary: '위험 명령에 사람 승인을 요구한다' }] },
      { id: 'cost', stance: 'prioritized', basis: 'inferred', review: 'rejected', reason: '근거가 약하다', evidence: [ev({ lines: [1, 3] })] },
    ],
    notes: [{ text: '오프라인에서 열리는 리포트', basis: 'user', evidence: [] }],
    notices: [],
    ...over,
  };
}

const prepare = (p) => engine(['purpose-prepare', '--project', p.project, '--out', p.out, '--json']);
const finalize = (p, ...extra) => engine(['purpose-finalize', '--project', p.project, '--out', p.out, '--now', NOW, '--json', ...extra]);
function writeDraft(p, doc) {
  mkdirSync(path.dirname(draftPath(p)), { recursive: true });
  writeFileSync(draftPath(p), JSON.stringify(doc));
}

test('purpose-prepare는 후보 파일명만 내고(내용 미열람) 골격·고지 필요 여부를 알린다', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  writeFileSync(path.join(p.project, '.env.plan.md'), 'x');
  mkdirSync(path.join(p.project, 'node_modules', 'pkg'), { recursive: true });
  writeFileSync(path.join(p.project, 'node_modules', 'pkg', 'README.md'), 'x');
  symlinkSync(path.join(p.project, 'PRD.md'), path.join(p.project, 'linked-spec.md'));
  for (let i = 0; i < 25; i++) writeFileSync(path.join(p.project, 'docs', `plan-${String(i).padStart(2, '0')}.md`), 'x');
  const r = prepare(p);
  assert.equal(r.code, 0, r.stderr);
  const paths = r.json.candidates.map((c) => c.path);
  assert.equal(paths[0], 'PRD.md', '얕은 경로 먼저');
  assert.equal(paths.length, 20);
  assert.equal(r.json.candidatesTruncated, true);
  assert.ok(!paths.some((x) => x.includes('node_modules') || x.includes('.env') || x === 'linked-spec.md'));
  assert.ok(!r.stdout.includes(DOC_SENTINEL), '문서 내용을 출력하지 않는다');
  assert.deepEqual(r.json.items.map((x) => x.id), ['speed', 'reliability', 'spec_fidelity', 'cost', 'autonomy', 'safety']);
  assert.deepEqual(Object.keys(r.json.stances), ['prioritized', 'accepted_tradeoff', 'unstated']);
  assert.equal(r.json.maxSources, 3);
  assert.equal(r.json.transmissionNotice.required, true);
  assert.match(r.json.transmissionNotice.message, /LLM 제공자에게 전달/);
  const tpl = readJson(r.json.templatePath);
  assert.equal(tpl.status, 'draft');
  assert.equal(tpl.transmissionNotice, 'pending');
  assert.equal(existsSync(r.json.draftPath), false, 'draft.json은 LLM이 쓴다');
});

test('purpose-finalize는 잘못된 초안을 거부하고 프로필을 쓰지 않는다(P-*)', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  assert.equal(prepare(p).code, 0);
  const base = validDraft();
  const cases = [
    ['P-SCHEMA', { items: [{ ...base.items[0], id: 'happiness' }] }],
    ['P-SCHEMA', { items: [{ ...base.items[0], weight: 3 }] }],
    ['P-SCHEMA', { items: [{ ...base.items[0], stance: 'unstated' }] }],
    ['P-SCHEMA', { sources: [...base.sources, { path: 'a.md', selectedBy: 'user' }, { path: 'b.md', selectedBy: 'user' }] }],
    ['P-SCHEMA', { sources: [{ path: '../outside.md', selectedBy: 'user' }] }],
    ['P-BASIS', { items: [{ ...base.items[0], evidence: [] }] }],
    ['P-BASIS', { items: [{ ...base.items[1], reason: undefined }] }],
    ['P-BASIS', { items: [{ ...base.items[0], review: 'added' }] }],
    ['P-ITEM-UNIQUE', { items: [base.items[0], base.items[0]] }],
    ['P-EVIDENCE', { items: [{ ...base.items[0], evidence: [ev({ lines: [1, 21] })] }] }],
    ['P-EVIDENCE', { items: [{ ...base.items[0], evidence: [ev({ lines: [29, 31] })] }] }],
    ['P-EVIDENCE', { items: [{ ...base.items[0], evidence: [ev({ path: 'README.md' })] }] }],
    ['P-NO-QUOTE', { items: [{ ...base.items[0], evidence: [ev({ summary: '신뢰성: 결함을 막는 것이 속도보다 우선한다' })] }] }],
    ['P-NO-QUOTE', { items: [{ ...base.items[1], reason: '신뢰성: 결함을 막는 것이 속도보다 우선한다' }] }],
    ['P-NO-QUOTE', { notes: [{ text: '신뢰성: 결함을 막는 것이 속도보다 우선한다', basis: 'document', evidence: [ev()] }] }],
    ['P-SOURCES', { transmissionNotice: 'pending' }],
    ['P-SOURCES', { sources: [{ path: 'missing.md', selectedBy: 'user' }], items: [], notes: [] }],
    ['P-SOURCES', { sources: [{ path: '.harness-lens/x.md', selectedBy: 'user' }], items: [], notes: [] }],
    ['P-SECRET', { notes: [{ text: 'token: abcdefghijklmnop1234', basis: 'user', evidence: [] }] }],
    ['P-VERSION', { purposeMapVersion: '9.9' }],
    ['P-STATUS', { status: 'confirmed' }],
  ];
  for (const [checkId, over] of cases) {
    writeDraft(p, validDraft(over));
    const r = finalize(p, '--confirm');
    assert.equal(r.code, 30, `${checkId}: ${JSON.stringify(over).slice(0, 80)} → ${r.stdout}`);
    assert.ok(r.json.checks.some((c) => c.checkId === checkId && c.status === 'fail'), `${checkId} 실패가 있어야 한다: ${r.stdout}`);
    assert.equal(existsSync(profilePath(p)), false);
  }
});

test('문서 전송 고지는 사용자 입력 전용 확정이나 깨진 프로필로 생략하지 않는다', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  assert.equal(prepare(p).json.transmissionNotice.required, true);
  writeDraft(p, validDraft({ sources: [], transmissionNotice: 'pending', items: [
    { id: 'speed', stance: 'prioritized', basis: 'user', review: 'added', evidence: [] },
  ], notes: [], notices: ['no_purpose_documents'] }));
  assert.equal(finalize(p, '--confirm').code, 0);
  assert.equal(prepare(p).json.transmissionNotice.required, true, '문서 없이 확정했어도 첫 문서 전송 동의가 필요하다');
  writeDraft(p, validDraft());
  assert.equal(finalize(p, '--confirm').code, 0);
  assert.equal(prepare(p).json.transmissionNotice.required, false, '정상 확정본의 동의는 재사용한다');
  const profile = readJson(profilePath(p));
  for (const broken of ['{', JSON.stringify({ transmissionNotice: 'acknowledged' }), JSON.stringify({ ...profile, status: 'draft' })]) {
    writeFileSync(profilePath(p), broken);
    assert.equal(prepare(p).json.transmissionNotice.required, true, '깨진 프로필은 동의 이력이 아니다');
  }
});

test('확정은 --confirm일 때만 기록하고, rangeHash·확정 시각·확정 방식을 붙이며 이전 확정본은 이력으로 옮긴다', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  const before = readTree(p.project);
  assert.equal(prepare(p).code, 0);
  writeDraft(p, validDraft());
  const dry = finalize(p);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.json.status, 'valid');
  assert.equal(existsSync(profilePath(p)), false, '--confirm 없이는 쓰지 않는다');
  assert.deepEqual(dry.json.items.map((x) => [x.id, x.adopted]), [['reliability', true], ['speed', true], ['safety', true], ['cost', false]]);

  const r = finalize(p, '--confirm');
  assert.equal(r.code, 0, r.stdout);
  const prof = readJson(profilePath(p));
  assert.equal(prof.status, 'confirmed');
  assert.equal(prof.confirmedAt, NOW);
  assert.equal(prof.confirmation, 'chat_approval_recorded_by_agent');
  assert.deepEqual(prof.items.map((x) => x.id), ['speed', 'reliability', 'cost', 'safety'], '고정 순서로 저장');
  assert.ok(prof.items.every((it) => it.evidence.every((e) => /^sha256:[0-9a-f]{64}$/.test(e.rangeHash))));
  assert.equal(r.json.profileHash.startsWith('sha256:'), true);
  assert.equal(r.json.previousProfilePath, null);

  writeDraft(p, validDraft({ items: [validDraft().items[0]] }));
  const again = engine(['purpose-finalize', '--project', p.project, '--out', p.out, '--now', '2026-12-01T00:00:00Z', '--json', '--confirm']);
  assert.equal(again.code, 0, again.stdout);
  assert.ok(again.json.previousProfilePath.includes(path.join('purpose', 'history', '20261130T090000Z-')));
  assert.deepEqual(readJson(again.json.previousProfilePath), prof);
  assert.equal(readTree(p.project), before, '분석 대상 파일을 바꾸지 않는다(Read Only)');
});

test('분석 스냅샷에는 purposeRef만 남고, 압축 인벤토리에는 표지 요약 행만 들어간다(문서 원문·요약 없음)', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  assert.equal(prepare(p).code, 0);
  writeDraft(p, validDraft());
  const conf = finalize(p, '--confirm');
  assert.equal(conf.code, 0);
  const r = analyze({ project: p.project, out: p.out, now: '2026-11-30T10:00:00Z', interpretation: exampleInterpretation('harness-before'), extra: ['--no-sessions'] });
  assert.equal(r.fin.code, 0, r.fin.stdout);
  const snap = readJson(r.fin.json.analysisPath);
  assert.deepEqual(snap.meta.purposeRef, { profileHash: conf.json.profileHash, confirmedAt: NOW, purposeMapVersion: PURPOSE_MAP_VERSION, changedEvidence: [] });
  const snapText = readFileSync(r.fin.json.analysisPath, 'utf8');
  assert.ok(!snapText.includes(DOC_SENTINEL) && !snapText.includes(SUMMARY_SENTINEL) && !snapText.includes('PRD.md'), '스냅샷에 문서 원문·요약·경로를 싣지 않는다');
  // 리포트는 해시로 찾은 프로필의 경로·줄·한 줄 요약과 다시 계산한 표지를 싣는다. 문서 원문은 없다.
  const html = readFileSync(r.fin.json.reportPath, 'utf8');
  assert.ok(!html.includes(DOC_SENTINEL));
  const data = JSON.parse(/<script type="application\/json" id="hl-data">(.*)<\/script>/.exec(html)[1]);
  assert.deepEqual(data.purpose.ref, snap.meta.purposeRef);
  assert.equal(data.purpose.profile.confirmation, 'chat_approval_recorded_by_agent');
  assert.deepEqual(data.purpose.profile.sources, ['PRD.md', 'docs/policy.md']);
  assert.ok(!JSON.stringify(data.purpose).includes('rangeHash'));
  assert.deepEqual(data.purpose.markers, purposeMarkers(readJson(profilePath(p)), snap), '같은 입력 → 같은 표지');
  // 프로필이 이력으로 밀려나도 스냅샷이 쓴 프로필을 찾는다.
  writeDraft(p, validDraft({ items: [validDraft().items[2]] }));
  assert.equal(engine(['purpose-finalize', '--project', p.project, '--out', p.out, '--now', '2026-12-01T00:00:00Z', '--json', '--confirm']).code, 0);
  const re = engine(['render', '--project', p.project, '--out', p.out, '--snapshot', r.fin.json.snapshotId, '--json']);
  assert.equal(re.code, 0, re.stdout);
  const again = JSON.parse(/<script type="application\/json" id="hl-data">(.*)<\/script>/.exec(readFileSync(re.json.reportPath, 'utf8'))[1]);
  assert.deepEqual(again.purpose, data.purpose);
  const compact = readFileSync(r.prep.json.compactInventoryPath, 'utf8');
  assert.ok(!compact.includes(DOC_SENTINEL) && !compact.includes(SUMMARY_SENTINEL) && !compact.includes('PRD.md'));
  const purpose = JSON.parse(compact).purpose;
  assert.equal(purpose.purposeMapVersion, PURPOSE_MAP_VERSION);
  assert.ok(purpose.rows.length > 0);
  assert.ok(purpose.rows.every((row) => ['reliability', 'speed', 'safety'].includes(row[0])), 'rejected 항목(cost)은 대입하지 않는다');
  assert.ok(!purpose.rows.some((row) => row[3] === 'measured_status'));
});

test('근거 줄 범위가 바뀌면 "근거 문서 바뀜"을 경로·줄로만 남기고 프로필은 그대로 쓴다', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  assert.equal(prepare(p).code, 0);
  writeDraft(p, validDraft());
  assert.equal(finalize(p, '--confirm').code, 0);
  const prd = readFileSync(path.join(p.project, 'PRD.md'), 'utf8').replace('신뢰성: 결함을', '신뢰성: 결함을 반드시');
  writeFileSync(path.join(p.project, 'PRD.md'), prd);
  writeFileSync(path.join(p.project, 'docs', 'policy.md'), '# 정책\n');
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', NOW, '--no-sessions', '--json']);
  assert.equal(prep.code, 0, prep.stderr);
  const draft = readJson(path.join(path.dirname(prep.json.compactInventoryPath), 'draft.json'));
  assert.deepEqual(draft.meta.purposeRef.changedEvidence, [
    { path: 'PRD.md', lines: [5, 6], status: 'changed' },
    { path: 'docs/policy.md', lines: [2, 2], status: 'missing' },
  ]);
  assert.ok(draft.engine.limitations.some((l) => l.code === 'purpose_evidence_changed'));
});

test('형식이 깨진 프로필은 대입하지 않고 한계로만 알린다', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  mkdirSync(path.join(p.out, 'purpose'), { recursive: true });
  writeFileSync(profilePath(p), JSON.stringify({ ...validDraft(), status: 'draft' }));
  const prep = engine(['prepare', '--project', p.project, '--out', p.out, '--now', NOW, '--no-sessions', '--json']);
  assert.equal(prep.code, 0, prep.stderr);
  const draft = readJson(path.join(path.dirname(prep.json.compactInventoryPath), 'draft.json'));
  assert.equal(draft.meta.purposeRef, undefined);
  assert.ok(draft.engine.limitations.some((l) => l.code === 'purpose_profile_invalid'));
});

// ---------- 연결표·상태 표지(결정론, 단위) ----------
const TRIGGER_AXES = {
  T1: ['verification_gate_strength', 'throughput'], T2: ['verification_gate_strength', 'cost_efficiency'],
  T3: ['autonomy', 'verification_gate_strength', 'safety_boundary'], T4: ['verification_gate_strength', 'safety_boundary', 'autonomy'],
  T5: ['autonomy', 'cost_efficiency', 'execution_stability'], T6: ['context_efficiency', 'spec_clarity'],
  T7: ['spec_clarity', 'context_efficiency'], T8: ['throughput', 'cost_efficiency'], T9: ['cost_efficiency', 'verification_gate_strength'],
  T10: ['context_efficiency', 'safety_boundary'], S1: ['context_efficiency', 'cost_efficiency'], S2: ['verification_gate_strength', 'execution_stability'],
  S3: ['safety_boundary', 'autonomy'],
};

test('연결표 v0.1: 목적마다 트리거 = 연결 축이 걸린 루브릭 §3 트리거 전부', () => {
  assert.deepEqual(Object.keys(PURPOSE_MAP), PURPOSE_ITEMS.map((x) => x.id));
  for (const [id, m] of Object.entries(PURPOSE_MAP)) {
    assert.ok(m.axes.every((a) => AXES.includes(a)));
    const expected = Object.entries(TRIGGER_AXES).filter(([, axes]) => axes.some((a) => m.axes.includes(a))).map(([t]) => t).sort();
    assert.deepEqual([...m.triggers].sort(), expected, id);
  }
});

function axis(name, over = {}) {
  return {
    axis: name, level: 2, levelStatus: 'assessed', source: { ruleId: 'XX-L2-01', evidenceIds: [], capRuleIds: [] },
    range: { min: 2, max: 2, reasonCodes: [] },
    maturity: { state: 'predicted', measurable: false, requirement: null, current: null, progress: null, blockedReason: 'needs_ci_pr_results' },
    measured: null, ...over,
  };
}
function syntheticAnalysis() {
  const axes = AXES.map((a) => axis(a));
  const set = (name, over) => { axes[AXES.indexOf(name)] = axis(name, over); };
  set('verification_gate_strength', { level: 4, source: { ruleId: 'VG-L4-51', evidenceIds: [], capRuleIds: [] } });
  set('execution_stability', { level: null, levelStatus: 'unknown', source: { ruleId: null, evidenceIds: [], capRuleIds: [] } });
  set('safety_boundary', { level: 0, source: { ruleId: 'SB-L0-00', evidenceIds: [], capRuleIds: [] } });
  set('throughput', {
    level: 4, source: { ruleId: 'TP-L4-51', evidenceIds: [], capRuleIds: [] },
    maturity: { state: 'measured', measurable: true, requirement: { unit: 'sessions', required: 20, heuristic: true }, current: 30, progress: 1, blockedReason: null },
    measured: { band: 2, bandRuleId: 'TP-M-01', heuristic: true, metrics: [{ metricId: 'turn_duration_p50_ms', value: 40000, unit: 'ms' }], predictedLevel: 4, deltaFromPredicted: -2, sampleSize: 30 },
  });
  return {
    rubricVersion: RUBRIC_VERSION,
    engine: {
      axes,
      tensionCandidates: [
        { tensionId: 'T1', kind: 'tension', axes: ['verification_gate_strength', 'throughput'], evidenceIds: ['ev_000000000001'] },
        { tensionId: 'S2', kind: 'synergy', axes: ['verification_gate_strength', 'execution_stability'], evidenceIds: ['ev_000000000002'] },
      ],
    },
  };
}
function confirmed(items) {
  return { ...validDraft({ items }), status: 'confirmed', confirmedAt: NOW, confirmation: 'chat_approval_recorded_by_agent' };
}

test('상태 표지: 판단 불가·구조 근거 없음·감수 가능 축 강제 구성·긴장·시너지·실측 상태를 결정론으로 붙인다', () => {
  const items = [
    { id: 'reliability', stance: 'prioritized', basis: 'document', review: 'accepted', evidence: [] },
    { id: 'speed', stance: 'accepted_tradeoff', basis: 'inferred', review: 'accepted', reason: 'r', evidence: [] },
    { id: 'safety', stance: 'prioritized', basis: 'user', review: 'added', evidence: [] },
    { id: 'autonomy', stance: 'prioritized', basis: 'inferred', review: 'rejected', reason: 'r', evidence: [] },
  ];
  const m = purposeMarkers(confirmed(items), syntheticAnalysis());
  assert.equal(m.available, true);
  assert.deepEqual(m.items.map((x) => [x.id, x.stance, x.adopted]), [
    ['speed', 'accepted_tradeoff', true], ['reliability', 'prioritized', true], ['spec_fidelity', 'unstated', false],
    ['cost', 'unstated', false], ['autonomy', 'prioritized', false], ['safety', 'prioritized', true],
  ]);
  const kinds = (id) => m.items.find((x) => x.id === id).axes.map((a) => [a.axis, a.markers.map((k) => k.kind + (k.tensionId ? `:${k.tensionId}` : ''))]);
  assert.deepEqual(kinds('reliability'), [
    ['verification_gate_strength', ['tension_matched:T1', 'synergy_matched:S2', 'measured_status']],
    ['execution_stability', ['axis_unknown', 'measured_status']],
  ], '트리거는 연결 축 중 첫 축에 한 번만');
  assert.deepEqual(kinds('speed'), [['throughput', ['strong_config_on_tradeoff', 'tension_matched:T1', 'measured_status']]]);
  assert.deepEqual(kinds('safety'), [['safety_boundary', ['no_structural_evidence', 'measured_status']]]);
  const tp = m.items.find((x) => x.id === 'speed').axes[0].markers.find((k) => k.kind === 'measured_status');
  assert.deepEqual([tp.state, tp.band, tp.bandRuleId], ['measured', 2, 'TP-M-01']);
  assert.equal(m.items.find((x) => x.id === 'autonomy').excludedReason, 'rejected_by_user');
  assert.deepEqual(Object.keys(MARKER_KINDS).length, 6);
  // 같은 입력이면 같은 출력(골든), 점수·개수·순위 필드 없음.
  assert.deepEqual(purposeMarkers(confirmed(items), syntheticAnalysis()), m);
  const keys = new Set();
  const walk = (v) => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.add(k); walk(x); } };
  walk(m);
  for (const banned of ['score', 'fit', 'rank', 'weight', 'count', 'total', 'percent']) assert.ok(![...keys].some((k) => k.toLowerCase().includes(banned)), banned);
  const rows = purposeCompactRows(m).rows;
  assert.ok(rows.some((r) => r[0] === 'reliability' && r[3] === 'tension_matched' && r[4] === 'T1'));
});

test('inferred는 사용자가 채택(accepted·edited)한 것만 대입하고, 버전이 다르면 표지를 끈다', () => {
  assert.equal(adoption({ basis: 'inferred', review: 'accepted' }).adopted, true);
  assert.equal(adoption({ basis: 'inferred', review: 'edited' }).adopted, true);
  assert.equal(adoption({ basis: 'inferred', review: 'added' }).adopted, false);
  assert.equal(adoption({ basis: 'document', review: 'rejected' }).adopted, false);
  const items = [{ id: 'reliability', stance: 'prioritized', basis: 'document', review: 'accepted', evidence: [] }];
  const oldMap = purposeMarkers({ ...confirmed(items), purposeMapVersion: '0.0' }, syntheticAnalysis());
  assert.equal(oldMap.available, false);
  assert.equal(oldMap.unavailableReason, 'purpose_map_version_changed');
  assert.ok(oldMap.items.every((x) => x.axes.length === 0));
  const oldRubric = purposeMarkers(confirmed(items), { ...syntheticAnalysis(), rubricVersion: '0.7' });
  assert.equal(oldRubric.unavailableReason, 'rubric_version_changed');
  assert.deepEqual(purposeCompactRows(oldRubric).rows, []);
});

test('스냅샷 비교: 목적 프로필이 바뀌면 사실만 알리고 축 비교 가능성은 바꾸지 않는다', () => {
  const doc = readJson(path.join(path.dirname(exampleInterpretation('x')), '..', 'analysis.example.json'));
  const ref = (h, at) => ({ profileHash: `sha256:${h.repeat(64)}`, confirmedAt: at, purposeMapVersion: '0.1', changedEvidence: [] });
  const prev = { ...doc, meta: { ...doc.meta, purposeRef: ref('a', '2026-11-01T00:00:00Z') } };
  const cur = { ...doc, meta: { ...doc.meta, snapshotId: '20261202T000000Z-00000000', purposeRef: ref('b', '2026-12-01T00:00:00Z') } };
  const same = diffAnalyses(prev, { ...cur, meta: { ...cur.meta, purposeRef: prev.meta.purposeRef } });
  const changed = diffAnalyses(prev, cur);
  assert.ok(!same.limitations.some((l) => l.code === 'purpose_profile_changed'));
  const note = changed.limitations.find((l) => l.code === 'purpose_profile_changed');
  assert.match(note.message, /2026-11-01 확정 → 2026-12-01 확정/);
  assert.equal(changed.comparability, same.comparability);
  assert.ok(diffAnalyses(doc, cur).limitations.some((l) => /없음 → 2026-12-01/.test(l.message)));
});

test('V-PURPOSE-NO-SCORE: 해석에 목적 적합도·충족 개수를 쓰면 검증에 실패한다', () => {
  const doc = readJson(path.join(path.dirname(exampleInterpretation('x')), '..', 'analysis.example.json'));
  const pass = runSemanticChecks(doc).find((c) => c.checkId === 'V-PURPOSE-NO-SCORE');
  assert.equal(pass.status, 'pass');
  for (const s of ['이 하네스의 목적 적합도는 높다', '목적에 73% 맞는다', '중시 항목 6개 중 4개가 문제없다']) {
    const bad = { ...doc, interpretation: { ...doc.interpretation, summary: [s] } };
    assert.equal(runSemanticChecks(bad).find((c) => c.checkId === 'V-PURPOSE-NO-SCORE').status, 'fail', s);
  }
});

test('목적 절차는 결과 디렉터리 밖에 쓰지 않는다', (t) => {
  const p = purposeProject();
  t.after(p.cleanup);
  const before = readdirSync(p.project).sort();
  assert.equal(prepare(p).code, 0);
  writeDraft(p, validDraft());
  assert.equal(finalize(p, '--confirm').code, 0);
  assert.deepEqual(readdirSync(p.project).sort(), before);
  assert.deepEqual(readdirSync(path.join(p.out, 'purpose')).sort(), ['draft.json', 'draft.template.json', 'profile.json']);
});
