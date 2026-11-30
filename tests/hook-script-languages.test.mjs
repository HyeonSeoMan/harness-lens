import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { collect, hookScriptPath } from '../engine/src/collect.mjs';
import { tempDir, bundle } from './helpers.mjs';

function scan(command, files = {}) {
  const base = tempDir('hl-hook-langs-');
  try {
    const project = path.join(base, 'project');
    for (const [rel, body] of Object.entries({
      '.claude/settings.json': JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } }),
      ...files,
    })) {
      const target = path.join(project, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, body);
    }
    const result = collect({ projectRoot: project, scope: 'project', configDir: path.join(base, 'empty'), skillDir: path.dirname(path.dirname(bundle)), builtins: false });
    return { attributes: result.components.find((c) => c.kind === 'hook').attributes, evidence: result.evidence, sources: result.sources };
  } finally { rmSync(base, { recursive: true, force: true }); }
}

test('Ruby·Go·확장자 없는 스크립트를 읽고 실제 표지만 인정한다(실행하지 않음)', () => {
  for (const [command, file, head, code, comment] of [
    ['ruby gate.rb', 'gate.rb', '', 'exit(2)', '# exit 2 stop_hook_active test spec'],
    ['go run gate.go', 'gate.go', 'package main\n', 'os.Exit(2)', '// os.Exit(2) stop_hook_active test spec'],
    ['./gate', 'gate', '#!/bin/sh\n', 'exit 2', '# exit 2 stop_hook_active test spec'],
    ['node gate', 'gate', '#!/usr/bin/env -S node --no-warnings\n', 'process.exit(2)', '// process.exit(2) stop_hook_active test spec'],
    ['./gate', 'gate', '#!/usr/bin/python3\n', 'sys.exit(2)', '# sys.exit(2) stop_hook_active test spec'],
    ['./gate', 'gate', '#!/usr/bin/env ruby\n', 'exit 2', '# exit 2 stop_hook_active test spec'],
  ]) {
    const negative = scan(command, { [file]: head + comment + '\n' }).attributes;
    assert.equal(negative.scriptExists, true, command);
    for (const key of ['blockingMarker', 'verifyCommand', 'specCommand', 'reentryGuard']) assert.equal(negative[key], false, `${command}: ${key}`);
    const positive = scan(command, { [file]: head + code + '\n' }).attributes;
    assert.equal(positive.blockingMarker, true, command);
  }
});

test('Ruby·Go의 블록 주석과 문자열 속 종료 표지는 차단이 아니다', () => {
  for (const [file, command, text] of [
    ['gate.rb', 'ruby gate.rb', '=begin\nexit 2 test spec stop_hook_active\n=end\nputs "exit 2"\n'],
    ['gate.go', 'go run gate.go', '/* os.Exit(2) test spec stop_hook_active */\nvar hint = `os.Exit(2)`\n'],
  ]) {
    const a = scan(command, { [file]: text }).attributes;
    for (const key of ['blockingMarker', 'verifyCommand', 'specCommand', 'reentryGuard']) assert.equal(a[key], false, key);
  }
});

test('셸 인자 속 exit 2와 주석 속 어휘는 inline·스크립트·위임에서 근거가 아니다', () => {
  for (const text of ['echo "exit 2"', 'some-command "exit 2"', "some-command 'exit 2'", 'some-command # exit 2 test spec stop_hook_active']) {
    for (const [command, files] of [[text, {}], ['./gate.sh', { 'gate.sh': text }], ['./parent.sh', { 'parent.sh': 'sh ./child.sh', 'child.sh': text }]]) {
      const a = scan(command, files).attributes;
      assert.equal(a.blockingMarker, false, `${command}: ${text}`);
      if (text.includes('#')) for (const key of ['verifyCommand', 'specCommand', 'reentryGuard']) assert.equal(a[key], false, key);
    }
  }
  for (const text of ['npm test || exit 2', 'if false; then exit 2; fi', 'exit 2 # 종료']) {
    assert.equal(scan(text).attributes.blockingMarker, true, text);
    assert.equal(scan('./gate.sh', { 'gate.sh': text }).attributes.blockingMarker, true, text);
  }
  assert.equal(scan('echo \'{"decision": "block"}\'').attributes.blockingMarker, true);
});

test('JS·Python 주석의 검증·명세 어휘가 차단 Hook의 귀속을 바꾸지 않는다', () => {
  for (const [command, file, text] of [
    ['node gate.mjs', 'gate.mjs', '// test spec\nprocess.exit(2);'],
    ['python3 gate.py', 'gate.py', '# test spec\nsys.exit(2)'],
  ]) {
    const a = scan(command, { [file]: text }).attributes;
    assert.equal(a.blockingMarker, true);
    assert.equal(a.verifyCommand, false);
    assert.equal(a.specCommand, false);
  }
});

test('인라인 평가를 스크립트 경로로 오인하지 않는다', () => {
  assert.equal(hookScriptPath('ruby -e "exit 2"'), null);
  assert.equal(hookScriptPath('sh -c "exit 2"'), null);
  assert.equal(hookScriptPath('go vet ./...'), null);
  assert.equal(hookScriptPath('go run gate.go'), 'gate.go');
  assert.equal(hookScriptPath('sh gate.sh -c'), 'gate.sh');
});
