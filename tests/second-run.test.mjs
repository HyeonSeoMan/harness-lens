import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect } from '../engine/src/collect.mjs';
import { COLLECTOR_VERSIONS, ENGINE_VERSION } from '../engine/src/constants.mjs';
import { collectorVersionsOf, diffAnalyses, withCollectorProvenance } from '../engine/src/diff.mjs';
import { renderReport } from '../engine/src/render.mjs';
import { aggregateSessions } from '../engine/src/session-aggregate.mjs';
import { computeMaturity } from '../engine/src/rubric.mjs';
import { hashInput, sha256hex, sha256tag } from '../engine/src/util.mjs';
import { bundle, engine, makeProject, repoRoot, tempDir } from './helpers.mjs';
import { appendResponse, writeSyntheticLogs } from './support/synth-sessions.mjs';

const example = () => JSON.parse(readFileSync(path.join(repoRoot, 'examples/analysis.example.json')));

test('CLI diff 읽기 경계: 버전·필수 필드 오류는 내부 오류 대신 31·30이며 저장된 입력을 바꾸지 않는다', (t) => {
  const p = makeProject('harness-before');
  t.after(p.cleanup);
  const fromId = '20261127T090000Z-aaaaaaaa', toId = '20261128T090000Z-bbbbbbbb';
  const fromFile = path.join(p.out, 'snapshots', fromId, 'analysis.json');
  const toFile = path.join(p.out, 'snapshots', toId, 'analysis.json');
  const runFile = path.join(p.out, 'runs', toId, 'draft.json');
  for (const file of [fromFile, toFile, runFile]) mkdirSync(path.dirname(file), { recursive: true });
  const cases = [
    ['rubricVersion 누락', 31, (d) => { delete d.rubricVersion; }],
    ['schemaVersion 누락', 31, (d) => { delete d.schemaVersion; }],
    ['rubricVersion 타입', 31, (d) => { d.rubricVersion = 7; }],
    ['rubricVersion 형식', 31, (d) => { d.rubricVersion = 'unknown'; }],
    ['meta 누락', 30, (d) => { delete d.meta; }],
    ['engineInfo 누락', 30, (d) => { delete d.meta.engineInfo; }],
    ['inventory 누락', 30, (d) => { delete d.engine.inventory; }],
    ['axes 타입', 30, (d) => { d.engine.axes = null; }],
    ['component paths 누락', 30, (d) => { delete d.engine.inventory.components[0].paths; }],
    ['component attributes 누락', 30, (d) => { delete d.engine.inventory.components[0].attributes; }],
  ];
  for (const legacy of [false, true]) for (const target of ['from', 'to', 'run']) for (const [name, code, breakInput] of cases) {
    const from = example(), to = example();
    from.meta.snapshotId = fromId;
    to.meta.snapshotId = toId;
    if (legacy) for (const d of [from, to]) delete d.meta.engineInfo.collectorVersions;
    breakInput(target === 'from' ? from : to);
    const inputs = [[fromFile, from], [toFile, to], [runFile, to]].map(([file, doc]) => [file, JSON.stringify(doc)]);
    for (const [file, bytes] of inputs) writeFileSync(file, bytes);
    const r = engine(['diff', '--project', p.project, '--out', p.out, '--from', fromId, '--to', target === 'run' ? `run:${toId}` : toId, '--json']);
    assert.equal(r.code, code, `${name}/${target}/legacy=${legacy}: ${r.stderr}`);
    assert.equal(r.json.ok, false);
    assert.match(r.json.message, code === 31 ? /V-VERSION/ : /V-SCHEMA/);
    assert.doesNotMatch(r.stderr, /내부 오류|TypeError/);
    assert.equal(existsSync(path.join(p.out, 'error.json')), false);
    for (const [file, bytes] of inputs) assert.equal(readFileSync(file, 'utf8'), bytes);
  }
});

test('N3 실제 1·2회차 투영: 검증된 호환 해시로 실제 변경 4개를 유지하고 나머지 11개는 unknown', () => {
  const f = JSON.parse(readFileSync(path.join(repoRoot, 'tests/fixtures/project-a-comparison.json')));
  const pristine = structuredClone(f.current);
  const enriched = withCollectorProvenance(f.current, f.recollected);
  const r = diffAnalyses(f.previous, enriched);
  assert.deepEqual(r.componentChanges.filter((c) => c.change !== 'unknown').map((c) => [c.change, c.name]), [
    ['removed', 'PreCompact pre-compact.mjs'],
    ['modified', 'SessionStart(compact) session-start.mjs'],
    ['modified', 'SessionStart(startup|clear) session-start.mjs'],
    ['modified', '.claude/settings.json'],
  ]);
  assert.equal(r.componentChanges.filter((c) => c.change === 'unknown').length, 11);
  assert.deepEqual(f.current, pristine, '과거 스냅샷을 덮어쓰지 않음');
  const bad = structuredClone(f.recollected);
  bad.engine.inventory.components.forEach((c) => { c.contentHash = 'sha256:' + '0'.repeat(64); });
  assert.deepEqual(withCollectorProvenance(f.current, bad), pristine, '전체 해시 불일치 시 보완하지 않음');
  bad.meta.project.rootPathHash = 'different';
  assert.deepEqual(withCollectorProvenance(f.current, bad), pristine, '다른 프로젝트에서 보완하지 않음');
});

test('N8 집계 정의 변경: 엔진 패치와 관계없이 TP·AU만 비교 불가이며 구조 축은 유지', () => {
  const prev = example(), cur = structuredClone(prev);
  cur.meta.engineInfo.metricSetVersion = '2';
  const r = diffAnalyses(prev, cur);
  assert.equal(r.comparability, 'limited');
  assert.deepEqual(r.axisDeltas.filter((a) => !a.comparable).map((a) => [a.axis, a.reason]), [
    ['throughput', 'metric_definition_changed'], ['autonomy', 'metric_definition_changed'],
  ]);
  prev.meta.engineInfo.metricSetVersion = '2';
  assert.ok(diffAnalyses(prev, cur).axisDeltas.every((a) => a.comparable));
});

// 1회차(엔진 0.3.0, import 해시 없음·CI/Git Hook 미수집)와 2회차의 실제 차이를 합성 프로젝트로 재현한다.
function n3Project(t) {
  const base = tempDir('hl-n3-');
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const project = path.join(base, 'project');
  const write = (rel, text) => { mkdirSync(path.dirname(path.join(project, rel)), { recursive: true }); writeFileSync(path.join(project, rel), text); };
  const hook = (name) => ({ hooks: [{ type: 'command', command: `node "$CLAUDE_PROJECT_DIR/.claude/hooks/${name}.mjs"`, timeout: 10 }] });
  const settings = (withPreCompact) => JSON.stringify({ hooks: {
    SessionStart: [hook('session-start')], PostToolUse: [{ matcher: 'Write|Edit', ...hook('post-tool-use') }],
    ...(withPreCompact ? { PreCompact: [hook('pre-compact')] } : {}),
  } });
  for (const name of ['session-start', 'post-tool-use', 'pre-compact']) write(`.claude/hooks/${name}.mjs`, `import { emit } from "./lib.mjs";\nemit("${name}");\n`);
  write('.claude/hooks/lib.mjs', 'export function emit(x) { console.log(x); }\n');
  write('.claude/settings.json', settings(true));
  const run = () => collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)) });
  return { project, write, settings, run, hook };
}

function asDoc(inv, snapshotId, engineInfo, rubricVersion) {
  const doc = example();
  doc.meta.snapshotId = snapshotId;
  doc.meta.engineInfo = engineInfo;
  doc.rubricVersion = rubricVersion;
  doc.engine.inventory.components = inv.components.map(({ _key, ...c }) => c);
  doc.engine.inventory.sources = inv.sources;
  return doc;
}

test('N3: 실제 구형 0.4.0 빈 수집 결과 이후 첫 CI·Git Hook 추가는 added, 역방향은 removed', (t) => {
  const legacy = JSON.parse(readFileSync(path.join(repoRoot, 'tests/fixtures/legacy-04-empty-gates.json')));
  assert.ok(!legacy.inventory.components.some((c) => ['ci', 'git_hook'].includes(c.kind)));
  assert.ok(!legacy.inventory.sources.some((s) => /github|githooks|husky/.test(s.path)));
  const prev = asDoc(legacy.inventory, '20261128T000000Z-00000001', { ...example().meta.engineInfo, version: legacy.engineVersion }, legacy.rubricVersion);
  assert.equal(prev.meta.engineInfo.collectorVersions, undefined);
  assert.equal(collectorVersionsOf(prev).ci, '1');
  assert.equal(collectorVersionsOf(prev).git_hook, '1');

  const base = tempDir('hl-first-gates-');
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const project = path.join(base, 'project');
  const write = (rel, text) => { mkdirSync(path.dirname(path.join(project, rel)), { recursive: true }); writeFileSync(path.join(project, rel), text); };
  write('CLAUDE.md', 'fixture\n');
  write('.github/workflows/ci.yml', 'jobs:\n  test:\n    steps:\n      - run: npm test\n');
  write('.githooks/pre-commit', '#!/bin/sh\nnpm test\n');
  const inventory = collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)) });
  inventory.components = inventory.components.filter((c) => c.kind !== 'harness_lens');
  const cur = asDoc(inventory, '20261129T000000Z-00000002', { ...example().meta.engineInfo, version: ENGINE_VERSION, collectorVersions: COLLECTOR_VERSIONS }, '0.4');
  for (const [from, to, expected] of [[prev, cur, 'added'], [cur, prev, 'removed']]) {
    const result = diffAnalyses(from, to);
    assert.deepEqual(result.componentChanges.map((c) => [c.kind, c.change]), [['ci', expected], ['git_hook', expected]]);
    assert.ok(!result.limitations.some((l) => l.code === 'collector_version_changed'));
  }
  // 명시된 메타데이터는 루브릭·구성 부재 추론보다 우선한다.
  prev.meta.engineInfo.collectorVersions = { ci: '7', git_hook: '8' };
  assert.equal(collectorVersionsOf(prev).ci, '7');
});

test('N3: import가 없는 Hook의 실제 수정은 수집 규칙 버전이 달라도 modified', (t) => {
  const p = n3Project(t);
  p.write('.claude/hooks/post-tool-use.mjs', 'console.log("before");\n');
  const prev = asDoc(p.run(), '20261127T102221Z-0ae31e0e', { ...example().meta.engineInfo, collectorVersions: { ...COLLECTOR_VERSIONS, hook: '1' } }, '0.4');
  p.write('.claude/hooks/post-tool-use.mjs', 'console.log("after");\n');
  const cur = asDoc(p.run(), '20261128T140600Z-0ab0c1ca', { ...example().meta.engineInfo, collectorVersions: COLLECTOR_VERSIONS }, '0.4');
  assert.equal(diffAnalyses(prev, cur).componentChanges.find((c) => c.name.startsWith('PostToolUse')).change, 'modified');
});

test('N3: 수집기 변경 종류만 unknown, 실제 Hook 삭제·스크립트·settings 수정은 그대로 보인다(1·2회차 재현)', (t) => {
  const p = n3Project(t);
  const first = p.run();
  // 엔진 0.3.0 스냅샷: hook 해시는 규칙 1(import 해시 없음), CI·Git Hook은 수집하지 않았고 collectorVersions가 없다.
  const legacy = structuredClone(first);
  legacy.components = legacy.components.filter((c) => c.kind !== 'ci' && c.kind !== 'git_hook').map(({ ruleHashes, ...c }) => (
    c.kind === 'hook' ? { ...c, contentHash: ruleHashes['1'] } : c.kind === 'harness_lens' ? { ...c, contentHash: `sha256:${'0'.repeat(64)}` } : c));
  legacy.components.forEach((c) => { delete c.attributes.blockingMarkerVia; });
  // 규칙 1 해시는 0.3.0의 hook 해시 입력과 같다.
  const post = first.components.find((c) => c.kind === 'hook' && c.attributes.event === 'PostToolUse');
  const raw = readFileSync(path.join(p.project, '.claude/hooks/post-tool-use.mjs'));
  assert.equal(post.ruleHashes['1'], sha256tag(hashInput({ event: 'PostToolUse', matcher: 'Write|Edit', handler: p.hook('post-tool-use').hooks[0], script: sha256hex(raw) })));
  assert.notEqual(post.ruleHashes['1'], post.contentHash);
  const prev = asDoc(legacy, '20261127T102221Z-0ae31e0e', { ...example().meta.engineInfo, version: '0.3.0', sessionParserVersion: '2' }, '0.2');

  // 2회차 사이의 실제 변경: PreCompact 삭제, session-start.mjs·settings.json 수정. CI·Git Hook은 원래 있던 파일이다.
  p.write('.claude/settings.json', p.settings(false));
  rmSync(path.join(p.project, '.claude/hooks/pre-compact.mjs'));
  p.write('.claude/hooks/session-start.mjs', 'import { emit } from "./lib.mjs";\nemit("session-start without task spec");\n');
  p.write('.github/workflows/ci.yml', 'jobs:\n  test:\n    steps:\n      - run: npm test\n');
  p.write('.husky/pre-commit', '#!/bin/sh\nnpm test\n');
  const cur = asDoc(p.run(), '20261128T140600Z-0ab0c1ca', { ...example().meta.engineInfo, version: ENGINE_VERSION, collectorVersions: COLLECTOR_VERSIONS }, '0.4');

  const r = diffAnalyses(prev, cur);
  const got = Object.fromEntries(r.componentChanges.map((x) => [`${x.kind} ${x.name}`, x.change]));
  assert.deepEqual(got, {
    'hook PreCompact pre-compact.mjs': 'removed',
    'hook SessionStart session-start.mjs': 'modified',
    'settings .claude/settings.json': 'modified',
    'hook PostToolUse(Write|Edit) post-tool-use.mjs': 'unknown',
    'ci .github/workflows/ci.yml': 'unknown',
    'git_hook .husky/pre-commit': 'unknown',
    'harness_lens Harness Lens': 'unknown',
  });
  const lim = r.limitations.find((x) => x.code === 'collector_version_changed');
  assert.match(lim.message, /새 수집 대상 ci, git_hook · 해시 입력 변경 hook · 분석 도구 배포본 변경/);
  // 저장된 0.4.0 스냅샷처럼 현재 쪽에 이전 규칙 해시가 없으면 import가 있는 Hook 수정은 구별할 수 없어 미확인이다.
  const stored = structuredClone(cur);
  stored.engine.inventory.components.forEach((c) => { delete c.ruleHashes; });
  stored.meta.engineInfo = { ...stored.meta.engineInfo, version: '0.4.0' };
  delete stored.meta.engineInfo.collectorVersions;
  const s = Object.fromEntries(diffAnalyses(prev, stored).componentChanges.map((x) => [`${x.kind} ${x.name}`, x.change]));
  assert.equal(s['hook PreCompact pre-compact.mjs'], 'removed');
  assert.equal(s['settings .claude/settings.json'], 'modified');
  assert.equal(s['hook SessionStart session-start.mjs'], 'unknown');

  // CLI diff는 동일 프로젝트의 현재 파일이 저장된 전체 해시와 맞을 때만 보완한다.
  const out = path.join(p.project, '..', 'out');
  const rootPathHash = sha256tag(realpathSync(p.project).split(path.sep).join('/'));
  for (const doc of [prev, stored]) {
    doc.meta.project.rootPathHash = rootPathHash;
    const dir = path.join(out, 'snapshots', doc.meta.snapshotId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'analysis.json'), JSON.stringify(doc));
  }
  const saved = readFileSync(path.join(out, 'snapshots', stored.meta.snapshotId, 'analysis.json'), 'utf8');
  const cli = engine(['diff', '--project', p.project, '--out', out, '--from', prev.meta.snapshotId, '--to', stored.meta.snapshotId, '--json']);
  assert.equal(cli.code, 0, cli.stderr);
  assert.equal(cli.json.comparison.componentChanges.find((c) => c.name === 'SessionStart session-start.mjs').change, 'modified');
  assert.equal(readFileSync(path.join(out, 'snapshots', stored.meta.snapshotId, 'analysis.json'), 'utf8'), saved);

  // 수집기 변경이 없는 엔진 패치(0.4.0 → 0.4.1)는 엔진 버전이 달라도 기존 added·removed·modified를 유지한다.
  const patchPrev = asDoc(p.run(), '20261128T140600Z-0ab0c1ca', { ...example().meta.engineInfo, version: '0.4.0' }, '0.4');
  p.write('.claude/hooks/lib.mjs', 'export function emit(x) { console.error(x); }\n');
  p.write('.claude/settings.json', p.settings(true));
  p.write('.claude/hooks/pre-compact.mjs', 'import { emit } from "./lib.mjs";\nemit("pre-compact");\n');
  rmSync(path.join(p.project, '.husky/pre-commit'));
  const patchCur = asDoc(p.run(), '20261129T000000Z-0ab0c1ca', { ...example().meta.engineInfo, version: ENGINE_VERSION, collectorVersions: COLLECTOR_VERSIONS }, '0.4');
  const patch = diffAnalyses(patchPrev, patchCur);
  assert.ok(!patch.limitations.some((x) => x.code === 'collector_version_changed'));
  assert.deepEqual(Object.fromEntries(patch.componentChanges.map((x) => [`${x.kind} ${x.name}`, x.change])), {
    'hook PreCompact pre-compact.mjs': 'added',
    'git_hook .husky/pre-commit': 'removed',
    'hook PostToolUse(Write|Edit) post-tool-use.mjs': 'modified',
    'hook SessionStart session-start.mjs': 'modified',
    'settings .claude/settings.json': 'modified',
  });
});

test('N6: 루트와 스냅샷 양쪽의 analysis.json 위치 안내', () => {
  const a = example();
  assert.ok(renderReport(a).includes(`snapshots/${a.meta.snapshotId}/analysis.json`));
  assert.match(renderReport(a), /스냅샷 폴더에서 열었다면 같은 폴더의 analysis.json/);
});

test('N2: 귀속된 봇도 자기 비용에 포함하고 대상 밖 cwd 응답은 제외한다', (t) => {
  const p = makeProject('harness-before'); t.after(p.cleanup);
  const configDir = path.join(p.base, 'config');
  const bots = path.join(p.base, 'bots');
  const botDir = path.join(bots, 'analysis-bot');
  mkdirSync(botDir, { recursive: true }); mkdirSync(p.out, { recursive: true });
  writeFileSync(path.join(p.out, 'config.json'), JSON.stringify({ orcaPaths: { bots }, sessionAttribution: { bots: { 'analysis-bot': p.project } } }));
  const startMs = Date.parse('2026-11-25T00:00:00Z');
  writeSyntheticLogs(configDir, { project: p.project, sessions: 0, botDir, startMs });
  appendResponse(path.join(configDir, 'projects', '-syn-bot', 'outside.jsonl'), { sid: 'outside', project: path.join(p.base, 'another'), id: 'outside', t: startMs + 1000, usage: { input_tokens: 99999, output_tokens: 99999 } });
  const r = aggregateSessions({ projectRoot: p.project, configDir, out: p.out, nowMs: startMs + 48 * 3600000, previousWindow: { startMs, endMs: startMs + 48 * 3600000 } });
  assert.equal(r.previousTokens.freshInput, 40 * 3);
  assert.equal(r.previousTokens.output, 40 * 120);
  assert.equal(r.sessions.coverage.sessionsExcluded, 1);
});

test('N8: 도구 없는 19세션은 사용량에 남고 작업 표본은 9세션만 센다', (t) => {
  const p = makeProject('harness-before'); t.after(p.cleanup);
  const configDir = path.join(p.base, 'config');
  writeSyntheticLogs(configDir, { project: p.project, sessions: 19, toolsPerSession: 0, prefix: 'empty' });
  writeSyntheticLogs(configDir, { project: p.project, sessions: 9, toolsPerSession: 3, prefix: 'work' });
  const r = aggregateSessions({ projectRoot: p.project, configDir, out: p.out, configSinceMs: Date.parse('2026-11-01T00:00:00Z'), nowMs: Date.parse('2026-11-28T00:00:00Z') });
  assert.equal(r.sessions.coverage.sessionsAttributed, 28);
  assert.equal(r.info.samples.active_sessions, 9);
  assert.equal(r.sessions.axisMetrics.find((x) => x.metricId === 'session_duration_p50_ms').sampleSize, 9);
  const axes = computeMaturity(example().engine.axes, r.sessions, r.info);
  for (const id of ['throughput', 'autonomy']) {
    const a = axes.find((x) => x.axis === id);
    assert.equal(a.maturity.current, id === 'throughput' ? 9 : 27, '자율성 요구량은 세션 수가 아니라 도구 호출 수');
    assert.equal(a.maturity.state, 'predicted');
    assert.equal(a.maturity.blockedReason, 'insufficient_samples');
  }
  assert.equal(axes.find((x) => x.axis === 'context_efficiency').maturity.current, 28, '컨텍스트 세션 표본은 유지');
});

test("CLI diff: 레거시 차이 필드가 있는 스냅샷과 0.8.4 문서를 구조 수준끼리 비교하고 원본을 보존한다", (t) => {
  const p = makeProject("harness-before");
  t.after(p.cleanup);
  const prev = example(), cur = example();
  prev.meta.engineInfo.version = "0.8.3";
  cur.meta.engineInfo.version = "0.8.4";
  prev.meta.snapshotId = "20261127T090000Z-aaaaaaaa";
  cur.meta.snapshotId = "20261128T090000Z-bbbbbbbb";
  for (const a of prev.engine.axes) if (a.measured) a.measured.deltaFromPredicted = 3;
  const originals = [prev, cur].map((doc) => {
    const file = path.join(p.out, "snapshots", doc.meta.snapshotId, "analysis.json");
    mkdirSync(path.dirname(file), { recursive: true });
    const bytes = JSON.stringify(doc);
    writeFileSync(file, bytes);
    return [file, bytes];
  });
  const result = engine(["diff", "--project", p.project, "--out", p.out, "--from", prev.meta.snapshotId, "--to", cur.meta.snapshotId, "--json"]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.json.comparison, diffAnalyses(prev, cur));
  assert.ok(result.json.comparison.axisDeltas.every((a) => a.comparable && a.previousLevel === a.currentLevel));
  assert.doesNotMatch(result.stdout, /deltaFromPredicted/);
  for (const [file, bytes] of originals) assert.equal(readFileSync(file, "utf8"), bytes);
});
