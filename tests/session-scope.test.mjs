// 프로젝트 범위 세션 집계(PRD §6.1, engine-cli.md §8.3): 귀속되지 않은 기록은 본문을 파싱하지 않고,
// 그 메타데이터(세션·경로 해시, 토큰, 모델, 시각, 버전)를 누적 상태·인벤토리·리포트 어디에도 남기지 않는다. 합성 픽스처만 쓴다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { analyze, engine, exampleInterpretation, makeProject, makeSessionLogs, readJson, readTree } from './helpers.mjs';
import { writeSyntheticLogs } from './support/synth-sessions.mjs';

const NOW = '2026-11-27T09:00:00Z';
const h16 = (s) => createHash('sha256').update(String(s)).digest().toString('hex', 0, 8);
const fileKey = (abs) => h16(abs.split(path.sep).join('/'));

function prepare(p, configDir, now = NOW) {
  const r = engine(['prepare', '--project', p.project, '--out', p.out, '--now', now, '--json'], { configDir });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const dir = path.dirname(r.json.compactInventoryPath);
  return { dir, draft: readJson(path.join(dir, 'draft.json')), sessions: readJson(path.join(dir, 'sessions.json')) };
}

// 두 번째 분석부터는 이전 스냅샷과 비교하므로 변경 트레이드오프를 비운다.
function finalizeRun(p, configDir, now = NOW, again = false) {
  const base = readJson(exampleInterpretation('harness-before'));
  const interpretation = again ? { ...base, changeTradeoffs: [] } : base;
  const r = analyze({ project: p.project, out: p.out, now, interpretation, configDir });
  assert.equal(r.fin.code, 0, r.fin.stdout + r.fin.stderr);
  return r;
}

test('귀속되지 않은 세션은 누적 상태·인벤토리·리포트 어디에도 메타데이터를 남기지 않고 개수만 남긴다', (t) => {
  const p = makeProject('harness-before');
  t.after(p.cleanup);
  const logs = makeSessionLogs(p);
  const unrelated = writeSyntheticLogs(logs.configDir, { project: '/elsewhere/unrelated-app', prefix: 'unrel', sessions: 5, version: '2.0.999' });
  finalizeRun(p, logs.configDir);
  const all = readTree(p.out);
  const leaks = [
    '/elsewhere/unrelated-app', 'unrelated-app', '/elsewhere/another-project', 'another-project', 'other-bot', 'mapped-bot', '2.0.999', '2.1.309',
    // 귀속되지 않은 세션 id·기록 경로·cwd의 해시(cursor.json·응답 맵·귀속 캐시 키)
    ...['S-other-1', 'S-bot-1', 'S-bot-3', ...unrelated.map((f) => path.basename(f, '.jsonl'))].map(h16),
    ...unrelated.map(fileKey), h16('/elsewhere/unrelated-app'), h16('/elsewhere/another-project'),
    ...['-other/S-other-1.jsonl', '-bot-mapped/S-bot-1.jsonl', '-bot-none/S-bot-3.jsonl'].map((f) => fileKey(path.join(logs.configDir, 'projects', f))),
  ];
  for (const s of leaks) assert.ok(!all.includes(s), `출력에 귀속되지 않은 세션 정보 ${s}가 있다`);
  const cursor = readJson(path.join(p.out, 'sessions', 'cursor.json'));
  // 귀속된 기록만: direct 2 + 서브에이전트 1 + worker 2 + 자동 귀속 봇 1
  assert.equal(Object.keys(cursor.files).length, 6);
  assert.ok(Object.values(cursor.files).every((f) => f.cls === null || f.cls.kind !== 'none'));
  const cache = readJson(path.join(p.out, 'sessions', 'attribution-cache.json'));
  assert.ok(Object.values(cache).every((c) => c.kind !== 'none'), '무관 cwd 분류를 캐시에 남기지 않는다');
  const snap = readdirSync(path.join(p.out, 'snapshots'))[0];
  const s = readJson(path.join(p.out, 'snapshots', snap, 'analysis.json')).engine.sessions;
  // 다른 프로젝트 1 + 합성 무관 5 + 매핑·언급 없는 봇 2. 이름·경로 없이 개수 하나만 남는다.
  assert.equal(s.coverage.sessionsExcluded, 8);
  assert.equal(s.coverage.sessionsUnattributed, 0);
  assert.equal(s.coverage.filesScanned, 6);
  assert.equal(s.tokens.unattributed.sessions, 0);
  assert.equal(s.dedup.uniqueResponses, readdirSync(path.join(p.out, 'sessions', 'responses'))
    .reduce((n, f) => n + readFileSync(path.join(p.out, 'sessions', 'responses', f), 'utf8').trim().split('\n').length, 0));
});

test('귀속되지 않은 기록은 본문을 파싱하지 않는다(깨진 줄·모르는 타입을 세지 않음)', (t) => {
  const p = makeProject('harness-before');
  t.after(p.cleanup);
  const logs = makeSessionLogs(p);
  const before = prepare(p, logs.configDir).sessions.coverage;
  const [file] = writeSyntheticLogs(logs.configDir, { project: '/elsewhere/unrelated-app', prefix: 'unrel', sessions: 1 });
  appendFileSync(file, '{"type":"brand-new-type"}\n{not json\n');
  const after = prepare(p, logs.configDir).sessions.coverage;
  assert.equal(after.linesRead, before.linesRead);
  assert.equal(after.linesSkipped, before.linesSkipped);
  assert.equal(after.sessionsExcluded, before.sessionsExcluded + 1);
});

test('이전 버전 상태에 남은 무관 데이터는 다음 실행에서 정리된다', (t) => {
  const p = makeProject('harness-before');
  t.after(p.cleanup);
  const logs = makeSessionLogs(p);
  finalizeRun(p, logs.configDir);
  const dir = path.join(p.out, 'sessions');
  const cursor = readJson(path.join(dir, 'cursor.json'));
  // 파서 버전 6 엔진이 남겼을 법한 무관 세션 기록·응답·귀속 캐시를 흉내 낸다.
  const legacy = { ...Object.values(cursor.files)[0], session: 'deadbeefdeadbeef', cwdHash: 'cafecafecafecafe', cls: { kind: 'none' } };
  cursor.files.feedfacefeedface = legacy;
  cursor.parserVersion = '6';
  writeFileSync(path.join(dir, 'cursor.json'), JSON.stringify(cursor));
  const cache = readJson(path.join(dir, 'attribution-cache.json'));
  cache.cafecafecafecafe = { kind: 'none' };
  writeFileSync(path.join(dir, 'attribution-cache.json'), JSON.stringify(cache));
  const month = readdirSync(path.join(dir, 'responses'))[0];
  appendFileSync(path.join(dir, 'responses', month), `${JSON.stringify(['0123456789abcdef', 1, 2, 0, 3, 4, 'legacy-unrelated-model', 'deadbeefdeadbeef', 0, Date.parse('2026-11-20T00:00:00Z')])}\n`);
  finalizeRun(p, logs.configDir, '2026-11-28T09:00:00Z', true);
  const tree = readTree(dir);
  for (const s of ['feedfacefeedface', 'deadbeefdeadbeef', 'cafecafecafecafe', '0123456789abcdef', 'legacy-unrelated-model']) assert.ok(!tree.includes(s), `${s}가 남았다`);
});

test('같은 버전 상태라도 귀속이 풀린 세션(봇 매핑 제거)은 상태에서 지운다', (t) => {
  const p = makeProject('harness-before');
  t.after(p.cleanup);
  const logs = makeSessionLogs(p, { mapping: true });
  const botFile = fileKey(path.join(logs.configDir, 'projects', '-bot-mapped', 'S-bot-1.jsonl'));
  finalizeRun(p, logs.configDir);
  assert.ok(readJson(path.join(p.out, 'sessions', 'cursor.json')).files[botFile], '매핑된 봇은 귀속돼 누적한다');
  const config = readJson(path.join(p.out, 'config.json'));
  delete config.sessionAttribution;
  writeFileSync(path.join(p.out, 'config.json'), JSON.stringify(config));
  finalizeRun(p, logs.configDir, '2026-11-28T09:00:00Z', true);
  const tree = readTree(path.join(p.out, 'sessions'));
  assert.ok(!tree.includes(botFile), '매핑이 풀린 봇 기록 상태를 지운다');
  assert.ok(!tree.includes(h16('S-bot-1')), '그 세션의 응답을 지운다');
});
