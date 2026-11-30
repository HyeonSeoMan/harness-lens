import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect, shellDelegates } from '../engine/src/collect.mjs';
import { toolErrorCause } from '../engine/src/sessions.mjs';
import { diffAnalyses } from '../engine/src/diff.mjs';
import { readJson, repoRoot } from './helpers.mjs';
import { bundle, tempDir } from './helpers.mjs';

test('실제 기록에서 확인한 원인 표지만 분류하며 일반 실패·인용·배열은 추측하지 않는다', () => {
  for (const [text, cause] of [
    ["The user doesn't want to proceed with this tool use. The tool use was rejected (eg. edit)", 'user_rejected'],
    ['PreToolUse:Bash hook error: denied', 'hook_reported_error'],
    ["Permission to use Bash has been denied because Claude Code is running in don't ask mode.", 'permission_denied'],
    ['Permission to use Bash with command ls .env has been denied.', 'permission_denied'],
    ['File does not exist. Note: your current working directory is redacted.', 'tool_failure'],
    ['Exit code 1\nPreToolUse:Bash hook error: quoted', 'unknown'],
    ['Error: rejected by user', 'unknown'], ['tool failed', 'unknown'],
    [[{ type: 'text', text: 'File does not exist.' }], 'unknown'],
  ]) assert.equal(toolErrorCause(text), cause);
});

test('sh 위임 후보는 실행 명령 위치의 명시적 상대 경로만 찾는다', () => {
  assert.deepEqual(shellDelegates('# sh ./comment.sh\necho "sh ./echo.sh"\nprintf "./display.sh"\nsh ./verify.sh\nexec bash "$CLAUDE_PROJECT_DIR/scripts/test.sh"'), ['./verify.sh', './scripts/test.sh']);
  assert.deepEqual(shellDelegates('sh /tmp/a.sh\nsh ../out.sh\nsh "$root/a.sh"\nsource ./a.sh\nsh -c "./a.sh"'), []);
  assert.deepEqual(shellDelegates('cat <<EOF\nsh ./text.sh\nEOF'), []);
  assert.deepEqual(shellDelegates('sh scripts/verify.sh\nbash verify.sh\nscripts/test.sh\nverify.sh'), ['./scripts/verify.sh', './verify.sh', './scripts/test.sh']);
});

test('여러 줄 인용과 작은따옴표 변수는 가짜 sh 위임을 만들지 않는다', () => {
  for (const quote of ['"', "'"]) {
    assert.deepEqual(shellDelegates(`echo ${quote}status:\nsh ./fake.sh\n${quote}\nsh ./real.sh`), ['./real.sh']);
    assert.deepEqual(shellDelegates(`printf ${quote}status:\nsh ./fake.sh`), []);
  }
  assert.deepEqual(shellDelegates('# unmatched "\nsh ./real.sh # unmatched \'\n'), ['./real.sh']);
  for (const variable of ['$CLAUDE_PROJECT_DIR', '${CLAUDE_PROJECT_DIR}']) {
    assert.deepEqual(shellDelegates(`sh '${variable}/verify.sh'\nsh '${variable}'/verify.sh`), []);
    assert.deepEqual(shellDelegates(`sh "${variable}/verify.sh"\nsh ${variable}/verify.sh`), ['./verify.sh']);
  }
  assert.deepEqual(shellDelegates("sh './verify.sh'"), ['./verify.sh']);
});

test('프로젝트 변수는 토큰 선두와 경로 경계에서만 루트로 해석한다', () => {
  for (const variable of ['$CLAUDE_PROJECT_DIR', '${CLAUDE_PROJECT_DIR}']) {
    for (const target of [`./${variable}/verify.sh`, `scripts/${variable}/verify.sh`, `${variable}suffix.sh`, `${variable}/scripts/${variable}/verify.sh`]) {
      assert.deepEqual(shellDelegates(`sh "${target}"\nsh ${target}`), [], target);
    }
    for (const target of [`"${variable}/verify.sh"`, `${variable}/verify.sh`, `"${variable}"/verify.sh`, `${variable}'/verify.sh'`, `"${variable}"'/verify.sh'`]) {
      assert.deepEqual(shellDelegates(`sh ${target}`), ['./verify.sh'], target);
    }
  }
});

test('루브릭 0.5 → 0.6은 모든 축 비교를 제한하고 집계 정의 2는 유지한다', () => {
  const old = readJson(path.join(repoRoot, 'examples/analysis.example.json'));
  old.rubricVersion = '0.5';
  old.meta.engineInfo.metricSetVersion = '2';
  const cur = structuredClone(old);
  cur.rubricVersion = '0.6';
  const d = diffAnalyses(old, cur);
  assert.equal(d.comparability, 'limited');
  assert.ok(d.axisDeltas.every((a) => !a.comparable && a.reason === 'rubric_version_changed'));
  assert.ok(!d.limitations.some((l) => l.code === 'metric_definition_changed'));
});

function project(t, script) {
  const base = tempDir('hl-shell-');
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'project');
  const write = (rel, text) => { const f = path.join(root, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text); return f; };
  write('.claude/settings.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'sh ./hook.sh' }] }] } }));
  write('hook.sh', script);
  const run = () => collect({ projectRoot: root, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)) });
  return { base, root, write, run };
}

test('경로 중간·접미 변수는 다른 파일의 VG-L3-01 근거를 만들지 않는다', (t) => {
  const p = project(t, '');
  for (const target of ['verify.sh', 'scripts/verify.sh', '.suffix.sh']) p.write(target, 'npm test\nexit 2');
  for (const script of [
    'sh "./${CLAUDE_PROJECT_DIR}/verify.sh"',
    'sh "scripts/$CLAUDE_PROJECT_DIR/verify.sh"',
    'sh "${CLAUDE_PROJECT_DIR}suffix.sh"',
  ]) {
    p.write('hook.sh', script);
    const a = p.run();
    const h = a.components.find((c) => c.kind === 'hook');
    assert.equal(h.attributes.blockingMarker, false, script);
    assert.equal(h.attributes.verifyCommand, false, script);
    for (const target of ['verify.sh', 'scripts/verify.sh', '.suffix.sh']) {
      assert.ok(!h.paths.includes(target), script);
      assert.ok(!a.sources.some((s) => s.path === target), script);
    }
    assert.ok(!a.evidence.some((e) => e.componentId === h.id && e.ruleIds.includes('VG-L3-01')), script);
  }
});

test('여러 줄 인용이 닫힌 같은 줄의 명령은 실제 근거 줄 번호를 유지한다', (t) => {
  const p = project(t, 'sh ./verify.sh');
  p.write('.git/config', '[core]\n hooksPath = .githooks\n');
  chmodSync(p.write('.githooks/pre-commit', '#!/bin/sh\nsh ./verify.sh'), 0o755);
  for (const quote of ['"', "'"]) for (const tail of ['; npm test', '; echo ignored; npm test', '; if true; then npm test; fi']) {
    p.write('verify.sh', `echo ${quote}status:\nmessage\n${quote}${tail}\nexit 2`);
    const a = p.run();
    const g = a.components.find((c) => c.kind === 'git_hook');
    const e = a.evidence.find((e) => e.componentId === g.id && e.ruleIds.includes('VG-L2-04'));
    assert.equal(e?.path, 'verify.sh');
    assert.equal(e?.line, 3, `${quote}${tail}`);
  }
});

test('여러 줄 표시 문자열·작은따옴표 변수는 호출하지 않은 파일의 VG 근거를 수집하지 않는다', (t) => {
  const p = project(t, '');
  p.write('verify.sh', 'npm test\nexit 2');
  for (const script of [
    'echo "status:\nsh ./verify.sh\n"',
    "printf 'status:\nsh ./verify.sh\n'",
    "sh '$CLAUDE_PROJECT_DIR/verify.sh'",
    "sh '${CLAUDE_PROJECT_DIR}/verify.sh'",
  ]) {
    p.write('hook.sh', script);
    const a = p.run();
    const h = a.components.find((c) => c.kind === 'hook');
    assert.equal(h.attributes.blockingMarker, false, script);
    assert.equal(h.attributes.verifyCommand, false, script);
    assert.ok(!h.paths.includes('verify.sh'), script);
    assert.ok(!a.sources.some((s) => s.path === 'verify.sh'), script);
    assert.ok(!a.evidence.some((e) => e.componentId === h.id && e.ruleIds.includes('VG-L3-01')), script);
  }
});

test('위임 자식 본문의 여러 줄 표시 문자열은 Hook·Git Hook 검증 근거가 아니다', (t) => {
  const p = project(t, 'sh ./verify.sh');
  p.write('.git/config', '[core]\n hooksPath = .githooks\n');
  chmodSync(p.write('.githooks/pre-commit', '#!/bin/sh\nsh ./verify.sh'), 0o755);
  for (const quote of ['"', "'"]) {
    p.write('verify.sh', `echo ${quote}status:\nnpm test\nexit 2\n${quote}`);
    const a = p.run();
    const h = a.components.find((c) => c.kind === 'hook');
    const g = a.components.find((c) => c.kind === 'git_hook');
    assert.ok(h.paths.includes('verify.sh'));
    assert.equal(h.attributes.blockingMarker, false);
    assert.equal(h.attributes.verifyCommand, false);
    assert.ok(!a.evidence.some((e) => [h.id, g.id].includes(e.componentId) && e.ruleIds.some((r) => r.startsWith('VG-'))));
    // 인용이 닫힌 뒤 실제 명령은 인식하고 원본 파일 줄 번호를 보존한다.
    p.write('verify.sh', `echo ${quote}status:\nnot a command\n${quote}\nnpm test\nexit 2`);
    const b = p.run();
    assert.equal(b.components.find((c) => c.kind === 'hook').attributes.blockingMarker, true);
    assert.ok(b.evidence.some((e) => e.componentId === g.id && e.path === 'verify.sh' && e.line === 4 && e.ruleIds.includes('VG-L2-04')));
  }
});

test('Hook과 Git Hook은 sh 1단계 본문·경로·해시·근거 줄을 수집하며 실행하지 않는다', (t) => {
  const p = project(t, 'sh ./verify.sh');
  p.write('verify.sh', 'touch SHOULD_NOT_EXIST\nnpm test\nexit 2\nsh ./nested.sh');
  p.write('nested.sh', 'npm run lint');
  p.write('.git/config', '[core]\n hooksPath = .githooks\n');
  const git = p.write('.githooks/pre-commit', '#!/bin/sh\nset -e\nsh ./verify.sh');
  chmodSync(git, 0o755);
  const a = p.run();
  const h = a.components.find((c) => c.kind === 'hook');
  assert.equal(h.attributes.blockingMarkerVia, 'shell');
  assert.equal(h.attributes.verifyCommand, true);
  assert.ok(h.paths.includes('verify.sh'));
  assert.ok(a.evidence.some((e) => e.componentId === h.id && e.ruleIds.includes('VG-L3-01')));
  const g = a.components.find((c) => c.kind === 'git_hook');
  assert.ok(g.paths.includes('verify.sh'));
  assert.ok(a.evidence.some((e) => e.componentId === g.id && e.path === 'verify.sh' && e.line === 2 && e.ruleIds.includes('VG-L2-04')));
  assert.ok(!a.sources.some((s) => s.path === 'nested.sh'));
  assert.ok(!a.sources.some((s) => s.path.includes('SHOULD_NOT_EXIST')));
  assert.equal(existsSync(path.join(p.root, 'SHOULD_NOT_EXIST')), false);
  p.write('verify.sh', 'npm run lint\nexit 2');
  assert.notEqual(p.run().components.find((c) => c.id === h.id).contentHash, h.contentHash);
});

test('주석·echo 문자열·외부 경로·심볼릭 링크 이탈은 위임 근거를 만들지 않는다', (t) => {
  const p = project(t, '# sh ./verify.sh\necho "sh ./verify.sh"\nsh ./escape.sh\nsh ../outside.sh');
  p.write('verify.sh', 'npm test\nexit 2');
  writeFileSync(path.join(p.base, 'outside.sh'), 'npm test\nexit 2');
  try { symlinkSync(path.join(p.base, 'outside.sh'), path.join(p.root, 'escape.sh')); }
  catch (err) { if (['EPERM', 'EACCES'].includes(err.code)) { t.skip(`심볼릭 링크 권한 없음: ${err.code}`); return; } throw err; }
  let h = p.run().components.find((c) => c.kind === 'hook');
  assert.equal(h.attributes.blockingMarker, false);
  assert.equal(h.attributes.verifyCommand, false);
  p.write('hook.sh', 'sh ./verify.sh');
  p.write('verify.sh', '# npm test; exit 2\necho "npm test; exit 2"');
  h = p.run().components.find((c) => c.kind === 'hook');
  assert.equal(h.attributes.blockingMarker, false);
  assert.equal(h.attributes.verifyCommand, false);
});

test('정적 스캔 한계: if false의 죽은 코드도 명령 표지로 남고 실제 도달성은 증명하지 않는다', (t) => {
  const p = project(t, 'sh ./verify.sh');
  p.write('verify.sh', 'if false; then\n npm test\n exit 2\nfi');
  const h = p.run().components.find((c) => c.kind === 'hook');
  assert.equal(h.attributes.verifyCommand, true);
  assert.equal(h.attributes.blockingMarker, true);
});
