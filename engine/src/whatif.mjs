// what-if 루브릭 재계산(engine-cli.md §4.10, docs/ideas/what-if-simulator.md). 성능 예측이 아니다.
// 가상 구성 = 현재 근거 − 끈 구성 요소의 근거 + 켠 기술 묶음의 가상 근거. 같은 computeAxes·computeTensions로 다시 계산한다.
// 분석 대상 파일을 읽거나 쓰지 않는다. 입력은 collect 직후(축 계산 전) 근거의 복사본이다.
import { AXES } from './constants.mjs';
import { computeAxes, computeTensions } from './rubric.mjs';
import { TECHNIQUE_CATALOG } from './technique-catalog.mjs';
import { compareCodeUnits } from './util.mjs';

// 브라우저 리포트에 미리 계산해 넣는 다항목 조합의 상한. 단독 결과는 상한과 별개로 모두 넣는다.
export const WHATIF_COMBINATION_LIMIT = 128;

// 결합 규칙: 여러 근거가 함께 있어야 성립한다. 결과가 이 규칙으로 정해지면 "결합으로 정해짐"을 밝힌다.
export const isCombinationRule = (ruleId) => /-L\d-70$/.test(ruleId ?? '') || ruleId === 'ES-L4-54';

const cloneEvidence = (e) => ({ ...e, ruleIds: [...e.ruleIds], secondaryAxes: [...(e.secondaryAxes ?? [])], _tags: { ...e._tags } });

// collect 결과에서 재계산에 필요한 것만 복사한다. computeAxes는 결합 규칙 ID를 근거에 덧붙이므로 반드시 축 계산 전에 부른다.
export function whatIfBase(col, { scope }) {
  return {
    scope,
    evidence: col.evidence.map(cloneEvidence),
    components: col.components.map(({ id, kind, origin, name }) => ({ id, kind, origin, name })),
    sources: col.sources,
    alwaysLoadedLines: col.alwaysLoaded.lines,
    hooksDisabled: !!col.hooksDisabled,
    selfComponentId: col.selfComponentId,
  };
}

const live = (evs) => evs.filter((e) => !e.void);
const hasRule = (evs, r) => live(evs).some((e) => e.ruleIds.includes(r));

function presentInCurrent(t, evs) {
  const m = t.matchesExisting;
  if (m.allRuleIds) return m.allRuleIds.every((r) => hasRule(evs, r));
  if (m.anyRuleIds) return m.anyRuleIds.some((r) => hasRule(evs, r));
  if (m.allAgentsMaxTurns) {
    const agents = live(evs).filter((e) => e._tags.agent);
    return agents.length > 0 && agents.every((a) => !a._tags.noMaxTurns);
  }
  return false;
}

// 끌 수 있는 현재 구성 요소: 사용자 구성(내장·Harness Lens 자신 제외) 중 근거가 하나 이상 있는 것.
export function removableComponents(base) {
  const withEvidence = new Set(base.evidence.map((e) => e.componentId));
  return base.components
    .filter((c) => c.origin !== 'builtin' && c.id !== base.selfComponentId && withEvidence.has(c.id))
    .map((c) => ({ componentId: c.id, kind: c.kind, name: c.name, origin: c.origin }));
}

export function whatIfOptions(base) {
  return {
    techniques: TECHNIQUE_CATALOG.techniques.map((t) => ({
      id: t.id, label: t.label, kind: t.kind, present: presentInCurrent(t, base.evidence),
      ruleIds: t.grants.map((g) => g.ruleId), transform: t.transform ?? null, assumptions: t.assumptions, sources: t.sources,
    })),
    components: removableComponents(base),
  };
}

function virtualEvidence(t, g, i, hooksDisabled) {
  const componentId = `vc_${t.id}`;
  return {
    id: `vev_${t.id}_${i}`,
    componentId,
    path: null,
    line: null,
    keyPath: null,
    fact: `가상: ${g.fact}`,
    mechanism: g.mechanism,
    primaryAxis: g.primaryAxis,
    secondaryAxes: [],
    ruleIds: [g.ruleId],
    // 실제 수집과 같게, 유효 설정이 Hook을 모두 끄면 가상 Hook 근거도 무력화한다(COM-03).
    void: hooksDisabled && g.tags.hook ? { ruleId: 'COM-03', reason: '유효 설정 disableAllHooks = true' } : null,
    levelCap: null,
    _tags: { ...g.tags, kind: t.kind, origin: 'project_shared', family: g.family, virtual: true },
  };
}

// 모든 Subagent에 maxTurns를 둔다: 역할 근거의 noMaxTurns를 끄고, maxTurns 근거가 없는 Subagent에 ES-L3-51 근거를 더한다.
// 더한 근거는 그 Agent 근거의 상한(COM-02 등)을 이어받는다. 실제로 같은 파일에 maxTurns를 적어 재수집한 결과와 같다.
function applyAllAgentsMaxTurns(evs) {
  const agents = evs.filter((e) => e._tags.agent && !e.void);
  if (!agents.length) return false;
  const bounded = new Set(evs.filter((e) => !e.void && e._tags.maxTurns).map((e) => e.componentId));
  for (const a of agents) {
    a._tags.noMaxTurns = false;
    if (bounded.has(a.componentId)) continue;
    bounded.add(a.componentId);
    evs.push({
      id: `vev_agents-max-turns_${a.componentId}`, componentId: a.componentId, path: null, line: null, keyPath: null,
      fact: '가상: Subagent maxTurns 지정', mechanism: 'harness_enforced', primaryAxis: 'execution_stability',
      secondaryAxes: ['cost_efficiency'], ruleIds: ['ES-L3-51'], void: null, levelCap: a.levelCap ? { ...a.levelCap } : null,
      _tags: { maxTurns: true, kind: 'agent', origin: a._tags.origin, family: 'maxTurns', virtual: true },
    });
  }
  return true;
}

const techniqueById = new Map(TECHNIQUE_CATALOG.techniques.map((t) => [t.id, t]));

// 가상 구성 하나를 재계산한다. add: 기술 ID 목록, remove: componentId 목록. 알 수 없는 ID는 호출자가 미리 거른다.
export function simulate(base, { add = [], remove = [] } = {}) {
  const removed = new Set(remove);
  const evs = base.evidence.filter((e) => !removed.has(e.componentId)).map(cloneEvidence);
  const removedLines = base.evidence
    .filter((e) => removed.has(e.componentId) && e._tags.family === 'size')
    .reduce((s, e) => s + (e._tags.alwaysLoadedLines ?? 0), 0);
  const notApplicable = [];
  const ordered = [...add].sort(compareCodeUnits);
  for (const id of ordered) {
    const t = techniqueById.get(id);
    t.grants.forEach((g, i) => evs.push(virtualEvidence(t, g, i, base.hooksDisabled)));
  }
  // 변환은 근거 주입 뒤에 적용한다(같은 조합의 가상 Subagent에도 maxTurns가 붙는다).
  for (const id of ordered) {
    const t = techniqueById.get(id);
    if (t.transform === 'all_agents_max_turns' && !applyAllAgentsMaxTurns(evs)) notApplicable.push(id);
  }
  // 제거 대칭 표시(PRD FR-07(c)): 끈 구성 요소에만 있던 근거. 남은 근거(가상 포함)가 같은 규칙을 주지 않는 것만 담는다.
  // 규칙이 없는 근거(MCP 선언, 상시 로드 크기 등)는 그 구성 요소 고유의 사실이라 그대로 담는다. 결합 규칙 ID가 붙기 전에 계산한다.
  const remainingRules = new Set(evs.filter((e) => !e.void).flatMap((e) => e.ruleIds));
  const removedOnly = base.evidence
    .filter((e) => removed.has(e.componentId) && !e.void && !e.ruleIds.some((r) => remainingRules.has(r)))
    .map((e) => e.id)
    .sort(compareCodeUnits);
  const col = { evidence: evs, sources: base.sources, alwaysLoaded: { lines: base.alwaysLoadedLines - removedLines } };
  const axes = computeAxes(col, { scope: base.scope });
  const unreadable = base.sources.some((s) => s.status === 'unreadable');
  const tensions = computeTensions(col, axes).map((t) => t.tensionId);
  return {
    axes: axes.map((a) => {
      // 미확인 유지(설계 §2.5): 읽지 못한 출처(COM-01)가 있으면 가상 수준을 정하지 않는다. 0으로 채우거나 낙관 계산하지 않는다.
      if (unreadable || a.levelStatus === 'unknown') return { axis: a.axis, level: null, levelStatus: 'unknown', ruleId: null, capRuleIds: [], combination: false, reasonCodes: ['source_unreadable'] };
      return { axis: a.axis, level: a.level, levelStatus: a.levelStatus, ruleId: a.source.ruleId, capRuleIds: a.source.capRuleIds, combination: isCombinationRule(a.source.ruleId), reasonCodes: a.range.reasonCodes };
    }),
    tensions,
    notApplicable,
    removedOnly,
  };
}

// 현재 → 가상 비교. 축별 변화와 새로 맞거나 해소된 트리거만 담는다. 합계·평균·면적은 만들지 않는다.
export function compareScenario(current, virtual) {
  const byAxis = new Map(current.axes.map((a) => [a.axis, a]));
  const cur = new Set(current.tensions);
  const next = new Set(virtual.tensions);
  return {
    axes: virtual.axes.map((v) => {
      const c = byAxis.get(v.axis);
      const changed = c.level !== v.level || c.levelStatus !== v.levelStatus || c.ruleId !== v.ruleId;
      return { axis: v.axis, current: { level: c.level, levelStatus: c.levelStatus, ruleId: c.ruleId }, virtual: { level: v.level, levelStatus: v.levelStatus, ruleId: v.ruleId, capRuleIds: v.capRuleIds, combination: v.combination }, changed };
    }),
    tensions: {
      added: [...next].filter((t) => !cur.has(t)).sort(compareCodeUnits),
      resolved: [...cur].filter((t) => !next.has(t)).sort(compareCodeUnits),
      unchanged: [...next].filter((t) => cur.has(t)).sort(compareCodeUnits),
    },
    notApplicable: virtual.notApplicable,
    removedOnly: virtual.removedOnly,
  };
}

export const WHATIF_NOTES = [
  { code: 'structural_prediction', message: '예측(구조 수준, 실측 아님): 공개 루브릭을 가상 구성에 다시 적용한 결과이며 성능·비용 변화를 예측하지 않는다.' },
  { code: 'combination_not_sum', message: '단독 합 ≠ 조합: 여러 항목을 함께 바꾼 결과는 조합 전체의 결과다. 항목별 단독 결과는 참고용이며 더하거나 빼서 조합 결과를 얻을 수 없다(결합 규칙·상한).' },
  { code: 'additive_bias', message: '구조 수준은 추가 방향으로 오르기 쉽다: 구성을 더하면 근거가 늘고, 빼면 줄어든다. 수준이 내려가는 제거도 긴장 해소(해소된 트리거)와 관리 부담 감소를 얻을 수 있으며, 그 가치는 수준에 드러나지 않는다.' },
  { code: 'measured_bands_fixed', message: '실측 대역은 현재 구성 기준으로 고정이며 가상 구성으로 바뀌지 않는다.' },
  { code: 'verify_after_apply', message: '실제 효과는 구성을 적용하고 세션이 쌓인 뒤 다시 분석해 이전 스냅샷과 비교(diff)해 확인한다.' },
  { code: 'current_signals_kept', message: '내장 근거 제외 조건, 설정 병합(COM-09), Hook 무력화(COM-03)는 현재 구성 기준으로 유지한다.' },
];

// CLI용 결과: 조합 결과와, 항목이 둘 이상이면 항목별 단독 결과를 나란히 낸다.
export function runWhatIf(base, { add = [], remove = [] }) {
  const byId = new Map(base.evidence.map((e) => [e.id, e]));
  // CLI 출력에는 근거 ID와 함께 축·규칙·사실을 붙인다(리포트는 분석의 evidence에서 찾는다).
  const describe = (r) => ({ ...r, removedOnly: r.removedOnly.map((id) => {
    const e = byId.get(id);
    return { evidenceId: id, componentId: e.componentId, axis: e.primaryAxis, ruleIds: e.ruleIds, fact: e.fact };
  }) });
  const current = simulate(base);
  const combined = describe(compareScenario(current, simulate(base, { add, remove })));
  const items = [...add.map((id) => ({ add: id })), ...remove.map((id) => ({ remove: id }))];
  const singles = items.length > 1
    ? items.map((it) => ({ item: it, ...describe(compareScenario(current, simulate(base, { add: it.add ? [it.add] : [], remove: it.remove ? [it.remove] : [] }))) }))
    : [];
  return {
    catalogVersion: TECHNIQUE_CATALOG.catalogVersion,
    rubricVersion: TECHNIQUE_CATALOG.rubricVersion,
    applied: { add: [...add].sort(compareCodeUnits), remove: [...remove].sort(compareCodeUnits) },
    combined,
    singles,
    notes: WHATIF_NOTES,
  };
}

// 조합표 버전 가드: 표를 만든 루브릭·카탈로그 버전이 리포트(분석)의 루브릭 버전, 현재 카탈로그와 다르면 표시하지 않는다.
export function whatIfTableMismatch(table, { rubricVersion, catalogVersion = TECHNIQUE_CATALOG.catalogVersion }) {
  if (!table) return 'missing';
  if (table.rubricVersion !== rubricVersion) return 'rubric_version_mismatch';
  if (table.catalogVersion !== catalogVersion) return 'catalog_version_mismatch';
  return null;
}

// 리포트용 사전 계산(PRD FR-07(c)). 항목 = 기술 묶음 켜기 + 현재 구성 요소 끄기.
// 단독 결과는 모두, 다항목 조합은 상한 안에서만: 기술 묶음끼리의 모든 조합을 먼저 넣고, 남는 자리에 구성 요소가 낀
// 2개 조합을 항목 순서대로 채운다. 표에 없는 조합은 리포트가 CLI 명령을 안내한다.
export function precomputeWhatIf(base, { limit = WHATIF_COMBINATION_LIMIT } = {}) {
  const options = whatIfOptions(base);
  const items = [
    ...options.techniques.map((t) => ({ add: t.id })),
    ...options.components.map((c) => ({ remove: c.componentId })),
  ];
  const nT = options.techniques.length;
  const outcomes = [];
  const outcomeIndex = new Map();
  const encode = (r) => ({
    axes: r.axes.map((a) => [a.level, a.ruleId, a.levelStatus === 'unknown' ? 1 : 0, a.combination ? 1 : 0, a.capRuleIds]),
    tensions: r.tensions,
    notApplicable: r.notApplicable,
    removedOnly: r.removedOnly,
  });
  const store = (r) => {
    const enc = encode(r);
    const key = JSON.stringify(enc);
    if (!outcomeIndex.has(key)) { outcomeIndex.set(key, outcomes.length); outcomes.push(enc); }
    return outcomeIndex.get(key);
  };
  const run = (idx) => store(simulate(base, {
    add: idx.filter((i) => i < nT).map((i) => items[i].add),
    remove: idx.filter((i) => i >= nT).map((i) => items[i].remove),
  }));
  const current = store(simulate(base));
  const singles = items.map((_, i) => run([i]));
  const combinations = {};
  let count = 0;
  // 1단계: 기술 묶음끼리의 모든 다항목 부분집합(크기 오름차순, 같은 크기는 사전순).
  const subsets = [];
  for (let mask = 1; mask < 1 << nT; mask++) {
    const idx = [];
    for (let i = 0; i < nT; i++) if (mask & (1 << i)) idx.push(i);
    if (idx.length >= 2) subsets.push(idx);
  }
  subsets.sort((a, b) => a.length - b.length || compareCodeUnits(a.join(','), b.join(',')));
  let techniqueCombosComplete = true;
  for (const idx of subsets) {
    if (count >= limit) { techniqueCombosComplete = false; break; }
    combinations[idx.join(',')] = run(idx);
    count++;
  }
  // 2단계: 구성 요소가 하나 이상 낀 2개 조합.
  let pairsTotal = 0;
  let pairsIncluded = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = Math.max(i + 1, nT); j < items.length; j++) {
      pairsTotal++;
      if (count >= limit) continue;
      combinations[`${i},${j}`] = run([i, j]);
      count++;
      pairsIncluded++;
    }
  }
  return {
    catalogVersion: TECHNIQUE_CATALOG.catalogVersion,
    rubricVersion: TECHNIQUE_CATALOG.rubricVersion,
    axes: AXES,
    options,
    items: items.map((it) => (it.add ? ['add', it.add] : ['remove', it.remove])),
    current,
    singles,
    combinations,
    outcomes,
    coverage: { limit, included: count, techniqueCombinationsComplete: techniqueCombosComplete, componentPairsIncluded: pairsIncluded, componentPairsTotal: pairsTotal },
    notes: WHATIF_NOTES,
  };
}
