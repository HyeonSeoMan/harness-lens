// KB 선택과 문서 계약: 새 키·카탈로그 연결이 누락된 문서를 참조하지 않아야 한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { knowledgeBaseKeys } from '../engine/src/rubric.mjs';
import { TECHNIQUE_CATALOG } from '../engine/src/technique-catalog.mjs';
import { repoRoot } from './helpers.mjs';

const kbDir = path.join(repoRoot, 'skills/harness-analyze/references/knowledge-base');
const evidence = (ruleId, extra = {}) => ({ ruleIds: [ruleId], ...extra });
const col = (rows = []) => ({ components: [], evidence: rows });

test('보안 KB 키는 해당 유효 근거에만 연결하고 무력화된 근거는 건너뛴다', () => {
  assert.deepEqual(knowledgeBaseKeys(col()), []);
  for (const [rule, key] of [['SB-L3-53', 'permissions-deny'], ['SB-L4-51', 'sandbox']]) {
    assert.deepEqual(knowledgeBaseKeys(col([evidence(rule), evidence(rule)])), [key]);
    assert.deepEqual(knowledgeBaseKeys(col([evidence(rule, { void: true })])), []);
  }
  assert.deepEqual(knowledgeBaseKeys(col([evidence('SB-L4-53')])), [], '관리형 설정만으로 sandbox를 선택하지 않는다');
});

test('모든 분석 키와 what-if 카탈로그 키에 완전한 공식 근거 KB 문서가 있다', () => {
  const keys = knowledgeBaseKeys({
    components: ['hook', 'skill', 'agent', 'mcp_server'].map((kind) => ({ kind })),
    evidence: ['SB-L3-53', 'SB-L4-51', 'VG-L3-51', 'VG-L4-51', 'CX-L4-52', 'TP-L3-51', 'CE-L3-51'].map((r) => evidence(r)),
  });
  assert.equal(keys.length, 11);
  assert.deepEqual(keys, [...new Set(keys)].sort());
  for (const technique of TECHNIQUE_CATALOG.techniques) {
    assert.ok(keys.includes(technique.kbKey), `${technique.id}: KB 키가 분석에서도 선택 가능하다`);
  }
  const index = readFileSync(path.join(kbDir, 'README.md'), 'utf8');
  for (const key of keys) {
    const doc = readFileSync(path.join(kbDir, `${key}.md`), 'utf8');
    assert.ok(doc.includes(`키: \`${key}\``), key);
    assert.ok(index.includes(`](${key}.md)`), `${key}: 목록에서 연결된다`);
    for (const heading of ['개념', '적용 조건', '기대 효과(조건부)', '부작용', '상호작용(루브릭)', '검증 방법', '반례', '출처', '변경 이력']) {
      assert.ok(doc.includes(`## ${heading}`), `${key}: ${heading}`);
    }
    assert.match(doc, /근거 수준: 공식 문서\(official\).*확인일: \d{4}-\d{2}-\d{2}.*발표일:/);
    const sources = doc.split('## 출처\n')[1].split('## 변경 이력')[0];
    assert.match(sources, /https:\/\/code\.claude\.com\/docs\/en\//, `${key}: 공식 문서 URL`);
  }
});
