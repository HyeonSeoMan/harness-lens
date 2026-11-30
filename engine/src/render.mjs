// 독립 실행형 HTML 리포트(engine-cli.md §4.8, PRD §8). CDN·외부 리소스 없이 동작한다.
import { createHash } from 'node:crypto';
import { reportClient } from './report/client.mjs';
import { REPORT_CSS } from './report/style.mjs';
import { rescanAndRedact } from './redact.mjs';
import { canonical } from './util.mjs';
import { whatIfTableMismatch } from './whatif.mjs';

// <, >, &, U+2028, U+2029를 \uXXXX로 바꿔 <script> 안에서 문자열이 끝나지 않게 한다.
export function serializeForScript(value) {
  return JSON.stringify(canonical(value)).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const AXIS_NAME = {
  spec_clarity: '명세 명확성', verification_gate_strength: '검증 게이트 강도', execution_stability: '실행 안정성',
  throughput: '처리 속도', cost_efficiency: '비용 효율', context_efficiency: '컨텍스트 효율', autonomy: '자율성', safety_boundary: '안전 경계',
};
const PURPOSE_NAME = { speed: '속도', reliability: '신뢰성', spec_fidelity: '요구사항 충실도', cost: '비용', autonomy: '자율성', safety: '안전' };
const BLOCKED_REASON = {
  needs_ci_pr_results: 'CI·PR 실행 결과 필요(설정 수집과 별개)', needs_ci_pr_data: 'CI·PR 데이터 필요(아직 수집하지 않음)',
  session_format_unconfirmed: '세션 기록 형식 미확인', band_metric_undefined: '대역 지표 미정(캐시 적중률은 참고 지표)',
  sessions_disabled: '세션 집계 꺼짐', no_session_logs: '세션 기록 없음', session_format_unsupported: '세션 기록 형식 미지원',
  session_aggregation_failed: '세션 집계 오류', insufficient_samples: '표본 부족', metric_unavailable: '대역 지표 없음',
  no_attributed_sessions: '귀속된 세션 없음', session_lines_skipped: '해석 못 한 줄이 많음',
};
const unmeasuredStatus = (reason) => reason ? `실측 없음: ${BLOCKED_REASON[reason] || reason}` : '실측 없음';

function staticPurposeStatus(purpose, axis) {
  if (purpose.missing) return '목적 프로필 없음';
  if (!purpose.markers.available) return '연결표·루브릭 버전이 달라 다시 확인 필요';
  const labels = purpose.markers.items.filter((it) => it.adopted).flatMap((it) =>
    it.axes.filter((a) => a.axis === axis).map((a) => {
      const markers = a.markers.map((m) => {
        if (m.kind === 'axis_unknown') return '판단 불가';
        if (m.kind === 'no_structural_evidence') return '구조 근거 없음(수준 0)';
        if (m.kind === 'strong_config_on_tradeoff') return `감수 가능 축에 강제 구성 있음(수준 ${m.level})`;
        if (m.kind === 'tension_matched') return `긴장 트리거 ${m.tensionId} 맞음`;
        if (m.kind === 'synergy_matched') return `시너지 트리거 ${m.tensionId} 맞음`;
        return m.state === 'measured' ? `실측 대역 ${m.band}` : unmeasuredStatus(m.blockedReason);
      });
      return `${PURPOSE_NAME[it.id]}(${it.stance === 'prioritized' ? '중시' : '감수 가능'}): ${markers.join(' · ')}`;
    }));
  return labels.join(' / ') || '연결된 목적 항목 없음';
}

function staticAxisSummary(analysis, purpose) {
  const axes = analysis.engine.axes;
  const assessed = axes.filter((a) => a.levelStatus === 'assessed' && a.level !== null).length;
  const rows = axes.map((a) => `<tr><th scope="row">${escapeHtml(AXIS_NAME[a.axis])}</th><td>${a.levelStatus === 'assessed' && a.level !== null ? escapeHtml(a.level) : '판단 불가'}</td><td>${a.maturity.state === 'measured' && a.measured ? escapeHtml(a.measured.band) : escapeHtml(unmeasuredStatus(a.maturity.blockedReason))}</td><td>${a.source.evidenceIds.length}</td>${purpose ? `<td>${escapeHtml(staticPurposeStatus(purpose, a.axis))}</td>` : ''}</tr>`).join('\n');
  return `<section id="static-axis-summary" aria-labelledby="static-axis-title">
<h1 id="static-axis-title">축별 정적 요약</h1>
<p>구조 수준을 평가한 축 ${assessed}개, 판단 불가 축 ${axes.length - assessed}개입니다. 구조 수준(0~5)과 실측 대역(0~3)은 다른 척도이며, 종합 점수나 순위가 아닙니다.</p>
${purpose ? '<p>목적 상태 표지는 확정한 목적에 기존 분석 결과를 비춘 것이며, 적합도 평가나 변경 추천이 아닙니다.</p>' : ''}
<div class="tablewrap"><table><caption>8개 축의 구조 수준·실측 대역·구조 근거 수${purpose ? '·목적 상태 표지' : ''}</caption><thead><tr><th scope="col">축</th><th scope="col">구조 수준 (0~5)</th><th scope="col">실측 대역 (0~3)</th><th scope="col">구조 근거 수</th>${purpose ? '<th scope="col">목적 상태 표지</th>' : ''}</tr></thead><tbody>
${rows}
</tbody></table></div>
<p>결과 루트에서 열었다면 원본 데이터는 snapshots/${escapeHtml(analysis.meta.snapshotId)}/analysis.json에 있습니다. 스냅샷 폴더에서 열었다면 같은 폴더의 analysis.json을 확인하세요.</p>
</section>`;
}

// whatIf: 스냅샷의 what-if 조합표(engine-cli.md §4.10.2). 없으면 null. 루브릭·카탈로그 버전이 리포트와 다르면
// 표 대신 { unavailable, rubricVersion, catalogVersion }만 넣어 화면이 표시를 거부한다.
// purpose: 목적 프로필 표시 데이터(engine-cli.md §4.11.4). 확정 프로필을 쓰지 않은 스냅샷이면 null.
export function renderReport(analysis, { whatIf = null, purpose = null } = {}) {
  // R7: 출력 직전 재검사
  const { value: safe } = rescanAndRedact(analysis);
  const mismatch = whatIf && whatIfTableMismatch(whatIf, { rubricVersion: safe.rubricVersion });
  const wi = !whatIf ? null : mismatch ? { unavailable: mismatch, rubricVersion: whatIf.rubricVersion ?? null, catalogVersion: whatIf.catalogVersion ?? null } : rescanAndRedact(whatIf).value;
  const safePurpose = purpose && rescanAndRedact(purpose).value;
  const script = `(${reportClient.toString()})();`;
  const hash = createHash('sha256').update(script, 'utf8').digest('base64');
  const csp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:`;
  const title = `Harness Lens — ${safe.meta.project.displayName} (${safe.meta.snapshotId})`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<noscript><style>#static-axis-summary { display: block; }</style></noscript>
${staticAxisSummary(safe, safePurpose)}
<main id="app"></main>
<script type="application/json" id="hl-data">${serializeForScript({ analysis: safe, whatIf: wi, purpose: safePurpose })}</script>
<script>${script}</script>
</body>
</html>
`;
}
