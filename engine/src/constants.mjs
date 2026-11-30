// 엔진 전역 상수. 버전과 축 정의는 스키마·루브릭 문서와 함께 바꾼다.

export const ENGINE_VERSION = '0.8.6';
export const VALIDATOR_VERSION = '0.5.1';
export const SCHEMA_VERSION = '0.1';
export const RUBRIC_VERSION = '0.7.5';
// 세션 기록 파서 규칙 버전(engine-cli.md §8). 규칙이 바뀌면 올리고, 누적 상태를 처음부터 다시 만든다.
export const SESSION_PARSER_VERSION = '7';
export { PRICING_TABLE_VERSION } from './pricing.mjs';
// 구성 요소 종류별 수집 규칙 버전(engine-cli.md §4.7). 수집 대상이나 contentHash 입력이 바뀐 종류만 올린다.
// 비교는 엔진 버전이 아니라 이 값을 보고 규칙이 바뀐 종류의 후보만 unknown으로 둔다.
// hook 2: 상대 import 해시 추가(엔진 0.4.0). hook 3·git_hook 2: 상대 sh 1단계(0.5.0).
// hook 4: Ruby·Go·shebang 경로 수집 확장(엔진 0.8.2).
// hook 5: 인터프리터 옵션 값·비경로 토큰의 경로 오인 수정(엔진 0.8.5).
// ci·git_hook 1: 엔진 0.4.0·루브릭 0.4부터 수집.
export const COLLECTOR_VERSIONS = {
  instructions: '1', settings: '1', hook: '5', skill: '1', agent: '1', mcp_server: '1', plugin: '1',
  ci: '1', git_hook: '2', harness_lens: '1',
};

export const MIN_NODE_MAJOR = 20;
export const SUPPORTED_PLATFORMS = ['darwin', 'linux', 'win32'];

export const AXES = [
  'spec_clarity',
  'verification_gate_strength',
  'execution_stability',
  'throughput',
  'cost_efficiency',
  'context_efficiency',
  'autonomy',
  'safety_boundary',
];

export const AXIS_PREFIX = {
  spec_clarity: 'SC',
  verification_gate_strength: 'VG',
  execution_stability: 'ES',
  throughput: 'TP',
  cost_efficiency: 'CE',
  context_efficiency: 'CX',
  autonomy: 'AU',
  safety_boundary: 'SB',
};

export const PREFIX_AXIS = Object.fromEntries(Object.entries(AXIS_PREFIX).map(([a, p]) => [p, a]));

// 구조 수준 0~5(루브릭 0.7 §1.2). 실측 대역은 기존 0~3 척도를 유지하며 구조 수준으로 재매핑하지 않는다(§1.9).
export const LEVEL_MAX = 5;
export const BAND_MAX = 3;
export const AXIS_MAX = Object.fromEntries(AXES.map((a) => [a, LEVEL_MAX]));

// 루브릭 §1.9 실측 전환 표.
export const MATURITY_RULES = {
  spec_clarity: { measurable: false, blockedReason: 'needs_ci_pr_results' },
  verification_gate_strength: { measurable: false, blockedReason: 'needs_ci_pr_results' },
  execution_stability: { measurable: true, unit: 'tool_calls', required: 500 },
  throughput: { measurable: true, unit: 'sessions', required: 20 },
  // 0.3: cache_hit_ratio를 참고 지표로 내렸다(클라이언트 동작 영향이 커서 하네스 축 실측으로 약하다). 대역 지표가 정해질 때까지 예측.
  cost_efficiency: { measurable: false, blockedReason: 'band_metric_undefined' },
  context_efficiency: { measurable: true, unit: 'sessions', required: 20 },
  autonomy: { measurable: true, unit: 'tool_calls', required: 500 },
  safety_boundary: { measurable: false, blockedReason: 'session_format_unconfirmed' },
};

export const BUDGETS = {
  always_loaded_tokens: { target: 100, unit: 'tokens' },
  background_processes: { target: 0, unit: 'count' },
  reanalysis_engine_ms: { target: 5000, unit: 'ms' },
  engine_max_rss_bytes: { target: 200 * 1024 * 1024, unit: 'bytes' },
  llm_input_inventory_tokens: { target: 6000, unit: 'tokens' },
  llm_tokens_per_analysis: { target: 120000, unit: 'tokens' },
};

export const EXIT = {
  OK: 0,
  INTERNAL: 1,
  USAGE: 2,
  RUNTIME: 10,
  LOCKED: 11,
  NO_PROJECT: 12,
  INVALID: 30,
  VERSION_MISMATCH: 31,
  SNAPSHOT_WRITE: 40,
  NOT_FOUND: 41,
  RENDER: 50,
  BUDGET: 60,
};

export const TEXT_LIMIT_BYTES = 1024 * 1024;
export const SCRIPT_LIMIT_BYTES = 256 * 1024;
export const MAX_IMPORT_DEPTH = 5;
export const RUNS_TO_KEEP = 5;
