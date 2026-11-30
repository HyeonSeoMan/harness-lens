// 리포트 "목적에 비춘 결과"와 what-if 목적 라벨(PRD FR-07(d), engine-cli.md §4.11): 고정 순서, 고정 머리말,
// 근거 종류 라벨, 근거 문서 바뀜·버전 가드, 점수·개수·판정 표현 없음, what-if는 라벨만.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { analyze, engine, exampleInterpretation, makeProject } from './helpers.mjs';
import { reportClient } from '../engine/src/report/client.mjs';
import { PURPOSE_MAP_VERSION } from '../engine/src/purpose.mjs';
import { RUBRIC_VERSION } from '../engine/src/constants.mjs';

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
const sectionOf = (root, id) => findAll(root, (n) => n.tag === 'section' && n.attrs.id === id)[0];
const hlData = (html) => JSON.parse(/<script type="application\/json" id="hl-data">(.*)<\/script>/.exec(html)[1]);
const clone = (x) => JSON.parse(JSON.stringify(x));

let cached = null;
function analyzed() {
  if (cached) return cached;
  const p = makeProject('harness-before');
  writeFileSync(path.join(p.project, 'PRD.md'), `${Array.from({ length: 12 }, (_, i) => `${i + 1}번째 줄: 목적 문서 본문`).join('\n')}\n`);
  const prep = engine(['purpose-prepare', '--project', p.project, '--out', p.out, '--json']);
  assert.equal(prep.code, 0, prep.stderr);
  const ev = { path: 'PRD.md', lines: [2, 4], summary: '결함 방지를 우선한다고 적었다' };
  const draft = {
    purposeSchemaVersion: '0.1', purposeMapVersion: PURPOSE_MAP_VERSION, rubricVersion: RUBRIC_VERSION, status: 'draft', transmissionNotice: 'acknowledged',
    sources: [{ path: 'PRD.md', selectedBy: 'user' }],
    items: [
      { id: 'reliability', stance: 'prioritized', basis: 'document', review: 'accepted', evidence: [ev] },
      { id: 'speed', stance: 'accepted_tradeoff', basis: 'inferred', review: 'accepted', reason: '속도 우선 문장이 없다', evidence: [ev] },
      { id: 'cost', stance: 'prioritized', basis: 'inferred', review: 'rejected', reason: '근거가 약하다', evidence: [ev] },
      { id: 'safety', stance: 'prioritized', basis: 'user', review: 'added', evidence: [] },
    ],
    notes: [{ text: '오프라인에서 열리는 리포트', basis: 'user', evidence: [] }],
    notices: ['instruction_targets_analyzer'],
  };
  mkdirSync(path.join(p.out, 'purpose'), { recursive: true });
  writeFileSync(prep.json.draftPath, JSON.stringify(draft));
  const fin = engine(['purpose-finalize', '--project', p.project, '--out', p.out, '--now', '2026-11-30T08:00:00Z', '--confirm', '--json']);
  assert.equal(fin.code, 0, fin.stdout);
  const r = analyze({ project: p.project, out: p.out, now: '2026-11-30T09:00:00Z', interpretation: exampleInterpretation('harness-before'), extra: ['--no-sessions'] });
  assert.equal(r.fin.code, 0, r.fin.stdout);
  cached = { payload: hlData(readFileSync(path.join(p.out, 'report.html'), 'utf8')) };
  process.on('exit', p.cleanup);
  return cached;
}

test('확정 프로필이 없으면 목적 영역을 숨기고 what-if에도 목적 라벨이 없다', () => {
  const payload = clone(analyzed().payload);
  payload.purpose = null;
  const root = mount(payload);
  assert.equal(sectionOf(root, 'purpose'), undefined);
  assert.ok(!root.textContent.includes('목적 관련('));
});

test('목적 영역: 고정 머리말·확정 방식, 6개 항목 고정 순서, 근거 종류 라벨, 거절·메모·지시문 알림', () => {
  const root = mount(analyzed().payload);
  const sec = sectionOf(root, 'purpose');
  assert.ok(sec, '목적 영역이 있다');
  const t = sec.textContent;
  assert.match(t, /확정한 목적에 기존 분석 결과를 비춘 것이며, 적합도 평가나 변경 추천이 아니다/);
  assert.match(t, /2026-11-30 \(채팅 승인, 에이전트 기록\)/);
  const order = ['속도', '신뢰성', '요구사항 충실도', '비용', '자율성', '안전'].map((n) => {
    const i = findAll(sec, (x) => x.attrs.class?.includes('purpose-item')).findIndex((x) => x.textContent.startsWith(n));
    assert.ok(i >= 0, `${n} 항목`);
    return i;
  });
  assert.deepEqual(order, [...order].sort((a, b) => a - b), '고정 순서');
  assert.match(t, /요구사항 충실도 · 언급 없음/);
  assert.match(t, /LLM 추정, 사용자 채택/);
  assert.match(t, /문서 근거/);
  assert.match(t, /사용자 입력/);
  assert.match(t, /PRD\.md:2-4/);
  assert.match(t, /사용자가 거절해 대입하지 않았습니다/);
  const rejected = findAll(sec, (x) => x.attrs.class?.includes('purpose-item')).find((x) => x.textContent.startsWith('비용'));
  assert.match(rejected.textContent, /LLM 추정, 사용자 거절/);
  assert.ok(!rejected.textContent.includes('사용자 채택'), '거절한 동일 항목 안에 채택 라벨이 없어야 한다');
  assert.match(t, /목록 밖 목적\(대입하지 않음\)/);
  assert.match(t, /오프라인에서 열리는 리포트/);
  assert.match(t, /분석 도구를 겨냥한 지시문/);
  assert.match(t, /실측 아님: /, '실측 상태 표지');
  // 점수·개수 요약·판정 표현 없음.
  for (const banned of [/%/, /적합도\s*\d/, /개 중/, /충족/, /부적합/, /✓|✔|✗/, /추천합니다|해야 합니다/]) assert.ok(!banned.test(t), String(banned));
  // 표지 영역은 접근성용 표로도 있다.
  assert.ok(findAll(sec, (n) => n.tag === 'table').length >= 3);
});

test('근거 문서 바뀜, 버전 가드, 찾을 수 없는 프로필을 각각 알린다', () => {
  const base = analyzed().payload;
  const changed = clone(base);
  changed.purpose.ref.changedEvidence = [{ path: 'PRD.md', lines: [2, 4], status: 'changed' }];
  assert.match(sectionOf(mount(changed), 'purpose').textContent, /근거 문서 바뀜, 재확인 필요: PRD\.md:2-4\(바뀜\)/);

  const off = clone(base);
  off.purpose.markers = { ...off.purpose.markers, available: false, unavailableReason: 'purpose_map_version_changed', items: off.purpose.markers.items.map((it) => ({ ...it, axes: [] })) };
  const offRoot = mount(off);
  const offText = sectionOf(offRoot, 'purpose').textContent;
  assert.match(offText, /연결표 버전이 달라 다시 확인 필요/);
  assert.ok(!/실측 아님|맞음/.test(offText), '표지를 보이지 않는다');
  assert.ok(!offRoot.textContent.includes('목적 관련('), 'what-if 라벨도 끈다');

  const missing = clone(base);
  missing.purpose = { missing: true, ref: base.purpose.ref };
  assert.match(sectionOf(mount(missing), 'purpose').textContent, /찾을 수 없어 표시하지 않습니다/);
});

test('what-if 패널: 목적 관련 축과 트리거에 라벨만 붙이고, 체크박스는 미리 고르지 않는다', () => {
  const { payload } = analyzed();
  const root = mount(payload);
  const sec = sectionOf(root, 'whatif');
  assert.match(sec.textContent, /라벨은 확정한 목적의 연결 축과 그 축이 걸린 트리거를 표시할 뿐입니다/);
  const boxes = findAll(sec, (n) => n.tag === 'input');
  assert.ok(boxes.length > 0 && boxes.every((b) => !b.checked), '기본은 현재 구성 그대로');
  const i = payload.whatIf.items.findIndex((it) => it[0] === 'add' && it[1] === 'stop-verify-hook');
  const box = boxes.find((b) => b.attrs.id === `wi-${i}`);
  box.checked = true;
  box.fire('change');
  const result = findAll(sec, (n) => n.attrs.class === 'wi-result')[0];
  const rows = findAll(result, (n) => n.tag === 'tr').map((r) => r.textContent);
  assert.ok(rows.some((r) => r.startsWith('검증 게이트 강도') && r.includes('목적 관련(중시)')), '신뢰성(중시) → VG');
  assert.ok(rows.some((r) => r.startsWith('처리 속도') && r.includes('목적 관련(감수 가능)')), '속도(감수 가능) → TP');
  assert.ok(rows.some((r) => r.startsWith('명세 명확성') && !r.includes('목적 관련')), '연결되지 않은 축은 라벨 없음');
  assert.ok(rows.some((r) => r.startsWith('비용 효율') && !r.includes('목적 관련')), '거절한 cost는 라벨 없음');
  const t = result.textContent;
  const added = findAll(result, (n) => n.tag === 'li').map((n) => n.textContent);
  assert.ok(added.some((x) => x.startsWith('T1 긴장') && x.includes('목적 관련(중시)') && x.includes('목적 관련(감수 가능)')), '새로 맞은 T1(VG↔TP)에 두 라벨');
  assert.ok(added.some((x) => x.startsWith('S2 시너지') && x.includes('목적 관련(중시)') && !x.includes('감수 가능')));
  assert.ok(!/목적에 (더 )?맞|최적|추천/.test(t));
});
