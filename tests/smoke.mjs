// Smoke test: headless Edge at phone size. No dependencies (Node 22+).
// Usage: node tests/smoke.mjs ["path/to/msedge.exe"]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = process.argv[2] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const PORT = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'solwyn-edge-'));
const DBG = 9300 + Math.floor(Math.random() * 500);
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
let ws, id = 0;
const pending = new Map();
const errors = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params }));
});
const evaluate = async (expr, userGesture = false) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const waitFor = async (expr, ms = 20000) => {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await evaluate(`return !!(${expr})`)) return true; await sleep(200); }
  return false;
};

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json()).find(t => t.type === 'page'); } catch {}
  }
  if (!target) throw new Error('Edge did not start');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });

  // 1. Site loads
  check('site loads at phone size', await waitFor(`document.body.classList.contains('ready')`));
  check('title comes from config', await evaluate(`return document.title === SOLWYN_CONFIG.title`));
  check('home screen visible', await evaluate(`return document.querySelector('#screen-home').classList.contains('active')`));
  check('no horizontal overflow', await evaluate(`return document.documentElement.scrollWidth <= innerWidth`));

  // 2. Edit the world
  await evaluate(`document.querySelector('#nav [data-go=world]').click()`);
  await sleep(400);
  await evaluate(`const i = document.querySelector('[data-w=city]'); i.value = 'Lantern Bay'; i.dispatchEvent(new Event('input', { bubbles: true }));
                  const r = document.querySelector('[data-w=rules]'); r.value += '\\nThe moon is always full during festivals.'; r.dispatchEvent(new Event('input', { bubbles: true }));
                  document.querySelector('[data-add-entry=character]').click();`);
  await sleep(300);
  await evaluate(`const n = document.querySelector('[data-eid]:last-of-type [data-ef=name]') || [...document.querySelectorAll('[data-ef=name]')].pop();
                  n.value = 'Sora Vale'; n.dispatchEvent(new Event('input', { bubbles: true }));`);
  await sleep(900);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  check('world edits persist after reload', await evaluate(`return SOLWYN.S.world.city === 'Lantern Bay' && SOLWYN.S.world.rules.some(r => r.includes('moon')) && SOLWYN.S.world.entries.some(e => e.name === 'Sora Vale')`));

  // 3. Story map renders
  await evaluate(`document.querySelector('#nav [data-go=story]').click()`);
  await sleep(300);
  check('story map renders acts, chapters, side stories', await evaluate(`return document.querySelectorAll('#story-body details.act').length === SOLWYN_SAMPLE.story.acts.length && document.querySelectorAll('#story-body details.side').length === 3`));

  // 4. Play screen sends a prompt (demo provider = fake AI response)
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(300);
  await evaluate(`const s = document.querySelector('#set-provider'); s.value = 'demo'; s.dispatchEvent(new Event('change', { bubbles: true }));`);
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('[data-begin]').click()`);
  check('narrator replies to the opening', await waitFor(`SOLWYN.S.campaign.log.some(e => e.role === 'narrator') && !document.querySelector('#screen-play.busy')`));
  const p1 = await evaluate(`return SOLWYN_DEBUG.lastPrompt.messages[0].content`);
  check('prompt has world bible with edits', p1.includes('WORLD BIBLE') && p1.includes('Lantern Bay') && p1.includes('moon is always full'));
  check('prompt has never-allowed list', p1.includes('NEVER ALLOWED'));
  check('prompt has only the current chapter', p1.includes("The Sovereign's Report") && !p1.includes('A cable car stops dead'));
  check('prompt never contains secret hint notes', !p1.includes('First symptom') && !p1.includes('Weiss has been hiding'));
  check('Mandates secret stays out of the prompt', !p1.includes('Hearth Vault') && !p1.includes('MANDATES SECRET') && !p1.includes('Ilse Novak took'));

  check('bottom is one slim row by default', await evaluate(`return !document.querySelector('#act-panel').classList.contains('open') && document.querySelector('#dock').getBoundingClientRect().height < 64`));
  check('story starts below the top card', await evaluate(`const f = document.querySelector('#feed'); f.scrollTop = 0; return f.firstElementChild.getBoundingClientRect().top >= document.querySelector('.play-head').getBoundingClientRect().bottom`));
  await evaluate(`document.querySelector('#btn-act').click()`);
  await sleep(600);
  check('Act slides the god actions up', await evaluate(`return document.querySelector('#act-panel').classList.contains('open') && document.querySelector('#act-panel').getBoundingClientRect().height > 80`));
  await evaluate(`document.querySelector('[data-mode=bless]').click(); const t = document.querySelector('#god-input'); t.value = 'I bless Theo Hale at the Grand Station with warm light.'; document.querySelector('#btn-send').click();`);
  check('actions tuck away after sending', await evaluate(`return !document.querySelector('#act-panel').classList.contains('open')`));
  check('god action gets a reply', await waitFor(`SOLWYN.S.campaign.log.filter(e => e.role === 'narrator').length === 2 && !document.querySelector('#screen-play.busy')`));
  const last = await evaluate(`return SOLWYN_DEBUG.lastPrompt.messages.at(-1).content`);
  check('god action is sent as a GOD ACTION', last.startsWith('GOD ACTION — Bless'));
  check('lore lookup pulled in Theo Hale', await evaluate(`return SOLWYN_DEBUG.lastPrompt.lore.some(e => e.name === 'Theo Hale')`));
  check('tracker updated (faith, met)', await evaluate(`const t = SOLWYN.S.campaign.tracker; return t.faith > 10 && t.met.length > 0`));
  check('prompt stays within size limit', await evaluate(`const p = SOLWYN_DEBUG.lastPrompt; return p.total <= p.budget`));
  check('tags hidden from story text', await evaluate(`return !document.querySelector('#feed').textContent.includes('[[')`));

  // Continue turns into Stop while the narrator writes
  await evaluate(`document.querySelector('#btn-continue').click()`);
  check('Continue turns into Stop while writing', await waitFor(`document.querySelector('#continue-label').textContent === 'Stop' && !document.querySelector('#btn-continue').disabled`, 5000));
  await waitFor(`!document.querySelector('#screen-play.busy')`);
  check('and back to Continue when done', await evaluate(`return document.querySelector('#continue-label').textContent === 'Continue'`));

  // Top card shrinks while reading
  await evaluate(`const f = document.querySelector('#feed'); f.scrollTop = f.scrollHeight; f.dispatchEvent(new Event('scroll'))`);
  await sleep(700);
  check('top card shrinks when scrolling down', await evaluate(`return document.querySelector('#screen-play').classList.contains('compact') && document.querySelector('.play-head').getBoundingClientRect().height < 56`));
  const share = await evaluate(`return (document.querySelector('#feed').getBoundingClientRect().bottom - document.querySelector('.play-head').getBoundingClientRect().bottom) / innerHeight`);
  check('story gets at least 70% of the screen', share >= 0.7, 'share ' + share.toFixed(2));
  console.log('      story share of screen:', (share * 100).toFixed(0) + '%');
  await evaluate(`const f = document.querySelector('#feed'); f.scrollTop = 0; f.dispatchEvent(new Event('scroll'))`);
  await sleep(700);
  check('top card expands back at the top', await evaluate(`return !document.querySelector('#screen-play').classList.contains('compact')`));

  // 5. Chapter end → automatic summary
  for (let i = 0; i < 4; i++) {
    if (await evaluate(`return SOLWYN.S.campaign.summaries.length > 0`)) break;
    await evaluate(`document.querySelector('#btn-continue').click()`);
    await waitFor(`!document.querySelector('#screen-play.busy')`, 20000);
    await sleep(300);
  }
  check('chapter summary written and next chapter started', await evaluate(`const c = SOLWYN.S.campaign; return c.summaries.length === 1 && c.pos.chapterId === 'c2'`));
  check('side story unlocked after chapter 1', await evaluate(`return SOLWYN.S.campaign.log.some(e => e.role === 'marker' && e.text.includes('side story'))`));

  // 6. Undo restores the chronicle
  const before = await evaluate(`return SOLWYN.S.campaign.log.length`);
  await evaluate(`document.querySelector('#btn-continue').click()`);
  await waitFor(`!document.querySelector('#screen-play.busy')`);
  await evaluate(`document.querySelector('[data-undo]').click()`);
  await sleep(300);
  await evaluate(`document.querySelector('#modal-ok').click()`);
  await sleep(500);
  check('undo removes the last turn', await evaluate(`return SOLWYN.S.campaign.log.length === ${before}`));

  // Copy button on every narrator response
  check('copy button on each narrator response', await evaluate(`const n = document.querySelectorAll('#feed .msg.narr').length; return n > 1 && document.querySelectorAll('#feed .msg.narr [data-copy]').length === n`));
  await evaluate(`window.__copied = null; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; document.querySelector('#feed .msg.narr [data-copy]').click();`);
  await sleep(300);
  check('copy copies the full response and shows Copied', await evaluate(`const m = document.querySelector('#feed .msg.narr'); return window.__copied === m.querySelector('.narr-text').innerText.trim() && window.__copied.length > 100 && m.querySelector('[data-copy]').textContent.includes('Copied')`));
  await evaluate(`navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); window.__toasts = 0; const b = [...document.querySelectorAll('#feed .msg.narr [data-copy]')].pop(); b.click();`, true);
  await sleep(300);
  check('fallback copy works when the clipboard API is blocked', await evaluate(`return [...document.querySelectorAll('#feed .msg.narr [data-copy]')].pop().textContent.includes('Copied')`));

  // 7. Chronicle sheet
  check('chronicle sheet opens', await evaluate(`document.querySelector('#btn-chronicle').click(); await new Promise(r => setTimeout(r, 300)); return document.querySelector('#chronicle').classList.contains('open') && document.querySelector('#chron-body').textContent.length > 20`));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  check('test run', false, err.message);
} finally {
  try { ws && ws.close(); } catch {}
  edge.kill();
  server.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
