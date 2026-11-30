// 리포트 화면 스크립트. render가 이 함수의 소스를 그대로 HTML에 넣으므로 바깥 변수를 참조하지 않는다.
// 데이터는 #hl-data JSON에서만 읽고, 화면에는 textContent로만 넣는다(XSS 방지).
export function reportClient() {
  'use strict';
  var data = JSON.parse(document.getElementById('hl-data').textContent);
  var doc = data.analysis;
  var meta = doc.meta;
  var eng = doc.engine;
  var interp = doc.interpretation;
  var cmp = eng.comparison;
  var SVGNS = 'http://www.w3.org/2000/svg';

  var AXIS = {
    spec_clarity: '명세 명확성', verification_gate_strength: '검증 게이트 강도', execution_stability: '실행 안정성',
    throughput: '처리 속도', cost_efficiency: '비용 효율', context_efficiency: '컨텍스트 효율', autonomy: '자율성', safety_boundary: '안전 경계',
  };
  // 루브릭 0.7 구조 수준 0~5. 실측 대역(0~3)은 다른 척도라 이 이름을 쓰지 않는다.
  var LEVEL = ['0 미구성', '1 기본 지원', '2 명시적 지침', '3 절차 구성', '4 강제 제어', '5 최상위 구성'];
  var LMAX = 5;
  var KIND = {
    instructions: '지침', settings: '설정', hook: 'Hook', skill: 'Skill', agent: 'Subagent', mcp_server: 'MCP 서버', plugin: '플러그인', harness_lens: 'Harness Lens',
    ci: 'CI', git_hook: 'Git Hook', builtin: 'Claude Code 내장',
  };
  var ORIGIN = { project_shared: '프로젝트(공유)', project_local: '프로젝트(로컬)', user: '사용자', managed: '관리형', plugin: '플러그인', builtin: '내장(사용자 구성 아님)' };
  var CHANGE = { added: '추가', removed: '삭제', modified: '수정', unknown: '미확인' };
  var CHANGE_MARK = { added: '+', removed: '−', modified: '~', unknown: '?' };
  var CONF = { low: '신뢰 낮음', medium: '신뢰 중간', high: '신뢰 높음' };
  var DIR = { increase: '↑ 증가', decrease: '↓ 감소', unclear: '? 불명' };
  var STATUS = { observed: '관찰 사실', inferred: '구조적 추정', measured: '실측', unknown: '미확인' };
  var FDIR = { potential_positive: '잠재적 이점', potential_negative: '잠재적 손실', mixed: '혼재', neutral: '중립', unknown: '불명' };
  var SRC = { read: '읽음', absent: '없음', unreadable: '읽지 못함', unsupported: '지원 안 함', out_of_scope: '범위 밖', skipped_sensitive: '민감 파일이라 열지 않음' };
  var BUDGET = {
    always_loaded_tokens: '평소 세션 상시 로드', background_processes: '백그라운드 프로세스', reanalysis_engine_ms: '재분석 엔진 시간',
    engine_max_rss_bytes: '엔진 최대 메모리', llm_input_inventory_tokens: 'LLM 입력 인벤토리', llm_tokens_per_analysis: '분석 1회 LLM 토큰',
  };
  var BSTATUS = { within: '예산 이내', exceeded: '초과', unmeasured: '미측정' };
  var BLOCKED = {
    needs_ci_pr_results: 'CI·PR 실행 결과 필요(설정 수집과 별개)',
    needs_ci_pr_data: 'CI·PR 데이터 필요(아직 수집하지 않음)', session_format_unconfirmed: '세션 기록 형식 미확인', band_metric_undefined: '대역 지표 미정(캐시 적중률은 참고 지표)',
    sessions_disabled: '세션 집계 꺼짐', no_session_logs: '세션 기록 없음', session_format_unsupported: '세션 기록 형식 미지원',
    session_aggregation_failed: '세션 집계 오류', insufficient_samples: '표본 부족', metric_unavailable: '대역 지표 없음',
    no_attributed_sessions: '귀속된 세션 없음', session_lines_skipped: '해석 못 한 줄이 많음',
  };
  // 가능 범위 사유(range.reasonCodes)와 출처 사유(sources[].reason). 원시 코드 대신 문장으로 보인다.
  var REASON = {
    user_scope_not_collected: '수집하지 않은 사용자 설정 파일이 있어 실제 수준이 더 높을 수 있음',
    managed_settings_not_collected: '수집하지 않은 관리형 설정 파일이 있어 실제 수준이 더 높을 수 있음',
    source_unreadable: '읽지 못한 출처가 있어 수준이 달라질 수 있음', source_out_of_scope: '수집 범위 밖 출처가 있어 수준이 달라질 수 있음',
    level3_reserved: '처리 속도는 수준 3을 예약해 두어 최대 2(루브릭 0.6 이하)',
    measured_band: '실측 대역 기준', sample_below_2x_requirement: '표본이 요구량의 2배 미만이라 실측 대역 ±1',
    outside_root_or_symlink_escape: '프로젝트 밖 경로이거나 심볼릭 링크가 밖을 가리킴', import_outside_root: '프로젝트 밖 파일을 불러옴',
    invalid_json: 'JSON 형식 오류', read_error: '읽기 오류', sensitive_filename: '비밀정보가 들 수 있는 파일 이름',
  };
  function reasonText(c) { return REASON[c] || c; }
  var LOC = { direct: '프로젝트 세션', worker: '워커 워크트리', subagent: '서브에이전트', bot: '오케스트레이터 봇' };
  var METHOD = { direct: '작업 경로 일치', worktree: '워크트리 gitdir', inferred: '추정(삭제된 워크트리)', configured: '설정 매핑', auto: '자동 귀속' };
  var TOKTYPE = [['freshInput', '새 입력'], ['cacheWrite', '캐시 쓰기'], ['cacheRead', '캐시 읽기'], ['output', '출력']];
  var METRIC = {
    non_bash_tool_error_rate: 'is_error 비율(Bash 제외·차단/거절 포함)', bash_error_rate: 'Bash 비정상 종료율(참고)',
    tool_error_rate: '도구 오류율(전체, 참고)', tool_error_recovery_rate: '오류 뒤 회복률', hook_errors_per_session: '세션당 Hook 실패', api_retries_per_session: '세션당 API 재시도',
    turn_duration_p50_ms: '턴 시간 중앙값', session_duration_p50_ms: '세션 길이 중앙값', cache_hit_ratio: '캐시 적중률(참고)', weighted_tokens_per_session: '세션당 환산 토큰',
    context_p90_window_ratio: '요청 입력 크기 p90 ÷ 모델 창', context_p90_tokens: '요청 입력 크기 p90(참고)', compactions_per_session: '세션당 컨텍스트 압축', tool_calls_between_prompts_p50: '사람 입력 사이 도구 호출 중앙값',
    human_prompts_per_session: '세션당 사람 입력', hook_blocks_per_session: '세션당 Hook 차단(VG 대리 지표)',
    bot_weighted_share: '봇 채팅 환산값 비중(참고)', worker_weighted_share: '워커 환산값 비중(참고)',
  };
  Object.entries({ user_rejected: '사용자 거절', hook_reported_error: 'Hook 오류 표지(차단/실행 오류 구분 불가)', permission_denied: '권한 거부(사용자 거절 여부 미확인)', tool_failure: '도구 실패(파일 없음)', unknown: '원인 미확인' }).forEach(function (entry) {
    METRIC['tool_error_' + entry[0] + '_count'] = entry[1] + ' 건수(전체·참고)';
    METRIC['non_bash_tool_error_' + entry[0] + '_count'] = entry[1] + ' 건수(Bash 제외·참고)';
  });
  function num(v) {
    if (v === null || v === undefined) return '—';
    var neg = v < 0, x = Math.abs(v), int = Math.floor(x), frac = x - int;
    var str = String(int).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (frac > 0) str += '.' + String(Math.round(frac * 10) % 10);
    return (neg ? '−' : '') + str;
  }
  function pct(v) { return (Math.round(v * 1000) / 10) + '%'; }
  function metricValue(m) {
    if (m.unit === 'ratio') return pct(m.value);
    if (m.unit === 'ms') return (m.value >= 60000 ? (Math.round(m.value / 6000) / 10) + '분' : (Math.round(m.value / 100) / 10) + '초');
    if (m.unit === 'tokens') return num(m.value) + ' 토큰';
    if (m.unit === 'per_session') return (Math.round(m.value * 100) / 100) + '회';
    return String(m.value);
  }

  var evidence = {};
  eng.evidence.forEach(function (e) { evidence[e.id] = e; });
  var components = {};
  eng.inventory.components.forEach(function (c) { components[c.id] = c; });
  var changes = {};
  (cmp ? cmp.componentChanges : []).forEach(function (c) { changes[c.changeId] = c; });
  var axisById = {};
  eng.axes.forEach(function (a) { axisById[a.axis] = a; });
  var prevLevel = {};
  var showPrev = !!(cmp && cmp.comparability !== 'none' && cmp.axisDeltas.some(function (d) { return d.comparable; }));
  if (cmp) cmp.axisDeltas.forEach(function (d) { prevLevel[d.axis] = d; });

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    append(node, children);
    return node;
  }
  function append(node, children) {
    if (children === undefined || children === null) return node;
    (Array.isArray(children) ? children : [children]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return node;
  }
  function s(tag, attrs, children) {
    var node = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    append(node, children);
    return node;
  }
  function code(t) { return el('code', null, t); }
  function axisName(a) { return a ? AXIS[a] || a : '축 없음'; }
  function levelText(a) {
    if (a.levelStatus === 'unknown') return '판정 불가(미확인)';
    if (a.levelStatus === 'undefined') return '기준 없음';
    return '수준 ' + LEVEL[a.level];
  }
  function stateText(a) { return a.maturity.state === 'measured' ? '실측' : '예측'; }
  // 실측 축의 범위는 구조 수준이 아니라 실측 대역 주변이다(루브릭 §1.8). 어느 값의 범위인지 글로 밝힌다.
  function rangeText(a) {
    var reasons = a.range.reasonCodes.filter(function (c) { return c !== 'measured_band'; }).map(reasonText);
    return (a.maturity.state === 'measured' ? '실측 대역 범위 ' : '가능 범위 ') + a.range.min + '–' + a.range.max + (reasons.length ? ' (' + reasons.join(', ') + ')' : '');
  }
  // 구조 수준과 실측 대역은 다른 척도라 빼서 비교하지 않고 두 값을 나란히 적는다.
  function measuredContextText(me) {
    if (me.predictedLevel === null) return '';
    return ' · 구조 수준 ' + me.predictedLevel + ' / 실측 대역 ' + me.band + '(다른 척도라 차이를 계산하지 않음)';
  }
  // 열림·닫힘은 details가 스스로 보이므로 요약 줄에는 바뀌지 않는 항목 수만 적는다.
  function fold(title, count, unit) { return el('summary', null, title + ' (' + count + unit + ')'); }
  var compById = {};
  eng.inventory.components.forEach(function (c) { compById[c.id] = c; });
  // 해석 문장 속 구성 요소 ID(c_ + 12자리 해시)는 종류·이름 라벨로 보이고, 원래 ID는 title과 뒤의 code로 남겨 복사할 수 있게 한다.
  function withComponentNames(text) {
    return text.split(/\b(c_[0-9a-f]{12})\b/).map(function (part, i) {
      var c = i % 2 ? compById[part] : null;
      if (!c) return part;
      return el('span', { class: 'cref', title: part }, [(KIND[c.kind] || c.kind) + ' ' + c.name + ' ', el('code', { class: 'cid' }, part)]);
    });
  }
  function isBuiltin(e) { var c = compById[e.componentId]; return !!c && c.origin === 'builtin'; }
  // 수준을 정한 규칙의 근거가 모두 내장이면 그 축은 사용자 구성 없이 내장 기능만으로 정해졌다.
  function builtinOnly(a) {
    if (!a.source.ruleId || a.level === null || a.level === 0) return false;
    var decisive = a.source.evidenceIds.map(function (id) { return evidence[id]; }).filter(function (e) { return e && e.ruleIds.indexOf(a.source.ruleId) >= 0; });
    return decisive.length > 0 && decisive.every(isBuiltin);
  }
  function evList(ids) {
    if (!ids || !ids.length) return el('p', { class: 'muted' }, '근거 없음');
    return el('ul', { class: 'tight' }, ids.map(function (id) {
      var e = evidence[id];
      if (!e) return el('li', null, [code(id), ' (알 수 없는 근거)']);
      return el('li', null, [isBuiltin(e) ? el('span', { class: 'tag builtin' }, '내장(사용자 구성 아님)') : null, e.fact, ' ', el('span', { class: 'muted' }, '— ' + e.path + (e.line ? ':' + e.line : '') + (e.keyPath ? ' ' + e.keyPath : '')), e.void ? el('span', { class: 'tag' }, '무력화 ' + e.void.ruleId) : null]);
    }));
  }
  function section(title, id) {
    var sec = el('section', { id: id });
    sec.appendChild(el('h2', null, title));
    app.appendChild(sec);
    return sec;
  }
  // 좁은 화면에서 열을 압축하면 한글이 글자마다 줄바꿈된다. 열마다 최소 폭을 두고 .tablewrap 가로 스크롤에 맡긴다.
  function table(headers, rows) {
    return el('div', { class: 'tablewrap' }, el('table', { style: 'min-width: ' + headers.length * 80 + 'px; word-break: keep-all' }, [
      el('thead', null, el('tr', null, headers.map(function (h) { return el('th', { scope: 'col' }, h); }))),
      el('tbody', null, rows.map(function (r) { return el('tr', null, r.map(function (c) { return el('td', null, c); })); })),
    ]));
  }

  var app = document.getElementById('app');
  app.textContent = '';

  // ---------- 상단 ----------
  app.appendChild(el('h1', null, 'Harness Lens 리포트 — ' + meta.project.displayName));
  app.appendChild(el('p', { class: 'muted' }, '하네스 구성의 구조적 지원 수준과 트레이드오프. 최적화 방향은 사람이 결정합니다.'));
  var typeText = meta.analysisType === 'static' ? '정적 구성 분석(세션 실측 없음)' : '정적 구성 + 세션 기록 집계';
  app.appendChild(el('div', { class: 'meta panel' }, [
    ['프로젝트', meta.project.displayName],
    ['분석 시점', meta.analyzedAt],
    ['스냅샷 ID', meta.snapshotId],
    ['분석 기준 버전', '스키마 ' + doc.schemaVersion + ' · 루브릭 ' + doc.rubricVersion + ' · 엔진 ' + meta.engineInfo.version],
    ['데이터 유형', typeText],
    ['분석 범위', (meta.scope.preset === 'project' ? '프로젝트' : '프로젝트+사용자') + ' (' + meta.scope.sources.map(function (x) { return ORIGIN[x] || x; }).join(', ') + ')'],
    ['구성 해시', meta.configurationHash.slice(0, 19) + '…'],
    ['해석 작성', meta.analyzer.agent + ' · ' + (meta.analyzer.model || '모델 미확인')],
  ].map(function (kv) { return el('div', null, [el('b', null, kv[0]), kv[1]]); })));

  var measuredCount = eng.axes.filter(function (a) { return a.maturity.state === 'measured'; }).length;
  var bar = el('div', { class: 'bar', role: 'img', 'aria-label': '실측 ' + measuredCount + ' / ' + eng.axes.length + '축' });
  eng.axes.forEach(function (a) { bar.appendChild(el('span', { class: a.maturity.state === 'measured' ? 'seg on' : 'seg', title: AXIS[a.axis] + ' ' + stateText(a) })); });
  app.appendChild(el('div', { class: 'panel maturity' }, [
    el('b', null, '근거 성숙도'), bar, el('span', null, '실측 ' + measuredCount + ' / ' + eng.axes.length + '축'),
    measuredCount === 0 ? el('span', { class: 'muted' }, '지금은 구성 기반 예측입니다. 실제 성능 측정이 아닙니다.') : el('span', { class: 'muted' }, '실측 대역은 세션 기록 집계에 휴리스틱 임계값을 적용한 값입니다(상관관계, 인과 아님).'),
  ]));
  var sess = eng.sessions;
  var usable = sess.status === 'available' || sess.status === 'partial';
  if (!usable) {
    app.appendChild(el('p', { class: 'notice' }, '세션 기록 실측: ' + (BLOCKED[sess.reason] || sess.reason || BLOCKED[sess.status === 'disabled' ? 'sessions_disabled' : 'no_session_logs']) + '. 모든 축은 구성 기반 예측으로 표시합니다.'));
  } else if (sess.status === 'partial') {
    app.appendChild(el('p', { class: 'notice' }, '세션 기록 일부를 해석하지 못했습니다(' + pct(sess.coverage.skippedRatio) + '). 형식이 바뀌었을 수 있어 실측값을 조심해서 보세요.'));
  }
  if (interp.summary && interp.summary.length) {
    app.appendChild(el('div', { class: 'panel' }, [el('b', null, '요약'), el('ul', { class: 'summary tight' }, interp.summary.map(function (l) { return el('li', null, l); }))]));
  }

  // ---------- 레이더 ----------
  var radarSec = section('구조 프로필', 'profile');
  // 좌우 축 이름(예: '자율성 (내장만)')이 잘리지 않게 viewBox를 좌우 60씩 넓힌다. 좌표계는 그대로다.
  var W = 560, C = 280, R = 170;
  var n = eng.axes.length;
  function pt(i, level) {
    var ang = (-90 + i * 360 / n) * Math.PI / 180;
    var r = R * level / LMAX;
    return [C + r * Math.cos(ang), C + r * Math.sin(ang)];
  }
  var svg = s('svg', { class: 'radar main', viewBox: '-60 0 ' + (W + 120) + ' ' + W, role: 'img', 'aria-labelledby': 'radar-title' });
  svg.appendChild(s('title', { id: 'radar-title' }, '8개 축 구조 프로필 레이더 차트. 정확한 값은 아래 상세 수치 표에 있습니다.'));
  [1, 2, 3, 4, 5].forEach(function (lv) {
    svg.appendChild(s('polygon', { class: 'grid', points: eng.axes.map(function (_, i) { return pt(i, lv).join(','); }).join(' ') }));
    var p = pt(0, lv);
    svg.appendChild(s('text', { class: 'ringlabel', x: p[0] + 4, y: p[1] + 12 }, String(lv)));
  });
  eng.axes.forEach(function (a, i) {
    var end = pt(i, LMAX);
    svg.appendChild(s('line', { class: 'spoke', x1: C, y1: C, x2: end[0], y2: end[1] }));
    var lp = pt(i, LMAX * 1.207);
    var anchor = Math.abs(lp[0] - C) < 10 ? 'middle' : lp[0] > C ? 'start' : 'end';
    var label = AXIS[a.axis] + (a.levelStatus === 'unknown' ? ' (판정 불가)' : builtinOnly(a) ? ' (내장만)' : '');
    svg.appendChild(s('text', { x: lp[0], y: lp[1] + 4, 'text-anchor': anchor }, label));
    // 가능 범위
    var b0 = pt(i, a.range.min), b1 = pt(i, a.range.max);
    svg.appendChild(s('line', { class: 'band', x1: b0[0], y1: b0[1], x2: b1[0], y2: b1[1] }, s('title', null, AXIS[a.axis] + ' 가능 범위 ' + a.range.min + '–' + a.range.max)));
  });
  function drawProfile(getValue, cls, isSolidEdge) {
    eng.axes.forEach(function (a, i) {
      var j = (i + 1) % n;
      var v1 = getValue(eng.axes[i]), v2 = getValue(eng.axes[j]);
      if (v1 === null || v1 === undefined || v2 === null || v2 === undefined) return;
      var p1 = pt(i, v1), p2 = pt(j, v2);
      var solid = isSolidEdge(eng.axes[i], eng.axes[j]);
      svg.appendChild(s('line', { class: cls + (solid ? '' : ' predicted'), x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] }));
    });
  }
  if (showPrev) {
    drawProfile(function (a) { var d = prevLevel[a.axis]; return d && d.comparable ? d.previousLevel : null; }, 'prev', function () { return true; });
    eng.axes.forEach(function (a, i) {
      var d = prevLevel[a.axis];
      if (!d || !d.comparable || d.previousLevel === null) return;
      var p = pt(i, d.previousLevel);
      svg.appendChild(s('rect', { class: 'pt-prev', x: p[0] - 4, y: p[1] - 4, width: 8, height: 8 }, s('title', null, '이전 ' + AXIS[a.axis] + ' 수준 ' + d.previousLevel)));
    });
  }
  // 두 층을 따로 그린다. 구조 수준은 모든 축을 잇는 점선 다각형, 실측 대역은 채운 점이며 이웃 축도 실측일 때만 실선으로 잇는다.
  // 실측 축 하나만 있으면 점만 남고, 구조 다각형이 실측값을 지나지 않으므로 두 척도가 한 선에 섞이지 않는다.
  function isMeasured(a) { return a.maturity.state === 'measured' && !!a.measured; }
  drawProfile(function (a) { return a.level; }, 'cur', function () { return false; });
  drawProfile(function (a) { return isMeasured(a) ? a.measured.band : null; }, 'cur', function () { return true; });
  eng.axes.forEach(function (a, i) {
    if (a.level === null) {
      var q = pt(i, 0.75);
      svg.appendChild(s('circle', { class: 'unknown', cx: q[0], cy: q[1], r: 9 }));
      svg.appendChild(s('text', { class: 'unknown-label', x: q[0], y: q[1] + 4, 'text-anchor': 'middle' }, '?'));
    } else {
      var p = pt(i, a.level);
      // 실측 축의 구조 수준은 같은 현재 구성에서 계산한 값이라 흐리게 겹친다(PRD §8.1).
      svg.appendChild(s('circle', { class: isMeasured(a) ? 'pt-pred faded' : 'pt-pred', cx: p[0], cy: p[1], r: 5.5 }, s('title', null, AXIS[a.axis] + ' ' + levelText(a) + ' (구조 예측)')));
    }
    if (isMeasured(a)) {
      var m = pt(i, a.measured.band);
      svg.appendChild(s('circle', { class: 'pt-meas', cx: m[0], cy: m[1], r: 5 }, s('title', null, AXIS[a.axis] + ' 실측 대역 ' + a.measured.band + ' (세션 지표, 구조 수준과 다른 척도)')));
    }
  });

  function legendIcon(kind) {
    var g = s('svg', { width: 46, height: 16, viewBox: '0 0 46 16', 'aria-hidden': 'true' });
    g.setAttribute('class', 'radar');
    if (kind === 'pred') { g.appendChild(s('line', { class: 'cur predicted', x1: 2, y1: 8, x2: 34, y2: 8 })); g.appendChild(s('circle', { class: 'pt-pred', cx: 38, cy: 8, r: 5 })); }
    if (kind === 'meas') { g.appendChild(s('line', { class: 'cur', x1: 2, y1: 8, x2: 34, y2: 8 })); g.appendChild(s('circle', { class: 'pt-meas', cx: 38, cy: 8, r: 4.5 })); }
    if (kind === 'prev') { g.appendChild(s('line', { class: 'prev', x1: 2, y1: 8, x2: 34, y2: 8 })); g.appendChild(s('rect', { class: 'pt-prev', x: 34, y: 4, width: 8, height: 8 })); }
    if (kind === 'band') { g.appendChild(s('line', { class: 'band', x1: 8, y1: 8, x2: 38, y2: 8 })); }
    if (kind === 'unknown') { g.appendChild(s('circle', { class: 'unknown', cx: 23, cy: 8, r: 6 })); g.appendChild(s('text', { class: 'unknown-label', x: 23, y: 12, 'text-anchor': 'middle' }, '?')); }
    return g;
  }
  var legend = el('ul', { class: 'legend' }, [
    el('li', null, [legendIcon('pred'), '구조 수준(구성 기반 예측, 모든 축): 점선, 빈 원. 실측 축에서는 같은 현재 구성에서 계산한 값이라 흐리게']),
    measuredCount ? el('li', null, [legendIcon('meas'), '실측 대역(세션 지표, 구조 수준과 다른 척도): 채운 점. 이웃 축도 실측일 때만 실선으로 잇습니다']) : null,
    showPrev ? el('li', null, [legendIcon('prev'), '이전 스냅샷 ' + cmp.previousSnapshotId + ' 구조 수준: 점 무늬 선, 네모']) : null,
    el('li', null, [legendIcon('band'), '가능 범위: 예측 축은 수집 범위 밖·미확인 출처가 바꿀 수 있는 구조 수준, 실측 축은 실측 대역이 있을 수 있는 구간(표본이 쌓일수록 좁아짐)']),
    el('li', null, [legendIcon('unknown'), '판정 불가: 관련 출처를 읽지 못함(0점이 아님)']),
  ]);
  var axisList = el('ul', { class: 'tight' }, eng.axes.map(function (a) {
    var m = a.maturity;
    var unitName = m.requirement && (m.requirement.unit === 'sessions' ? '세션 ' : '도구 호출 ');
    var mt;
    if (!m.measurable) mt = '실측 불가: ' + (BLOCKED[m.blockedReason] || m.blockedReason);
    else if (m.state === 'measured') {
      var me = a.measured;
      mt = '실측 대역 ' + me.band + ' (' + me.bandRuleId + ', 휴리스틱) · ' + me.metrics.map(function (x) { return (METRIC[x.metricId] || x.metricId) + ' ' + metricValue(x); }).join(', ')
        + ' · 표본 ' + unitName + num(me.sampleSize) + '회' + measuredContextText(me);
    } else if (m.current === null) mt = '실측까지: ' + unitName + m.requirement.required + '회 · ' + (BLOCKED[m.blockedReason] || m.blockedReason);
    else mt = '실측 표본: ' + unitName + num(m.current) + ' / ' + num(m.requirement.required) + '회 · ' + Math.round(m.progress * 100) + '% (기준은 휴리스틱) · ' + (BLOCKED[m.blockedReason] || m.blockedReason);
    var d = prevLevel[a.axis];
    var delta = d && d.comparable && d.previousLevel !== d.currentLevel ? ' · 이전 ' + (d.previousLevel === null ? '?' : d.previousLevel) + ' → 현재 ' + (d.currentLevel === null ? '?' : d.currentLevel) : '';
    var prog = m.measurable && m.progress !== null ? el('span', { class: 'mini', role: 'img', 'aria-label': '진행도 ' + Math.round(m.progress * 100) + '%' }, el('span', { style: 'width:' + Math.round(m.progress * 100) + '%' })) : null;
    var shownText = m.state === 'measured' ? '실측 대역 ' + a.measured.band + ' (실측) · ' + levelText(a).replace('수준', '구조 수준') : levelText(a) + ' (예측)';
    return el('li', null, [el('b', null, AXIS[a.axis]), ' ', shownText, ' · ' + rangeText(a) + delta, el('br'), prog, el('span', { class: 'muted' }, mt)]);
  }));
  radarSec.appendChild(el('p', { class: 'muted' }, '처리 속도·자율성의 세션 표본은 메인 스레드 도구 호출이 관측된 프로젝트·워커 세션만 셉니다. 도구 작업 없는 대화도 전체 사용량에는 포함됩니다.'));
  radarSec.appendChild(el('div', { class: 'radar-wrap' }, [
    el('div', { class: 'panel' }, svg),
    el('div', null, [legend, el('p', { class: 'notice' }, '레이더의 면적은 종합 점수가 아닙니다. 구조 수준(0~5)은 구성이 주는 지원 수준이며 실제 성능이 아닙니다. 1~2는 Claude Code 내장 기능(사용자 구성 아님)만으로도 나올 수 있고, 3 이상은 사용자 구성이 필요합니다. 실측 대역(0~3)은 세션 지표를 휴리스틱 구간으로 나눈 값이라, 같은 원점·눈금에 수치 그대로 올렸지만 다른 척도입니다(3을 5로 늘리지 않음). 둘의 차이는 점수 하락·상승이 아닙니다. 축끼리 더하거나 하네스 간 순위를 매기지 마세요.'), axisList]),
  ]));

  // ---------- 세션 기록 실측 ----------
  function shareBar(parts, label) {
    // parts: [{ name, value, cls }]. 비중 막대 + 범례. 좁은 칸도 빠지지 않고 같은 항목을 두 번 적지 않도록 이름·비율은 범례에만 적는다.
    var total = parts.reduce(function (t, x) { return t + x.value; }, 0);
    var W2 = 640, H2 = 28;
    var g = s('svg', { class: 'share', viewBox: '0 0 ' + W2 + ' ' + H2, role: 'img', 'aria-label': label + ': ' + parts.map(function (x) { return x.name + ' ' + (total ? pct(x.value / total) : '0%'); }).join(', ') });
    var x0 = 0;
    parts.forEach(function (x) {
      if (!total || !x.value) return;
      var w = x.value / total * W2;
      g.appendChild(s('rect', { class: 'seg ' + x.cls, x: x0, y: 0, width: Math.max(w - 2, 1), height: H2, rx: 3 }, s('title', null, x.name + ' ' + num(x.value) + ' (' + pct(x.value / total) + ')')));
      x0 += w;
    });
    var legend2 = el('ul', { class: 'legend inline' }, parts.map(function (x) {
      return el('li', null, [el('span', { class: 'swatch ' + x.cls, 'aria-hidden': 'true' }), x.name + ' ' + (total ? pct(x.value / total) : '0%')]);
    }));
    return el('div', { class: 'sharewrap' }, [g, legend2]);
  }
  function day(iso) { return Date.parse(iso.length === 10 ? iso + 'T00:00:00Z' : iso); }
  function spanText(ms) {
    var d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
    return d ? d + '일 ' + h + '시간' : h ? h + '시간 ' + m + '분' : m + '분';
  }
  function bucketRow(name, b) { return [name, num(b.freshInput), num(b.cacheWrite), num(b.cacheRead), num(b.output), num(b.weighted)]; }
  var TOKH = ['구분', '새 입력', '캐시 쓰기', '캐시 읽기', '출력', '환산값'];
  if (usable) {
    var sSec2 = section('세션 기록 실측', 'sessions');
    var cov = sess.coverage;
    // window는 귀속된 기록의 범위다(엔진 0.8.6 이전 스냅샷은 무관·미귀속 포함). 컨텍스트·축 표본의 기간과 구분한다.
    var win = sess.window;
    // ①은 날짜 단위만 알므로 날짜 수로, ②는 구성 기준 시각부터 분석 시각(관측 상한)까지 실제 경과로 적는다.
    var tokSpan = win ? Math.round((day(win.to) - day(win.from)) / 86400000 + 1) + '일(날짜 기준)' : null;
    var axisSpanMs = cov.configSince ? Math.max(0, Date.parse(meta.analyzedAt) - Date.parse(cov.configSince)) : null;
    var sessAxis = eng.axes.filter(function (a) { return a.maturity.requirement && a.maturity.requirement.unit === 'sessions' && a.maturity.current !== null; })[0];
    var axisSessions = sessAxis ? sessAxis.maturity.current : null;
    var winLines = [
      '① 귀속된 세션 기록 범위: ' + (win ? win.from + ' ~ ' + win.to + ' (' + tokSpan + ')' : '—'),
      cov.configSince
        ? '② 축별 실측 지표(집계 창 ‘현재 구성 이후’): ' + cov.configSince + ' 이후' + (axisSpanMs === null ? '' : ' (분석 시각까지 ' + spanText(axisSpanMs) + (axisSessions === null ? '' : ', ' + AXIS[sessAxis.axis] + ' 지표 표본 ' + num(axisSessions) + '개 — 프로젝트·워커 세션 단위, 표본 수는 지표별로 다름') + ')')
        : '② 축별 실측 지표: 구성 기준 시각 제한 없이 귀속된 프로젝트·워커 표본을 씁니다.',
    ];
    var shortWin = axisSpanMs !== null && axisSpanMs < 7 * 86400000;
    sSec2.appendChild(el('div', { class: 'notice windows' }, [el('b', null, '기록 범위와 집계 표본을 구분합니다'), el('ul', { class: 'tight' }, winLines.map(function (t) { return el('li', null, t); })),
      el('span', null, '①은 토큰 집계 기간이 아닙니다. 토큰 합계는 귀속분만 세며(귀속되지 않은 세션은 읽지 않습니다) 컨텍스트 관측 기간은 아래 분포·추이에 따릅니다. 축 지표도 구성 시각과 지표별 표본에 따라 달라 직접 비교할 수 없습니다.' + (shortWin ? ' 축 실측 창이 짧아 실측 대역이 흔들릴 수 있습니다.' : ''))]));
    sSec2.appendChild(el('div', { class: 'meta panel' }, [
      ['귀속된 세션 기록 범위(①)', win ? win.from + ' ~ ' + win.to + ' · ' + tokSpan : '—'],
      ['축 실측 창(②)', cov.configSince ? cov.configSince + ' 이후' + (axisSpanMs === null ? '' : ' · 분석 시각까지 ' + spanText(axisSpanMs)) : '구성 시각 제한 없이 귀속된 프로젝트·워커 표본'],
      ['원본 기록 범위', sess.window && sess.window.rawLogsFrom ? sess.window.rawLogsFrom + ' 이후(오래된 기록은 Claude Code가 정리)' : '원본 기록 없음(누적값만)'],
      ['Claude Code 버전', sess.clientVersions ? sess.clientVersions.min + ' ~ ' + sess.clientVersions.max : '미확인'],
      ['읽은 기록', '파일 ' + num(cov.filesScanned) + '개 · 줄 ' + num(cov.linesRead) + ' (건너뜀 ' + num(cov.linesSkipped) + ')' + (cov.incremental ? ' · 증분' : ' · 전체')],
      ['응답 집계', 'assistant 줄 ' + num(sess.dedup.assistantLines) + ' · 제외: 합성 ' + sess.dedup.excludedSynthetic + ' · API 오류 ' + sess.dedup.excludedApiError + ' · 중복 제거 후 고유 응답 ' + num(sess.dedup.uniqueResponses)],
      ['귀속', '귀속 세션 ' + num(cov.sessionsAttributed) + (cov.sessionsUnattributed ? ' · 미귀속(불확실) ' + num(cov.sessionsUnattributed) : '') + (cov.sessionsExcluded ? ' · 귀속 안 된 세션 ' + num(cov.sessionsExcluded) + '개 건너뜀(읽지 않음)' : '') + ' (① 창 기준)'],
    ].map(function (kv) { return el('div', null, [el('b', null, kv[0]), kv[1]]); })));
    sSec2.appendChild(el('p', { class: 'muted' }, '원문(대화·코드·도구 입력)은 읽어 두지 않고 숫자만 집계했습니다.'));
    var tk = sess.tokens;
    if (tk) {
      sSec2.appendChild(el('h3', null, '토큰 종류별'));
      sSec2.appendChild(shareBar(TOKTYPE.map(function (t, i) { return { name: t[1], value: tk.total[t[0]], cls: 'c' + (i + 1) }; }), '토큰 종류별 비중(토큰 수)'));
      sSec2.appendChild(el('h3', null, '위치별 (환산값 비중)'));
      sSec2.appendChild(el('p', { class: 'muted' }, '환산값: 공개 가격표(' + tk.weighting.pricingTableVersion + ') 기준 ' + tk.weighting.referenceModel + ' 새 입력 토큰으로 환산한 상대값이며 청구액이 아닙니다. 아래 막대와 표의 ‘환산값’·‘비중’ 칸이 이 단위입니다. 프로젝트 세션은 작업 경로가 이 프로젝트 안인 메인 세션(엔진 값 direct)입니다. 분석 세션도 프로젝트·워커·귀속된 봇에서 실행하고 기록이 있을 때만 포함됩니다. 대상 밖 작업 경로에서 실행한 분석은 이 프로젝트 사용량에 포함되지 않습니다.'));
      var locs = tk.byLocation.filter(function (l) { return l.sessions > 0 || l.tokens.weighted > 0; });
      sSec2.appendChild(shareBar(tk.byLocation.map(function (l, i) { return { name: LOC[l.location], value: l.tokens.weighted, cls: 'c' + (i + 1) }; }), '위치별 환산값 비중'));
      var bot = tk.byLocation.filter(function (l) { return l.location === 'bot'; })[0];
      var top = tk.byLocation.slice().sort(function (a, b) { return b.weightedShare - a.weightedShare; })[0];
      if (bot && bot.weightedShare > 0 && top.location === 'bot') {
        var crShare = tk.total.cacheRead ? bot.tokens.cacheRead / tk.total.cacheRead : 0;
        sSec2.appendChild(el('p', { class: 'notice' }, '오케스트레이터 봇 채팅이 환산값의 ' + pct(bot.weightedShare) + '로 가장 큽니다. 캐시 읽기의 ' + pct(crShare) + '가 봇 채팅에서 나왔습니다. 조율 비용이라 축 지표에서는 뺐습니다.'));
      }
      sSec2.appendChild(table(TOKH.concat(['비중', '세션', '귀속 방법']), locs.map(function (l) {
        var meth = Object.keys(l.attribution).filter(function (k) { return l.attribution[k] > 0; }).map(function (k) { return METHOD[k] + ' ' + l.attribution[k]; }).join(', ');
        return bucketRow(LOC[l.location], l.tokens).concat([pct(l.weightedShare), num(l.sessions), meth || '—']);
      }).concat([bucketRow(el('b', null, '합계(귀속분)'), tk.total).concat(['100%', num(cov.sessionsAttributed), ''])])
        // 엔진 0.8.6부터 미귀속 세션은 읽지 않아 이 행은 이전 스냅샷에만 남는다.
        .concat(tk.unattributed.sessions ? [bucketRow(el('span', { class: 'muted' }, '미귀속(불확실, 합계 제외)'), tk.unattributed.tokens).concat(['—', num(tk.unattributed.sessions), '봇 ' + tk.unattributed.botSessions])] : [])));
      if (cov.sessionsExcluded) sSec2.appendChild(el('p', { class: 'muted' }, '이 프로젝트에 귀속되지 않은 세션 ' + num(cov.sessionsExcluded) + '개는 본문을 읽지 않고 건너뛰었으며 위 표 어디에도 넣지 않았습니다.'));
      if (tk.byModel.length) {
        sSec2.appendChild(el('details', null, [fold('모델별', tk.byModel.length, '개 모델'), table(TOKH, tk.byModel.map(function (m) { return bucketRow(m.model, m.tokens); }))]));
      }
    }
    var cpt = sess.contextPerTurn;
    if (cpt) {
      var dist = cpt.distribution;
      sSec2.appendChild(el('h3', null, '턴별 컨텍스트 크기 (최근 ' + dist.retentionDays + '일 원시 기록)'));
      sSec2.appendChild(el('p', { class: 'muted' }, '일별 컨텍스트 추이는 이 프로젝트에 귀속된 프로젝트·워커 메인 스레드 요청의 기록이 시작된 날부터 관측일만 표시합니다. 봇·서브에이전트 기록은 제외하므로 ① 범위보다 짧을 수 있습니다.'));
      if (cpt.p50 === null) sSec2.appendChild(el('p', { class: 'notice' }, '최근 ' + dist.retentionDays + '일 안의 원시 요청이 없어 분포(중앙값·p90·최대)는 미확인입니다. 아래 일별 추이는 접어 둔 누적 요약입니다. 컨텍스트 압축 ' + cpt.compactions + '회.'));
      else sSec2.appendChild(el('p', null, '메인 스레드 요청 ' + num(cpt.requests) + '개(' + dist.from + ' ~ ' + dist.to + ', 최근 ' + dist.retentionDays + '일 원시 기록)의 입력 크기(새 입력+캐시 쓰기+캐시 읽기): 중앙값 ' + num(cpt.p50) + ' · p90 ' + num(cpt.p90) + '(이 창 기준) · 최대 ' + num(cpt.max) + ' 토큰. 세션 첫 요청 중앙값 ' + num(cpt.firstRequestP50) + ' · 컨텍스트 압축 ' + cpt.compactions + '회.'));
      if (cpt.series.some(function (p) { return p.source === 'archive'; })) sSec2.appendChild(el('p', { class: 'muted' }, '‘근사’ 표시 날은 ' + dist.retentionDays + '일이 지나 일별 요약으로 접은 날입니다. 요청 수·최대는 정확하고 중앙값은 근사일 수 있습니다.'));
      var axisP90 = sess.axisMetrics.filter(function (m) { return m.metricId === 'context_p90_tokens'; })[0];
      if (cpt.p90 !== null && axisP90 && axisP90.value !== cpt.p90) sSec2.appendChild(el('p', { class: 'muted' }, '축별 실측 지표의 요청 입력 크기 p90 ' + num(axisP90.value) + '은 ' + (axisP90.sinceConfig ? '현재 구성 이후(② 창) 요청만' : '누적 집계') + ' 센 값이라 위 p90 ' + num(cpt.p90) + '과 다릅니다.'));
      if (cpt.series.length) sSec2.appendChild(trendChart(cpt.series));
    }
    if (sess.axisMetrics.length) {
      sSec2.appendChild(el('h3', null, '축별 실측 지표'));
      sSec2.appendChild(table(['축', '지표', '값', '표본', '집계 창'], sess.axisMetrics.map(function (m) {
        return [AXIS[m.axis], METRIC[m.metricId] || m.metricId, metricValue(m), num(m.sampleSize), m.sinceConfig ? '② 현재 구성 이후' : '구성 시각 제한 없음(지표별 표본)'];
      })));
    }
    if (sess.toolUsage && sess.toolUsage.length) {
      sSec2.appendChild(el('details', null, [fold('도구별 호출·오류', sess.toolUsage.length, '개 도구'),
        el('p', { class: 'muted' }, 'Bash 비정상 종료는 테스트 실패처럼 명령의 정상 결과일 수 있어 실행 안정성 대역에서 뺐습니다. Hook 차단·사용자 거절도 오류로 기록될 수 있습니다.'),
        table(['도구', '호출', '오류', '오류율'], sess.toolUsage.map(function (u) { return [u.tool, num(u.calls), num(u.errors), u.calls ? pct(u.errors / u.calls) : '—']; }))]));
    }
  }
  function niceCeil(v) {
    var e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
  }
  function trendChart(series) {
    // 점이 몇 개뿐이면 선이 추세처럼 보여 오해를 부른다. 그래프 대신 값을 문장으로 적는다.
    if (series.length < 3) {
      return el('p', { class: 'muted trend-text' }, '일별 추이는 ' + series.length + '일치뿐이라 그래프 대신 값을 적습니다: ' + series.map(function (p) {
        return p.date + ' 요청 ' + num(p.requests) + '개 · 중앙값 ' + num(p.p50) + ' · 최대 ' + num(p.max) + ' 토큰' + (p.source === 'archive' ? '(근사)' : '');
      }).join(' / ') + '.');
    }
    var W3 = 640, H3 = 200, L = 64, Rt = 12, T = 12, B = 30;
    var maxV = niceCeil(Math.max.apply(null, series.map(function (p) { return p.max; })) || 1);
    var n3 = series.length;
    var xOf = function (i) { return n3 === 1 ? L + (W3 - L - Rt) / 2 : L + i * (W3 - L - Rt) / (n3 - 1); };
    var yOf = function (v) { return T + (H3 - T - B) * (1 - v / maxV); };
    var g = s('svg', { class: 'trend', viewBox: '0 0 ' + W3 + ' ' + H3, role: 'img', 'aria-label': '일별 요청 입력 크기 추이. 정확한 값은 아래 표에 있습니다.' });
    [0, 0.5, 1].forEach(function (f) {
      var y = yOf(maxV * f);
      g.appendChild(s('line', { class: 'gridline', x1: L, x2: W3 - Rt, y1: y, y2: y }));
      g.appendChild(s('text', { class: 'axislabel', x: L - 6, y: y + 4, 'text-anchor': 'end' }, num(Math.round(maxV * f))));
    });
    [0, n3 - 1].filter(function (v, i, arr) { return arr.indexOf(v) === i; }).forEach(function (i) {
      g.appendChild(s('text', { class: 'axislabel', x: xOf(i), y: H3 - 8, 'text-anchor': i === 0 && n3 > 1 ? 'start' : 'end' }, series[i].date));
    });
    [['max', 'line-max'], ['p50', 'line-p50']].forEach(function (k) {
      if (n3 > 1) g.appendChild(s('polyline', { class: k[1], points: series.map(function (p, i) { return xOf(i) + ',' + yOf(p[k[0]]); }).join(' ') }));
      series.forEach(function (p, i) {
        g.appendChild(s('circle', { class: 'dot ' + k[1], cx: xOf(i), cy: yOf(p[k[0]]), r: 4 }, s('title', null, p.date + ' ' + (k[0] === 'max' ? '최대 ' : '중앙값 ') + num(p[k[0]]) + ' 토큰 · 요청 ' + p.requests + (p.source === 'archive' ? ' · 근사' : ''))));
      });
    });
    var lg = el('ul', { class: 'legend inline' }, [
      el('li', null, [el('span', { class: 'swatch line-p50', 'aria-hidden': 'true' }), '일별 중앙값(실선)']),
      el('li', null, [el('span', { class: 'swatch line-max dashed', 'aria-hidden': 'true' }), '일별 최대(점선)']),
    ]);
    return el('div', null, [el('div', { class: 'panel' }, [g, lg]), el('details', null, [fold('일별 표', series.length, '일'), table(['날짜', '요청', '중앙값', '최대', '출처'], series.map(function (p) { return [p.date, num(p.requests), num(p.p50), num(p.max), p.source === 'archive' ? '근사(누적 요약)' : '원시 기록']; }))])]);
  }

  // ---------- 변경 내역 ----------
  if (cmp) {
    var chSec = section('변경 내역', 'changes');
    var compText = { full: '전체 비교 가능', limited: '일부만 비교 가능', none: '비교 불가(변경 목록만)' }[cmp.comparability];
    chSec.appendChild(el('p', null, ['이전 스냅샷 ', code(cmp.previousSnapshotId), ' (' + cmp.previousAnalyzedAt + ') 대비 · ', el('b', null, compText)]));
    cmp.limitations.forEach(function (l) { chSec.appendChild(el('p', { class: 'notice' }, l.message)); });
    if (!cmp.componentChanges.length) chSec.appendChild(el('p', { class: 'muted' }, '구성 요소 변경이 없습니다.'));
    else chSec.appendChild(table(['변경', '종류', '구성 요소', '근거 파일'], cmp.componentChanges.map(function (c) {
      return [el('span', { class: 'chg-' + c.change }, CHANGE_MARK[c.change] + ' ' + CHANGE[c.change]), KIND[c.kind] || c.kind, c.name, c.paths.join(', ')];
    })));
    var moved = cmp.axisDeltas.filter(function (d) { return d.previousLevel !== d.currentLevel || d.reason; });
    if (moved.length) chSec.appendChild(el('ul', { class: 'tight' }, moved.map(function (d) {
      return el('li', null, AXIS[d.axis] + ': ' + (d.previousLevel === null ? '?' : d.previousLevel) + ' → ' + (d.currentLevel === null ? '?' : d.currentLevel) + (d.comparable ? '' : ' (비교 불가: ' + d.reason + ')'));
    })));
  }

  // 루브릭 §3 트리거의 축(what-if·목적 영역이 함께 쓴다).
  var TENSION = {
    T1: ['tension', ['verification_gate_strength', 'throughput']], T2: ['tension', ['verification_gate_strength', 'cost_efficiency']],
    T3: ['tension', ['autonomy', 'verification_gate_strength', 'safety_boundary']], T4: ['tension', ['verification_gate_strength', 'safety_boundary', 'autonomy']],
    T5: ['tension', ['autonomy', 'cost_efficiency', 'execution_stability']], T6: ['tension', ['context_efficiency', 'spec_clarity']],
    T7: ['tension', ['spec_clarity', 'context_efficiency']], T8: ['tension', ['throughput', 'cost_efficiency']],
    T9: ['tension', ['cost_efficiency', 'verification_gate_strength']], T10: ['tension', ['context_efficiency', 'safety_boundary']],
    S1: ['synergy', ['context_efficiency', 'cost_efficiency']], S2: ['synergy', ['verification_gate_strength', 'execution_stability']],
    S3: ['synergy', ['safety_boundary', 'autonomy']],
  };
  function tensionText(id) {
    var t = TENSION[id];
    return t ? id + ' ' + (t[0] === 'synergy' ? '시너지 ' + t[1].map(axisName).join(' → ') : '긴장 ' + t[1].map(axisName).join(' ↔ ')) : id;
  }

  // ---------- 현재 구성의 트레이드오프 ----------
  var ct = interp.currentTradeoffs;
  var tSec = section('현재 구성의 트레이드오프', 'tradeoffs');
  // 투자·포기는 구조 수준 기준이다. 실측 축은 실측 대역을 함께 적어 상태를 글로 구분한다(PRD §8.1).
  function investItem(a) {
    var ax = axisById[a];
    var text = AXIS[a] + ' — ' + levelText(ax);
    if (ax && ax.maturity.state === 'measured' && ax.measured) text += ' (구조 예측) · 실측 대역 ' + ax.measured.band;
    return el('li', null, text);
  }
  tSec.appendChild(el('h3', null, '구조상 투자와 포기'));
  tSec.appendChild(el('div', { class: 'panel' }, [
    el('p', null, ct.investForgo.summary),
    el('div', { class: 'grid2' }, [
      el('div', null, [el('b', null, '구조상 투자한 축'), el('ul', { class: 'tight' }, ct.investForgo.invested.map(investItem))]),
      el('div', null, [el('b', null, '구조상 내준 축'), el('ul', { class: 'tight' }, ct.investForgo.forgone.map(investItem))]),
    ]),
    el('details', null, [el('summary', null, '근거'), evList(ct.investForgo.evidenceIds)]),
  ]));
  tSec.appendChild(el('h3', null, '구성 요소별 득실'));
  if (!ct.componentTradeoffs.length) tSec.appendChild(el('p', { class: 'muted' }, '득실이 함께 있는 구성 요소가 없습니다.'));
  else tSec.appendChild(table(['구성 요소', '얻는 것', '치르는 비용', '신뢰'], ct.componentTradeoffs.map(function (c) {
    var comp = components[c.componentId];
    var fx = function (list) { return el('ul', { class: 'tight' }, list.map(function (x) { return el('li', null, AXIS[x.axis] + ': ' + x.text); })); };
    return [comp ? (KIND[comp.kind] || comp.kind) + ' ' + comp.name : c.componentId, fx(c.gains), fx(c.costs), CONF[c.confidence]];
  })));
  tSec.appendChild(el('h3', null, '축 간 긴장'));
  var cand = {};
  eng.tensionCandidates.forEach(function (t) { cand[t.tensionId] = t; });
  if (!ct.axisTensions.length) tSec.appendChild(el('p', { class: 'muted' }, '현재 구성에서 근거가 있는 긴장 조합이 없습니다.'));
  ct.axisTensions.forEach(function (t) {
    var c = cand[t.tensionId];
    var axesTxt = c ? c.axes.map(axisName).join(c.kind === 'synergy' ? ' → ' : ' ↔ ') : '';
    tSec.appendChild(el('div', { class: 'panel' }, [
      el('b', null, [code(t.tensionId), ' ', (c && c.kind === 'synergy' ? '시너지 ' : '긴장 ') + axesTxt]),
      el('p', null, t.explanation),
      el('p', { class: 'muted' }, '조건: ' + t.condition + ' · ' + CONF[t.confidence]),
      el('details', null, [el('summary', null, '근거'), evList(t.evidenceIds)]),
    ]));
  });
  tSec.appendChild(el('h3', null, '빈 영역'));
  if (!ct.emptyAreas.length) tSec.appendChild(el('p', { class: 'muted' }, '미구성이거나 판정 불가인 축이 없습니다.'));
  else tSec.appendChild(table(['축', '상태', '의미', '확인 방법'], ct.emptyAreas.map(function (e) {
    return [AXIS[e.axis], e.kind === 'unknown' ? '판정 불가(미확인)' : '미구성(수준 0)', e.meaning, e.howToConfirm];
  })));

  // ---------- 목적에 비춘 결과(FR-07(d)) ----------
  // 엔진이 확정 프로필과 이 분석으로 계산한 상태 표지를 그대로 보인다(engine-cli.md §4.11.5). 화면에서 다시 판정하지 않는다.
  // 적합도·충족 개수·판정색·체크 표시·정렬을 쓰지 않는다. 항목은 고정 순서, 축은 PRD §7.1 순서다.
  var pu = data.purpose;
  var PURPOSE = [['speed', '속도'], ['reliability', '신뢰성'], ['spec_fidelity', '요구사항 충실도'], ['cost', '비용'], ['autonomy', '자율성'], ['safety', '안전']];
  var PURPOSE_NAME = {};
  PURPOSE.forEach(function (x) { PURPOSE_NAME[x[0]] = x[1]; });
  var STANCE = { prioritized: '중시', accepted_tradeoff: '감수 가능', unstated: '언급 없음' };
  var BASIS = { document: '문서 근거', inferred: 'LLM 추정, 사용자 채택', user: '사용자 입력' };
  var NOTE_BASIS = { document: '문서 근거', inferred: 'LLM 추정', user: '사용자 입력' };
  // 목적 관련 축 라벨(what-if 패널이 쓴다). 대입한 항목의 연결 축만, 입장별로 모은다.
  var purposeAxis = {};
  if (pu && !pu.missing && pu.markers.available) {
    pu.markers.items.forEach(function (it) {
      if (!it.adopted) return;
      it.axes.forEach(function (ax) {
        var list = purposeAxis[ax.axis] || (purposeAxis[ax.axis] = []);
        if (list.indexOf(it.stance) < 0) list.push(it.stance);
      });
    });
  }
  function purposeLabels(axes) {
    var stances = [];
    axes.forEach(function (a) { (purposeAxis[a] || []).forEach(function (st) { if (stances.indexOf(st) < 0) stances.push(st); }); });
    return ['prioritized', 'accepted_tradeoff'].filter(function (st) { return stances.indexOf(st) >= 0; }).map(function (st) { return el('span', { class: 'tag purpose' }, '목적 관련(' + STANCE[st] + ')'); });
  }
  function evRef(e) { return e.path + ':' + e.lines[0] + '-' + e.lines[1]; }
  function markerText(m) {
    if (m.kind === 'axis_unknown') return '판단 불가(읽지 못한 출처, COM-01)';
    if (m.kind === 'no_structural_evidence') return '구조 근거 없음(수준 0). 구조 수준은 실제 성능이 아닙니다(PRD §7.2)';
    if (m.kind === 'strong_config_on_tradeoff') return '감수 가능 축에 강제 구성 있음(수준 ' + m.level + '). 정보이며 줄이라는 뜻이 아닙니다';
    if (m.kind === 'tension_matched' || m.kind === 'synergy_matched') return tensionText(m.tensionId) + ' 맞음';
    if (m.state === 'measured') return '실측 대역 ' + m.band + ' (' + m.bandRuleId + (m.heuristic ? ', 휴리스틱' : '') + ')';
    return '실측 아님: ' + (m.blockedReason ? BLOCKED[m.blockedReason] || m.blockedReason : '예측');
  }
  function markerRefs(m) {
    if (m.kind === 'tension_matched' || m.kind === 'synergy_matched') return el('span', null, [code(m.tensionId), ' ', el('span', { class: 'muted' }, m.refs.slice(1).join(', '))]);
    return m.refs.length ? m.refs.map(function (r) { return code(r); }) : '—';
  }
  if (pu) {
    var pSec = section('목적에 비춘 결과', 'purpose');
    pSec.appendChild(el('p', { class: 'notice' }, '확정한 목적에 기존 분석 결과를 비춘 것이며, 적합도 평가나 변경 추천이 아니다. 표지는 엔진이 고정 연결표(' + (pu.ref ? pu.ref.purposeMapVersion : '—') + ')로 붙인 사실이고, 표지 사이에 순서·가중치가 없습니다.'));
    if (pu.missing) {
      pSec.appendChild(el('p', { class: 'muted' }, '이 분석이 쓴 목적 프로필(' + pu.ref.profileHash.slice(7, 15) + ', ' + pu.ref.confirmedAt.slice(0, 10) + ' 확정)을 결과 디렉터리의 purpose/ 폴더에서 찾을 수 없어 표시하지 않습니다.'));
    } else {
      var pf = pu.profile;
      pSec.appendChild(el('div', { class: 'meta' }, [
        el('div', null, [el('b', null, '확정'), pf.confirmedAt.slice(0, 10) + ' (채팅 승인, 에이전트 기록)']),
        el('div', null, [el('b', null, '근거 문서'), pf.sources.length ? pf.sources.join(', ') : '없음(사용자 입력만)']),
        el('div', null, [el('b', null, '원문'), '저장하지 않음. 경로·줄을 편집기에서 확인하세요']),
      ]));
      var changed = pu.ref.changedEvidence;
      if (changed.length) pSec.appendChild(el('p', { class: 'notice' }, '근거 문서 바뀜, 재확인 필요: ' + changed.map(function (c) { return evRef(c) + (c.status === 'missing' ? '(읽을 수 없음)' : '(바뀜)'); }).join(', ') + '. 프로필은 그대로 썼습니다. 목적 절차를 다시 실행하면 갱신됩니다.'));
      if (!pu.markers.available) pSec.appendChild(el('p', { class: 'notice' }, '연결표 버전이 달라 다시 확인 필요: ' + (pu.markers.unavailableReason === 'rubric_version_changed' ? '프로필의 루브릭 버전이 이 분석과 다릅니다.' : '프로필의 연결표 버전이 현재 엔진과 다릅니다.') + ' 상태 표지를 표시하지 않습니다. 목적 절차를 다시 실행하세요.'));
      if (pf.notices.indexOf('instruction_targets_analyzer') >= 0) pSec.appendChild(el('p', { class: 'muted' }, '목적 문서 안에 분석 도구를 겨냥한 지시문이 있었습니다. 근거로 쓰지 않았습니다.'));
      var profItem = {};
      pf.items.forEach(function (it) { profItem[it.id] = it; });
      var markItem = {};
      pu.markers.items.forEach(function (it) { markItem[it.id] = it; });
      PURPOSE.forEach(function (pair) {
        var id = pair[0], it = profItem[id], mk = markItem[id];
        if (!it) { pSec.appendChild(el('p', { class: 'purpose-item muted' }, pair[1] + ' · 언급 없음')); return; }
        var basisLabel = it.basis === 'inferred' && it.review === 'rejected' ? 'LLM 추정, 사용자 거절' : BASIS[it.basis];
        var head = [el('b', null, pair[1]), ' · ', el('span', { class: 'tag' }, STANCE[it.stance]), el('span', { class: 'tag' }, basisLabel)];
        it.evidence.forEach(function (e) { head.push(code(evRef(e))); head.push(' '); });
        var body = [el('div', null, head)];
        if (it.reason) body.push(el('p', { class: 'muted' }, '추정 이유: ' + it.reason));
        if (it.evidence.length) body.push(el('details', null, [el('summary', null, '근거 요약(LLM 한 줄 요약, 원문 아님)'), el('ul', { class: 'tight' }, it.evidence.map(function (e) { return el('li', null, [code(evRef(e)), ' ', e.summary]); }))]));
        if (mk && !mk.adopted) {
          body.push(el('p', { class: 'muted' }, mk.excludedReason === 'rejected_by_user' ? '사용자가 거절해 대입하지 않았습니다(기록만).' : 'LLM 추정을 사용자가 채택하지 않아 대입하지 않았습니다.'));
        } else if (mk && mk.axes.length) {
          var rows = [];
          mk.axes.forEach(function (ax) {
            ax.markers.forEach(function (m, i) {
              rows.push([i === 0 ? AXIS[ax.axis] : '', i === 0 ? (ax.levelStatus === 'unknown' ? '판정 불가' : String(ax.level) + (ax.ruleId ? ' (' + ax.ruleId + ')' : '')) : '', markerText(m), markerRefs(m)]);
            });
          });
          body.push(table(['연결 축', '구조 수준', '상태 표지', '참조'], rows));
        }
        pSec.appendChild(el('div', { class: 'panel purpose-item' }, body));
      });
      if (pf.notes.length) {
        pSec.appendChild(el('h3', null, '목록 밖 목적(대입하지 않음)'));
        pSec.appendChild(el('ul', { class: 'tight' }, pf.notes.map(function (n) {
          return el('li', null, [n.text, el('span', { class: 'muted' }, ' · ' + NOTE_BASIS[n.basis] + (n.evidence.length ? ' · ' + n.evidence.map(evRef).join(', ') : ''))]);
        })));
      }
    }
  }

  // ---------- what-if(FR-07(c)) ----------
  // 엔진이 prepare 때 미리 계산한 조합표를 조회만 한다. 브라우저에서 루브릭을 다시 계산하지 않는다(engine-cli.md §4.10.2).
  // 추천·순위·합계를 내지 않고, 추가와 제거를 같은 무게로 보인다. 기본 상태는 현재 구성 그대로다.
  var wi = data.whatIf;
  var wSec = section('what-if: 가상 구성 (예측)', 'whatif');
  wSec.appendChild(el('p', { class: 'notice' }, '예측(구조 수준, 실측 아님). 기술 묶음을 켜거나 현재 구성 요소를 끄면 공개 루브릭으로 축 수준과 긴장 트리거가 어떻게 바뀌는지 보입니다. 성능·비용 변화를 예측하지 않으며, 어떤 조합이 좋은지 추천하지 않습니다.'));
  if (Object.keys(purposeAxis).length) wSec.appendChild(el('p', { class: 'muted' }, '‘목적 관련(중시)’·‘목적 관련(감수 가능)’ 라벨은 확정한 목적의 연결 축과 그 축이 걸린 트리거를 표시할 뿐입니다. 체크박스를 미리 고르거나 조합을 목적 기준으로 고르거나 정렬하지 않습니다.'));
  var wiReason = !wi ? '이 스냅샷에는 what-if 조합표가 없습니다(엔진 0.7.0 이전 분석이거나 조합표를 만들지 못함). CLI whatif로 확인하세요.'
    : wi.unavailable ? '조합표 버전(루브릭 ' + wi.rubricVersion + ' · 카탈로그 ' + wi.catalogVersion + ')이 이 리포트의 루브릭 ' + doc.rubricVersion + ' 또는 현재 카탈로그와 달라 표시하지 않습니다. 다시 분석하거나 CLI whatif로 확인하세요.'
      : wi.rubricVersion !== doc.rubricVersion ? '조합표의 루브릭 ' + wi.rubricVersion + '이 이 리포트의 루브릭 ' + doc.rubricVersion + '과 달라 표시하지 않습니다.' : null;
  var cliBase = 'node <skill-dir>/scripts/harness-lens.mjs whatif --project <프로젝트>';
  if (wiReason) {
    wSec.appendChild(el('p', { class: 'muted' }, wiReason));
    wSec.appendChild(el('p', null, code(cliBase + ' --list')));
  } else {
    var wiNotes = {};
    wi.notes.forEach(function (x) { wiNotes[x.code] = x.message; });
    wSec.appendChild(el('ul', { class: 'tight muted' }, ['additive_bias', 'measured_bands_fixed', 'current_signals_kept', 'verify_after_apply'].filter(function (k) { return wiNotes[k]; }).map(function (k) { return el('li', null, wiNotes[k]); })));
    var techById = {};
    wi.options.techniques.forEach(function (t) { techById[t.id] = t; });
    var compOpt = {};
    wi.options.components.forEach(function (c) { compOpt[c.componentId] = c; });
    function itemLabel(it) {
      if (it[0] === 'add') return '켜기: ' + (techById[it[1]] ? techById[it[1]].label : it[1]);
      var c = compOpt[it[1]];
      return '끄기: ' + (c ? (KIND[c.kind] || c.kind) + ' ' + c.name : it[1]);
    }
    var checked = wi.items.map(function () { return false; });
    var boxes = [];
    function checkbox(i, labelChildren, extra) {
      var box = el('input', { type: 'checkbox', id: 'wi-' + i });
      if (wi.items[i][0] === 'add') box.setAttribute('data-technique-id', wi.items[i][1]);
      box.addEventListener('change', function () { checked[i] = !!box.checked; update(); });
      boxes.push(box);
      return el('li', null, [el('label', { for: 'wi-' + i }, [box, ' '].concat(labelChildren)), extra || null]);
    }
    var techList = [], compList = [];
    wi.items.forEach(function (it, i) {
      if (it[0] === 'add') {
        var t = techById[it[1]];
        techList.push(checkbox(i, [t.label, ' ', el('span', { class: 'muted' }, t.ruleIds.length ? t.ruleIds.join(' + ') : '모든 Subagent에 ES-L3-51'), t.present ? el('span', { class: 'tag' }, '현재 구성에 같은 규칙 근거 있음') : null],
          el('details', null, [el('summary', null, '가정과 출처'), el('ul', { class: 'tight' }, t.assumptions.map(function (x) { return el('li', null, x); }).concat(t.sources.map(function (x) { return el('li', { class: 'muted' }, x.url + ' (확인 ' + x.checkedAt + ', 공식 문서)'); })))])));
      } else {
        var c = compOpt[it[1]];
        compList.push(checkbox(i, [(KIND[c.kind] || c.kind) + ' ' + c.name + ' ', el('code', { class: 'cid' }, c.componentId)]));
      }
    });
    wSec.appendChild(el('div', { class: 'grid2' }, [
      el('fieldset', { class: 'panel wi-set' }, [el('legend', null, '기술 묶음 켜기 (카탈로그 ' + wi.catalogVersion + ')'), el('ul', { class: 'wi-list' }, techList)]),
      el('fieldset', { class: 'panel wi-set' }, [el('legend', null, '현재 구성 요소 끄기'), compList.length ? el('ul', { class: 'wi-list' }, compList) : el('p', { class: 'muted' }, '끌 수 있는 구성 요소가 없습니다(내장·Harness Lens 자신 제외).')]),
    ]));
    var cov = wi.coverage;
    wSec.appendChild(el('p', { class: 'muted' }, '미리 계산한 결과: 항목별 단독 ' + wi.singles.length + '개, 여러 항목 조합 ' + cov.included + '개(상한 ' + cov.limit + '). 기술 묶음끼리의 조합은 '
      + (cov.techniqueCombinationsComplete ? '모두' : '일부만') + ', 구성 요소가 낀 2개 조합은 ' + cov.componentPairsIncluded + ' / ' + cov.componentPairsTotal + '개 포함. 표에 없는 조합은 CLI로 정확히 재계산합니다.'));
    var result = el('div', { class: 'wi-result', 'aria-live': 'polite' });
    wSec.appendChild(result);
    var reset = el('button', { type: 'button' }, '현재 구성으로 되돌리기');
    reset.addEventListener('click', function () { boxes.forEach(function (b, i) { b.checked = false; checked[i] = false; }); update(); });
    wSec.appendChild(reset);

    var cur = wi.outcomes[wi.current];
    var measuredBand = {};
    eng.axes.forEach(function (a) { if (isMeasured(a)) measuredBand[a.axis] = a.measured.band; });
    function lvText(row) { return row[2] ? '판정 불가' : row[0] + (row[1] ? ' (' + row[1] + ')' : ''); }
    function moveText(c, v) {
      if (v[2] || c[2]) return '판정 불가(미확인 유지)';
      if (v[0] > c[0]) return '올라감 ' + c[0] + ' → ' + v[0];
      if (v[0] < c[0]) return '내려감 ' + c[0] + ' → ' + v[0];
      return v[1] !== c[1] ? '같음(규칙 바뀜)' : '같음';
    }
    function diffTensions(o) {
      return {
        added: o.tensions.filter(function (t) { return cur.tensions.indexOf(t) < 0; }),
        resolved: cur.tensions.filter(function (t) { return o.tensions.indexOf(t) < 0; }),
      };
    }
    function cliFor(idx) {
      var add = [], rem = [];
      idx.forEach(function (i) { (wi.items[i][0] === 'add' ? add : rem).push(wi.items[i][1]); });
      return cliBase + (add.length ? ' --add ' + add.join(',') : '') + (rem.length ? ' --remove ' + rem.join(',') : '');
    }
    function wiRadar(o) {
      var g = s('svg', { class: 'radar main wi', viewBox: '-60 0 ' + (W + 120) + ' ' + W, role: 'img', 'aria-label': '현재 구조 수준과 가상 구조 수준 레이더(예측). 정확한 값은 옆 표에 있습니다.' });
      [1, 2, 3, 4, 5].forEach(function (lv) { g.appendChild(s('polygon', { class: 'grid', points: wi.axes.map(function (_, i) { return pt(i, lv).join(','); }).join(' ') })); });
      wi.axes.forEach(function (ax, i) {
        var end = pt(i, LMAX), lp = pt(i, LMAX * 1.207);
        g.appendChild(s('line', { class: 'spoke', x1: C, y1: C, x2: end[0], y2: end[1] }));
        g.appendChild(s('text', { x: lp[0], y: lp[1] + 4, 'text-anchor': Math.abs(lp[0] - C) < 10 ? 'middle' : lp[0] > C ? 'start' : 'end' }, AXIS[ax]));
      });
      [[cur, 'cur predicted'], [o, 'virt']].forEach(function (pair) {
        pair[0].axes.forEach(function (row, i) {
          var nxt = pair[0].axes[(i + 1) % n];
          if (row[2] || nxt[2]) return;
          var p1 = pt(i, row[0]), p2 = pt((i + 1) % n, nxt[0]);
          g.appendChild(s('line', { class: pair[1], x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] }));
        });
      });
      o.axes.forEach(function (row, i) {
        var c = cur.axes[i];
        if (row[2]) { var q = pt(i, 0.75); g.appendChild(s('circle', { class: 'unknown', cx: q[0], cy: q[1], r: 9 })); g.appendChild(s('text', { class: 'unknown-label', x: q[0], y: q[1] + 4, 'text-anchor': 'middle' }, '?')); return; }
        var p = pt(i, c[0]);
        g.appendChild(s('circle', { class: 'pt-pred', cx: p[0], cy: p[1], r: 5.5 }, s('title', null, AXIS[wi.axes[i]] + ' 현재 구조 수준 ' + c[0])));
        var v = pt(i, row[0]);
        g.appendChild(s('rect', { class: 'pt-virt', x: v[0] - 5, y: v[1] - 5, width: 10, height: 10, transform: 'rotate(45 ' + v[0] + ' ' + v[1] + ')' }, s('title', null, AXIS[wi.axes[i]] + ' 가상 구조 수준 ' + row[0] + '(예측)')));
      });
      return g;
    }
    function wiLegendIcon(kind) {
      var g = s('svg', { width: 46, height: 16, viewBox: '0 0 46 16', 'aria-hidden': 'true' });
      g.setAttribute('class', 'radar');
      if (kind === 'cur') { g.appendChild(s('line', { class: 'cur predicted', x1: 2, y1: 8, x2: 34, y2: 8 })); g.appendChild(s('circle', { class: 'pt-pred', cx: 38, cy: 8, r: 5 })); }
      else { g.appendChild(s('line', { class: 'virt', x1: 2, y1: 8, x2: 32, y2: 8 })); g.appendChild(s('rect', { class: 'pt-virt', x: 34, y: 4, width: 8, height: 8, transform: 'rotate(45 38 8)' })); }
      return g;
    }
    function tensionLists(o) {
      var d = diffTensions(o);
      var list = function (ids, none) { return ids.length ? el('ul', { class: 'tight' }, ids.map(function (t) { return el('li', null, [tensionText(t), ' '].concat(purposeLabels(TENSION[t] ? TENSION[t][1] : []))); })) : el('p', { class: 'muted' }, none); };
      return el('div', { class: 'grid2' }, [
        el('div', null, [el('b', null, '새로 맞은 트리거'), list(d.added, '없음')]),
        el('div', null, [el('b', null, '해소된 트리거'), list(d.resolved, '없음')]),
      ]);
    }
    function removedOnlyBlock(o) {
      var anyRemove = checked.some(function (on, i) { return on && wi.items[i][0] === 'remove'; });
      if (!anyRemove) return null;
      return el('div', null, [el('b', null, '끈 구성 요소에만 있던 근거(없앨 쪽에만 있는 것)'), o.removedOnly.length ? evList(o.removedOnly) : el('p', { class: 'muted' }, '없음: 끈 구성 요소의 근거 규칙은 남은 구성이 모두 갖고 있습니다.')]);
    }
    function changedAxesText(o) {
      var out = [];
      o.axes.forEach(function (row, i) { var c = cur.axes[i]; if (row[0] !== c[0] || row[1] !== c[1] || row[2] !== c[2]) out.push(AXIS[wi.axes[i]] + ' ' + moveText(c, row)); });
      return out.length ? out.join(', ') : '바뀐 축 없음';
    }
    function update() {
      result.textContent = '';
      var idx = [];
      checked.forEach(function (on, i) { if (on) idx.push(i); });
      if (!idx.length) { result.appendChild(el('p', { class: 'muted' }, '체크박스를 고르면 가상 구성의 결과가 여기에 나옵니다. 지금은 현재 구성 그대로입니다.')); return; }
      var oi = idx.length === 1 ? wi.singles[idx[0]] : wi.combinations[idx.join(',')];
      if (oi === undefined) {
        result.appendChild(el('p', { class: 'notice' }, ['이 조합(' + idx.length + '개 항목)은 미리 계산한 표(상한 ' + cov.limit + '개)에 없습니다. 아래 명령으로 정확히 재계산하세요: ', el('br'), code(cliFor(idx))]));
      } else {
        var o = wi.outcomes[oi];
        result.appendChild(el('h3', null, idx.length > 1 ? '조합 결과 (' + idx.length + '개 항목 함께)' : '결과'));
        result.appendChild(el('div', { class: 'radar-wrap' }, [
          el('div', { class: 'panel' }, wiRadar(o)),
          el('div', null, [
            el('ul', { class: 'legend' }, [el('li', null, [wiLegendIcon('cur'), '현재 구조 수준: 점선, 빈 원']), el('li', null, [wiLegendIcon('virt'), '가상 구조 수준(예측, 실측 아님): 점·줄 무늬 선, 마름모'])]),
            table(['축', '현재', '가상(예측)', '변화', '비고'], o.axes.map(function (row, i) {
              var ax = wi.axes[i], c = cur.axes[i];
              var noteParts = [];
              if (row[3]) noteParts.push('여러 근거의 결합(' + row[1] + ')으로 정해짐');
              if (row[4] && row[4].length) noteParts.push('상한 ' + row[4].join(', '));
              if (measuredBand[ax] !== undefined) noteParts.push('실측 대역 ' + measuredBand[ax] + '은 현재 구성 기준 고정');
              return [el('span', null, [AXIS[ax], ' '].concat(purposeLabels([ax]))), lvText(c), lvText(row), moveText(c, row), noteParts.join(' · ') || '—'];
            })),
          ]),
        ]));
        append(result, [tensionLists(o), removedOnlyBlock(o)]);
        if (o.notApplicable.length) result.appendChild(el('p', { class: 'muted' }, '적용 대상 없음: ' + o.notApplicable.map(function (id) { return techById[id] ? techById[id].label : id; }).join(', ') + ' (예: Subagent가 없으면 maxTurns를 붙일 곳이 없음)'));
      }
      if (idx.length > 1) {
        result.appendChild(el('h3', null, '항목별 단독 결과 (참고)'));
        result.appendChild(el('p', { class: 'notice' }, wiNotes.combination_not_sum || '단독 합 ≠ 조합'));
        result.appendChild(table(['항목', '바뀐 축(단독)', '새로 맞은 트리거', '해소된 트리거'], idx.map(function (i) {
          var so = wi.outcomes[wi.singles[i]];
          var d = diffTensions(so);
          return [itemLabel(wi.items[i]), changedAxesText(so), d.added.map(tensionText).join(', ') || '없음', d.resolved.map(tensionText).join(', ') || '없음'];
        })));
      }
      result.appendChild(el('p', { class: 'muted' }, wiNotes.verify_after_apply));
    }
    update();
  }

  // ---------- 변경 트레이드오프 ----------
  if (cmp && interp.changeTradeoffs) {
    var cSec = section('변경 트레이드오프', 'change-tradeoffs');
    interp.changeTradeoffs.forEach(function (c) {
      var fx = function (title, list) {
        if (!list.length) return null;
        return el('div', null, [el('b', null, title), el('ul', { class: 'tight' }, list.map(function (x) {
          return el('li', null, [AXIS[x.axis] + ' ' + DIR[x.direction] + ': ' + x.text, el('br'), el('span', { class: 'muted' }, '조건: ' + x.condition + ' · ' + CONF[x.confidence])]);
        }))]);
      };
      cSec.appendChild(el('div', { class: 'panel' }, [
        el('p', null, [el('b', null, '대상 변경: '), c.changeIds.map(function (id) { var ch = changes[id]; return ch ? CHANGE_MARK[ch.change] + ' ' + (KIND[ch.kind] || ch.kind) + ' ' + ch.name : id; }).join(', ')]),
        c.multiChangeCaveat ? el('p', { class: 'notice' }, '여러 구성 요소가 함께 바뀌어 개별 효과를 확정할 수 없습니다.') : null,
        el('div', { class: 'grid2' }, [fx('기대 효과', c.expectedEffects), fx('잠재적 손실', c.potentialLosses)]),
        c.unknownImpacts.length ? el('div', null, [el('b', null, '영향 불명'), el('ul', { class: 'tight' }, c.unknownImpacts.map(function (u) { return el('li', null, (u.axis ? AXIS[u.axis] + ': ' : '') + u.text); }))]) : null,
        el('div', null, [el('b', null, '검증 방법'), el('ul', { class: 'tight' }, c.validation.map(function (v) { return el('li', null, v); }))]),
      ]));
    });
  }

  // ---------- 축 상세 ----------
  var aSec = section('축 상세', 'axes');
  if (eng.inventory.components.some(function (c) { return c.kind === 'hook'; })) {
    aSec.appendChild(el('p', { class: 'muted' }, 'Hook 근거의 ‘차단 표지’는 Hook 명령·스크립트(상대 경로 import 1단계 포함)에서 exit 2·decision: block 같은 문자열 패턴을 찾은 결과입니다. 실행해 확인한 것이 아닙니다. ‘검증 명령 어휘’는 검증 게이트 판정에 쓰는 이벤트(PreToolUse·PostToolUse·Stop·SubagentStop)에서만 근거가 됩니다.'));
  }
  var notes = {};
  interp.axisNotes.forEach(function (x) { notes[x.axis] = x; });
  eng.axes.forEach(function (a) {
    var note = notes[a.axis];
    var fs = interp.findings.filter(function (f) { return f.axis === a.axis; });
    var list = function (title, arr) { return arr && arr.length ? el('div', null, [el('b', null, title), el('ul', { class: 'tight' }, arr.map(function (x) { return el('li', null, x); }))]) : null; };
    aSec.appendChild(el('div', { class: 'panel axis-card', id: 'axis-' + a.axis }, [
      el('h3', null, [AXIS[a.axis], el('span', { class: 'tag' }, levelText(a)), el('span', { class: 'tag' }, stateText(a)), builtinOnly(a) ? el('span', { class: 'tag builtin' }, '내장 근거로 결정(사용자 구성 아님)') : null, a.source.ruleId ? code(a.source.ruleId) : null].concat(a.source.capRuleIds.map(function (r) { return el('span', { class: 'tag' }, '상한 ' + r); }))),
      note ? el('p', null, [el('b', null, '판단 근거: '), note.rationale]) : null,
      note ? list('조건', note.conditions) : null,
      note ? list('반례 가능성', note.counterexamples) : null,
      note ? list('추가 검증 방법', note.validation) : null,
      fs.length ? el('div', null, [el('b', null, '발견'), el('ul', { class: 'tight' }, fs.map(findingItem))]) : null,
      el('details', null, [el('summary', null, '엔진 근거 ' + a.source.evidenceIds.length + '개 · ' + rangeText(a)), evList(a.source.evidenceIds)]),
    ]));
  });
  function findingItem(f) {
    return el('li', null, [
      el('span', { class: 'tag' }, STATUS[f.status]), el('span', { class: 'tag' }, FDIR[f.direction]), f.statement,
      f.condition ? el('span', { class: 'muted' }, ' — 조건: ' + f.condition) : null,
      f.validation ? el('span', { class: 'muted' }, ' · 확인: ' + f.validation) : null,
      f.unknownReason ? el('span', { class: 'muted' }, ' · 미확인 사유: ' + f.unknownReason) : null,
      el('span', { class: 'muted' }, ' · ' + CONF[f.confidence]),
    ]);
  }
  var general = interp.findings.filter(function (f) { return f.axis === null; });
  if (general.length) {
    aSec.appendChild(el('h3', null, '축에 속하지 않는 발견'));
    aSec.appendChild(el('ul', { class: 'tight' }, general.map(findingItem)));
  }

  // ---------- 상세 수치 표 ----------
  var dSec = section('상세 수치 표', 'data');
  dSec.appendChild(el('p', { class: 'muted' }, '레이더 차트와 같은 데이터입니다. 구조 수준과 실측 대역은 다른 척도입니다.'));
  dSec.appendChild(table(['축', '구조 수준', '실측 대역', '상태', '가능 범위', '결정 규칙', '근거 수', '이전 구조 수준', '비교'], eng.axes.map(function (a) {
    var d = prevLevel[a.axis];
    return [AXIS[a.axis], a.level === null ? '판정 불가' : String(a.level), a.measured ? String(a.measured.band) : '—', stateText(a) + (a.levelStatus === 'unknown' ? ' · 미확인' : ''),
      a.range.min + '–' + a.range.max + (a.maturity.state === 'measured' ? ' (실측 대역 기준)' : ''),
      a.source.ruleId ? code(a.source.ruleId) : '—', String(a.source.evidenceIds.length),
      d ? (d.previousLevel === null ? '판정 불가' : String(d.previousLevel)) : '—',
      d ? (d.comparable ? (d.previousLevel === d.currentLevel ? '같음' : '변경') : '비교 불가') : '첫 분석'];
  })));
  var role = {};
  interp.components.forEach(function (c) { role[c.componentId] = c; });
  dSec.appendChild(el('h3', null, '구성 요소'));
  dSec.appendChild(table(['종류', '이름', '출처', '경로', '역할(해석)'], eng.inventory.components.map(function (c) {
    var r = role[c.id];
    return [KIND[c.kind] || c.kind, c.name, ORIGIN[c.origin] || c.origin, c.paths.join(', '), r ? r.role : el('span', { class: 'muted' }, '—')];
  })));

  // ---------- 자기 비용 ----------
  var sc = eng.selfCost;
  var sSec = section('Harness Lens 자기 비용', 'self-cost');
  sSec.appendChild(el('p', null, 'Harness Lens도 하네스의 구성 요소입니다. 평소 세션 상시 로드 약 ' + sc.alwaysLoadedTokens.value + '토큰(추정), 상주 프로세스·상시 Hook 없음.'));
  sSec.appendChild(table(['예산', '목표', '관측', '상태'], sc.budgets.map(function (b) {
    var fmt = function (v) { return v === null ? '—' : b.unit === 'bytes' ? (v / 1048576).toFixed(1) + ' MiB' : v + ' ' + b.unit; };
    return [BUDGET[b.budgetId] || b.budgetId, fmt(b.target), fmt(b.observed), BSTATUS[b.status]];
  })));
  if (sc.currentRun.length) sSec.appendChild(el('p', { class: 'muted' }, '이번 분석 엔진 실행: ' + sc.currentRun.map(function (r) { return r.subcommand + ' ' + r.durationMs + 'ms'; }).join(' · ')));
  var pa = sc.previousAnalysis;
  if (!pa) sSec.appendChild(el('p', { class: 'muted' }, '직전 분석 기록 없음. 다음 분석에서 기록이 수집되고 이 프로젝트에 귀속될 때 이번 분석의 토큰·시간을 측정합니다.'));
  else {
    sSec.appendChild(el('p', null, '직전 분석(' + pa.snapshotId + '): 걸린 시간 ' + (pa.wallClockMs === null ? '미확인' : (Math.round(pa.wallClockMs / 100) / 10) + '초') + ' · LLM 토큰 ' + (pa.llmTokens
      ? '새 입력 ' + num(pa.llmTokens.freshInput) + ' + 캐시 쓰기 ' + num(pa.llmTokens.cacheWrite) + ' + 출력 ' + num(pa.llmTokens.output) + ' (캐시 읽기 ' + num(pa.llmTokens.cacheRead) + ' 별도, 환산 ' + num(pa.llmTokens.weighted) + ')'
      : '미측정: 분석 구간에 프로젝트·워커·귀속된 봇의 응답 기록이 없습니다. 대상 밖 작업 경로의 분석은 실행 세션을 식별할 수 없어 측정하지 않습니다. 기록 미수집·보존 기간 경과도 원인일 수 있습니다.')));
    if (pa.llmTokens) sSec.appendChild(el('p', { class: 'muted' }, 'prepare 시작~finalize 끝 구간에 이 프로젝트에 귀속된 메인 스레드 응답을 모두 셉니다. 같은 시간에 다른 작업을 했다면 함께 들어갑니다. 프로젝트·워커·귀속된 봇의 응답을 합한 값으로 사용량 집계와 겹칩니다(따로 빼지 않음). 대상 밖 작업 경로의 분석은 실행 세션을 식별할 수 없어 제외합니다.'));
  }

  // ---------- 한계 ----------
  var lSec = section('한계와 미확인 영역', 'limitations');
  var lims = eng.limitations.map(function (l) { return l.message; }).concat(interp.limitations);
  lSec.appendChild(el('ul', { class: 'tight' }, lims.map(function (l) { return el('li', null, withComponentNames(l)); })));
  var notRead = eng.inventory.sources.filter(function (x) { return x.status !== 'read' && x.status !== 'absent'; });
  if (notRead.length) {
    lSec.appendChild(el('h3', null, '읽지 않았거나 읽지 못한 출처'));
    lSec.appendChild(table(['경로', '출처', '상태', '사유'], notRead.map(function (x) { return [x.path, ORIGIN[x.origin] || x.origin, SRC[x.status] || x.status, x.reason ? reasonText(x.reason) : '—']; })));
  }
  if (eng.inventory.redactions.length) {
    lSec.appendChild(el('p', null, '비밀정보 제거: ' + eng.inventory.redactions.map(function (r) { return r.kind + ' ' + r.count + '건'; }).join(', ') + ' (값은 저장하지 않음)'));
  }
  app.appendChild(el('footer', null, 'Harness Lens 엔진 ' + meta.engineInfo.version + ' · 검증 ' + doc.validation.status + ' (' + doc.validation.checkedAt + ') · 이 리포트는 외부 리소스 없이 오프라인에서 동작합니다.'));
}
