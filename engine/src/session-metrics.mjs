// 누적 세션 상태 → 스키마 engine.sessions (engine-cli.md §8.3~§8.5, 루브릭 §1.9).
// 같은 상태면 같은 결과가 나오도록 모든 순회를 키 정렬 순서로 한다.
import { contextWindow } from './model-windows.mjs';
import { PRICING_TABLE_VERSION, REFERENCE_MODEL, unitsToWeighted, weightedUnits } from './pricing.mjs';
import { DAY_MS, RESPONSE_RETENTION_DAYS, compareVersions } from './sessions.mjs';
import { compareCodeUnits, roundHalfEven } from './util.mjs';

export const LOCATIONS = ['direct', 'worker', 'subagent', 'bot'];
// 이 프로젝트와 무관한 것이 확실한 세션(다른 프로젝트 cwd, 다른 저장소에 매핑된 봇). 합계·미귀속 어디에도 넣지 않는다(§8.3).
const EXCLUDED = 'excluded';
const METHODS = ['direct', 'worktree', 'inferred', 'configured', 'auto'];

const r4 = (x) => roundHalfEven(x, 4);
const r1 = (x) => roundHalfEven(x, 1);
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);

// 최근접 순위 분위수(정확값, 결정론적).
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}
// typed array에서 수치 정렬한다(복사본이 힙 밖에 있고 비교 함수 호출이 없다).
const sortNum = (a) => Float64Array.from(a).sort();

const zero5 = () => [0, 0, 0, 0, 0];
function add5(t, v) { for (let i = 0; i < 5; i++) t[i] += v[i]; }

// 세션 → { location, method, excluded } 귀속(§8.3). 미귀속(불확실)이면 location null, 무관하면 excluded.
function resolveAttribution(state, env) {
  const sessions = new Map(); // sessionKey → { files: [fh], cls, botMention, location, method }
  const subagents = [];
  for (const fh of Object.keys(state.files).sort(compareCodeUnits)) {
    const fs = state.files[fh];
    const key = fs.session ?? `f:${fh}`;
    if (fs.kind === 'subagent') { subagents.push([fh, fs, key]); continue; }
    let s = sessions.get(key);
    if (!s) { s = { files: [], cls: null, botMention: false }; sessions.set(key, s); }
    s.files.push(fh);
    if (!s.cls && fs.cls) s.cls = fs.cls;
    s.botMention = s.botMention || fs.botMention;
  }
  const decide = (cls, botMention) => {
    // cwd가 없으면 판정할 수 없다(불확실 → 미귀속).
    if (!cls) return { location: null, method: null, bot: false };
    if (cls.kind === 'direct') return { location: 'direct', method: 'direct', bot: false };
    if (cls.kind === 'worktree') return { location: 'worker', method: 'worktree', bot: false };
    if (cls.kind === 'inferred') return { location: 'worker', method: 'inferred', bot: false };
    if (cls.kind === 'bot') {
      const mapped = env.cfg.botMap[cls.bot];
      if (mapped !== undefined) return env.roots.includes(mapped) ? { location: 'bot', method: 'configured', bot: true } : { location: null, method: null, bot: true, excluded: true };
      return botMention ? { location: 'bot', method: 'auto', bot: true } : { location: null, method: null, bot: true };
    }
    // kind 'none': cwd가 이 저장소·워크트리·봇 어디에도 해당하지 않는다(다른 프로젝트).
    return { location: null, method: null, bot: false, excluded: true };
  };
  for (const s of sessions.values()) Object.assign(s, decide(s.cls, s.botMention));
  // 서브에이전트는 부모 세션의 귀속을 따른다. 부모 기록이 없으면 자기 cwd로 판정한다.
  const subs = new Map();
  for (const [fh, fs, key] of subagents) {
    const parent = sessions.get(key);
    const d = parent ?? decide(fs.cls, fs.botMention);
    subs.set(fh, { key, parentLocation: d.location, method: d.method, bot: d.bot, excluded: !!d.excluded });
  }
  return { sessions, subs };
}

// 응답 하나의 위치. 서브에이전트 응답은 부모가 귀속됐을 때만 subagent다.
function responseLocation(rs, i, attr) {
  const sk = rs.session(i);
  const s = attr.sessions.get(sk);
  const parentLoc = s ? (s.excluded ? EXCLUDED : s.location) : attr.subBySession.get(sk) ?? null;
  if (!parentLoc || parentLoc === EXCLUDED) return parentLoc;
  return rs.side(i) ? 'subagent' : parentLoc;
}

// 귀속되지 않은 상태를 지운다(PRD §6.1). 읽기 전 판정(scanTranscripts)을 통과했어도 세션 단위 판정에서 미귀속·무관이 되거나
// (봇 매핑 변경 등) 이전 버전 상태에 남은 것은 파일 카운터·응답·archive·귀속 캐시에서 모두 뺀다. 반환: 지운 메인 기록 수.
export function dropUnattributed(state, env) {
  const attr = withSubIndex(resolveAttribution(state, env));
  let dropped = 0;
  for (const s of attr.sessions.values()) if (!s.location) for (const fh of s.files) {
    if (!fh.includes('~g')) dropped++;
    delete state.files[fh];
  }
  for (const [fh, s] of attr.subs) if (!s.parentLocation) delete state.files[fh];
  const rs = state.responses;
  for (const i of rs.slots()) {
    const loc = responseLocation(rs, i, attr);
    if (!loc || loc === EXCLUDED) rs.remove(i);
  }
  for (const d of Object.values(state.archive.days)) {
    for (const key of Object.keys(d.tokens)) if (key.startsWith('unattributed|')) delete d.tokens[key];
  }
  const used = new Set(Object.values(state.files).map((f) => f.cwdHash).filter(Boolean));
  for (const key of Object.keys(state.attribution)) if (!used.has(key)) delete state.attribution[key];
  return dropped;
}

// 90일보다 오래된 응답은 일별 누적(archive)으로 접어 둔다. 원본 기록이 정리된 뒤에도 추이가 남는다.
export function pruneResponses(state, env, nowMs) {
  const cutoff = nowMs - RESPONSE_RETENTION_DAYS * DAY_MS;
  const attr = withSubIndex(resolveAttribution(state, env));
  const rs = state.responses;
  const old = rs.slots().filter((i) => { const t = rs.t(i); return t > 0 && t < cutoff; });
  const raw = new Map();
  for (const i of old) {
    const day = dateOf(rs.t(i));
    const loc = responseLocation(rs, i, attr) ?? 'unattributed';
    const d = (state.archive.days[day] ??= { tokens: {}, ctx: null });
    // 무관한 세션의 토큰은 접어 두지 않는다(어디에도 집계하지 않으므로).
    if (loc !== EXCLUDED) add5((d.tokens[`${loc}|${rs.model(i)}`] ??= zero5()), rs.vec(i));
    if (!rs.side(i) && (loc === 'direct' || loc === 'worker')) {
      if (!raw.has(day)) raw.set(day, []);
      raw.get(day).push(rs.ctx(i));
    }
    state.archive.responses++;
    // 접은 응답의 키는 남긴다. 같은 응답을 다시 읽어도(복사·회전·재스캔) 두 번 더하지 않는다.
    state.archivedKeys.add(rs.khi[i], rs.klo[i]);
    rs.remove(i);
  }
  // 일별 분포는 요청 수·p50·max만 남긴다. 같은 날이 다시 접히면 근사로 합친다.
  for (const day of [...raw.keys()].sort(compareCodeUnits)) {
    const s = sortNum(raw.get(day));
    const cur = { requests: s.length, p50: quantile(s, 0.5), max: s[s.length - 1] };
    const d = state.archive.days[day];
    d.ctx = d.ctx ? { requests: d.ctx.requests + cur.requests, p50: d.ctx.requests >= cur.requests ? d.ctx.p50 : cur.p50, max: Math.max(d.ctx.max, cur.max) } : cur;
  }
}

function withSubIndex(attr) {
  attr.subBySession = new Map();
  for (const s of attr.subs.values()) if (!attr.sessions.has(s.key) && !attr.subBySession.has(s.key)) attr.subBySession.set(s.key, s.excluded ? EXCLUDED : s.parentLocation);
  return attr;
}

function bucketOut(parts) {
  // parts: Map(model → [5]) → tokenBucket
  const t = zero5();
  let units = 0;
  let unknown = false;
  for (const model of [...parts.keys()].sort(compareCodeUnits)) {
    const v = parts.get(model);
    add5(t, v);
    const u = weightedUnits(model, v);
    if (u === null) { if (v.some((x) => x > 0)) unknown = true; } else units += u;
  }
  return { bucket: { freshInput: t[0], cacheWrite: t[1] + t[2], cacheRead: t[3], output: t[4], weighted: r1(unitsToWeighted(units)) }, unknown, units };
}

function emptyBucket() { return { freshInput: 0, cacheWrite: 0, cacheRead: 0, output: 0, weighted: 0 }; }

// 루브릭 §1.9 대역 규칙(휴리스틱).
// 0.3: ES-M-01 → ES-M-02(Bash 제외 오류율), CX-M-01 → CX-M-02(창 크기 대비 비율), CE-M-01 폐기(cache_hit_ratio는 참고 지표).
export const BAND_RULES = {
  execution_stability: { ruleId: 'ES-M-02', metric: 'non_bash_tool_error_rate', band: (v) => (v <= 0.02 ? 3 : v <= 0.05 ? 2 : v <= 0.1 ? 1 : 0) },
  throughput: { ruleId: 'TP-M-01', metric: 'turn_duration_p50_ms', band: (v) => (v <= 30000 ? 3 : v <= 90000 ? 2 : v <= 300000 ? 1 : 0) },
  context_efficiency: {
    ruleId: 'CX-M-02', metric: 'context_p90_window_ratio', band: (v, m) => {
      const b = v <= 0.25 ? 3 : v <= 0.5 ? 2 : v <= 0.75 ? 1 : 0;
      const cps = m.compactions_per_session;
      return cps !== undefined && cps > 0.5 ? Math.min(b, 1) : b;
    },
  },
  autonomy: { ruleId: 'AU-M-02', metric: 'tool_calls_between_prompts_p50', band: (v) => (v >= 20 ? 3 : v >= 8 ? 2 : v >= 3 ? 1 : 0) },
};

// 상태 → engine.sessions. extra: 성숙도 계산에 쓰는 표본 수(스키마 밖, 호출자가 떼어 낸다).
export function summarize(state, env, { configSinceMs, incremental, scan }) {
  const files = Object.entries(state.files).sort((a, b) => compareCodeUnits(a[0], b[0]));
  const sum = (k) => files.reduce((s, [, f]) => s + f.c[k], 0);
  // coverage는 각 경로의 최신 세대만 센다. 보존한 과거 세대는 이벤트 누적용이며 재읽은 줄을 중복하지 않는다.
  const latest = files.filter(([key]) => !key.includes('~g'));
  const linesRead = latest.reduce((s, [, f]) => s + f.c.lines, 0);
  const linesSkipped = latest.reduce((s, [, f]) => s + f.c.skipped, 0);
  const skippedRatio = linesRead ? r4(linesSkipped / linesRead) : 0;
  let vmin = null;
  let vmax = null;
  for (const [, f] of files) if (f.versions) {
    if (vmin === null || compareVersions(f.versions[0], vmin) < 0) vmin = f.versions[0];
    if (vmax === null || compareVersions(f.versions[1], vmax) > 0) vmax = f.versions[1];
  }
  const attr = withSubIndex(resolveAttribution(state, env));
  const mainSessions = [...attr.sessions.entries()].sort((a, b) => compareCodeUnits(a[0], b[0]));
  const attributed = mainSessions.filter(([, s]) => s.location);
  const unattributed = mainSessions.filter(([, s]) => !s.location && !s.excluded);
  const excluded = mainSessions.filter(([, s]) => s.excluded);

  const base = {
    status: 'available', reason: null,
    clientVersions: vmin ? { min: vmin, max: vmax } : null,
    window: null,
    coverage: {
      filesScanned: latest.filter(([, f]) => f.present).length, linesRead, linesSkipped, skippedRatio,
      sessionsAttributed: attributed.length, sessionsUnattributed: unattributed.length, sessionsExcluded: excluded.length + (scan.skipped ?? 0), incremental,
      configSince: configSinceMs === null ? null : new Date(configSinceMs).toISOString().replace(/\.\d+Z$/, 'Z'),
    },
    dedup: {
      assistantLines: sum('assistantLines'), uniqueResponses: state.responses.size + state.archive.responses,
      excludedSynthetic: sum('synthetic'), excludedApiError: sum('apiError'),
    },
    tokens: null, contextPerTurn: null, axisMetrics: [], toolUsage: [],
  };
  const info = { unknownModels: false, estimatedShare: 0, samples: {}, sinceSessions: 0 };
  const unavailable = (reason) => ({ sessions: { ...base, status: 'unavailable', reason }, info });
  // 귀속된 기록이 없다. 건너뛴 기록이 모두 cwd 없는 줄뿐이면 형식을 해석하지 못한 것으로 본다.
  if (!files.length) return unavailable(!scan.skipped ? 'no_session_logs' : scan.noCwd === scan.skipped ? 'session_format_unsupported' : 'no_attributed_sessions');
  if (base.dedup.uniqueResponses === 0) return unavailable(sum('assistantLines') > 0 || linesRead > 0 ? 'session_format_unsupported' : 'no_session_logs');

  // ---- 토큰 ----
  const byLocModel = new Map(LOCATIONS.map((l) => [l, new Map()]));
  const unattrModel = new Map();
  const ctxAll = [];
  const ctxByDay = new Map();
  const firstBySession = new Map();
  const addTo = (map, model, v) => { const t = map.get(model) ?? zero5(); add5(t, v); map.set(model, t); };
  const rs = state.responses;
  const slots = rs.slots();
  let rawFrom = null;
  let rawTo = null;
  for (const i of slots) {
    const v = rs.vec(i);
    const model = rs.model(i);
    const loc = responseLocation(rs, i, attr);
    if (loc === EXCLUDED) continue;
    if (!loc) { addTo(unattrModel, model, v); continue; }
    addTo(byLocModel.get(loc), model, v);
    if (!rs.side(i) && (loc === 'direct' || loc === 'worker')) {
      const size = rs.ctx(i);
      const t = rs.t(i);
      ctxAll.push(size);
      if (t > 0) {
        const day = dateOf(t);
        if (rawFrom === null || day < rawFrom) rawFrom = day;
        if (rawTo === null || day > rawTo) rawTo = day;
        if (!ctxByDay.has(day)) ctxByDay.set(day, []);
        ctxByDay.get(day).push(size);
        // 슬롯은 키 순서로 돌므로 같은 시각이면 먼저 본 응답이 키가 가장 작다.
        const sk = rs.session(i);
        const f = firstBySession.get(sk);
        if (!f || t < f[0]) firstBySession.set(sk, [t, size]);
      }
    }
  }
  const archDays = Object.keys(state.archive.days).sort(compareCodeUnits);
  for (const day of archDays) {
    const d = state.archive.days[day];
    for (const key of Object.keys(d.tokens).sort(compareCodeUnits)) {
      const [loc, model] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
      if (loc === 'unattributed') addTo(unattrModel, model, d.tokens[key]);
      else if (byLocModel.has(loc)) addTo(byLocModel.get(loc), model, d.tokens[key]);
    }
  }
  const locOut = LOCATIONS.map((l) => ({ l, ...bucketOut(byLocModel.get(l)) }));
  const allModels = new Map();
  for (const l of LOCATIONS) for (const [m, v] of byLocModel.get(l)) addTo(allModels, m, v);
  const total = bucketOut(allModels);
  info.unknownModels = total.unknown || locOut.some((x) => x.unknown);
  const totalUnits = locOut.reduce((s, x) => s + x.units, 0);
  const sessCount = Object.fromEntries(LOCATIONS.map((l) => [l, 0]));
  const methodCount = Object.fromEntries(LOCATIONS.map((l) => [l, Object.fromEntries(METHODS.map((m) => [m, 0]))]));
  for (const [, s] of attributed) { sessCount[s.location]++; methodCount[s.location][s.method]++; }
  for (const s of attr.subs.values()) if (s.parentLocation) { sessCount.subagent++; methodCount.subagent[s.method]++; }
  // 추정 귀속(inferred·auto)이 환산값에서 차지하는 비중
  {
    const est = new Map();
    for (const i of slots) {
      const s = attr.sessions.get(rs.session(i));
      if (s && (s.method === 'inferred' || s.method === 'auto')) addTo(est, rs.model(i), rs.vec(i));
    }
    info.estimatedShare = totalUnits ? r4(bucketOut(est).units / totalUnits) : 0;
  }
  base.tokens = {
    weighting: { pricingTableVersion: PRICING_TABLE_VERSION, referenceModel: REFERENCE_MODEL, basis: 'reference_model_fresh_input_equivalent' },
    total: total.bucket,
    byLocation: locOut.map((x) => ({
      location: x.l, sessions: sessCount[x.l], tokens: x.bucket,
      weightedShare: totalUnits ? r4(x.units / totalUnits) : 0, attribution: methodCount[x.l],
    })),
    unattributed: {
      sessions: unattributed.length, botSessions: unattributed.filter(([, s]) => s.bot).length,
      tokens: unattrModel.size ? bucketOut(unattrModel).bucket : emptyBucket(),
    },
    byModel: [...allModels.keys()].sort(compareCodeUnits).map((m) => ({ model: m, tokens: bucketOut(new Map([[m, allModels.get(m)]])).bucket })),
  };

  // ---- 턴별 컨텍스트 ----
  const ctxSorted = sortNum(ctxAll);
  const mainAttributedFiles = (pred) => files.filter(([fh, f]) => {
    if (f.kind !== 'main') return false;
    const s = attr.sessions.get(f.session ?? `f:${fh}`);
    return s && (s.location === 'direct' || s.location === 'worker') && pred(s, f);
  });
  const workFiles = mainAttributedFiles(() => true);
  // 일별 추이는 최근 원시 분포와 별개로 archive까지 이어 낸다. archive 날은 요청 수·max는 정확하고 p50은 근사일 수 있다.
  const series = [];
  for (const day of archDays) {
    const c = state.archive.days[day].ctx;
    if (c && !ctxByDay.has(day)) series.push({ date: day, ...c, source: 'archive' });
  }
  for (const day of [...ctxByDay.keys()].sort(compareCodeUnits)) {
    const s = sortNum(ctxByDay.get(day));
    series.push({ date: day, requests: s.length, p50: quantile(s, 0.5), max: s[s.length - 1], source: 'raw' });
  }
  series.sort((a, b) => compareCodeUnits(a.date, b.date));
  // 분포(p50·p90·max·첫 요청)는 최근 원시 응답(최근 90일)에서만 정확히 낸다. 원시 응답이 없으면 미확인(null)이다.
  const raw = ctxSorted.length > 0;
  base.contextPerTurn = raw || series.length ? {
    requests: ctxSorted.length,
    p50: raw ? quantile(ctxSorted, 0.5) : null, p90: raw ? quantile(ctxSorted, 0.9) : null, max: raw ? ctxSorted[ctxSorted.length - 1] : null,
    firstRequestP50: raw ? quantile(sortNum([...firstBySession.values()].map((f) => f[1])), 0.5) ?? 0 : null,
    distribution: { from: rawFrom, to: rawTo, retentionDays: RESPONSE_RETENTION_DAYS },
    compactions: workFiles.reduce((s, [, f]) => s + f.c.compactions, 0),
    series: series.slice(-90),
  } : null;

  // ---- 창 ----
  let fromMs = null;
  let toMs = null;
  for (const i of slots) {
    const t = rs.t(i);
    if (t <= 0) continue;
    if (fromMs === null || t < fromMs) fromMs = t;
    if (toMs === null || t > toMs) toMs = t;
  }
  const presentFirst = files.filter(([, f]) => f.present && f.firstTs !== null).map(([, f]) => f.firstTs);
  const from = archDays.length ? archDays[0] : fromMs !== null ? dateOf(fromMs) : null;
  if (from) base.window = { from, to: toMs !== null ? dateOf(toMs) : archDays[archDays.length - 1], rawLogsFrom: presentFirst.length ? dateOf(presentFirst.reduce((a, b) => Math.min(a, b))) : null };

  // ---- 축 지표(configSince 이후, 프로젝트·워커 메인 스레드. 봇 제외) ----
  const since = (f) => configSinceMs === null || (f.firstTs !== null && f.firstTs >= configSinceMs);
  const sinceSessions = new Map();
  for (const [fh, f] of workFiles) if (since(f)) {
    const key = f.session ?? `f:${fh}`;
    if (!sinceSessions.has(key)) sinceSessions.set(key, []);
    sinceSessions.get(key).push(f);
  }
  const sinceFiles = [...sinceSessions.values()].flat();
  const sinceSubs = files.filter(([fh, f]) => f.kind === 'subagent' && sinceSessions.has(attr.subs.get(fh)?.key));
  const n = sinceSessions.size;
  // 짧다는 이유로 버리지 않는다. 도구 작업이 전혀 없는 대화는 작업 수행 지표 표본에서 제외한다.
  const activeSessions = new Map([...sinceSessions].filter(([, list]) => list.some((f) => f.c.toolUse > 0)));
  const activeFiles = [...activeSessions.values()].flat();
  const fsum = (list, k) => list.reduce((s, f) => s + f.c[k], 0);
  const mainTool = fsum(sinceFiles, 'toolUse');
  const subTool = fsum(sinceFiles, 'subToolUse') + sinceSubs.reduce((s, [, f]) => s + f.c.subToolUse, 0);
  const allTool = mainTool + subTool;
  const allErr = fsum(sinceFiles, 'toolErrors') + fsum(sinceFiles, 'subToolErrors') + sinceSubs.reduce((s, [, f]) => s + f.c.subToolErrors, 0);
  // 도구 분류별 [호출, 오류](메인+서브에이전트). Bash 비정상 종료는 명령의 정상 결과(테스트 실패 등)일 수 있어 따로 둔다.
  const toolCats = new Map();
  for (const f of [...sinceFiles, ...sinceSubs.map(([, x]) => x)]) {
    for (const [cat, [calls, errs]] of Object.entries(f.tools ?? {})) {
      const t = toolCats.get(cat) ?? [0, 0];
      t[0] += calls; t[1] += errs;
      toolCats.set(cat, t);
    }
  }
  const bash = toolCats.get('Bash') ?? [0, 0];
  let nbCalls = 0;
  let nbErr = 0;
  for (const [cat, [calls, errs]] of toolCats) if (cat !== 'Bash') { nbCalls += calls; nbErr += errs; }
  const metrics = [];
  const push = (axis, metricId, value, unit, sampleSize, sinceConfig = configSinceMs !== null) => { if (sampleSize > 0 && Number.isFinite(value)) metrics.push({ axis, metricId, value, unit, sampleSize, sinceConfig }); };
  push('execution_stability', 'non_bash_tool_error_rate', nbCalls ? r4(nbErr / nbCalls) : NaN, 'ratio', nbCalls);
  push('execution_stability', 'bash_error_rate', bash[0] ? r4(bash[1] / bash[0]) : NaN, 'ratio', bash[0]);
  push('execution_stability', 'tool_error_rate', allTool ? r4(allErr / allTool) : NaN, 'ratio', allTool);
  // 원인 참고 집계. ES-M-02의 포괄 오류율·표본·임계값은 유지한다.
  for (const cause of ['user_rejected', 'hook_reported_error', 'permission_denied', 'tool_failure', 'unknown']) {
    let total = 0, nonBash = 0;
    for (const f of [...sinceFiles, ...sinceSubs.map(([, x]) => x)]) {
      for (const [cat, counts] of Object.entries(f.toolErrorCauses ?? {})) {
        total += counts[cause] ?? 0;
        if (cat !== 'Bash') nonBash += counts[cause] ?? 0;
      }
    }
    push('execution_stability', `tool_error_${cause}_count`, total, 'count', allTool);
    push('execution_stability', `non_bash_tool_error_${cause}_count`, nonBash, 'count', nbCalls);
  }
  const mainErr = fsum(sinceFiles, 'toolErrors');
  push('execution_stability', 'tool_error_recovery_rate', mainErr ? r4(fsum(sinceFiles, 'recovered') / mainErr) : NaN, 'ratio', mainErr);
  push('execution_stability', 'hook_errors_per_session', r4(fsum(sinceFiles, 'hookErrors') / n), 'per_session', n);
  push('execution_stability', 'api_retries_per_session', r4(fsum(sinceFiles, 'apiRetries') / n), 'per_session', n);
  const durations = sortNum(activeFiles.flatMap((f) => f.durations));
  push('throughput', 'turn_duration_p50_ms', quantile(durations, 0.5), 'ms', durations.length);
  const sessionDur = sortNum([...activeSessions.values()].map((list) => {
    const a = list.map((f) => f.firstTs).filter((x) => x !== null);
    const b = list.map((f) => f.lastTs).filter((x) => x !== null);
    return a.length ? b.reduce((x, y) => Math.max(x, y)) - a.reduce((x, y) => Math.min(x, y)) : null;
  }).filter((x) => x !== null));
  push('throughput', 'session_duration_p50_ms', quantile(sessionDur, 0.5), 'ms', sessionDur.length);
  // 캐시 적중률은 서브에이전트를 포함한다(루브릭 §1.9).
  const sinceKeys = new Set(sinceSessions.keys());
  let crSum = 0;
  let inSum = 0;
  let respN = 0;
  const sinceCtx = [];
  const sinceRatio = [];
  const sinceWeight = new Map();
  for (const i of slots) {
    if (!sinceKeys.has(rs.session(i))) continue;
    const v = rs.vec(i);
    respN++;
    crSum += v[3];
    inSum += rs.ctx(i);
    addTo(sinceWeight, rs.model(i), v);
    if (!rs.side(i)) {
      sinceCtx.push(rs.ctx(i));
      const win = contextWindow(rs.model(i));
      if (win) sinceRatio.push(rs.ctx(i) / win);
    }
  }
  push('cost_efficiency', 'cache_hit_ratio', inSum ? r4(crSum / inSum) : NaN, 'ratio', respN);
  push('cost_efficiency', 'weighted_tokens_per_session', r1(bucketOut(sinceWeight).bucket.weighted / n), 'tokens', n);
  const sc = sortNum(sinceCtx);
  // 창 크기를 아는 모델의 요청만 비율에 넣는다(모르는 모델은 실측 보류).
  const sr = sortNum(sinceRatio);
  push('context_efficiency', 'context_p90_window_ratio', sr.length ? r4(quantile(sr, 0.9)) : NaN, 'ratio', sr.length);
  push('context_efficiency', 'context_p90_tokens', quantile(sc, 0.9), 'tokens', sc.length);
  push('context_efficiency', 'compactions_per_session', r4(fsum(sinceFiles, 'compactions') / n), 'per_session', n);
  const gaps = sortNum(activeFiles.flatMap((f) => (f.openGap !== null ? [...f.gaps, f.openGap] : f.gaps)));
  push('autonomy', 'tool_calls_between_prompts_p50', quantile(gaps, 0.5), 'count', gaps.length);
  push('autonomy', 'human_prompts_per_session', r4(fsum(activeFiles, 'humanPrompts') / activeSessions.size), 'per_session', activeSessions.size);
  push('verification_gate_strength', 'hook_blocks_per_session', r4(fsum(sinceFiles, 'hookBlocks') / n), 'per_session', n);
  // CE 참고 지표(0.3, 대역 없음): 위치별 환산값 비중. 누적 집계 전체(configSince와 무관)라 sinceConfig: false.
  for (const l of ['bot', 'worker']) {
    const x = base.tokens.byLocation.find((b) => b.location === l);
    push('cost_efficiency', `${l}_weighted_share`, x.weightedShare, 'ratio', x.sessions, false);
  }
  base.axisMetrics = metrics;
  base.toolUsage = [...toolCats.keys()].sort(compareCodeUnits).map((tool) => ({ tool, calls: toolCats.get(tool)[0], errors: toolCats.get(tool)[1] }));
  info.samples = { sessions: n, active_sessions: activeSessions.size, tool_calls_all: allTool, tool_calls_non_bash: nbCalls, tool_calls_main: mainTool };
  info.sinceSessions = n;

  if (skippedRatio > 0.05) { base.status = 'partial'; base.reason = 'session_lines_skipped'; }
  if (!attributed.length) base.reason = base.reason ?? 'no_attributed_sessions';
  return { sessions: base, info };
}

// 직전 분석(prepare 시작 ~ finalize 끝)에 귀속된 메인 스레드 응답 토큰(PRD §11.1 자기 비용).
export function analysisWindowTokens(state, env, startMs, endMs) {
  const attr = withSubIndex(resolveAttribution(state, env));
  const parts = new Map();
  let n = 0;
  const rs = state.responses;
  for (const i of rs.slots()) {
    const t = rs.t(i);
    if (rs.side(i) || t < startMs || t > endMs) continue;
    const loc = responseLocation(rs, i, attr);
    if (loc !== 'direct' && loc !== 'worker' && loc !== 'bot') continue;
    const p = parts.get(rs.model(i)) ?? zero5();
    add5(p, rs.vec(i));
    parts.set(rs.model(i), p);
    n++;
  }
  return n ? bucketOut(parts).bucket : null;
}
