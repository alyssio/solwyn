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
  // Headless Edge has no real voices: stand in a tiny fake speech engine to test read-aloud.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__spoken = []; window.__utts = []; window.__cancels = 0;
    const fakeVoices = [{ name: 'Test Voice A', lang: 'en-US', voiceURI: 'test-a', localService: true, default: true },
                        { name: 'Test Voice B', lang: 'en-GB', voiceURI: 'test-b', localService: true, default: false }];
    const synth = { speaking: false, pending: false, paused: false,
      getVoices: () => fakeVoices, addEventListener() {}, removeEventListener() {}, resume() {}, pause() {},
      cancel() { window.__cancels++; this.speaking = false; },
      speak(u) { window.__utts.push(u); window.__spoken.push({ text: u.text, rate: u.rate, pitch: u.pitch, voice: u.voice && u.voice.voiceURI }); this.speaking = true; } };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; this.rate = 1; this.pitch = 1; this.voice = null; this.lang = ''; } };
    // Stand-in for ElevenLabs: records each request and answers like the real API, without spending credits.
    window.__el = { mode: 'ok', calls: [] }; window.__plays = [];
    const realFetch = window.fetch.bind(window);
    window.fetch = async (url, o = {}) => {
      const u = String(url);
      if (!u.startsWith('https://api.elevenlabs.io/')) return realFetch(url, o);
      const h = o.headers || {};
      window.__el.calls.push({ url: u, key: h['xi-api-key'], body: o.body ? JSON.parse(o.body) : null });
      if (window.__el.delay) await new Promise(r => setTimeout(r, window.__el.delay));
      if (h['xi-api-key'] !== 'test-key') return new Response(JSON.stringify({ detail: { status: 'invalid_api_key', message: 'Invalid API key' } }), { status: 401 });
      if (u.endsWith('/v1/models')) return new Response(JSON.stringify([{ model_id: 'eleven_v4', model_rates: { character_cost_multiplier: 1 } }, { model_id: 'eleven_flash_v2_5', model_rates: { character_cost_multiplier: 0.5 } }, { model_id: 'eleven_multilingual_v2', model_rates: { character_cost_multiplier: 1 } }]), { status: 200 });
      if (u.includes('/user/subscription')) return new Response(JSON.stringify({ tier: 'free', character_count: 1234, character_limit: 10000, next_character_count_reset_unix: 1800000000 }), { status: 200 });
      if (window.__el.mode === 'quota') return new Response(JSON.stringify({ detail: { status: 'quota_exceeded', message: 'This request exceeds your quota of 10000. You have 3 credits remaining.' } }), { status: 401 });
      const n = 800, b = new ArrayBuffer(44 + n), v = new DataView(b), w = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true); new Uint8Array(b, 44).fill(128);
      return new Response(b, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    };
    HTMLMediaElement.prototype.play = function () { const src = this.src; window.__plays.push({ src, rate: this.playbackRate, t: performance.now() }); setTimeout(() => { if (this.src === src) this.dispatchEvent(new Event('ended')); }, 15); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () {};` });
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
  check('narrator told to tag every spoken line, reminded each turn', p1.includes('SPEAKER TAGS') && p1.includes('[[V: id]]') && p1.includes('orlova = Nadia Orlova') && (await evaluate(`return SOLWYN_DEBUG.lastPrompt.messages.at(-1).content`)).includes('put [[V: id]] from that record'));
  check('narrator told to use American English spelling', p1.includes('American English spelling'));
  check('snow sits behind the story text', await evaluate(`return getComputedStyle(document.querySelector('.snow')).zIndex === '0' && getComputedStyle(document.querySelector('#app')).zIndex === '2' && getComputedStyle(document.querySelector('#feed')).transform !== 'none'`));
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
  check('rehearsal scene with an old tag and a stale saved glow: no Act or chip glow', await evaluate(`const st = SOLWYN.S, keep = JSON.stringify(st.campaign); Memory.applyTags(st, 'Mara Ellis claps twice.\\n\\n[[V: ellis]]"The choir sings the blessing of the One Above, then the lanterns go up."\\n\\nA stagehand mutters a prayer. [[V: male]]"May the One Above keep this rope in one piece."', null); st.campaign.log.push({ id: 'n_mara', role: 'narrator', at: Date.now(), text: 'Mara Ellis claps twice. [[V: ellis]]"From the top, please."\\n\\n[[AWAIT]]' }); st.campaign.awaiting = true; st.campaign.awaitFit = ['prayer']; SOLWYN.go('settings'); SOLWYN.go('play'); const ok = !document.querySelector('#btn-act').classList.contains('beckon') && !document.querySelector('#action-chips .chip.fit'); st.campaign = JSON.parse(keep); SOLWYN.go('settings'); SOLWYN.go('play'); return ok`));
  // Act glows when a character speaks to the One Above and waits for an answer
  await evaluate(`document.querySelector('#btn-act').click(); const t = document.querySelector('#god-input'); t.value = 'Does anyone in the city speak to the One Above tonight?'; document.querySelector('#btn-send').click();`);
  await waitFor(`SOLWYN.S.campaign.log.filter(e => e.role === 'narrator').length === 3 && !document.querySelector('#screen-play.busy')`);
  check('Act glows when someone waits for the god', await evaluate(`return SOLWYN.S.campaign.awaiting === true && document.querySelector('#btn-act').classList.contains('beckon')`));
  check('prayer scene: only Answer a prayer glows', await evaluate(`return [...document.querySelectorAll('#action-chips .chip.fit')].map(b => b.dataset.mode).join() === 'prayer'`));
  {
    // A report from the Sovereign that waits for a word, where the best fits sit off-screen in the chip row.
    const r = await evaluate(`const c = SOLWYN.S.campaign; const e = c.log.at(-1); e.text = e.text.replace(/\\[\\[AWAIT[^\\]]*\\]\\]/, '[[AWAIT: female | weather, punish]]'); SOLWYN.go('settings'); SOLWYN.go('play');
      const row = document.querySelector('#action-chips'); row.scrollLeft = 0;
      const w = row.querySelector('[data-mode=weather]'), off = w.getBoundingClientRect().right > row.getBoundingClientRect().right;
      document.querySelector('#btn-act').click(); return off;`);
    await sleep(800);
    check('chip glow uses the soft gold', await evaluate(`const b = document.querySelector('[data-mode=weather]'); return b.classList.contains('fit') && getComputedStyle(b).borderColor.includes('243, 223, 162') && (document.body.classList.contains('light-motion') ? getComputedStyle(b).boxShadow.includes('243, 223, 162') : getComputedStyle(b).animationName === 'fitglow')`));
    check('off-screen fitting chip scrolls into view when Act opens', r && await evaluate(`const row = document.querySelector('#action-chips'), rr = row.getBoundingClientRect(); return [...row.querySelectorAll('.fit')].every(b => { const q = b.getBoundingClientRect(); return q.left >= rr.left - 1 && q.right <= rr.right + 1; }) && row.scrollLeft > 0`));
    check('at most two chips glow', await evaluate(`return document.querySelectorAll('#action-chips .chip.fit').length === 2`));
    await evaluate(`document.querySelector('#btn-act').click()`);
    await sleep(500);
  }
  await evaluate(`document.querySelector('#btn-act').click(); const t = document.querySelector('#god-input'); t.value = 'A warm wind answers.'; document.querySelector('#btn-send').click();`);
  check('glow clears as soon as the god acts', await evaluate(`return !document.querySelector('#btn-act').classList.contains('beckon') && !document.querySelector('#action-chips .chip.fit')`));
  await waitFor(`SOLWYN.S.campaign.log.filter(e => e.role === 'narrator').length === 4 && !document.querySelector('#screen-play.busy')`);
  check('tags hidden from story text', await evaluate(`return !document.querySelector('#feed').textContent.includes('[[')`));
  check('cast record kept in the reply but never on screen', await evaluate(`return SOLWYN.S.campaign.log.some(e => e.role === 'narrator' && e.text.includes('[[CAST:')) && !/CAST|= a woman in the street/.test(document.querySelector('#feed').textContent)`));
  {
    const n = await evaluate(`const c = SOLWYN.S.campaign; c.log.push({ id: 'n_wait', role: 'narrator', at: Date.now(), text: 'A woman looks up. [[V: female]]"One Above, are you there?"\\n\\n[[AWAIT: female | speak]]' }); SOLWYN.go('settings'); SOLWYN.go('play'); const lit = !!document.querySelector('#action-chips .chip.fit'); document.querySelector('#btn-continue').click(); return lit && !document.querySelector('#action-chips .chip.fit') ? c.log.filter(e => e.role === 'narrator').length : -1`);
    check('chip glow clears as soon as Continue is tapped', n > 0);
    await waitFor(`SOLWYN.S.campaign.log.filter(e => e.role === 'narrator').length === ${n + 1} && !document.querySelector('#screen-play.busy')`);
  }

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

  // Retry tells the narrator its last attempt was rejected, and every turn carries a do-not-reuse list
  {
    const rejectedStart = await evaluate(`const n = SOLWYN.S.campaign.log.filter(e => e.role === 'narrator').at(-1); return Memory.stalePhrases([n.text]).openings[0]`);
    await evaluate(`document.querySelector('[data-retry]').click()`);
    await sleep(300);
    await waitFor(`!document.querySelector('#screen-play.busy')`);
    const msg = await evaluate(`return SOLWYN_DEBUG.lastPrompt.messages.at(-1).content`);
    check('Retry tells the narrator the last attempt was rejected', msg.includes('RETRY: the player rejected your last attempt') && msg.includes(`began "${rejectedStart}..."`));
    check('each turn sends a do-not-reuse list', msg.includes('DO NOT REUSE these phrases'));
    check('retry note is not saved into the story log', await evaluate(`return !JSON.stringify(SOLWYN.S.campaign.log).includes('rejected')`));
  }

  // Copy button on every narrator response
  check('copy button on each narrator response', await evaluate(`const n = document.querySelectorAll('#feed .msg.narr').length; return n > 1 && document.querySelectorAll('#feed .msg.narr [data-copy]').length === n`));
  await evaluate(`window.__copied = null; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; document.querySelector('#feed .msg.narr [data-copy]').click();`);
  await sleep(300);
  check('copy copies the full response and shows Copied', await evaluate(`const m = document.querySelector('#feed .msg.narr'); return window.__copied === m.querySelector('.narr-text').innerText.trim() && window.__copied.length > 100 && m.querySelector('[data-copy]').textContent.includes('Copied')`));
  await evaluate(`navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); window.__toasts = 0; const b = [...document.querySelectorAll('#feed .msg.narr [data-copy]')].pop(); b.click();`, true);
  await sleep(300);
  check('fallback copy works when the clipboard API is blocked', await evaluate(`return [...document.querySelectorAll('#feed .msg.narr [data-copy]')].pop().textContent.includes('Copied')`));

  // Read aloud
  check('Listen button on each narrator response', await evaluate(`const n = document.querySelectorAll('#feed .msg.narr').length; return n > 1 && document.querySelectorAll('#feed .msg.narr [data-speak]').length === n`));
  await evaluate(`window.__spoken = []; document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  await sleep(200);
  check('Listen reads the whole response aloud', await evaluate(`const m = document.querySelector('#feed .msg.narr'), b = m.querySelector('[data-speak]');
    const said = window.__spoken.map(x => x.text).join(' ').replace(/[^\\p{L}\\p{N}]+/gu, ''), text = m.querySelector('.narr-text').innerText.replace(/[^\\p{L}\\p{N}]+/gu, '');
    return said === text && b.classList.contains('speaking') && b.textContent.includes('Stop')`));
  await evaluate(`window.__cancels = 0; document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  check('tapping again stops it', await evaluate(`const b = document.querySelector('#feed .msg.narr [data-speak]'); return window.__cancels > 0 && !b.classList.contains('speaking') && b.textContent.includes('Listen')`));
  await evaluate(`document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  await sleep(200);
  await evaluate(`window.__utts.at(-1).onend && window.__utts.at(-1).onend();`);
  check('button resets when reading finishes', await evaluate(`return !document.querySelector('#feed .msg.narr [data-speak]').classList.contains('speaking')`));
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(500);
  check('voice picker lists every device voice with Preview', await evaluate(`const rows = document.querySelectorAll('#voice-list .voice-row'); return rows.length === 3 && [...rows].every(r => r.querySelector('[data-preview]')) && document.querySelector('#voice-list').textContent.includes('Test Voice B')`));
  await evaluate(`document.querySelector('[data-voice="test-b"]').click();
    const r = document.querySelector('#set-rate'); r.value = '1.5'; r.dispatchEvent(new Event('input', { bubbles: true }));
    const p = document.querySelector('#set-pitch'); p.value = '0.8'; p.dispatchEvent(new Event('input', { bubbles: true }));`);
  await evaluate(`window.__spoken = []; document.querySelector('[data-preview="test-a"]').click();`, true);
  await sleep(300);
  check('Preview plays that voice with the chosen speed and pitch', await evaluate(`const x = window.__spoken[0]; return !!x && x.voice === 'test-a' && x.rate === 1.5 && x.pitch === 0.8`));
  await sleep(900);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  check('voice choice is remembered', await evaluate(`const v = SOLWYN.S.settings.voice; return v && v.uri === 'test-b' && v.rate === 1.5 && v.pitch === 0.8`));
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(500);
  await evaluate(`window.__spoken = []; document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  await sleep(200);
  check('reading uses the chosen voice', await evaluate(`const s = window.__spoken.filter(x => x.text.trim()); return s.length > 0 && s.every(x => x.voice === 'test-b' && x.rate === 1.5)`));
  await evaluate(`document.querySelector('#feed .msg.narr [data-speak]').click();`, true);

  // ElevenLabs read-aloud
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('[data-engine=eleven]').click()`);
  await sleep(200);
  check('ElevenLabs option with voice IDs pre-filled', await evaluate(`return !document.querySelector('#eleven-fields').hidden && document.querySelector('[data-cast-eleven=narrator]').value === 'T2sZgOl8ol4kf4u6yM2z' && document.querySelector('[data-cast-eleven=orlova]').value === 'Te3lE8ImQx0Z8EfP7o5b' && document.querySelector('#voice-pick-field').hidden`));
  check('Character voices list: narrator, 16 major characters, two defaults, each with Preview', await evaluate(`const rows = [...document.querySelectorAll('#cast-list .cast-row')]; return rows.length === 19 && rows.every(r => r.querySelector('[data-cast-preview]') && r.querySelector('input')) && rows[0].dataset.role === 'narrator' && rows.at(-2).dataset.role === 'male' && rows.at(-1).dataset.role === 'female' && document.querySelector('#cast-list').textContent.includes('Second Hand')`));
  await evaluate(`const k = document.querySelector('#set-eleven-key'); k.value = 'test-key'; k.dispatchEvent(new Event('input', { bubbles: true }));`);
  await sleep(1400);
  check('Stability slider defaults to 0.65', await evaluate(`return document.querySelector('#set-stability').value === '0.65' && document.querySelector('#set-stability-v').textContent === '0.65'`));
  check('shows characters left on the plan', await evaluate(`return document.querySelector('#eleven-usage').textContent.includes('8,766 of 10,000 characters left')`));
  check('Narrator model setting: Eleven v4 by default', await evaluate(`const b = document.querySelectorAll('[data-eleven-model]'); return b.length === 2 && document.querySelector('[data-eleven-model=eleven_v4]').classList.contains('on') && !document.querySelector('[data-eleven-model=eleven_flash_v2_5]').classList.contains('on')`));
  await sleep(1000);
  check('real cost shown next to the setting (from the account, 2x Flash)', await evaluate(`const t = document.querySelector('#eleven-model-cost').textContent; return t.includes('Eleven v4 uses 1 credit per character') && t.includes('Flash v2.5 uses 0.5 credits') && t.includes('(2×)') && t.includes('Character voices stay on Flash')`));
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(400);
  await evaluate(`window.__el.calls = []; window.__plays = []; window.__spoken = []; document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  await sleep(500);
  check('Listen: narrator on Eleven v4, narration in the narrator voice', await evaluate(`const c = window.__el.calls.filter(x => x.url.includes('text-to-speech')); const text = document.querySelector('#feed .msg.narr .narr-text').innerText;
    return c.length >= 1 && c.every(x => x.body.model_id === (x.url.includes('/T2sZgOl8ol4kf4u6yM2z') ? 'eleven_v4' : 'eleven_flash_v2_5')) && c[0].url.includes('/text-to-speech/T2sZgOl8ol4kf4u6yM2z') && c.map(x => x.body.text).join('').replace(/[^\\p{L}\\p{N}]+/gu, '') === text.replace(/[^\\p{L}\\p{N}]+/gu, '') && window.__plays.some(p => p.src.startsWith('blob:')) && window.__spoken.every(x => !x.text.trim())`));
  await evaluate(`document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  // A reply with narration plus two different speakers
  await evaluate(`document.querySelector('#btn-act').click(); const t = document.querySelector('#god-input'); t.value = 'Let Orlova and Brandt talk about the sign.'; document.querySelector('#btn-send').click();`);
  await waitFor(`!document.querySelector('#screen-play.busy') && SOLWYN.S.campaign.log.at(-1).role === 'narrator' && SOLWYN.S.campaign.log.at(-1).text.includes('[[V: brandt]]')`);
  await sleep(300);
  check('speaker tags never show on screen or in Copy', await evaluate(`const m = [...document.querySelectorAll('#feed .msg.narr')].at(-1), t = m.querySelector('.narr-text').innerText; return !/\\[\\[|V:/.test(t) && t.includes('You felt that too')`));
  await evaluate(`window.__el.calls = []; window.__plays = []; [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-1).click();`, true);
  await waitFor(`!document.querySelector('#feed .msg.narr:last-of-type [data-speak].speaking') && window.__el.calls.length > 3`, 8000);
  await sleep(600);
  const said = await evaluate(`return window.__el.calls.filter(x => x.url.includes('text-to-speech')).map(x => [x.url.split('/text-to-speech/')[1].split('?')[0], x.body.text])`);
  const has = (vid, txt) => said.some(([v, t]) => v === vid && t.includes(txt));
  check('ElevenLabs requests use stability 0.65', await evaluate(`const c = window.__el.calls.filter(x => x.url.includes('text-to-speech')); return c.length > 0 && c.every(x => x.body.voice_settings && x.body.voice_settings.stability === 0.65)`));
  check('narration + two speakers: each line in its own ElevenLabs voice', has('Te3lE8ImQx0Z8EfP7o5b', 'You felt that too') && has('V2bPluzT7MuirpucVAKH', 'Everyone in the Spire felt it') && has('V2bPluzT7MuirpucVAKH', 'Even the snow stopped to listen') && has('T2sZgOl8ol4kf4u6yM2z', 'Orlova turns from the window') && has('T2sZgOl8ol4kf4u6yM2z', 'Brandt says')
    && !said.some(([v, t]) => v !== 'Te3lE8ImQx0Z8EfP7o5b' && t.includes('You felt that too')) && !said.some(([v, t]) => v !== 'T2sZgOl8ol4kf4u6yM2z' && /Orlova turns|she says|Brandt says/.test(t)));
  check('every clip played in order', await evaluate(`return window.__plays.filter(p => p.src.startsWith('blob:')).length >= ${said.length}`));
  check('AI speaker check only on replies with unclear lines', await evaluate(`return SOLWYN.S.campaign.log.filter(e => e.role === 'narrator').every(e => (Voices.resolve(e.text, SOLWYN.S.world).unsure.length > 0) === !!e.speakerCheck)`));
  await evaluate(`SOLWYN.S.settings.voice.engine = 'browser'; window.__spoken = []; [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-1).click();`, true);
  await sleep(400);
  check('narration + two speakers with built-in voices (distinct pitch per speaker)', await evaluate(`const s = window.__spoken, o = s.find(x => x.text.includes('You felt that too')), b = s.find(x => x.text.includes('Everyone in the Spire')), n = s.find(x => x.text.includes('Orlova turns'));
    return !!(o && b && n) && o.pitch > n.pitch && b.pitch < n.pitch`));
  await evaluate(`[...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-1).click(); SOLWYN.S.settings.voice.engine = 'eleven';`, true);
  await sleep(900);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(400);
  await evaluate(`window.__el.calls = []; window.__plays = []; document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  await sleep(500);
  check('saved audio of the five re-voiced characters was cleared once', await evaluate(`return localStorage.getItem('solwyn:tts-forget-v4') === '1'`));
  check('audio saved before the stability setting was cleared once', await evaluate(`return localStorage.getItem('solwyn:tts-cleared-v3') === '1'`));
  check('replaying a reply uses the saved audio (no new charge)', await evaluate(`return window.__el.calls.filter(x => x.url.includes('text-to-speech')).length === 0 && window.__plays.some(p => p.src.startsWith('blob:'))`));
  await evaluate(`document.querySelector('#feed .msg.narr [data-speak]').click();`, true);
  await evaluate(`window.__el.mode = 'quota'; window.__spoken = []; [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-2).click();`, true);
  await sleep(600);
  check('out of credits falls back to the built-in voice with a note', await evaluate(`return window.__spoken.some(x => x.text.trim().length > 20) && [...document.querySelectorAll('.toast')].some(t => /ElevenLabs: out of credits. Using the built-in voice/.test(t.textContent))`));
  await evaluate(`{ const b = [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-2); if (b.classList.contains('speaking')) b.click(); } SOLWYN.S.settings.apiKeys.elevenlabs = ''; window.__spoken = []; [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-2).click();`, true);
  await sleep(400);
  check('no key falls back to the built-in voice with a note', await evaluate(`return window.__spoken.some(x => x.text.trim().length > 20) && [...document.querySelectorAll('.toast')].some(t => /ElevenLabs: no API key yet/.test(t.textContent))`));
  await evaluate(`{ const b = [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-2); if (b.classList.contains('speaking')) b.click(); } SOLWYN.S.settings.apiKeys.elevenlabs = 'test-key';`, true);
  check('ElevenLabs key goes only to ElevenLabs and stays out of the saved voice settings', await evaluate(`return window.__el.calls.every(c => c.url.startsWith('https://api.elevenlabs.io/')) && !JSON.stringify(SOLWYN.S.settings.voice).includes('test-key') && SOLWYN.S.settings.apiKeys.elevenlabs === 'test-key'`));
  await evaluate(`SOLWYN.S.settings.voice.engine = 'browser'`);

  // Precise voice switching in a reply with interrupted dialogue, back-and-forth and actions mid-line
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(300);
  await evaluate(`document.querySelector('[data-engine=eleven]').click(); SOLWYN.S.settings.apiKeys.elevenlabs = 'test-key'; window.__el.mode = 'ok';`);
  await evaluate(`SOLWYN.S.campaign.log.push({ id: 'n_switch', role: 'narrator', at: Date.now(), text: '[[V: orlova]]"I don\\'t know," Orlova says, [[V: orlova]]"if that\\'s wise."\\n\\n[[V: brandt]]"Wise?" Brandt laughs. [[V: brandt]]"Nothing about this is wise."\\n\\n[[V: weiss]]"The cable—"\\n\\n[[V: orlova]]"Is fine," Orlova cuts in. She sets down her cup.\\n\\n"Fine." Dahl straightens his papers. "Then we wait."' }); SOLWYN.go('play');`);
  await sleep(600);
  await evaluate(`window.__el.calls = []; window.__plays = []; document.querySelector('#feed .msg[data-id=n_switch] [data-speak]').click();`, true);
  await waitFor(`window.__el.calls.length >= 12 && !document.querySelector('#feed .msg[data-id=n_switch] [data-speak]').classList.contains('speaking')`, 10000);
  const sw = await evaluate(`return window.__el.calls.filter(x => x.url.includes('text-to-speech')).map(x => [x.url.split('/text-to-speech/')[1].split('?')[0], x.body.text])`);
  const D = 'T2sZgOl8ol4kf4u6yM2z', OR = 'Te3lE8ImQx0Z8EfP7o5b', BR = 'V2bPluzT7MuirpucVAKH', WE = '63HwSGwGI716FVqV1q2K', DA = 'e5WNhrdI30aXpS2RSGm1';
  const wantSw = [[OR, "I don't know,"], [D, 'Orlova says,'], [OR, "if that's wise."], [BR, 'Wise?'], [D, 'Brandt laughs.'], [BR, 'Nothing about this is wise.'], [WE, 'The cable...'], [OR, 'Is fine,'], [D, 'Orlova cuts in. She sets down her cup.'], [DA, 'Fine.'], [D, 'Dahl straightens his papers.'], [DA, 'Then we wait.']];
  check('switching: each voice reads only its own quoted words, David reads the rest', JSON.stringify([...sw].sort()) === JSON.stringify([...wantSw].sort()));
  check('switching: every piece played, in order', await evaluate(`return window.__plays.filter(p => p.src.startsWith('blob:')).length === 12`));
  check('smooth handoff: trailing silence measured, words kept', await evaluate(`
    const wav = (tone, quiet) => { const sr = 22050, n = Math.round((tone + quiet) * sr), b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i < tone * sr ? Math.round(9000 * Math.sin(i / 8)) : 0, true); return b; };
    const t1 = await SOLWYN.Voice.tailSilence(wav(0.4, 0.6)), t2 = await SOLWYN.Voice.tailSilence(wav(0.6, 0.02));
    return t1 > 0.45 && t1 < 0.55 && t2 === 0`));

  // Paragraph breaks: each paragraph is its own piece, with a short pause before a new paragraph
  const gaps = await evaluate(`const b = window.__plays.filter(p => p.src.startsWith('blob:')); return b.slice(1).map((p, i) => Math.round(p.t - b[i].t))`);
  const pauseMs = 550 / (await evaluate(`return Number(SOLWYN.S.settings.voice.rate) || 1`));
  check('pause before each new paragraph, none inside one', gaps[2] >= pauseMs * 0.9 && gaps[0] < 150 && gaps[1] < 150 && gaps[3] < 150);
  check('character voices stay on Flash v2.5, narrator on Eleven v4', await evaluate(`const c = window.__el.calls.filter(x => x.url.includes('text-to-speech')); return c.length === 12 && c.every(x => x.body.model_id === (x.url.includes('/T2sZgOl8ol4kf4u6yM2z') ? 'eleven_v4' : 'eleven_flash_v2_5'))`));
  await evaluate(`SOLWYN.S.campaign.log.push({ id: 'n_paras', role: 'narrator', at: Date.now(), text: 'The Crown Hall fills by degrees. Brandt arrives first.\\n\\nThe rest drift in, one by one.\\n\\nThe room quiets.' }); SOLWYN.go('settings'); SOLWYN.go('play');`);
  await sleep(500);
  await evaluate(`window.__el.calls = []; window.__plays = []; document.querySelector('#feed .msg[data-id=n_paras] [data-speak]').click();`, true);
  await waitFor(`window.__el.calls.length >= 3 && !document.querySelector('#feed .msg[data-id=n_paras] [data-speak]').classList.contains('speaking')`, 8000);
  const paras = await evaluate(`const b = window.__plays.filter(p => p.src.startsWith('blob:')); return { texts: window.__el.calls.filter(x => x.url.includes('text-to-speech')).map(x => [x.body.text, x.body.model_id]), gaps: b.slice(1).map((p, i) => Math.round(p.t - b[i].t)) }`);
  check('narration paragraphs sent as separate pieces, breaks kept', JSON.stringify(paras.texts) === JSON.stringify([['The Crown Hall fills by degrees. Brandt arrives first.', 'eleven_v4'], ['The rest drift in, one by one.', 'eleven_v4'], ['The room quiets.', 'eleven_v4']]));
  check('a natural pause (about half a second) between paragraphs', paras.gaps.length === 2 && paras.gaps.every(g => g >= pauseMs * 0.9 && g < pauseMs + 400));
  // Words with two readings are fixed for the audio only: IPA on Eleven v4, a respelling on Flash
  await evaluate(`SOLWYN.S.campaign.log.push({ id: 'n_homo', role: 'narrator', at: Date.now(), text: 'Live at six, June Park opens the show.\\n\\n[[V: female]]"Stay close!" a woman calls.' }); SOLWYN.go('settings'); SOLWYN.go('play');`);
  await sleep(500);
  await evaluate(`window.__el.calls = []; document.querySelector('#feed .msg[data-id=n_homo] [data-speak]').click();`, true);
  await waitFor(`window.__el.calls.length >= 2 && !document.querySelector('#feed .msg[data-id=n_homo] [data-speak]').classList.contains('speaking')`, 8000);
  const homo = await evaluate(`return { sent: window.__el.calls.filter(x => x.url.includes('text-to-speech')).map(x => [x.body.text, x.body.model_id]), shown: document.querySelector('#feed .msg[data-id=n_homo] .narr-text').innerText }`);
  check('"Live at six" said as in broadcast (IPA on v4), "close" as near (respelled on Flash), screen text unchanged',
    JSON.stringify(homo.sent) === JSON.stringify([['/laɪv/ at six, June Park opens the show.', 'eleven_v4'], ['Stay clohss!', 'eleven_flash_v2_5'], ['a woman calls.', 'eleven_v4']]) && homo.shown.startsWith('Live at six') && homo.shown.includes('Stay close!'), homo);
  // Flash v2.5 for the narrator when chosen
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(300);
  await evaluate(`document.querySelector('[data-eleven-model=eleven_flash_v2_5]').click()`);
  await sleep(200);
  check('choosing Flash v2.5 is remembered', await evaluate(`return SOLWYN.S.settings.voice.narratorModel === 'eleven_flash_v2_5' && document.querySelector('[data-eleven-model=eleven_flash_v2_5]').classList.contains('on')`));
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(300);
  await evaluate(`window.__el.calls = []; document.querySelector('#feed .msg[data-id=n_paras] [data-speak]').click();`, true);
  await waitFor(`window.__el.calls.length >= 3 && !document.querySelector('#feed .msg[data-id=n_paras] [data-speak]').classList.contains('speaking')`, 8000);
  check('narrator then uses Flash v2.5 (made again, not the v4 audio)', await evaluate(`const c = window.__el.calls.filter(x => x.url.includes('text-to-speech')); return c.length === 3 && c.every(x => x.body.model_id === 'eleven_flash_v2_5')`));
  await evaluate(`SOLWYN.S.settings.voice.narratorModel = 'eleven_v4';`);
  // Settings → Clear saved audio deletes every saved clip
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(300);
  check('Clear saved audio button in Read aloud', await evaluate(`const b = document.querySelector('#clear-audio'); return !!b && !!b.closest('#eleven-fields') && b.offsetParent !== null`));
  await evaluate(`window.confirm = () => true; document.querySelector('#clear-audio').click();`);
  await sleep(500);
  check('clearing deletes all saved audio', await evaluate(`const idx = await Store.get('ttsIndex'); return Array.isArray(idx) && idx.length === 0 && document.querySelector('#toast, .toast') !== null`, true));
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(300);
  await evaluate(`window.__el.calls = []; window.__plays = []; document.querySelector('#feed .msg[data-id=n_switch] [data-speak]').click();`, true);
  await waitFor(`window.__plays.filter(p => p.src.startsWith('blob:')).length >= 12`, 10000);
  check('after clearing, every line is made again', await evaluate(`return window.__el.calls.filter(x => x.url.includes('text-to-speech')).length === 12`));
  await evaluate(`const b = document.querySelector('#feed .msg[data-id=n_switch] [data-speak]'); if (b.classList.contains('speaking')) b.click();`, true);

  // First tap works on iPhone: the player starts inside the tap itself, before anything loads.
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('[data-engine=eleven]').click()`);
  await sleep(300);
  const tap = await evaluate(`window.__el.delay = 400; window.__el.mode = 'ok'; window.__plays = []; window.__el.calls = [];
    const b = document.querySelector('[data-cast-preview=tanaka]'); b.click();
    return { started: window.__plays.length === 1 && window.__plays[0].src.startsWith('data:audio/wav'), loading: b.classList.contains('loading') && b.textContent.includes('Loading') && !!getComputedStyle(b, '::before').animationName.match(/spin/), noFetchYet: window.__el.calls.length <= 1 }`, true);
  check('ElevenLabs Preview: player starts inside the first tap', tap.started && tap.noFetchYet);
  check('ElevenLabs Preview: loading indicator while audio loads', tap.loading);
  await sleep(900);
  check('ElevenLabs Preview: first tap then plays the voice in the same player', await evaluate(`const b = document.querySelector('[data-cast-preview=tanaka]'); return window.__plays.some(p => p.src.startsWith('blob:')) && window.__el.calls.some(c => c.url.includes('/text-to-speech/w2CTE3MYza6FgBnETYNT')) && !b.classList.contains('loading')`));
  await evaluate(`window.__el.delay = 0; const b = document.querySelector('[data-cast-preview=tanaka]'); if (b.classList.contains('speaking')) b.click();`, true);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('[data-engine=browser]').click()`);
  await sleep(300);
  check('built-in Preview speaks inside the first tap, no cancel first', await evaluate(`window.__spoken = []; window.__cancels = 0; speechSynthesis.speaking = false;
    document.querySelector('[data-cast-preview=orlova]').click(); return window.__spoken.some(x => x.text.includes('One Above')) && window.__cancels === 0`, true));
  await evaluate(`const b = document.querySelector('[data-cast-preview=orlova]'); if (b.classList.contains('speaking')) b.click();`, true);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(500);
  check('built-in Listen speaks inside the first tap', await evaluate(`window.__spoken = []; window.__cancels = 0; speechSynthesis.speaking = false;
    const b = [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-1); b.click(); return window.__spoken.some(x => x.text.trim().length > 10) && window.__cancels === 0 && b.textContent.includes('Stop')`, true));
  await evaluate(`const b = [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-1); if (b.classList.contains('speaking')) b.click();`, true);
  await evaluate(`document.querySelector('#nav [data-go=settings]').click()`);
  await sleep(300);
  await evaluate(`document.querySelector('[data-engine=eleven]').click()`);
  await sleep(300);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  await evaluate(`document.querySelector('#nav [data-go=play]').click()`);
  await sleep(500);
  const listen = await evaluate(`window.__plays = []; window.__el.delay = 300; window.__el.calls = [];
    const b = [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-3); b.click();
    return { started: window.__plays.length >= 1 && window.__plays[0].src.startsWith('data:audio/wav'), loading: b.classList.contains('loading') }`, true);
  check('ElevenLabs Listen: player starts inside the first tap, with loading indicator', listen.started && listen.loading);
  await sleep(1500);
  check('ElevenLabs Listen: then plays the reply', await evaluate(`return window.__plays.some(p => p.src.startsWith('blob:'))`));
  await evaluate(`window.__el.delay = 0; const b = [...document.querySelectorAll('#feed .msg.narr [data-speak]')].at(-3); if (b.classList.contains('speaking')) b.click();`, true);

  // Lore update on a game in progress: new lore merges in, progress and the player's edits stay
  await evaluate(`
    const base = await Store.get('loreBase');
    const old = JSON.parse(JSON.stringify({ world: base.world, story: base.story }));
    const oldBeats = ['old one', 'old two', 'old three', 'old four', 'old five', 'old six'];
    old.world.tone = 'OLD TONE';
    Object.assign(old.story.acts[0].chapters.find(c => c.id === 'c2'), { goal: 'OLD GOAL', beats: oldBeats });
    const w = await Store.get('world'), st = await Store.get('story'), camp = await Store.get('campaign');
    w.tone = 'OLD TONE';
    Object.assign(st.acts[0].chapters.find(c => c.id === 'c2'), { goal: 'OLD GOAL', beats: oldBeats.slice() });
    st.acts[0].chapters.find(c => c.id === 'c3').title = 'My Own Title';
    camp.pos.beat = 2;
    await Store.setMany({ world: w, story: st, campaign: camp, loreBase: { version: 'old', world: old.world, story: old.story } });`);
  const prog = await evaluate(`const c = await Store.get('campaign'); return JSON.stringify([c.pos, c.summaries, c.log.length, c.tracker, c.revealed, c.done, c.turn])`);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  check('lore update merges the new lore', await evaluate(`const S = SOLWYN.S, n = SOLWYN_SAMPLE, c2 = x => x.acts[0].chapters.find(c => c.id === 'c2');
    return S.world.tone === n.world.tone && c2(S.story).goal === c2(n.story).goal && JSON.stringify(c2(S.story).beats) === JSON.stringify(c2(n.story).beats)`));
  check('lore update keeps the player\'s own edits', await evaluate(`const S = SOLWYN.S;
    return S.world.city === 'Lantern Bay' && S.world.rules.some(r => r.includes('moon')) && S.world.entries.some(e => e.name === 'Sora Vale') && S.story.acts[0].chapters.find(c => c.id === 'c3').title === 'My Own Title'`));
  check('lore update keeps all story progress', await evaluate(`const c = SOLWYN.S.campaign; return JSON.stringify([c.pos, c.summaries, c.log.length, c.tracker, c.revealed, c.done, c.turn]) === ${JSON.stringify(prog)} && c.pos.chapterId === 'c2' && c.pos.beat === 2`));
  check('"Lore updated" notice shown', await evaluate(`return document.querySelector('#toasts').textContent.includes('Lore updated')`));
  check('game backed up before merging', await evaluate(`const b = await Store.get('loreBackups'); const l = await Store.get('loreBase'); return b && b[0].world.tone === 'OLD TONE' && b[0].campaign.log.length > 0 && l.version === LoreSync.versionOf(SOLWYN_SAMPLE)`));

  // A game saved before lore sync existed (no record of its lore version) also updates
  await evaluate(`
    const w = await Store.get('world');
    w.never = w.never.filter(x => !x.startsWith('Never give the Sovereign a personal name'))
      .map(x => x.startsWith('Never make the Sovereign disloyal') ? 'Never make the Sovereign disloyal to the One Above, cruel or secretly scheming.' : x);
    w.entries.find(e => e.id === 'e_sovereign').aliases = 'Sovereign, Vera Halden';
    await Store.setMany({ world: w, loreBase: null });`);
  await send('Page.reload');
  await waitFor(`document.body.classList.contains('ready')`);
  check('older saved game also gets lore updates', await evaluate(`const w = SOLWYN.S.world;
    return w.never.some(x => x.startsWith('Never give the Sovereign a personal name')) && !w.never.some(x => x.includes('secretly scheming'))
      && w.entries.find(e => e.id === 'e_sovereign').aliases === SOLWYN_SAMPLE.world.entries.find(e => e.id === 'e_sovereign').aliases
      && w.city === 'Lantern Bay' && w.rules.some(r => r.includes('moon'))`));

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
