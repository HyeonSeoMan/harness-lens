import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderReport } from '../engine/src/render.mjs';
import { purposeMarkers, PURPOSE_MAP_VERSION } from '../engine/src/purpose.mjs';

const example = () => JSON.parse(readFileSync(new URL('../examples/analysis.example.json', import.meta.url), 'utf8'));
// 스크립트와 스타일을 실행하지 않고 실제 HTML 본문에 생성된 표만 검사한다.
const summary = (html) => /<section id="static-axis-summary"[\s\S]*?<\/section>/.exec(html)[0];
const rows = (html) => [...summary(html).matchAll(/<tr><th scope="row">([^<]+)<\/th>((?:<td>[\s\S]*?<\/td>)+)<\/tr>/g)]
  .map((m) => [m[1], ...[...m[2].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1])]);
function purpose(analysis) {
  return { markers: purposeMarkers({ purposeMapVersion: PURPOSE_MAP_VERSION, rubricVersion: analysis.rubricVersion,
    items: [{ id: 'speed', stance: 'prioritized', basis: 'user', review: 'added' }] }, analysis) };
}

test('정적 HTML에 8축 표·요약과 별도 구조 수준·실측 대역·근거 수 열을 생성한다', () => {
  const a = example();
  const html = renderReport(a);
  const table = summary(html);
  assert.match(table, /구조 수준을 평가한 축 8개, 판단 불가 축 0개/);
  assert.match(table, /<th scope="col">구조 수준 \(0~5\)<\/th><th scope="col">실측 대역 \(0~3\)<\/th>/);
  assert.equal(rows(html).length, 8);
  a.engine.axes.forEach((axis, i) => {
    assert.equal(rows(html)[i][1], String(axis.level));
    assert.equal(rows(html)[i][3], String(axis.source.evidenceIds.length));
    if (axis.maturity.state === 'measured') assert.equal(rows(html)[i][2], String(axis.measured.band));
    else assert.match(rows(html)[i][2], /^실측 없음/);
  });
  assert.doesNotMatch(table, /목적 상태 표지/);
  assert.match(table, /종합 점수나 순위가 아닙니다/);
});

test('판단 불가와 수준 0을 구분하고 실측 대역 0을 누락하지 않는다', () => {
  const a = example();
  Object.assign(a.engine.axes[0], { level: null, levelStatus: 'unknown' });
  a.engine.axes[1].level = 0;
  Object.assign(a.engine.axes[2], { maturity: { state: 'measured' }, measured: { band: 0 } });
  const html = renderReport(a);
  assert.match(summary(html), /평가한 축 7개, 판단 불가 축 1개/);
  assert.equal(rows(html)[0][1], '판단 불가');
  assert.equal(rows(html)[1][1], '0');
  assert.equal(rows(html)[2][2], '0');
});

test('목적 프로필의 채택된 항목에서 생성한 축별 상태 표지를 표시한다', () => {
  const a = example();
  const p = purpose(a);
  const table = summary(renderReport(a, { purpose: p }));
  assert.match(table, /<th scope="col">목적 상태 표지<\/th>/);
  assert.match(table, /속도\(중시\):/);
  assert.match(table, /연결된 목적 항목 없음/);
  assert.match(table, /적합도 평가나 변경 추천이 아닙니다/);
  assert.equal(rows(renderReport(a, { purpose: p }))[3][4], '속도(중시): 구조 근거 없음(수준 0) · 긴장 트리거 T1 맞음 · 실측 없음');
});

test('목적 프로필 누락·버전 불일치는 상태 표지를 대신해 재확인 안내를 표시한다', () => {
  const a = example();
  assert.match(summary(renderReport(a, { purpose: { missing: true } })), /목적 프로필 없음/);
  const p = purpose(a);
  p.markers.available = false;
  const table = summary(renderReport(a, { purpose: p }));
  assert.match(table, /버전이 달라 다시 확인 필요/);
  assert.doesNotMatch(table, /속도\(중시\)/);
});

test('정적 표는 noscript 화면과 인쇄에서 표시하고 동적 앱 밖에 보존한다', () => {
  const html = renderReport(example());
  assert.match(html, /<noscript><style>#static-axis-summary \{ display: block; \}<\/style><\/noscript>/);
  assert.match(html, /@media print \{\s*#static-axis-summary \{ display: block; \}/);
  assert.match(html, /<\/section>\s*<main id="app"><\/main>/);
});

test('목적 표지의 HTML 특수문자를 이스케이프한다', () => {
  const a = example();
  const p = purpose(a);
  p.markers.items.find((it) => it.adopted).axes[0].markers.push({ kind: 'tension_matched', tensionId: '<img src=x onerror=alert(1)>' });
  const table = summary(renderReport(a, { purpose: p }));
  assert.match(table, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(table, /<img/);
});

test('정적 실측 열과 목적 상태 표지에 실측 불가 사유를 표시하고 이스케이프한다', () => {
  const a = example();
  const throughput = a.engine.axes.find((axis) => axis.axis === 'throughput');
  throughput.maturity = { state: 'predicted', blockedReason: 'insufficient_samples' };
  const p = purpose(a);
  const table = rows(renderReport(a, { purpose: p }));
  assert.equal(table[3][2], '실측 없음: 표본 부족');
  assert.match(table[3][4], /실측 없음: 표본 부족/);
  assert.match(summary(renderReport(a)), /CI·PR 실행 결과 필요/);
  throughput.maturity.blockedReason = '<script>bad</script>';
  const escaped = summary(renderReport(a, { purpose: purpose(a) }));
  assert.match(escaped, /실측 없음: &lt;script&gt;bad&lt;\/script&gt;/);
  assert.doesNotMatch(escaped, /<script>/);
});
