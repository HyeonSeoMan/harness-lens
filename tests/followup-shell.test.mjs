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
