// 두 분석의 결정론적 비교(engine-cli.md §4.7, FR-06). 수준과 구성만 보고 LLM 해석 텍스트는 보지 않는다.
// 구성 요소 ID는 (kind, origin, 식별 키)의 해시라서 같은 ID끼리 짝지으면 된다.
import { changeId, compareTuples } from './util.mjs';

const BASE_KINDS = ['instructions', 'settings', 'skill', 'agent', 'mcp_server', 'plugin'];

const CHANGE_ORDER = { added: 0, removed: 1, modified: 2, unknown: 3 };

function blindPaths(doc) {
  return new Set(doc.engine.inventory.sources.filter((s) => s.status === 'unreadable' || s.status === 'out_of_scope').map((s) => s.path));
}

// 종류별 수집 규칙 버전. 과거 자료는 수집 결과의 형태로 복원하며 엔진 버전 문자열은 보지 않는다.
// null은 그 엔진이 해당 종류를 수집하지 않았다는 뜻이다(constants.mjs COLLECTOR_VERSIONS).
export function collectorVersionsOf(doc) {
  const info = doc.meta.engineInfo;
  if (info.collectorVersions) return info.collectorVersions;
  const inv = doc.engine.inventory;
  // 루브릭 0.4부터 CI·Git Hook 수집이 계약에 포함된다. 당시 파일이 0개여도 미지원이 아니다.
  const [rubricMajor, rubricMinor] = doc.rubricVersion.split('.').map(Number);
  const repositoryGatesSupported = rubricMajor > 0 || (rubricMajor === 0 && rubricMinor >= 4);
  const imported = inv.components.some((c) => c.kind === 'hook' && Object.hasOwn(c.attributes, 'blockingMarkerVia'));
  const collected = (kind, pattern) => inv.components.some((c) => c.kind === kind) || inv.sources.some((s) => pattern.test(s.path));
  return { ...Object.fromEntries(BASE_KINDS.map((k) => [k, '1'])), hook: imported ? '2' : '1',
    ci: repositoryGatesSupported || collected('ci', /(?:^|\/)\.github\/workflows\//) ? '1' : null,
    git_hook: repositoryGatesSupported || collected('git_hook', /(?:^|\/)(?:\.githooks|\.husky|\.git\/hooks)\//) ? '1' : null, harness_lens: '1' };
}

// 과거 스냅샷은 원본을 수정하지 않는다. 같은 프로젝트·범위의 재수집 결과가 종류·ID·전체 해시까지
// 일치할 때만 그 구성 요소의 이전 규칙 해시를 보완한다. 불일치하면 현재 파일을 과거 파일로 간주하지 않는다.
export function withCollectorProvenance(snapshot, recollected) {
  const out = structuredClone(snapshot);
  if (snapshot.meta.project.rootPathHash !== recollected.meta.project.rootPathHash || snapshot.meta.scope.preset !== recollected.meta.scope.preset) return out;
  const current = new Map(recollected.engine.inventory.components.map((c) => [c.id, c]));
  for (const c of out.engine.inventory.components) {
    const r = current.get(c.id);
    if (r?.kind === c.kind && r.contentHash === c.contentHash && r.ruleHashes) c.ruleHashes = { ...r.ruleHashes };
  }
  return out;
}

export function diffAnalyses(prev, cur) {
  const from = prev.meta.snapshotId;
  const to = cur.meta.snapshotId;
  const limitations = [];
  let comparability = 'full';
  const reasonAll = [];
  const metricsChanged = (prev.meta.engineInfo.metricSetVersion ?? '1') !== (cur.meta.engineInfo.metricSetVersion ?? '1');
  const limit = (code, message) => {
    if (comparability === 'full') comparability = 'limited';
    limitations.push({ code, message });
  };
  if (prev.schemaVersion !== cur.schemaVersion) {
    comparability = 'none';
    limitations.push({ code: 'schema_version_changed', message: `스키마 버전이 달라(${prev.schemaVersion} → ${cur.schemaVersion}) 변경 목록만 비교한다.` });
  } else {
    if (prev.rubricVersion !== cur.rubricVersion) {
      limit('rubric_version_changed', `루브릭 버전이 달라(${prev.rubricVersion} → ${cur.rubricVersion}) 축 수준을 비교할 수 없다.`);
      reasonAll.push('rubric_version_changed');
    }
    if (prev.meta.scope.preset !== cur.meta.scope.preset) {
      limit('scope_changed', `분석 범위가 달라(${prev.meta.scope.preset} → ${cur.meta.scope.preset}) 범위 밖 출처의 변경은 미확인이다.`);
    }
    if (prev.meta.engineInfo.sessionParserVersion !== cur.meta.engineInfo.sessionParserVersion) {
      limit('session_parser_changed', '세션 파서 버전이 달라 실측 상태 축은 비교할 수 없다.');
    }
  }

  // 목적 프로필이 바뀌어도 축 비교 가능성은 그대로다. 사실만 알린다(engine-cli.md §4.11.4).
  const pp = prev.meta.purposeRef ?? null;
  const cp = cur.meta.purposeRef ?? null;
  if ((pp?.profileHash ?? null) !== (cp?.profileHash ?? null)) {
    const at = (r) => (r ? `${r.confirmedAt.slice(0, 10)} 확정` : '없음');
    limitations.push({ code: 'purpose_profile_changed', message: `목적 프로필이 바뀜(${at(pp)} → ${at(cp)}). 축 수준 비교와는 무관하며, 목적에 비춘 표시는 각 스냅샷이 쓴 프로필 기준이다.` });
  }

  // 내장 근거(origin=builtin)는 사용자 구성이 아니므로 구성 변경 목록에 넣지 않는다(루브릭 §1.10).
  const userComps = (doc) => doc.engine.inventory.components.filter((c) => c.origin !== 'builtin');
  const prevComps = new Map(userComps(prev).map((c) => [c.id, c]));
  const curComps = new Map(userComps(cur).map((c) => [c.id, c]));
  // 수집기 변경은 종류별로 본다. 한쪽이 수집하지 않은 종류(새 수집 대상)는 신규·삭제·수정을 모두 미확인으로,
  // 해시 입력만 바뀐 종류는 짝짓기는 그대로 두고 수정 판정만 이전 규칙 해시로 한다.
  const pv = collectorVersionsOf(prev);
  const cv = collectorVersionsOf(cur);
  const kinds = [...new Set([...prevComps.values(), ...curComps.values()].map((c) => c.kind))].sort();
  const targetChanged = kinds.filter((k) => (pv[k] ?? null) === null || (cv[k] ?? null) === null);
  const ruleChanged = kinds.filter((k) => !targetChanged.includes(k) && pv[k] !== cv[k]);
  const prevBlind = blindPaths(prev);
  const curBlind = blindPaths(cur);
  const scopeChanged = prev.meta.scope.preset !== cur.meta.scope.preset;
  const outOfProject = (c) => c.origin === 'user' || c.origin === 'managed';
  const changes = [];
  const collectorUnknown = new Set();
  const push = (c, change) => changes.push({
    changeId: changeId(from, to, c.id, change), componentId: c.id, kind: c.kind, name: c.name, change, paths: c.paths,
  });
  // 해시 입력이 바뀐 종류: 같은 해시면 입력이 같다. 다르면 현재 쪽의 이전 규칙 해시로 다시 보고,
  // 그것도 같으면 새로 해시에 넣은 입력(예: import)의 변경 여부를 알 수 없어 미확인이다.
  const hashChange = (p, c) => {
    if (p.contentHash === c.contentHash) return null;
    // 자기 배포본은 대상 하네스의 파일 수정과 분리한다.
    if (c.kind === 'harness_lens') { collectorUnknown.add(c.kind); return 'unknown'; }
    if (!ruleChanged.includes(c.kind)) return 'modified';
    const old = c.ruleHashes?.[pv[c.kind]];
    if (old !== undefined && old !== p.contentHash) return 'modified';
    const reverse = p.ruleHashes?.[cv[c.kind]];
    if (reverse !== undefined && reverse !== c.contentHash) return 'modified';
    collectorUnknown.add(c.kind);
    return 'unknown';
  };
  for (const c of curComps.values()) {
    const p = prevComps.get(c.id);
    if (!p) {
      if (targetChanged.includes(c.kind)) collectorUnknown.add(c.kind);
      const blind = c.paths.some((x) => prevBlind.has(x)) || (scopeChanged && outOfProject(c)) || targetChanged.includes(c.kind);
      push(c, blind ? 'unknown' : 'added');
    } else if (targetChanged.includes(c.kind) && p.contentHash !== c.contentHash) {
      collectorUnknown.add(c.kind);
      push(c, 'unknown');
    } else {
      const change = hashChange(p, c);
      if (change) push(c, change);
    }
  }
  for (const p of prevComps.values()) {
    if (curComps.has(p.id)) continue;
    if (targetChanged.includes(p.kind)) collectorUnknown.add(p.kind);
    const blind = p.paths.some((x) => curBlind.has(x)) || (scopeChanged && outOfProject(p)) || targetChanged.includes(p.kind);
    push(p, blind ? 'unknown' : 'removed');
  }
  if (collectorUnknown.size) {
    const list = (ks) => ks.filter((k) => collectorUnknown.has(k)).join(', ');
    limit('collector_version_changed', `수집 규칙이 달라진 종류가 있다(${[
      list(targetChanged) && `새 수집 대상 ${list(targetChanged)}`,
      list(ruleChanged) && `해시 입력 변경 ${list(ruleChanged)}`,
      collectorUnknown.has('harness_lens') && '분석 도구 배포본 변경',
    ].filter(Boolean).join(' · ')}). 이 종류에서 수집기 변경과 구별할 수 없는 후보만 미확인으로 표시하고, 해시 입력이 같은 구성 요소의 변경은 그대로 비교한다.`);
  }
  changes.sort((a, b) => compareTuples([CHANGE_ORDER[a.change], a.kind, a.name, a.componentId], [CHANGE_ORDER[b.change], b.kind, b.name, b.componentId]));
  if (metricsChanged) limit('metric_definition_changed', '처리 속도·자율성의 작업 세션 집계 정의가 달라 이 두 축은 비교할 수 없다.');

  const axisDeltas = comparability === 'none' ? [] : cur.engine.axes.map((a) => {
    const p = prev.engine.axes.find((x) => x.axis === a.axis);
    const previousState = p?.maturity?.state ?? 'predicted';
    const currentState = a.maturity?.state ?? 'predicted';
    let comparable = true;
    let reason = null;
    if (reasonAll.length) { comparable = false; reason = reasonAll[0]; }
    else if (metricsChanged && ['throughput', 'autonomy'].includes(a.axis)) { comparable = false; reason = 'metric_definition_changed'; }
    else if (limitations.some((l) => l.code === 'session_parser_changed') && (previousState === 'measured' || currentState === 'measured')) {
      comparable = false; reason = 'session_parser_changed';
    } else if (previousState !== currentState) reason = 'maturity_changed';
    return { axis: a.axis, previousLevel: p?.level ?? null, currentLevel: a.level, previousState, currentState, comparable, reason };
  });

  return {
    previousSnapshotId: from,
    previousAnalyzedAt: prev.meta.analyzedAt,
    comparability,
    limitations,
    componentChanges: changes,
    axisDeltas,
  };
}
