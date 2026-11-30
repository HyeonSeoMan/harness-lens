import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathConstantFactories, safetyHookTargets } from '../engine/src/safety-hook.mjs';
import { computeAxes, computeTensions } from '../engine/src/rubric.mjs';
import { diffAnalyses } from '../engine/src/diff.mjs';
import { runSemanticChecks } from '../engine/src/checks.mjs';
import { engine, makeProject, readJson } from './helpers.mjs';

const pathGuard = `const p = input.tool_input.file_path;
if (p.startsWith('docs/spec/')) { process.exit(2); }`;
const gitGuard = `if (input.tool_input.command.includes('git push --force')) process.exit(2);`;

test('0.5 보호 대상·matcher·차단 분기가 일치해야 SB 후보를 만든다', () => {
  const scan = (script, matcher = 'Write', event = 'PreToolUse') => safetyHookTargets({ event, matcher, script });
  assert.deepEqual(scan(pathGuard), ['protected_path']);
  assert.deepEqual(scan(pathGuard.replace('process.exit(2)', 'process.exit ( 2 )')), ['protected_path']);
  assert.deepEqual(scan(gitGuard, 'Bash'), ['risky_git']);
  assert.deepEqual(scan(pathGuard, null), ['protected_path']);
  for (const script of [
    `// ${pathGuard.replaceAll('\n', '\n// ')}`,
    `/* ${pathGuard} */`,
    `const p = input.tool_input.file_path; if (p.startsWith('docs/spec/')) console.warn('protected'); process.exit(2);`,
    `const p = input.tool_input.file_path; if (p.startsWith('docs/spec/')) { console.warn('protected'); } else { process.exit(2); }`,
    `process.exit(2);`,
    `const p = input.tool_input.file_path; if (log("startsWith(path)")) process.exit(2);`,
    `const p = "input.tool_input.file_path"; if (p.startsWith('docs/spec/')) process.exit(2);`,
    `const content = input.tool_input.content; const p = input.tool_input.file_path; if (content.includes('requirements')) process.exit(2);`,
    `const p = input.tool_input.file_path; if (p.startsWith(input.tool_input.content)) process.exit(2);`,
  ]) assert.deepEqual(scan(script), [], script);
  assert.deepEqual(scan(pathGuard, 'Bash'), []);
  assert.deepEqual(scan(gitGuard, 'Write'), []);
  assert.deepEqual(scan(pathGuard, 'Write', 'PostToolUse'), []);
  assert.deepEqual(scan(pathGuard, 'Write', 'UserPromptSubmit'), []);
  assert.deepEqual(scan(`const p = input.tool_input.file_path; if (p.startsWith('docs/spec/')) { emit({ decision: 'block' }); }`), ['protected_path']);
  assert.deepEqual(scan(`const p = input.tool_input.file_path; if (p.startsWith('docs/spec/')) { console.warn('process.exit(2)'); }`), []);
  const shell = `cmd="$(jq -r '.tool_input.command' input)"\ncase "$cmd" in\n*"git push --force"*) exit 2 ;;\nesac`;
  assert.deepEqual(scan(shell, 'Bash'), ['risky_git']);
  assert.deepEqual(scan(shell.replace('exit 2', 'echo blocked'), 'Bash'), []);
  assert.deepEqual(scan(shell.replace('case "$cmd"', 'case "$other"'), 'Bash'), []);
});

test('0.5 경로 상수 목록·변환된 입력 경로만 보호 비교에 쓴다', () => {
  const script = `export function protectedDirs(root) { const dirs = [join(root, 'games')]; return [...dirs]; }`;
  assert.deepEqual(pathConstantFactories(script), ['protectedDirs']);
  assert.deepEqual(pathConstantFactories(`export function protectedDirs(root) { const dirs = input.content; return dirs; }`), []);
  const guard = `const dirs = protectedDirs(ROOT); const p = ti.file_path; const target = canonical(p, cwd);
    if (dirs.some((d) => inside(target, d))) block('protected');`;
  const options = { event: 'PreToolUse', matcher: 'Write', blockingCalls: ['block'], script: guard };
  assert.deepEqual(safetyHookTargets(options), [], '생산자 이름만으로 경로 상수를 추정하지 않는다');
  assert.deepEqual(safetyHookTargets({ ...options, constantFactories: ['protectedDirs'] }), ['protected_path']);
});

test('0.5 한계 반례: 죽은 코드·종료 뒤 분기·미호출 함수의 실행 도달성은 판별하지 않는다', () => {
  for (const script of [pathGuard.replace("if (p.", "if (false && p."), `process.exit(0); ${pathGuard}`, `function unused() { ${pathGuard} }`]) {
    assert.deepEqual(safetyHookTargets({ event: 'PreToolUse', matcher: 'Write', script }), ['protected_path']);
  }
});

function prepare(t, { disabled = false, missing = false, warn = false, imported = false, matcher = 'Write|Bash', script = pathGuard, filename = 'spec-guard.mjs' } = {}) {
  const p = makeProject('harness-injection');
  t.after(p.cleanup);
  mkdirSync(path.join(p.project, '.claude/hooks'), { recursive: true });
  writeFileSync(path.join(p.project, '.claude/settings.json'), JSON.stringify({ disableAllHooks: disabled,
    hooks: { PreToolUse: [{ matcher, hooks: [{ type: 'command', command: `node .claude/hooks/${filename}` }] }] } }));
  if (!missing) writeFileSync(path.join(p.project, '.claude/hooks', filename), imported
    ? `import { block as deny } from './lib.mjs';\n${pathGuard.replace('process.exit(2)', 'deny("protected")')}`
    : warn ? script.replace('process.exit(2)', 'console.warn("blocked")') : script);
  if (imported) writeFileSync(path.join(p.project, '.claude/hooks/lib.mjs'), 'export function block(reason) { process.exit(2); }');
  const result = engine(['prepare', '--project', p.project, '--out', p.out, '--no-sessions', '--json']);
  assert.equal(result.code, 0, result.stderr);
  const draft = readJson(path.join(path.dirname(result.json.compactInventoryPath), 'draft.json'));
  return { draft, result };
}

test('0.5 같은 Hook의 명세와 보호 사실은 서로 다른 근거로 SC와 SB 수준을 정한다', (t) => {
  const { draft, result } = prepare(t);
  assert.equal(draft.rubricVersion, '0.7.2');
  const axis = (name) => draft.engine.axes.find((a) => a.axis === name);
  assert.equal(axis('spec_clarity').level, 4);
  assert.equal(axis('safety_boundary').level, 3);
  assert.equal(axis('safety_boundary').source.ruleId, 'SB-L3-54');
  const sc = draft.engine.evidence.find((e) => e.ruleIds.includes('SC-L4-51'));
  const sb = draft.engine.evidence.find((e) => e.ruleIds.includes('SB-L3-54'));
  assert.equal(sc.componentId, sb.componentId);
  assert.notEqual(sc.id, sb.id);
  assert.match(sb.fact, /우회 가능/);
  assert.equal(sb.primaryAxis, 'safety_boundary');
  const checks = runSemanticChecks({ ...draft, interpretation: readJson(result.json.interpretationTemplatePath) });
  assert.equal(checks.find((c) => c.checkId === 'V-SINGLE-ATTRIBUTION').status, 'pass');
});

test('0.5 실제 호출한 차단 export의 별칭도 보호 분기에 연결한다', (t) => {
  const { draft } = prepare(t, { imported: true });
  assert.equal(draft.engine.axes.find((a) => a.axis === 'safety_boundary').level, 3);
  assert.equal(draft.engine.axes.find((a) => a.axis === 'spec_clarity').level, 4);
});

test('0.5 설정만 존재·경고만·matcher 불일치·무력화는 SB 수준 3(0.7 이전 2)을 주지 않는다', (t) => {
  for (const options of [{ missing: true }, { warn: true }, { disabled: true }]) {
    const { draft } = prepare(t, options);
    assert.ok(draft.engine.axes.find((a) => a.axis === 'safety_boundary').level < 3, JSON.stringify(options));
    if (options.disabled) assert.ok(draft.engine.evidence.filter((e) => e.ruleIds.includes('SB-L3-54')).every((e) => e.void));
  }
});

test('0.5 확장 회귀: Read .env·Bash sudo/curl 일반 차단은 SB-L3-52 수준 3(0.7 이전 2)을 유지한다', (t) => {
  for (const [matcher, script] of [
    ['Read', `if (input.tool_input.file_path.endsWith('.env')) process.exit(2);`],
    ['Bash', `if (input.tool_input.command.includes('sudo')) process.exit(2);`],
    ['Bash', `if (input.tool_input.command.includes('curl')) process.exit(2);`],
  ]) {
    const { draft } = prepare(t, { matcher, script, filename: 'guard.mjs' });
    const sb = draft.engine.axes.find((a) => a.axis === 'safety_boundary');
    assert.equal(sb.level, 3);
    assert.equal(sb.source.ruleId, 'SB-L3-52');
    assert.ok(!draft.engine.evidence.some((e) => e.ruleIds.includes('SB-L3-54')));
  }
});

test('0.5 내용만 검사하는 SC Write Hook에는 추가 SB 근거를 주지 않는다', (t) => {
  const { draft } = prepare(t, { script: `const content = input.tool_input.content; const p = input.tool_input.file_path;
    if (content.includes('requirements')) process.exit(2);` });
  assert.equal(draft.engine.axes.find((a) => a.axis === 'spec_clarity').level, 4);
  assert.ok(!draft.engine.evidence.some((e) => e.ruleIds.includes('SB-L3-54')));
  assert.ok(draft.engine.axes.find((a) => a.axis === 'safety_boundary').level < 3);
});

test('0.5 일반 차단의 관리형 승격과 T3 guard도 SB-L3-52를 유지한다', () => {
  const guard = { id: 'g', primaryAxis: 'safety_boundary', ruleIds: ['SB-L3-52'], _tags: { origin: 'managed' } };
  const risky = { id: 'r', primaryAxis: 'autonomy', ruleIds: [], _tags: { a: true, bareBash: true } };
  const col = { evidence: [guard, risky], sources: [], alwaysLoaded: { lines: 0 } };
  const axes = computeAxes(col, { scope: 'all' });
  assert.equal(axes.find((a) => a.axis === 'safety_boundary').level, 4);
  assert.ok(!computeTensions(col, axes).some((t) => t.tensionId === 'T3'));
});

test('0.4 → 0.5는 limited와 모든 축 comparable:false를 표시한다', (t) => {
  const { draft } = prepare(t);
  const previous = structuredClone(draft);
  previous.rubricVersion = '0.4';
  const diff = diffAnalyses(previous, draft);
  assert.equal(diff.comparability, 'limited');
  assert.equal(diff.componentChanges.length, 0);
  assert.equal(diff.axisDeltas.length, 8);
  assert.ok(diff.axisDeltas.every((a) => !a.comparable && a.reason === 'rubric_version_changed'));
  assert.equal(diffAnalyses(draft, structuredClone(draft)).comparability, 'full');
});
