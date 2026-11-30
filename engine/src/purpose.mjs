// 프로젝트 목적 프로필(docs/spec/engine-cli.md §4.11, 설계 docs/ideas/project-purpose-profile.md).
// 엔진은 목적 문서의 내용을 해석하지 않는다. 후보 파일명 제시, 프로필 형식 검증, 근거 줄 범위 해시,
// 고정 연결표 적용(상태 표지)만 결정론으로 한다. 적합도 점수·개수 요약·순위·추천은 만들지 않는다.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AXES, AXIS_PREFIX, RUBRIC_VERSION, TEXT_LIMIT_BYTES } from './constants.mjs';
import { readTextInside, toPosix } from './fsguard.mjs';
import { detectSecrets, isSensitiveFile, mapStrings } from './redact.mjs';
import { loadPurposeSchema } from './resources.mjs';
import { createValidator } from './schema-validator.mjs';
import { compareCodeUnits, hashJson, normalizeContent, sha256tag, truncate } from './util.mjs';

export const PURPOSE_SCHEMA_VERSION = '0.1';
export const PURPOSE_MAP_VERSION = '0.1';
export const PURPOSE_MAX_SOURCES = 3;
export const PURPOSE_MAX_EVIDENCE_LINES = 20;
export const PURPOSE_MAX_CANDIDATES = 20;
export const PURPOSE_CONFIRMATION = 'chat_approval_recorded_by_agent';

// 고정 목록 v0.1(설계 §2.1). 순서가 곧 표시 순서다(§3.2 원칙 1).
export const PURPOSE_ITEMS = [
  { id: 'speed', label: '속도', definition: '작업 완료 시간, 반복 주기, 대기 최소화를 우선한다는 문장' },
  { id: 'reliability', label: '신뢰성', definition: '결함 방지, 테스트·리뷰 통과, 실패 복구를 우선한다는 문장' },
  { id: 'spec_fidelity', label: '요구사항 충실도', definition: '명세·수용 기준·완료 정의를 지키는 것을 우선한다는 문장' },
  { id: 'cost', label: '비용', definition: '토큰·모델 비용·호출 수 절감을 우선한다는 문장' },
  { id: 'autonomy', label: '자율성', definition: '사람 개입 없이 오래 진행하는 것을 우선한다는 문장' },
  { id: 'safety', label: '안전', definition: '파괴적 작업·외부 접근·권한을 제한하는 것을 우선한다는 문장' },
];
export const PURPOSE_ITEM_IDS = PURPOSE_ITEMS.map((x) => x.id);

// 입장 세 라벨(설계 §2.1). 순위·가중치 없음. unstated는 items에 넣지 않는 기본값이다.
export const STANCES = { prioritized: '중시', accepted_tradeoff: '감수 가능', unstated: '언급 없음' };
export const BASES = { document: '문서 근거', inferred: 'LLM 추정', user: '사용자 입력' };

// 연결표 v0.1(설계 §3.1). 출처는 PRD §7.1 축 정의와 루브릭 §1.9·§3이다. 트리거는 연결 축이 걸린 것만 둔다.
// 실측 지표는 루브릭 §1.9 대역 지표이며, 표지는 축의 maturity·measured를 그대로 옮긴다.
export const PURPOSE_MAP = {
  speed: { axes: ['throughput'], triggers: ['T1', 'T8'] },
  reliability: { axes: ['verification_gate_strength', 'execution_stability'], triggers: ['T1', 'T2', 'T3', 'T4', 'T5', 'T9', 'S2'] },
  spec_fidelity: { axes: ['spec_clarity'], triggers: ['T6', 'T7'] },
  cost: { axes: ['cost_efficiency', 'context_efficiency'], triggers: ['T2', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'S1'] },
  autonomy: { axes: ['autonomy'], triggers: ['T3', 'T4', 'T5', 'S3'] },
  safety: { axes: ['safety_boundary'], triggers: ['T3', 'T4', 'T10', 'S3'] },
};

// 상태 표지 종류(설계 §3.2). 표지 사이에 순서·가중치가 없다. 표시는 이 목록 순서로 고정한다.
export const MARKER_KINDS = {
  axis_unknown: '판단 불가',
  no_structural_evidence: '구조 근거 없음',
  strong_config_on_tradeoff: '감수 가능 축에 강제 구성 있음',
  tension_matched: '긴장 있음',
  synergy_matched: '시너지 있음',
  measured_status: '실측 상태',
};
const MARKER_ORDER = Object.keys(MARKER_KINDS);

// ---------- 후보 파일명(설계 §4.1). 내용은 읽지 않는다 ----------
const DOC_EXT = /\.(md|markdown|mdx|txt|rst|adoc)$/i;
const DOC_NAME = /(readme|prd|spec|plan|policy|policies|requirement|roadmap|vision|goal|purpose|charter|기획|명세|정책|요구|계획|목표)/i;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'vendor', 'coverage', 'target']);
const MAX_DEPTH = 3;
const MAX_VISITED = 5000;

export function purposeCandidates(projectRoot) {
  const found = [];
  let visited = 0;
  const walk = (rel, depth) => {
    let entries;
    try { entries = readdirSync(path.join(projectRoot, rel), { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => compareCodeUnits(a.name, b.name));
    for (const e of entries) {
      if (++visited > MAX_VISITED) return;
      // 심볼릭 링크는 따라가지 않는다(명세 §6 읽기 경계).
      if (e.isSymbolicLink()) continue;
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name.startsWith('.') || SKIP_DIRS.has(e.name) || depth + 1 >= MAX_DEPTH) continue;
        walk(child, depth + 1);
      } else if (e.isFile() && DOC_EXT.test(e.name) && DOC_NAME.test(e.name.replace(DOC_EXT, '')) && !isSensitiveFile(e.name)) {
        let bytes = null;
        try { bytes = lstatSync(path.join(projectRoot, child)).size; } catch { /* 크기 미상 */ }
        found.push({ path: child, depth, bytes });
      }
    }
  };
  walk('', 0);
  // 얕은 경로 먼저, 같은 깊이는 경로 코드 유닛 순. 내용·크기로 순위를 매기지 않는다.
  found.sort((a, b) => a.depth - b.depth || compareCodeUnits(a.path, b.path));
  return {
    candidates: found.slice(0, PURPOSE_MAX_CANDIDATES).map(({ path: p, bytes }) => ({ path: p, bytes })),
    truncated: found.length > PURPOSE_MAX_CANDIDATES || visited > MAX_VISITED,
  };
}

export function purposeTemplate() {
  return {
    purposeSchemaVersion: PURPOSE_SCHEMA_VERSION,
    purposeMapVersion: PURPOSE_MAP_VERSION,
    rubricVersion: RUBRIC_VERSION,
    status: 'draft',
    transmissionNotice: 'pending',
    sources: [],
    items: [],
    notes: [],
    notices: [],
  };
}

// 후보 제시 단계에서는 문서 내용을 열지 않고, 정상 확정본에 기록된 전송 동의만 확인한다.
export function purposeTransmissionAcknowledged(out) {
  try {
    const doc = JSON.parse(readFileSync(path.join(out, 'purpose', 'profile.json'), 'utf8'));
    if (createValidator(loadPurposeSchema())(doc).length) return false;
    const evs = [...doc.items.flatMap((it) => it.evidence), ...doc.notes.flatMap((n) => n.evidence)];
    return doc.status === 'confirmed' && !!doc.confirmedAt && doc.confirmation === PURPOSE_CONFIRMATION
      && evs.every((ev) => ev.rangeHash !== undefined) && doc.transmissionNotice === 'acknowledged';
  } catch { return false; }
}

// ---------- 근거 줄 범위(설계 §2.3) ----------
// 정규화: CRLF → LF, BOM 제거, 줄 끝 공백 제거. 해시만 내고 내용은 돌려주지 않는다(호출자가 저장하지 않게).
function readLines(projectRoot, rel) {
  const r = readTextInside(projectRoot, rel, TEXT_LIMIT_BYTES);
  if (r.status !== 'ok' || r.text === undefined) return { status: r.status === 'ok' ? 'unreadable' : r.status, reason: r.reason };
  const lines = normalizeContent(r.text).split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { status: 'ok', lines };
}

const rangeText = (lines, [start, end]) => lines.slice(start - 1, end).map((l) => l.replace(/[ \t]+$/, '')).join('\n');
export const rangeHashOf = (lines, range) => sha256tag(rangeText(lines, range));

// 경로가 목적 문서로 허용되는가. 결과 디렉터리·.git·민감한 이름은 열지 않는다.
function sourcePathProblem(rel) {
  const parts = toPosix(rel).split('/');
  if (parts.includes('.git') || parts.includes('.harness-lens')) return 'Harness Lens 결과 디렉터리와 .git 안의 파일은 목적 문서로 쓸 수 없다';
  if (isSensitiveFile(rel)) return '민감한 이름의 파일은 열지 않는다';
  return null;
}

// ---------- 형식 검증(P-*) ----------
// mode: 'draft'(LLM 초안, purpose-finalize 입력) 또는 'profile'(확정본, prepare·render 입력).
// 결과: { checks: [{checkId, status, message}], lineCache } — lineCache는 같은 호출 안의 해시 계산에만 쓴다.
export function checkPurposeDoc(doc, { projectRoot, mode, schema = loadPurposeSchema() }) {
  const checks = [];
  const record = (checkId, problems) => checks.push({ checkId, status: problems.length ? 'fail' : 'pass', message: problems.length ? truncate(problems.join('; '), 600) : null });
  const schemaErrors = createValidator(schema)(doc);
  record('P-SCHEMA', schemaErrors.slice(0, 8));
  if (schemaErrors.length) return { checks };

  {
    const p = [];
    if (doc.purposeMapVersion !== PURPOSE_MAP_VERSION) p.push(`purposeMapVersion ${doc.purposeMapVersion} ≠ 엔진 ${PURPOSE_MAP_VERSION}`);
    if (doc.rubricVersion !== RUBRIC_VERSION) p.push(`rubricVersion ${doc.rubricVersion} ≠ 엔진 ${RUBRIC_VERSION}`);
    record('P-VERSION', p);
  }
  {
    const p = [];
    if (mode === 'draft' && doc.status !== 'draft') p.push('초안의 status는 draft여야 한다(확정은 purpose-finalize --confirm이 기록한다)');
    if (mode === 'profile') {
      if (doc.status !== 'confirmed' || !doc.confirmedAt || doc.confirmation !== PURPOSE_CONFIRMATION) p.push('확정 프로필에는 status confirmed, confirmedAt, confirmation이 있어야 한다');
      const evs = [...doc.items.flatMap((it) => it.evidence), ...doc.notes.flatMap((n) => n.evidence)];
      if (evs.some((ev) => ev.rangeHash === undefined)) p.push('확정 프로필의 근거에는 rangeHash가 있어야 한다');
    }
    if (mode === 'draft' && (doc.confirmedAt !== undefined || doc.confirmation !== undefined)) p.push('초안에는 confirmedAt·confirmation을 쓰지 않는다');
    record('P-STATUS', p);
  }
  {
    const p = [];
    const ids = doc.items.map((x) => x.id);
    for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) p.push(`목적 항목 ${id}가 두 번 나온다`);
    record('P-ITEM-UNIQUE', p);
  }
  // 근거 종류별 조건(설계 §2.2): document는 근거 1개 이상, inferred는 reason과 근거 1개 이상, added는 사용자 추가라 user 근거.
  {
    const p = [];
    for (const it of doc.items) {
      if (it.basis === 'document' && !it.evidence.length) p.push(`${it.id}: 문서 근거(document)에는 경로·줄 근거가 1개 이상 필요하다`);
      if (it.basis === 'inferred' && (!it.reason || !it.evidence.length)) p.push(`${it.id}: LLM 추정(inferred)에는 reason과 참고한 경로·줄 근거가 필요하다`);
      if (it.basis !== 'inferred' && it.reason) p.push(`${it.id}: reason은 inferred에만 쓴다`);
      if (it.review === 'added' && it.basis !== 'user') p.push(`${it.id}: 사용자가 추가한 항목(added)의 근거 종류는 user다`);
    }
    for (const [i, n] of doc.notes.entries()) {
      if (n.basis === 'document' && !n.evidence.length) p.push(`notes[${i}]: 문서 근거 메모에는 경로·줄 근거가 필요하다`);
    }
    record('P-BASIS', p);
  }
  // 출처: 사용자가 고른 최대 3개(스키마), 중복 없음, 루트 안의 읽을 수 있는 일반 파일.
  const lineCache = new Map();
  const sourcePaths = new Set();
  {
    const p = [];
    for (const s of doc.sources) {
      if (sourcePaths.has(s.path)) { p.push(`출처 ${s.path}가 두 번 나온다`); continue; }
      sourcePaths.add(s.path);
      const bad = sourcePathProblem(s.path);
      if (bad) { p.push(`${s.path}: ${bad}`); continue; }
      const r = readLines(projectRoot, s.path);
      if (r.status !== 'ok') p.push(`${s.path}: 프로젝트 루트 안의 읽을 수 있는 텍스트 파일이 아니다(${r.reason ?? r.status})`);
      else lineCache.set(s.path, r.lines);
    }
    if (mode === 'draft' && doc.sources.length && doc.transmissionNotice !== 'acknowledged') {
      p.push('문서를 읽었다면 transmissionNotice는 acknowledged여야 한다(첫 실행 전송 고지와 동의, 프로토콜 §4)');
    }
    record('P-SOURCES', p);
  }
  // 근거: 고른 출처 안, 줄 범위가 파일 안, 근거당 20줄 이하, 원문 인용 없음.
  {
    const p = [];
    const verbatim = [];
    const each = (where, ev, fields = []) => {
      const tag = `${where} ${ev.path}:${ev.lines[0]}-${ev.lines[1]}`;
      if (!sourcePaths.has(ev.path)) { p.push(`${tag}: sources에 없는 경로다`); return; }
      const lines = lineCache.get(ev.path);
      if (!lines) return;
      const [start, end] = ev.lines;
      if (start > end) { p.push(`${tag}: 시작 줄이 끝 줄보다 크다`); return; }
      if (end - start + 1 > PURPOSE_MAX_EVIDENCE_LINES) p.push(`${tag}: 근거당 ${PURPOSE_MAX_EVIDENCE_LINES}줄을 넘는다`);
      if (end > lines.length) { p.push(`${tag}: 파일은 ${lines.length}줄이다`); return; }
      for (const [field, value] of [['summary', ev.summary], ...fields]) {
        if (value && quotesRange(value, lines.slice(start - 1, end))) verbatim.push(`${tag}: ${field}가 원문 줄을 그대로 옮겼다. 한 줄 요약으로 다시 쓴다`);
      }
    };
    doc.items.forEach((it) => it.evidence.forEach((ev) => each(it.id, ev, [['reason', it.reason]])));
    doc.notes.forEach((n, i) => n.evidence.forEach((ev) => each(`notes[${i}]`, ev, [['text', n.text]])));
    record('P-EVIDENCE', p);
    record('P-NO-QUOTE', verbatim);
  }
  {
    const hits = [];
    mapStrings(doc, (s, at) => {
      const kinds = detectSecrets(s);
      if (kinds.length) hits.push(`${at}: ${kinds.join(',')}`);
      return s;
    });
    record('P-SECRET', hits);
  }
  return { checks, lineCache };
}

// 원문 인용 탐지(설계 §1.3 "원문 인용은 남기지 않는다"). 20자 이상 줄이 요약에 그대로 있거나, 20자 이상 요약이 범위에 그대로 있으면 인용이다.
function quotesRange(summary, rangeLines) {
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  const sum = squash(summary);
  const joined = squash(rangeLines.join(' '));
  if ([...sum].length >= 20 && joined.includes(sum)) return true;
  return rangeLines.some((l) => {
    const t = squash(l.replace(/^[#>*\-\d.\s|]+/, ''));
    return [...t].length >= 20 && sum.includes(t);
  });
}

// purpose-finalize --confirm: 검증을 통과한 초안에 해시와 확정 정보를 붙인다. 내용 문장은 바꾸지 않는다.
export function confirmProfile(draft, lineCache, confirmedAt) {
  const withHash = (ev) => ({ ...ev, rangeHash: rangeHashOf(lineCache.get(ev.path), ev.lines) });
  return {
    ...draft,
    status: 'confirmed',
    confirmedAt,
    confirmation: PURPOSE_CONFIRMATION,
    items: [...draft.items]
      .sort((a, b) => PURPOSE_ITEM_IDS.indexOf(a.id) - PURPOSE_ITEM_IDS.indexOf(b.id))
      .map((it) => ({ ...it, evidence: it.evidence.map(withHash) })),
    notes: draft.notes.map((n) => ({ ...n, evidence: n.evidence.map(withHash) })),
  };
}

export const profileHash = (profile) => hashJson(profile);

// 대입에 쓰는 항목인가(설계 §2.2·§2.4). rejected는 기록만, inferred는 사용자가 채택(accepted·edited)한 것만 쓴다.
export function adoption(item) {
  if (item.review === 'rejected') return { adopted: false, reason: 'rejected_by_user' };
  if (item.basis === 'inferred' && item.review !== 'accepted' && item.review !== 'edited') return { adopted: false, reason: 'inferred_not_adopted' };
  return { adopted: true, reason: null };
}

// ---------- 근거 문서 변화(설계 R3) ----------
// prepare가 확정 프로필 근거의 줄 범위를 다시 해시해, 달라졌거나 읽을 수 없는 범위만 경로·줄로 돌려준다.
// 프로필을 바꾸거나 무효로 하지 않는다.
export function changedEvidence(profile, projectRoot) {
  const out = [];
  const cache = new Map();
  const seen = new Set();
  const evs = [...profile.items.flatMap((it) => it.evidence), ...profile.notes.flatMap((n) => n.evidence)];
  for (const ev of evs) {
    const key = `${ev.path}:${ev.lines[0]}-${ev.lines[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!cache.has(ev.path)) cache.set(ev.path, sourcePathProblem(ev.path) ? { status: 'escape' } : readLines(projectRoot, ev.path));
    const r = cache.get(ev.path);
    if (r.status !== 'ok' || ev.lines[1] > r.lines.length) out.push({ path: ev.path, lines: ev.lines, status: 'missing' });
    else if (rangeHashOf(r.lines, ev.lines) !== ev.rangeHash) out.push({ path: ev.path, lines: ev.lines, status: 'changed' });
  }
  return out.sort((a, b) => compareCodeUnits(a.path, b.path) || a.lines[0] - b.lines[0] || a.lines[1] - b.lines[1]);
}

// 결과 디렉터리의 확정 프로필을 읽는다. 없으면 null, 형식이 깨졌으면 { invalid }.
export function loadProfile(out, projectRoot) {
  const file = path.join(out, 'purpose', 'profile.json');
  if (!existsSync(file)) return null;
  let doc;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch { return { invalid: ['profile.json이 올바른 JSON이 아니다'] }; }
  const { checks } = checkPurposeDoc(doc, { projectRoot, mode: 'profile' });
  // 근거 문서가 바뀌거나 사라진 것은 형식 오류가 아니라 "근거 문서 바뀜" 표시 대상이다(R3).
  // 연결표·루브릭 버전 차이도 형식 오류가 아니라 표지를 끄고 "다시 확인 필요"를 보일 대상이다(설계 §2.6).
  const tolerated = new Set(['P-EVIDENCE', 'P-SOURCES', 'P-NO-QUOTE', 'P-VERSION']);
  const fails = checks.filter((c) => c.status === 'fail' && !tolerated.has(c.checkId));
  if (fails.length) return { invalid: fails.map((c) => `${c.checkId}: ${c.message}`) };
  return { profile: doc };
}

// 스냅샷에 남기는 참조(설계 §2.5). 프로필 내용은 스냅샷에 넣지 않는다.
export function purposeRefOf(profile, projectRoot) {
  return {
    profileHash: profileHash(profile),
    confirmedAt: profile.confirmedAt,
    purposeMapVersion: profile.purposeMapVersion,
    changedEvidence: changedEvidence(profile, projectRoot),
  };
}

// 히스토리까지 뒤져 해시가 같은 프로필을 찾는다(리포트가 스냅샷이 쓴 프로필을 보일 때).
export function findProfileByHash(out, hash) {
  const dir = path.join(out, 'purpose');
  const files = [path.join(dir, 'profile.json')];
  try {
    for (const f of readdirSync(path.join(dir, 'history')).sort(compareCodeUnits).reverse()) files.push(path.join(dir, 'history', f));
  } catch { /* 이력 없음 */ }
  for (const f of files) {
    try {
      const doc = JSON.parse(readFileSync(f, 'utf8'));
      if (profileHash(doc) === hash) return doc;
    } catch { /* 건너뜀 */ }
  }
  return null;
}

// ---------- 상태 표지(설계 §3.2) ----------
// 입력: 확정 프로필과 분석({rubricVersion, engine: {axes, tensionCandidates}}). 같은 입력이면 같은 출력이다.
// 항목은 고정 순서, 축은 PRD §7.1 순서. 트리거는 그것이 걸린 연결 축 중 첫 축에 한 번만 붙인다(축별로 중복해 세지 않게).
export function purposeMarkers(profile, analysis) {
  const versionProblem = profile.purposeMapVersion !== PURPOSE_MAP_VERSION ? 'purpose_map_version_changed'
    : profile.rubricVersion !== analysis.rubricVersion ? 'rubric_version_changed' : null;
  const axisById = new Map(analysis.engine.axes.map((a) => [a.axis, a]));
  const byItem = new Map(profile.items.map((it) => [it.id, it]));
  const items = PURPOSE_ITEMS.map(({ id }) => {
    const it = byItem.get(id);
    if (!it) return { id, stance: 'unstated', adopted: false, axes: [] };
    const { adopted, reason } = adoption(it);
    const base = { id, stance: it.stance, basis: it.basis, review: it.review, adopted, excludedReason: reason };
    if (!adopted || versionProblem) return { ...base, axes: [] };
    const linked = AXES.filter((a) => PURPOSE_MAP[id].axes.includes(a));
    const attached = new Set();
    const axes = linked.map((axis) => {
      const a = axisById.get(axis);
      const markers = [];
      if (a.levelStatus === 'unknown') markers.push({ kind: 'axis_unknown', refs: ['COM-01'] });
      if (it.stance === 'prioritized' && a.levelStatus === 'assessed' && a.level === 0) markers.push({ kind: 'no_structural_evidence', refs: [a.source.ruleId ?? `${AXIS_PREFIX[axis]}-L0-00`] });
      if (it.stance === 'accepted_tradeoff' && a.levelStatus === 'assessed' && a.level >= 4) markers.push({ kind: 'strong_config_on_tradeoff', level: a.level, refs: [a.source.ruleId] });
      for (const t of analysis.engine.tensionCandidates) {
        if (!PURPOSE_MAP[id].triggers.includes(t.tensionId) || !t.axes.includes(axis) || attached.has(t.tensionId)) continue;
        attached.add(t.tensionId);
        markers.push({ kind: t.kind === 'synergy' ? 'synergy_matched' : 'tension_matched', tensionId: t.tensionId, axes: t.axes, refs: [t.tensionId, ...t.evidenceIds] });
      }
      markers.push(measuredMarker(a));
      markers.sort((x, y) => MARKER_ORDER.indexOf(x.kind) - MARKER_ORDER.indexOf(y.kind) || compareCodeUnits(x.tensionId ?? '', y.tensionId ?? ''));
      return { axis, level: a.level, levelStatus: a.levelStatus, ruleId: a.source.ruleId, markers };
    });
    return { ...base, axes };
  });
  return { purposeMapVersion: PURPOSE_MAP_VERSION, available: !versionProblem, unavailableReason: versionProblem, items };
}

function measuredMarker(a) {
  if (a.maturity?.state === 'measured' && a.measured) {
    return { kind: 'measured_status', state: 'measured', band: a.measured.band, bandRuleId: a.measured.bandRuleId, heuristic: a.measured.heuristic, refs: [a.measured.bandRuleId, ...a.measured.metrics.map((m) => m.metricId)] };
  }
  return { kind: 'measured_status', state: 'predicted', blockedReason: a.maturity?.blockedReason ?? null, refs: a.maturity?.blockedReason ? [a.maturity.blockedReason] : [] };
}

// 압축 인벤토리용 요약 행(설계 §4.2-6): [항목, 입장, 축, 표지 종류, 근거 ID…]. 실측 상태는 axes에 이미 있어 뺀다.
// 문서 경로·요약은 넣지 않는다.
export function purposeCompactRows(markers) {
  if (!markers.available) return { purposeMapVersion: markers.purposeMapVersion, unavailableReason: markers.unavailableReason, rows: [] };
  const rows = [];
  for (const it of markers.items) {
    if (!it.adopted) continue;
    for (const ax of it.axes) for (const m of ax.markers) if (m.kind !== 'measured_status') rows.push([it.id, it.stance, ax.axis, m.kind, ...m.refs]);
  }
  return { purposeMapVersion: markers.purposeMapVersion, rows };
}

// 리포트 데이터(engine-cli.md §4.11.4 render). 스냅샷이 쓴 프로필을 해시로 찾아 표지를 다시 계산한다.
// 프로필 쪽은 리포트 표시에 필요한 필드만 옮긴다(경로·줄·한 줄 요약, 해시·원문 없음).
export function purposeReportData(out, analysis) {
  const ref = analysis.meta.purposeRef;
  if (!ref) return null;
  const profile = findProfileByHash(out, ref.profileHash);
  if (!profile) return { missing: true, ref };
  const evs = (list) => list.map((e) => ({ path: e.path, lines: e.lines, summary: e.summary }));
  return {
    ref,
    profile: {
      confirmedAt: profile.confirmedAt,
      confirmation: profile.confirmation,
      sources: profile.sources.map((s) => s.path),
      items: profile.items.map((it) => ({ id: it.id, stance: it.stance, basis: it.basis, review: it.review, reason: it.reason ?? null, evidence: evs(it.evidence) })),
      notes: profile.notes.map((n) => ({ text: n.text, basis: n.basis, evidence: evs(n.evidence) })),
      notices: profile.notices,
    },
    markers: purposeMarkers(profile, analysis),
  };
}
