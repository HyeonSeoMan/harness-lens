// 리포트 what-if 패널(PRD FR-07(c), engine-cli.md §4.10.2): 사전 계산 조합표 조회, 조합·단독 결과, 제거 대칭, 버전 가드.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { analyze, exampleInterpretation, makeProject, readJson } from './helpers.mjs';
import { reportClient } from '../engine/src/report/client.mjs';
import { renderReport } from '../engine/src/render.mjs';

class FakeNode {
  constructor(tag, text = null) { this.tag = tag; this.attrs = {}; this.children = []; this.text = text; this.listeners = {}; this.checked = false; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  appendChild(c) {
    if (!(c instanceof FakeNode)) throw new TypeError('appendChild에는 노드만 넘긴다');
    this.children.push(c);
    return c;
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  fire(type) { (this.listeners[type] ?? []).forEach((fn) => fn()); }
  get textContent() { return this.text ?? this.children.map((c) => c.textContent).join(''); }
  set textContent(t) { this.children = []; this.text = t === '' ? null : String(t); }
}

function mount(payload) {
  const app = new FakeNode('main');
  const data = { textContent: JSON.stringify(payload) };
  // 체크박스 이벤트가 나중에 화면을 다시 그리므로 대역 document를 그대로 둔다(이 파일의 테스트는 순서대로 돈다).
  globalThis.document = {
    getElementById: (id) => (id === 'hl-data' ? data : id === 'app' ? app : null),
    createElement: (tag) => new FakeNode(tag),
    createElementNS: (_ns, tag) => new FakeNode(tag),
    createTextNode: (t) => new FakeNode('#text', t),
  };
  reportClient();
  return app;
}

const findAll = (node, pred, out = []) => {
  if (pred(node)) out.push(node);
  for (const c of node.children) findAll(c, pred, out);
  return out;
};
const text = (n) => n.textContent;
const panel = (root) => findAll(root, (n) => n.tag === 'section' && n.attrs.id === 'whatif')[0];
const hlData = (html) => JSON.parse(/<script type="application\/json" id="hl-data">(.*)<\/script>/.exec(html)[1]);

let cached = null;
function analyzed() {
  if (cached) return cached;
  const p = makeProject('harness-before');
  const r = analyze({ project: p.project, out: p.out, now: '2026-11-30T09:00:00Z', interpretation: exampleInterpretation('harness-before') });
  assert.equal(r.fin.code, 0, r.fin.stdout);
  const html = readFileSync(path.join(p.out, 'report.html'), 'utf8');
  cached = { p, html, payload: hlData(html), table: readJson(path.join(p.out, 'snapshots', r.fin.json.snapshotId, 'whatif.json')) };
  process.on('exit', p.cleanup);
  return cached;
}

function boxFor(root, table, kind, id) {
  const i = table.items.findIndex((it) => it[0] === kind && it[1] === id);
  assert.ok(i >= 0, `${kind} ${id} 항목이 있어야 한다`);
  return findAll(root, (n) => n.tag === 'input' && n.attrs.id === `wi-${i}`)[0];
}
const toggle = (box) => { box.checked = !box.checked; box.fire('change'); };

test('리포트에 조합표가 들어가고, 기본 상태는 현재 구성 그대로이며 "예측(구조 수준, 실측 아님)"을 밝힌다', () => {
  const { payload, table } = analyzed();
  assert.deepEqual(payload.whatIf, table);
  const sec = panel(mount(payload));
  assert.ok(sec, 'what-if 섹션이 있다');
  const t = text(sec);
  assert.match(t, /예측\(구조 수준, 실측 아님\)/);
  assert.match(t, /추천하지 않습니다/);
  assert.match(t, /구조 수준은 추가 방향으로 오르기 쉽다/);
  assert.match(t, /지금은 현재 구성 그대로입니다/);
  assert.match(t, /상한 128/);
  const boxes = findAll(sec, (n) => n.tag === 'input');
  assert.equal(boxes.length, table.items.length);
  assert.ok(boxes.every((b) => !b.checked));
  assert.ok(table.items.some((it) => it[0] === 'remove'), '구성 요소 끄기 체크박스도 있다');
  assert.doesNotMatch(t, /종합 점수|합계 점수|추천 조합|최적 조합/);
});

test('하나를 켜면 축별 현재 → 가상(규칙 ID)과 트리거 변화를 보인다', () => {
  const { payload, table } = analyzed();
  const root = mount(payload);
  toggle(boxFor(root, table, 'add', 'sandbox'));
  const t = text(panel(root));
  assert.match(t, /안전 경계.*\(SB-L4-51\)/);
  assert.match(t, /새로 맞은 트리거/);
  assert.match(t, /해소된 트리거/);
  assert.doesNotMatch(t, /항목별 단독 결과/, '하나면 단독 결과를 따로 내지 않는다');
  // 가상 프로필은 다른 선 스타일·모양(마름모)과 범례 글로 구분한다.
  const radar = findAll(panel(root), (n) => n.tag === 'svg' && (n.attrs.class || '').includes('wi'))[0];
  assert.ok(findAll(radar, (n) => n.attrs.class === 'virt').length > 0);
  assert.ok(findAll(radar, (n) => n.attrs.class === 'pt-virt').length === 8);
  assert.match(t, /가상 구조 수준\(예측, 실측 아님\)/);
});

test('여러 개를 켜면 조합 결과와 항목별 단독 결과를 나란히 두고 "단독 합 ≠ 조합"을 적는다', () => {
  const { payload, table } = analyzed();
  const root = mount(payload);
  toggle(boxFor(root, table, 'add', 'stop-verify-hook'));
  toggle(boxFor(root, table, 'add', 'review-subagent'));
  const t = text(panel(root));
  assert.match(t, /조합 결과 \(2개 항목 함께\)/);
  assert.match(t, /항목별 단독 결과 \(참고\)/);
  assert.match(t, /단독 합 ≠ 조합/);
  // 되돌리기 버튼은 현재 구성으로 돌린다.
  const reset = findAll(panel(root), (n) => n.tag === 'button')[0];
  reset.fire('click');
  assert.match(text(panel(root)), /지금은 현재 구성 그대로입니다/);
});

test('구성 요소를 끄면 해소된 트리거와 끈 쪽에만 있던 근거를 추가와 같은 무게로 보인다', () => {
  const { payload, table } = analyzed();
  const root = mount(payload);
  const comp = table.options.components.find((c) => c.kind === 'hook') ?? table.options.components[0];
  toggle(boxFor(root, table, 'remove', comp.componentId));
  const t = text(panel(root));
  assert.match(t, /끈 구성 요소에만 있던 근거\(없앨 쪽에만 있는 것\)/);
  assert.match(t, /해소된 트리거/);
  const oi = table.singles[table.items.findIndex((it) => it[1] === comp.componentId)];
  for (const id of table.outcomes[oi].removedOnly) {
    const ev = payload.analysis.engine.evidence.find((e) => e.id === id);
    assert.ok(t.includes(ev.fact), '고유 근거의 사실을 보인다');
  }
});

test('미리 계산하지 않은 조합은 CLI 명령으로 정확히 확인하라고 안내한다', () => {
  const { payload, table } = analyzed();
  const root = mount(payload);
  // 구성 요소가 낀 3개 조합은 표에 넣지 않는다.
  const comps = table.options.components.slice(0, 2);
  assert.equal(comps.length, 2);
  toggle(boxFor(root, table, 'add', 'sandbox'));
  comps.forEach((c) => toggle(boxFor(root, table, 'remove', c.componentId)));
  const t = text(panel(root));
  assert.match(t, /미리 계산한 표\(상한 128개\)에 없습니다/);
  assert.match(t, new RegExp(`whatif --project <프로젝트> --add sandbox --remove ${comps.map((c) => c.componentId).join(',')}`));
  // 단독 결과는 표에 있으므로 함께 보인다.
  assert.match(t, /항목별 단독 결과/);
});

test('조합표의 루브릭·카탈로그 버전이 리포트와 다르면 표시하지 않는다', () => {
  const { payload, table } = analyzed();
  for (const bad of [{ ...table, rubricVersion: '0.6' }, { ...table, catalogVersion: '0.0' }]) {
    const html = renderReport(payload.analysis, { whatIf: bad });
    const data = hlData(html);
    assert.equal(data.whatIf.outcomes, undefined, '조합표 자체를 넣지 않는다');
    assert.ok(data.whatIf.unavailable);
    const sec = panel(mount(data));
    assert.match(text(sec), /표시하지 않습니다/);
    assert.equal(findAll(sec, (n) => n.tag === 'input').length, 0);
  }
  // 조합표가 없는 이전 스냅샷도 리포트는 그려지고 CLI를 안내한다.
  const sec = panel(mount({ analysis: payload.analysis, whatIf: null }));
  assert.match(text(sec), /what-if 조합표가 없습니다/);
});

test('리포트 크기 예산: 조합표는 64KB 미만이다', () => {
  const { html, payload } = analyzed();
  const size = Buffer.byteLength(JSON.stringify(payload.whatIf));
  assert.ok(size < 64 * 1024, `${size} bytes`);
  assert.ok(Buffer.byteLength(html) < 512 * 1024);
});
