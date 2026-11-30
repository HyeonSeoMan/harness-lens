// build-report.mjs가 만든 report.html을 헤드리스 Chrome으로 찍어 docs/images/에 저장한다.
// 라이트 모드 1200px에서 개요·what-if(체크박스 2개)·목적 프로필을 각각 WebP로 저장한다.
// 의존성 없이 Chrome DevTools Protocol을 직접 쓴다(Node 22 이상, 전역 WebSocket).
// 형식은 WebP(손실, 품질 QUALITY)다. 패널 범위만 찍어 전체 페이지보다 용량을 줄인다.
//
// 사용: node examples/sample-project/screenshot.mjs <report.html> [--chrome <Chrome 실행 파일>]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '../../docs/images');
const report = process.argv[2];
if (!report) { process.stderr.write('사용: node screenshot.mjs <report.html> [--chrome <경로>]\n'); process.exit(64); }
const chromeArg = process.argv.indexOf('--chrome');
const chrome = chromeArg > 0 ? process.argv[chromeArg + 1]
  : process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const QUALITY = 82;
const shots = [
  { file: 'sample-report-light', selector: '#profile', overview: true },
  { file: 'sample-report-whatif', selector: '#whatif', whatif: true },
  { file: 'sample-report-purpose', selector: '#purpose' },
];

const profile = mkdtempSync(path.join(tmpdir(), 'hl-chrome-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) resolve(m[1]); });
  proc.on('exit', (c) => reject(new Error(`Chrome 종료(${c})`)));
});

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const listeners = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method) listeners.forEach((f) => f(msg));
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});
const waitEvent = (method, sessionId) => new Promise((resolve) => {
  const f = (m) => { if (m.method === method && m.sessionId === sessionId) { listeners.splice(listeners.indexOf(f), 1); resolve(m); } };
  listeners.push(f);
});

mkdirSync(outDir, { recursive: true });
try {
  for (const s of shots) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Page.enable', {}, sessionId);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
    const loaded = waitEvent('Page.loadEventFired', sessionId);
    await send('Page.navigate', { url: pathToFileURL(path.resolve(report)).href }, sessionId);
    await loaded;
    await new Promise((r) => setTimeout(r, 800));
    // DOM과 사용자 입력 상태를 그대로 캡처한다. 리포트 내용·점수는 바꾸지 않는다.
    if (s.whatif) {
      const { result } = await send('Runtime.evaluate', {
        expression: `(() => {
          const boxes = [['review-subagent', '리뷰'], ['sandbox', 'sandbox']].map(([id, label]) => {
            const box = document.querySelector('input[data-technique-id="' + id + '"]');
            if (!box || !box.closest('label').textContent.toLowerCase().includes(label)) throw new Error('what-if 항목 불일치: ' + id);
            return box;
          });
          boxes.forEach(box => box.click());
          if (!document.querySelector('#whatif').textContent.includes('예측(구조 수준, 실측 아님)')) throw new Error('예측 고지 없음');
          return boxes.every(box => box.checked);
        })()`, returnByValue: true,
      }, sessionId);
      if (!result.value) throw new Error('what-if 선택 실패');
    }
    const { result } = await send('Runtime.evaluate', {
      expression: `(() => {
        const section = document.querySelector(${JSON.stringify(s.selector)});
        if (!section) throw new Error('패널 없음');
        const rect = section.getBoundingClientRect();
        const main = document.querySelector('main').getBoundingClientRect();
        const y = ${s.overview} ? 0 : Math.floor(rect.top + window.scrollY - 16);
        return { x: Math.floor(main.left), y, width: Math.ceil(main.width), height: Math.ceil(rect.bottom + window.scrollY + 16 - y) };
      })()`, returnByValue: true,
    }, sessionId);
    const clip = result.value;
    if (!clip || clip.height > 14000) throw new Error('캡처 범위 확인 필요');
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: clip.height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await send('Runtime.evaluate', { expression: `window.scrollTo(0, ${clip.y})` }, sessionId);
    await new Promise((r) => setTimeout(r, 400));
    const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: QUALITY, clip: { ...clip, scale: 1 }, captureBeyondViewport: true }, sessionId);
    const file = `${s.file}.webp`;
    writeFileSync(path.join(outDir, file), Buffer.from(data, 'base64'));
    process.stdout.write(`${file} ${clip.width}×${clip.height} @1x\n`);
    await send('Target.closeTarget', { targetId });
  }
} finally {
  ws.close();
  proc.kill();
  await new Promise((r) => setTimeout(r, 300));
  rmSync(profile, { recursive: true, force: true });
}
