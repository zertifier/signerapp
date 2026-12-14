#!/usr/bin/env node
// Phone-width screenshot of the dev layout preview, with real mobile emulation (headless Chrome's
// window has a minimum width, so --window-size alone lays the page out too wide).
//
//   node test/visual/shoot.mjs --port 5179 --out /tmp/keys.png --query 'nav=KEYS' [--width 375] [--height 812] [--full]
//
// Needs `npm run dev -- --port <port>` running (preview page: test/visual/preview.html).
// Prints JSON: { out, width, scrollWidth, overflow: [{ selector, text, right }] } where `overflow`
// lists the elements whose right edge passes the viewport (the cause of sideways scrolling).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const port = args.port ?? '5179';
const out = args.out ?? join(tmpdir(), 'signerapp-shot.png');
const width = Number(args.width ?? 375);
const height = Number(args.height ?? 812);
const url = `http://localhost:${port}/signerapp/app/test/visual/preview.html?${args.query ?? ''}`;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const profile = mkdtempSync(join(tmpdir(), 'shot-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const devPort = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${devPort}/json`)).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });

  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width < 1024 ? 2 : 1, mobile: width < 1024 });
  await send('Emulation.setTouchEmulationEnabled', { enabled: width < 1024 });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 60; i++) {
    const r = await send('Runtime.evaluate', { expression: 'document.body && document.body.dataset.previewReady', returnByValue: true });
    if (r.result?.result?.value === '1') break;
    await sleep(150);
  }
  await sleep(600);

  const probe = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const vw = document.documentElement.clientWidth;
      const sel = (el) => el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '');
      const hits = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= vw + 1) continue;
        if (el.closest('#app-sidebar') || el.closest('.sidebar-backdrop')) continue;
        // skip elements inside a horizontally scrollable box (intended)
        let p = el.parentElement, scrolls = false;
        while (p && p !== document.body && !p.classList.contains('main-content')) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.getBoundingClientRect().right <= vw + 1) { scrolls = true; break; } p = p.parentElement; }
        if (scrolls) continue;
        // keep the outermost offenders only
        if (hits.some((h) => h.el.contains(el))) continue;
        hits.push({ el, selector: sel(el), text: (el.innerText || '').trim().slice(0, 60), right: Math.round(r.right) });
      }
      const main = document.querySelector('.main-content');
      return { width: vw, scrollWidth: Math.max(document.documentElement.scrollWidth, main ? main.scrollWidth + main.getBoundingClientRect().left : 0), overflow: hits.slice(0, 25).map(({ el, ...h }) => h) };
    })()`,
  });
  const info = probe.result?.result?.value ?? {};

  let clip;
  if (args.full) {
    const m = await send('Page.getLayoutMetrics');
    const h = Math.min(Math.ceil(m.result.cssContentSize.height), 12000);
    clip = { x: 0, y: 0, width, height: h, scale: 1 };
  }
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: Boolean(args.full), ...(clip ? { clip } : {}) });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  ws.close();
  console.log(JSON.stringify({ out, ...info }, null, 1));
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
