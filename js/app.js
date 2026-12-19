/* Solwyn — app shell, editors, play screen, chronicle, settings, backups. */
(() => {
  const CFG = window.SOLWYN_CONFIG;
  const M = window.Memory;
  const S = { settings: null, world: null, story: null, campaign: null };

  /* ================= Helpers ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = p => p + '_' + Math.random().toString(36).slice(2, 8);
  const clone = o => JSON.parse(JSON.stringify(o));
  const reducedMotion = () => S.settings.motion === 'light' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  function toast(msg, type = '', ms = 3200) {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    $('#toasts').appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); }, ms);
  }

  function confirmDialog(text, okLabel = 'Yes', danger = false) {
    return new Promise(resolve => {
      const m = $('#modal');
      $('#modal-text').textContent = text;
      const ok = $('#modal-ok');
      ok.textContent = okLabel;
      ok.classList.toggle('danger', danger);
      m.classList.add('open');
      const done = v => { m.classList.remove('open'); ok.onclick = cancel.onclick = null; resolve(v); };
      const cancel = $('#modal-cancel');
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
      ok.focus();
    });
  }

  /* ================= Saving ================= */
  const timers = {};
  function save(key, delay = 350) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => flush(key), delay);
  }
  async function flush(key) {
    clearTimeout(timers[key]); delete timers[key];
    try { await Store.set(key, S[key]); pulseSaved(); }
    catch (err) { toast('Could not save: ' + (err.message || err), 'error', 5000); }
  }
  const flushAll = () => Object.keys(timers).forEach(flush);
  addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });

  function pulseSaved() {
    $$('.saved-pill').forEach(p => { p.classList.remove('show'); void p.offsetWidth; p.classList.add('show'); });
  }

  /* ================= Init ================= */
  async function init() {
    document.title = CFG.title;
    $$('[data-title]').forEach(el => el.textContent = CFG.title);
    $$('[data-short-title]').forEach(el => el.textContent = CFG.shortTitle);
    $$('[data-tagline]').forEach(el => el.textContent = CFG.tagline);

    const [settings, world, story, campaign, loreBase] = await Promise.all(['settings', 'world', 'story', 'campaign', 'loreBase'].map(k => Store.get(k).catch(() => undefined)));
    S.settings = { ...CFG.defaults, apiKeys: {}, models: {}, ...(settings || {}) };
    S.world = world || clone(window.SOLWYN_SAMPLE.world);
    S.story = story || clone(window.SOLWYN_SAMPLE.story);
    S.campaign = campaign || M.newCampaign(S.story);
    if (!world || !story || !campaign) await Store.setMany({ settings: S.settings, world: S.world, story: S.story, campaign: S.campaign });
    const loreUpdated = await syncLore(world, story, campaign, loreBase);

    applyMotion();
    bindGlobal();
    bindWorld();
    bindStory();
    bindPlay();
    bindChronicle();
    bindSettings();
    const start = (location.hash || '').slice(1);
    go(['home', 'play', 'world', 'story', 'settings'].includes(start) ? start : 'home', true);
    document.body.classList.add('ready');
    if (loreUpdated) toast('Lore updated', 'success');
    Voice.forget(REPLACED_VOICES, CFG.dbName + ':tts-forget-v4');
  }

  /* When the built-in lore (js/sample.js) has changed since this game last synced,
     merge it into the game: progress and the player's own edits are kept. */
  async function syncLore(world, story, campaign, loreBase) {
    const sample = window.SOLWYN_SAMPLE, version = window.LoreSync.versionOf(sample);
    if (loreBase && loreBase.version === version) return false;
    const newBase = { version, world: sample.world, story: sample.story };
    if (!world && !story) { await Store.set('loreBase', newBase).catch(() => {}); return false; }
    try {
      // Keep a copy of the game as it was, in case anything goes wrong.
      const backups = (await Store.get('loreBackups').catch(() => null)) || [];
      backups.unshift({ at: Date.now(), from: (loreBase && loreBase.version) || null, world: S.world, story: S.story, campaign: S.campaign });
      await Store.set('loreBackups', backups.slice(0, 3));
      const r = window.LoreSync.merge({ world: S.world, story: S.story, campaign: S.campaign }, sample,
        loreBase && loreBase.world ? loreBase : null, window.SOLWYN_LORE_HISTORY);
      if (r.changed) {
        S.world = r.world; S.story = r.story; S.campaign = r.campaign;
        await Store.setMany({ world: S.world, story: S.story, campaign: S.campaign, loreBase: newBase });
      } else await Store.set('loreBase', newBase);
      return r.changed;
    } catch (err) {
      console.warn('Lore update skipped:', err);
      S.world = world || S.world; S.story = story || S.story; S.campaign = campaign || S.campaign;
      return false;
    }
  }

  function applyMotion() {
    document.body.classList.toggle('light-motion', reducedMotion());
    const box = $('#snow');
    box.innerHTML = '';
    if (reducedMotion()) return;
    const n = innerWidth < 700 ? 14 : 22;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.cssText = `--x:${(i / n) * 100 + Math.random() * 6}vw;--d:${20 + Math.random() * 16}s;--delay:${-Math.random() * 36}s;--s:${0.5 + Math.random() * 0.9};--sway:${12 + Math.random() * 28}px;--o:${0.35 + Math.random() * 0.45}`;
      box.appendChild(p);
    }
  }

  /* ================= Navigation ================= */
  let current = null;
  const renderers = {};
  function go(name, instant) {
    if (current === name) return;
    current = name;
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
    const scr = $('#screen-' + name);
    scr.classList.add('entering');
    clearTimeout(scr._enterT);
    scr._enterT = setTimeout(() => scr.classList.remove('entering'), 1000);
    $$('[data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === name));
    history.replaceState(null, '', '#' + name);
    renderers[name] && renderers[name]();
    if (instant) document.body.classList.add('no-anim-once'), setTimeout(() => document.body.classList.remove('no-anim-once'), 50);
  }

  function bindGlobal() {
    document.addEventListener('click', e => {
      const g = e.target.closest('[data-go]');
      if (g) { e.preventDefault(); go(g.dataset.go); }
    });
    // Remember which <details> cards are open across re-renders.
    document.addEventListener('toggle', e => {
      const d = e.target;
      if (d.matches && d.matches('details[data-open-key]')) {
        if (d.open) openSet.add(d.dataset.openKey); else openSet.delete(d.dataset.openKey);
      }
    }, true);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if ($('#modal').classList.contains('open')) $('#modal-cancel').click(); else closeChronicle(); }
    });
  }

  /* ================= Home ================= */
  renderers.home = () => {
    const t = M.currentThread(S);
    const c = S.campaign;
    const prov = CFG.providers[S.settings.provider] || {};
    const hasKey = S.settings.provider === 'demo' || (S.settings.apiKeys[S.settings.provider] || '').trim();
    $('#home-status').innerHTML = `
      <div class="hs-row"><span class="hs-k">Now</span><span class="hs-v">${t ? esc(t.label) + ' — ' + esc(t.title) : c.finished ? 'The story is complete' : 'Not started'}</span></div>
      <div class="hs-row"><span class="hs-k">Faith</span><span class="hs-v">${faithBar(c.tracker.faith)} <small>${esc(c.tracker.mood)}</small></span></div>
      <div class="hs-row"><span class="hs-k">Narrator</span><span class="hs-v">${esc(prov.name || '')}${hasKey ? '' : ' · <a href="#settings" data-go="settings">add your API key</a>'}</span></div>`;
    $('#home-enter').textContent = c.log.length ? 'Return to the city' : 'Enter the city';
  };

  const faithBar = f => `<span class="faith-bar" style="--f:${(f + 100) / 2}%"><i></i></span><b>${f}</b>`;

  /* ================= Shared form bits ================= */
  const openSet = new Set(['w-basics', 'act-a1']);
  const isOpen = key => openSet.has(key) ? ' open' : '';
  const card = (key, title, body, cls = '') =>
    `<details class="card ${cls}" data-open-key="${key}"${isOpen(key)}><summary><span class="card-title">${title}</span><span class="chev"></span></summary><div class="card-body">${body}</div></details>`;
  const field = (label, attrs, value, ph = '') =>
    `<label class="field"><span>${label}</span><input type="text" ${attrs} value="${esc(value)}" placeholder="${esc(ph)}"></label>`;
  const area = (label, attrs, value, rows = 3, ph = '') =>
    `<label class="field"><span>${label}</span><textarea ${attrs} rows="${rows}" placeholder="${esc(ph)}">${esc(value)}</textarea></label>`;
  const autoGrow = el => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 420) + 'px'; };
  const growAll = root => requestAnimationFrame(() => $$('textarea', root).forEach(autoGrow));

  /* ================= World editor ================= */
  const TYPES = [['god', 'Gods'], ['faction', 'Factions'], ['place', 'Places'], ['character', 'Key characters']];

  renderers.world = () => {
    const w = S.world;
    const listArea = (f, ph) => area('', `data-w="${f}" data-lines`, (w[f] || []).join('\n'), 5, ph);
    const entryCard = e => card('e-' + e.id,
      `<span class="e-name">${esc(e.name || 'Unnamed')}</span><small class="e-sum">${esc(e.summary || '')}</small>`,
      `${field('Name', 'data-ef="name"', e.name)}
       ${field('Also called (comma separated)', 'data-ef="aliases"', e.aliases, 'Used by lore lookup')}
       ${area('Short summary (always known to the narrator)', 'data-ef="summary"', e.summary, 2)}
       ${area('Details (sent when this name comes up)', 'data-ef="details"', e.details, 3)}
       <div class="row-between"><label class="field inline"><span>Type</span><select data-ef="type">${TYPES.map(([t, l]) => `<option value="${t}"${t === e.type ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
       <button class="btn ghost danger small" data-del-entry>Delete</button></div>`, 'entry').replace('<details', `<details data-eid="${e.id}"`);

    $('#world-body').innerHTML = [
      card('w-basics', 'Region, city &amp; you', `
        ${field('Region name', 'data-w="region"', w.region)}
        ${area('About the region', 'data-w="regionDesc"', w.regionDesc, 3)}
        ${area('The wider planet', 'data-w="planet"', w.planet, 2)}
        ${field('City name', 'data-w="city"', w.city)}
        ${area('About the city', 'data-w="cityDesc"', w.cityDesc, 3)}
        ${area('You, the god', 'data-w="playerGod"', w.playerGod, 4)}
        ${area('Tone &amp; style', 'data-w="tone"', w.tone, 2)}`),
      card('w-rules', 'Rules of the world', listArea('rules', 'One rule per line')),
      card('w-values', 'Values of the people', listArea('values', 'One value per line')),
      card('w-never', 'Never allowed', listArea('never', 'One line per thing the narrator must never do'), 'never'),
      ...TYPES.map(([t, label]) => {
        const list = (w.entries || []).filter(e => e.type === t);
        return card('w-' + t, `${label} <span class="count">${list.length}</span>`,
          `<div class="entries">${list.map(entryCard).join('')}</div><button class="btn soft small add" data-add-entry="${t}">+ Add ${label.toLowerCase().replace(/s$/, '').replace('key ', '')}</button>`);
      }),
    ].join('');
    growAll($('#world-body'));
  };

  function bindWorld() {
    const body = $('#world-body');
    body.addEventListener('input', e => {
      const t = e.target;
      if (t.tagName === 'TEXTAREA') autoGrow(t);
      if (t.dataset.w) {
        S.world[t.dataset.w] = 'lines' in t.dataset ? t.value.split('\n').map(s => s.trim()).filter(Boolean) : t.value;
        save('world');
      } else if (t.dataset.ef) {
        const d = t.closest('[data-eid]');
        const ent = S.world.entries.find(x => x.id === d.dataset.eid);
        if (!ent) return;
        ent[t.dataset.ef] = t.value;
        if (t.dataset.ef === 'name') $('.e-name', d).textContent = t.value || 'Unnamed';
        if (t.dataset.ef === 'summary') $('.e-sum', d).textContent = t.value;
        save('world');
      }
    });
    body.addEventListener('change', e => {
      if (e.target.dataset.ef === 'type') { openSet.add('w-' + e.target.value); renderers.world(); }
    });
    body.addEventListener('click', async e => {
      const add = e.target.closest('[data-add-entry]');
      if (add) {
        const t = add.dataset.addEntry;
        const ent = { id: uid('e'), type: t, name: '', aliases: '', summary: '', details: '' };
        S.world.entries.push(ent);
        openSet.add('w-' + t); openSet.add('e-' + ent.id);
        save('world'); renderers.world();
        const inp = $(`[data-eid="${ent.id}"] [data-ef="name"]`);
        inp && (inp.focus(), inp.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        return;
      }
      if (e.target.closest('[data-del-entry]')) {
        const id = e.target.closest('[data-eid]').dataset.eid;
        const ent = S.world.entries.find(x => x.id === id);
        if (await confirmDialog(`Delete "${ent.name || 'this entry'}" from the world bible?`, 'Delete', true)) {
          S.world.entries = S.world.entries.filter(x => x.id !== id);
          save('world'); renderers.world();
        }
      }
    });
  }

  /* ================= Story map editor ================= */
  function storyIndex() {
    const map = new Map();
    const st = S.story;
    (st.acts || []).forEach(a => { map.set(a.id, a); (a.chapters || []).forEach(c => { map.set(c.id, c); (c.hints || []).forEach(h => map.set(h.id, h)); }); });
    (st.sideStories || []).forEach(s => { map.set(s.id, s); (s.hints || []).forEach(h => map.set(h.id, h)); });
    return map;
  }

  const hintRows = (owner) => `<div class="hints">${(owner.hints || []).map(h => `
      <div class="hint" data-sid="${h.id}">
        ${area('Hint (what the people may notice)', 'data-sf="text"', h.text, 2)}
        ${area('How it leads to the finale (only for you)', 'data-sf="finale"', h.finale, 2)}
        <button class="btn ghost danger small" data-del="hint:${h.id}">Remove hint</button>
      </div>`).join('')}</div>
      <button class="btn soft small add" data-add-hint="${owner.id}">+ Add hint</button>`;

  renderers.story = () => {
    const st = S.story;
    const chapters = M.chapterList(st);
    const c = S.campaign;
    const status = id => c.done.includes(id) ? '<span class="tag done">done</span>' : (c.pos.chapterId === id && !c.finished) || (c.side && c.side.id === id) ? '<span class="tag now">now</span>' : '';
    const chapterCard = (ch, ai, ci) => card('ch-' + ch.id,
      `<span>Chapter ${ci + 1}: <b class="lbl-title">${esc(ch.title || 'Untitled')}</b></span>${status(ch.id)}`,
      `<div data-sid="${ch.id}">
        ${field('Title', 'data-sf="title"', ch.title)}
        ${area('Chapter goal', 'data-sf="goal"', ch.goal, 2)}
        ${area('Story beats, in order (one per line)', 'data-sf="beats" data-lines', (ch.beats || []).join('\n'), 4)}
       </div>
       <h4 class="sub">Hints toward the finale</h4>${hintRows(ch)}
       <div class="row-end"><button class="btn ghost small" data-move="chapter:${ch.id}:-1">↑</button><button class="btn ghost small" data-move="chapter:${ch.id}:1">↓</button><button class="btn ghost danger small" data-del="chapter:${ch.id}">Delete chapter</button></div>`, 'chapter');

    const acts = (st.acts || []).map((a, ai) => card('act-' + a.id,
      `<span>Act ${ai + 1}: <b class="lbl-title">${esc(a.title || 'Untitled')}</b></span>`,
      `<div data-sid="${a.id}">${field('Act title', 'data-sf="title"', a.title)}${area('Act summary', 'data-sf="summary"', a.summary, 2)}</div>
       <div class="chapters">${(a.chapters || []).map((ch, ci) => chapterCard(ch, ai, ci)).join('')}</div>
       <button class="btn soft small add" data-add-chapter="${a.id}">+ Add chapter</button>
       <div class="row-end"><button class="btn ghost small" data-move="act:${a.id}:-1">↑</button><button class="btn ghost small" data-move="act:${a.id}:1">↓</button><button class="btn ghost danger small" data-del="act:${a.id}">Delete act</button></div>`, 'act')).join('');

    const sides = (st.sideStories || []).map(s => card('side-' + s.id,
      `<span><b class="lbl-title">${esc(s.title || 'Untitled')}</b></span>${status(s.id)}`,
      `<div data-sid="${s.id}">
        ${field('Title', 'data-sf="title"', s.title)}
        <label class="field"><span>Unlocks after</span><select data-sf="unlockAfter"><option value="">From the start</option>${chapters.map(x => `<option value="${x.chapter.id}"${x.chapter.id === s.unlockAfter ? ' selected' : ''}>Act ${x.ai + 1} · Ch ${x.ci + 1}: ${esc(x.chapter.title)}</option>`).join('')}</select></label>
        ${area('Summary (the hook)', 'data-sf="summary"', s.summary, 2)}
        ${area('Story beats, in order (one per line)', 'data-sf="beats" data-lines', (s.beats || []).join('\n'), 3)}
       </div>
       <h4 class="sub">Hints toward the finale</h4>${hintRows(s)}
       <div class="row-end"><button class="btn ghost danger small" data-del="side:${s.id}">Delete side story</button></div>`, 'side')).join('');

    const allHints = [...chapters.flatMap(x => (x.chapter.hints || []).map(h => ({ h, where: `Act ${x.ai + 1} · Ch ${x.ci + 1}` }))),
      ...(st.sideStories || []).flatMap(s => (s.hints || []).map(h => ({ h, where: s.title })))];
    const threads = allHints.length ? allHints.map(({ h, where }) =>
      `<li><span class="th-where">${esc(where)}</span>${c.revealed.includes(h.id) ? '<span class="tag done">revealed</span>' : ''}<p>${esc(h.text)}</p><p class="th-fin">→ ${esc(h.finale || '…')}</p></li>`).join('')
      : '<li class="muted">No hints yet.</li>';

    $('#story-body').innerHTML = `
      ${card('finale', 'The finale <span class="tag secret">secret</span>', `<div data-sid="finale">
        <p class="note">Only for you. The narrator never sees this; it only gets the current chapter and the hints revealed so far, so it can't rush or spoil the ending.</p>
        ${field('Finale title', 'data-sf="title"', st.finale.title)}
        ${area('What happens in the finale', 'data-sf="notes"', st.finale.notes, 4)}</div>`, 'finale')}
      <h3 class="section-h">Main quest</h3>
      ${acts}
      <button class="btn soft add" data-add-act>+ Add act</button>
      <h3 class="section-h">Side stories</h3>
      ${sides}
      <button class="btn soft add" data-add-side>+ Add side story</button>
      <h3 class="section-h">Threads to the finale</h3>
      <ul class="threads card-flat">${threads}</ul>`;
    growAll($('#story-body'));
  };

  function bindStory() {
    const body = $('#story-body');
    body.addEventListener('input', e => {
      const t = e.target;
      if (t.tagName === 'TEXTAREA') autoGrow(t);
      if (!t.dataset.sf) return;
      const holder = t.closest('[data-sid]');
      const obj = holder.dataset.sid === 'finale' ? S.story.finale : storyIndex().get(holder.dataset.sid);
      if (!obj) return;
      obj[t.dataset.sf] = 'lines' in t.dataset ? t.value.split('\n').map(s => s.trim()).filter(Boolean) : t.value;
      if (t.dataset.sf === 'title') {
        const lbl = holder.closest('details') && $('.lbl-title', holder.closest('details').querySelector('summary'));
        if (lbl) lbl.textContent = t.value || 'Untitled';
      }
      save('story');
    });
    body.addEventListener('change', e => { if (e.target.dataset.sf === 'unlockAfter') save('story'); });
    body.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const st = S.story;
      if ('addAct' in b.dataset) {
        const a = { id: uid('a'), title: '', summary: '', chapters: [] };
        st.acts.push(a); openSet.add('act-' + a.id);
      } else if (b.dataset.addChapter) {
        const a = st.acts.find(x => x.id === b.dataset.addChapter);
        const ch = { id: uid('c'), title: '', goal: '', beats: [], hints: [] };
        a.chapters.push(ch); openSet.add('ch-' + ch.id);
      } else if ('addSide' in b.dataset) {
        const s = { id: uid('s'), title: '', unlockAfter: '', summary: '', beats: [], hints: [] };
        (st.sideStories = st.sideStories || []).push(s); openSet.add('side-' + s.id);
      } else if (b.dataset.addHint) {
        const owner = storyIndex().get(b.dataset.addHint);
        (owner.hints = owner.hints || []).push({ id: uid('h'), text: '', finale: '' });
      } else if (b.dataset.move) {
        const [kind, id, dir] = b.dataset.move.split(':');
        const arr = kind === 'act' ? st.acts : st.acts.find(a => a.chapters.some(c => c.id === id)).chapters;
        const i = arr.findIndex(x => x.id === id), j = i + Number(dir);
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
      } else if (b.dataset.del) {
        const [kind, id] = b.dataset.del.split(':');
        const names = { act: 'this act and all its chapters', chapter: 'this chapter', side: 'this side story', hint: 'this hint' };
        if (!await confirmDialog(`Delete ${names[kind]}?`, 'Delete', true)) return;
        if (kind === 'act') st.acts = st.acts.filter(a => a.id !== id);
        if (kind === 'chapter') st.acts.forEach(a => a.chapters = a.chapters.filter(c => c.id !== id));
        if (kind === 'side') st.sideStories = st.sideStories.filter(s => s.id !== id);
        if (kind === 'hint') [...st.acts.flatMap(a => a.chapters), ...(st.sideStories || [])].forEach(o => o.hints = (o.hints || []).filter(h => h.id !== id));
      } else return;
      save('story');
      renderers.story();
    });
  }

  /* ================= Play ================= */
  let busy = false, abortCtl = null, mode = 'free', lastBuilt = null, stick = true, feedLimit = 80;

  const MODES = {
    speak:   { icon: '❝', label: 'Speak',          ph: 'What do you say, and to whom?' },
    prayer:  { icon: '✧', label: 'Answer a prayer', ph: 'Whose prayer do you answer, and how?' },
    bless:   { icon: '✺', label: 'Bless',          ph: 'Who or what do you bless?' },
    punish:  { icon: 'ϟ', label: 'Punish',         ph: 'Who do you punish, and why?' },
    weather: { icon: '☁', label: 'Weather',        ph: 'What weather do you bring?' },
    free:    { icon: '✎', label: 'Free',           ph: 'Do anything a god can do…' },
  };
  const WEATHER = ['A warm golden sunrise', 'Gentle snowfall', 'A calm sea of clouds', 'A distant blizzard', 'Soft morning mist', 'A clear, starry night'];

  function repairPosition() {
    const c = S.campaign, list = M.chapterList(S.story);
    if (c.side && !M.findSide(S.story, c.side.id)) { c.side = null; c.soFar = c.mainSoFar || ''; }
    const next = list.find(x => !c.done.includes(x.chapter.id));
    if (c.finished && next) { c.finished = false; c.pos = { chapterId: next.chapter.id, beat: 0 }; }
    if (!c.finished && !M.findChapter(S.story, c.pos.chapterId)) {
      if (next) c.pos = { chapterId: next.chapter.id, beat: 0 };
      else if (list.length) c.finished = true;
    }
  }

  renderers.play = () => { repairPosition(); renderPlayHead(); renderFeed(); };

  /** Who waits for the god is read from the latest reply's own tag every time, never from a saved flag
   *  (flags saved by older versions could be stale). A god entry after the reply means it was answered. */
  function waitState() {
    const last = (S.campaign.log || []).at(-1);
    return last && last.role === 'narrator' ? M.awaitOf(last.text, S.world) : { awaiting: false, fits: [] };
  }

  function renderPlayHead() {
    const t = M.currentThread(S), c = S.campaign;
    const waiting = waitState().awaiting, act = $('#btn-act');
    act.classList.toggle('beckon', waiting);
    act.title = waiting ? 'Someone is waiting for your answer' : '';
    markFits();
    $('#ph-label').textContent = t ? t.label : c.finished ? 'Epilogue' : 'No chapters yet';
    $('#ph-title').textContent = t ? t.title : c.finished ? 'The story is complete' : 'Add one in Story';
    $('#faith-chip').innerHTML = faithBar(c.tracker.faith);
    $('#faith-chip').title = 'Faith: ' + c.tracker.mood;
    $('#weather-chip').textContent = c.city.weather;
    const beats = t ? M.beatsOf(t.obj) : [];
    $('#beat-dots').innerHTML = beats.map((_, i) => `<i class="${i < t.beat ? 'done' : i === t.beat ? 'now' : ''}"></i>`).join('');
  }

  function formatNarr(text) {
    return String(text).split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p =>
      '<p>' + esc(p).replace(/\n/g, '<br>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/(&quot;|“)(.+?)(&quot;|”)/g, '<span class="say">“$2”</span>') + '</p>').join('');
  }

  function entryHTML(e, isLastNarr) {
    if (e.role === 'god') {
      if (e.kind === 'continue') return `<div class="msg cont" data-id="${e.id}"><span>time flows on</span></div>`;
      if (e.kind === 'begin') return `<div class="msg cont" data-id="${e.id}"><span>the story begins</span></div>`;
      const m = MODES[e.mode] || MODES.free;
      return `<div class="msg god" data-id="${e.id}"><div class="god-lbl"><span class="gi">${m.icon}</span>You · ${esc(M.ACTION_LABELS[e.mode] || 'Act')}</div><p>${esc(e.text)}</p></div>`;
    }
    if (e.role === 'narrator') {
      return `<article class="msg narr" data-id="${e.id}"><div class="narr-text">${formatNarr(M.visibleText(e.text))}</div>${e.changes && e.changes.length ? `<div class="ripples">${e.changes.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}${turnTools(isLastNarr)}</article>`;
    }
    if (e.role === 'marker') return `<div class="marker"><span>${esc(e.text)}</span>${e.sub ? `<b>${esc(e.sub)}</b>` : ''}</div>`;
    return '';
  }
  /* ================= Read aloud (built-in Web Speech API, or ElevenLabs) ================= */
  const ELEVEN_VOICE = 'T2sZgOl8ol4kf4u6yM2z';
  const ELEVEN_MODEL = 'eleven_flash_v2_5';   // character voices: ElevenLabs' fastest model, half the price per character
  const ELEVEN_NARRATOR_MODEL = 'eleven_v4';  // narrator default: the most natural narration, twice Flash's price
  const ELEVEN_MODELS = { eleven_v4: 'Eleven v4', eleven_flash_v2_5: 'Flash v2.5' };
  const PARAGRAPH_PAUSE = 0.55;               // seconds of quiet between paragraphs
  const ELEVEN_STABILITY = 0.65;              // steadier delivery: fewer stretched sounds and rushed words
  // Default ElevenLabs voices, picked from the voice library to match each character's profile.
  const CAST_VOICES = {
    narrator: ELEVEN_VOICE,
    sovereign: '4qGY1svUBZLI7l8Ei9WW',   // Eliza: elegant, graceful, never rushed
    brandt: 'V2bPluzT7MuirpucVAKH',      // Bill Adams: deep, wise, calm and commanding
    orlova: 'Te3lE8ImQx0Z8EfP7o5b',      // Jane Reader: confident, cosmopolitan, elegant
    dahl: 'e5WNhrdI30aXpS2RSGm1',        // Ian Cartwell: smooth, crisp, suspenseful
    voss: 'qSeXEcewz7tA0Q0qk9fH',        // Victoria: warm, relatable
    marsh: 'mkZwO4JCm0yEo6WmjZjA',       // Robert Forrest: speaks with passion
    novak: 'OtHu0lbpdNTqJVqaxDtR',       // Maven: low, controlled, measured
    weiss: '63HwSGwGI716FVqV1q2K',       // Connery: tense, nervy
    ellis: 'QgAHZCKeKxsZTcp84rgh',       // Hollie Sue: expressive, warm, witty
    hale: 'TWUKKXAylkYxxlPe4gx0',        // Armando: young, realistic, slightly hoarse
    vega: 'T720RsqorTx4ZZWohrNN',        // Katie: authentic, expressive, natural
    raman: 'ogwqBH5bbF03DSbNiRNN',       // Savvy: warm, grounded, never performed
    haddad: 'kqVT88a5QfII1HNAEPTJ',      // Declan Sage: deep, measured, gravitas
    tanaka: 'w2CTE3MYza6FgBnETYNT',      // Kimberly: warm, calm, clear
    hoffmann: 'wa4sQVgbDDzUDEzJwch3',    // Eryn: strong, commanding
    whitaker: 'VU16byTywsWv5JpI8rbc',    // Ash: magnetic, hard to read
    male: 'iP95p4xoKVk53GoZ742B',        // Chris: natural, down to earth
    female: '0IdiDzv8s1u4MJX5rxvj',      // Dawn: neutral, clear adult
  };
  const castRoles = () => [
    ['narrator', 'Narrator', 'Everything that isn\u2019t dialogue'],
    ...Voices.CAST.map(c => { const m = c.name.match(/^(.*?)(?: \((.*)\))?$/); return [c.id, m[1].replace(/^the /, 'The '), m[2] || 'Throne of Solwyn']; }),
    ['male', 'Default man', 'Minor characters and citizens'],
    ['female', 'Default woman', 'Minor characters and citizens'],
  ];
  const Voice = (() => {
    const synth = () => window.speechSynthesis;
    const supported = () => !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
    const opts = () => ({ uri: '', rate: 1, pitch: 1, engine: 'browser', elevenVoice: ELEVEN_VOICE, stability: ELEVEN_STABILITY, narratorModel: ELEVEN_NARRATOR_MODEL, cast: {}, ...(S.settings.voice || {}) });
    // The narrator uses the chosen model; character voices stay on Flash v2.5.
    const modelFor = role => role === 'narrator' && ELEVEN_MODELS[opts().narratorModel] ? opts().narratorModel : role === 'narrator' ? ELEVEN_NARRATOR_MODEL : ELEVEN_MODEL;
    const stability = () => { const v = Number(opts().stability); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : ELEVEN_STABILITY; };
    const castOf = role => (opts().cast || {})[role] || {};
    const roleGender = role => role === 'female' ? 'f' : role === 'male' ? 'm' : ((Voices.CAST.find(c => c.id === role) || {}).g || '');
    // Built-in voice for a role: its own pick, else the narrator's voice, a little higher or lower.
    function builtInFor(role) {
      const o = opts(), own = find(role === 'narrator' ? o.uri : castOf(role).uri);
      if (own) return { voice: own, mul: 1 };
      const g = role === 'narrator' ? '' : roleGender(role);
      return { voice: find(o.uri), mul: g === 'f' ? 1.12 : g === 'm' ? 0.88 : 1 };
    }
    function elevenFor(role) {
      const own = String(castOf(role).eleven || '').trim();
      if (own) return own;
      if (role === 'narrator') return String(opts().elevenVoice || ELEVEN_VOICE).trim();
      return CAST_VOICES[role] || elevenFor('narrator');
    }
    let current = null, token = 0;
    let audio = null, audioUrl = '', speechUnlocked = false;

    function list() { try { return Array.from(synth().getVoices() || []); } catch { return []; } }
    function find(uri) { return uri ? list().find(v => v.voiceURI === uri) || null : null; }
    // Sentence-sized pieces: some browsers cut long speech short.
    function chunks(text) {
      const parts = String(text).replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]+["'”’)]*\s*|[^.!?…]+$/g) || [String(text)];
      const out = []; let cur = '';
      parts.forEach(p => { if (cur && (cur + p).length > 220) { out.push(cur.trim()); cur = ''; } cur += p; });
      if (cur.trim()) out.push(cur.trim());
      return out;
    }
    // on: true (playing), 'loading' (audio on its way) or false.
    function mark(btn, on) {
      if (!btn) return;
      const loading = on === 'loading';
      btn.classList.toggle('speaking', !!on);
      btn.classList.toggle('loading', loading);
      btn.setAttribute('aria-pressed', String(!!on));
      btn.setAttribute('aria-busy', String(loading));
      const label = $('span', btn);
      if (label) label.textContent = loading ? 'Loading' : on ? 'Stop' : (btn.dataset.idle || 'Listen');
    }
    let settle = null;   // ends the clip that is playing, when stopped
    function stop() {
      token++;
      if (current) mark(current.btn, false);
      current = null;
      if (audio) { audio.onended = audio.onerror = null; try { audio.pause(); } catch {} }
      if (settle) { const s = settle; settle = null; s(false); }
      // Only cancel speech that is actually running: iPhone browsers drop a line spoken right after a cancel.
      try { const sy = synth(); if (sy.speaking || sy.pending) sy.cancel(); } catch {}
    }
    // One voice for a whole text: previews from the big voice list (uri given), or plain text.
    function speak(text, btn, id, uri) {
      if (uri !== undefined) return speakPlanBuiltIn([{ text, role: 'narrator' }], btn, id, uri);
      return speakPlan([{ text, role: 'narrator' }], btn, id);
    }
    // A plan is [{ text, role }]: narration in the narrator's voice, each line in its speaker's.
    function speakPlan(plan, btn, id) {
      return opts().engine === 'eleven' ? speakPlanEleven(plan, btn, id) : speakPlanBuiltIn(plan, btn, id);
    }
    function speakPlanBuiltIn(plan, btn, id, uri) {
      if (!supported()) { toast('Read-aloud is not available in this browser.', 'error'); stop(); return; }
      const wasBusy = (() => { try { return synth().speaking || synth().pending; } catch { return false; } })();
      stop();
      const my = token, o = opts();
      current = { btn, id, my };
      mark(btn, true);
      const done = () => { if (token === my) { if (current) mark(current.btn, false); current = null; } };
      const go = () => {
        if (token !== my) return;
        try { synth().resume(); } catch {}
        const utts = [];
        plan.forEach(unit => {
          const b = uri !== undefined ? { voice: find(uri), mul: 1 } : builtInFor(unit.role);
          chunks(unit.text).forEach(t => {
            const u = new window.SpeechSynthesisUtterance(t);
            if (b.voice) { try { u.voice = b.voice; } catch {} u.lang = b.voice.lang; }
            u.rate = Number(o.rate) || 1; u.pitch = Math.min(2, (Number(o.pitch) || 1) * b.mul);
            u.onerror = e => { if (e && e.error !== 'interrupted' && e.error !== 'canceled') done(); };
            utts.push(u);
          });
        });
        if (!utts.length) return done();
        utts[utts.length - 1].onend = done;
        utts.forEach(u => synth().speak(u));
      };
      // iPhone browsers can drop speech queued right after a cancel; the first tap always speaks at once.
      if (wasBusy) setTimeout(go, 80); else go();
    }
    // Read a narrator reply with character voices. Unclear lines may need the small AI check first.
    function speakEntry(entry, btn, id) {
      const got = Speakers.forEntry(entry);
      const run = res => speakPlan(Voices.readingPlan(res, S.world), btn, id);
      if (!got.wait) return run(got.res);   // starts right away, inside the tap
      stop();
      // The speaker check needs a moment: start the players now, inside the tap, then play later.
      if (opts().engine === 'eleven') primeAudio();
      unlockSpeech();
      const my = token;
      current = { btn, id, my };
      mark(btn, 'loading');
      got.wait.then(res => { if (token === my) run(res); });
    }
    // After the feed is redrawn, show which reply is still being read.
    function remark() {
      if (!current || !current.id) return;
      const b = $(`#feed .msg[data-id="${current.id}"] [data-speak]`);
      if (b) { current.btn = b; mark(b, true); }
    }
    const isCurrent = id => !!(current && id && current.id === id);

    /* ----- ElevenLabs: called straight from the browser, key sent only to api.elevenlabs.io ----- */
    const elevenKey = () => ((S.settings.apiKeys || {}).elevenlabs || '').trim();
    // iPhone browsers only let audio play from a tap: start a silent clip on the tap itself,
    // so the same player may play the real audio once it arrives.
    // 0.05 s of 16-bit, 22 kHz silence: a format every phone decodes.
    function silentWav() {
      const rate = 22050, n = 1103, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
      const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      w(36, 'data'); v.setUint32(40, n * 2, true);
      let bin = ''; new Uint8Array(b).forEach(x => { bin += String.fromCharCode(x); });
      return 'data:audio/wav;base64,' + btoa(bin);
    }
    // Start the one shared player inside the tap itself, with a short silent clip. iPhone browsers
    // then let the same player play the real audio once it has loaded.
    let silent = '', primed = Promise.resolve();
    function primeAudio() {
      if (!audio) {
        audio = document.createElement('audio');
        audio.preload = 'auto'; audio.hidden = true;
        audio.setAttribute('playsinline', ''); audio.setAttribute('webkit-playsinline', '');
        document.body.appendChild(audio);
      }
      if (!silent) silent = silentWav();
      audio.onended = audio.onerror = audio.onplaying = null;
      try {
        audio.muted = false;
        audio.src = silent;
        const p = audio.play();
        primed = p && p.then ? p.then(() => {}, () => {}) : Promise.resolve();
      } catch { primed = Promise.resolve(); }
    }
    // Same for the built-in voice, in case ElevenLabs fails and we fall back after the tap.
    function unlockSpeech() {
      if (speechUnlocked || !supported()) return;
      speechUnlocked = true;
      try { const u = new window.SpeechSynthesisUtterance(' '); u.volume = 0; synth().speak(u); } catch {}
    }
    const hash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
    const cacheKey = (text, vid, stab, model = ELEVEN_MODEL) => 'tts:' + hash(vid + '|' + model + '|s' + stab + '|' + text) + '.' + text.length.toString(36);
    const mem = new Map();
    // One time: drop saved audio after a voice or setting change, so it is made again.
    (async () => {
      const flag = CFG.dbName + ':tts-cleared-v3';
      if (localStorage.getItem(flag)) return;
      try {
        const idx = (await Store.get('ttsIndex')) || [];
        const out = { ttsIndex: [] };
        idx.forEach(k => { out[k] = null; });
        await Store.setMany(out);
        localStorage.setItem(flag, '1');
      } catch {}
    })();
    // One time: drop the saved audio of characters whose default voice changed (the rest stays).
    async function forget(oldVoices, flag) {
      if (localStorage.getItem(flag)) return;
      try {
        const stab = stability(), drop = new Set();
        const texts = role => [PREVIEW_TEXT, ...S.campaign.log.filter(e => e.role === 'narrator' && e.text).flatMap(e => Voices.readingPlan(Speakers.local(e), S.world).filter(u => u.role === role).map(u => u.text))];
        Object.entries(oldVoices).forEach(([role, vids]) => texts(role).forEach(t => vids.forEach(v => drop.add(cacheKey(t, v, stab)))));
        const idx = (await Store.get('ttsIndex')) || [];
        const gone = idx.filter(k => drop.has(k));
        const out = { ttsIndex: idx.filter(k => !drop.has(k)) };
        gone.forEach(k => { out[k] = null; mem.delete(k); });
        await Store.setMany(out);
        localStorage.setItem(flag, '1');
      } catch {}
    }
    // Settings → Clear saved audio: delete every saved clip.
    async function clearAudio() {
      stop();
      mem.clear();
      await indexing;
      // Every saved clip, including any the index lost track of.
      const all = new Set([...((await Store.get('ttsIndex')) || []), ...(Store.keys ? await Store.keys('tts:') : [])]);
      const out = { ttsIndex: [] };
      all.forEach(k => { out[k] = null; });
      await Store.setMany(out);
      return all.size;
    }
    async function cached(k) {
      if (mem.has(k)) return mem.get(k);
      try { const v = await Store.get(k); if (v instanceof ArrayBuffer && v.byteLength) { mem.set(k, v); return v; } } catch {}
      return null;
    }
    // Index updates take turns, so clips fetched at the same time never overwrite each other's entry.
    let indexing = Promise.resolve();
    function keep(k, buf) {
      mem.set(k, buf);
      indexing = indexing.then(() => keepNow(k, buf));
      return indexing;
    }
    async function keepNow(k, buf) {
      try {
        const idx = ((await Store.get('ttsIndex')) || []).filter(x => x !== k);
        idx.push(k);
        const drop = idx.splice(0, Math.max(0, idx.length - 80));   // keep the 80 most recent clips
        const out = { [k]: buf, ttsIndex: idx };
        drop.forEach(x => { out[x] = null; mem.delete(x); });
        await Store.setMany(out);
      } catch {}
    }
    async function elevenProblem(res) {
      let d = {};
      try { const j = await res.json(); d = j.detail || j || {}; if (typeof d === 'string') d = { message: d }; } catch {}
      const s = String(d.status || d.code || '').toLowerCase(), m = String(d.message || '').trim().replace(/\.$/, '');
      if (/quota|credit/.test(s) || /quota|not enough credits|credits? (are|is)? ?(remaining|left)/i.test(m)) return 'out of credits';
      if (/invalid_api_key|api_key/.test(s) || (res.status === 401 && !m)) return 'the API key was not accepted';
      if (res.status === 404 || /voice_not_found/.test(s)) return 'voice ID not found';
      if (res.status === 429) return 'too busy right now, try again in a moment';
      return (m || 'error ' + res.status).slice(0, 160);
    }
    async function elevenAudio(text, vid, key, model = ELEVEN_MODEL) {
      const stab = stability();
      const k = cacheKey(text, vid, stab, model);
      const hit = await cached(k);
      if (hit) return hit;
      const ask = st => fetch('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(vid) + '?output_format=mp3_44100_64', {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: model, voice_settings: { stability: st } }),
      });
      let res;
      try { res = await ask(stab); } catch { throw new Error('could not reach ElevenLabs'); }
      if (!res.ok && model !== ELEVEN_MODEL && (res.status === 400 || res.status === 422)) {
        // Some newer models only take a few stability steps: a refused request costs nothing, so try the nearest one.
        const why = await elevenProblem(res), near = [0, 0.5, 1].reduce((a, b) => Math.abs(b - stab) < Math.abs(a - stab) ? b : a);
        if (!/stabil/i.test(why) || near === stab) throw new Error(why);
        try { res = await ask(near); } catch { throw new Error('could not reach ElevenLabs'); }
      }
      if (!res.ok) throw new Error(await elevenProblem(res));
      const buf = await res.arrayBuffer();
      if (!buf.byteLength) throw new Error('no audio came back');
      usageStamp = 0;
      await keep(k, buf);
      return buf;
    }
    function fallBack(reason, plan, btn, id) {
      if (supported()) { toast('ElevenLabs: ' + reason + '. Using the built-in voice.', '', 4200); speakPlanBuiltIn(plan.map(({ text, role }) => ({ text, role })), btn, id); }
      else { toast('ElevenLabs: ' + reason + '.', 'error', 4200); stop(); }
    }
    // How much silence a clip ends with, so the next voice can start as soon as the words end.
    // Measured once per clip; a small margin keeps the fade of the last word.
    const tails = new WeakMap();
    async function tailSilence(buf) {
      if (tails.has(buf)) return tails.get(buf);
      let tail = 0;
      try {
        const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (AC) {
          const ctx = new AC(1, 1, 22050);
          const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf.slice(0), res, rej); if (p && p.then) p.then(res, rej); });
          const d = ab.getChannelData(0);
          let last = -1;
          for (let i = d.length - 1; i >= 0; i--) if (Math.abs(d[i]) > 0.008) { last = i; break; }
          if (last >= 0) tail = (d.length - 1 - last) / ab.sampleRate - 0.08;
          if (tail < 0.05) tail = 0;
        }
      } catch { tail = 0; }
      tails.set(buf, tail);
      return tail;
    }
    async function playBuf(buf, my, onStart) {
      const tailP = tailSilence(buf);
      // Let the silent start from the tap finish first, so the player counts as started by the tap.
      await Promise.race([primed, new Promise(r => setTimeout(r, 1500))]);
      if (token !== my) return false;
      return new Promise(resolve => {
        let early = 0, tail = 0, done = false;
        const finish = ok => {
          if (done) return;
          done = true; clearTimeout(early);
          if (settle === finish) settle = null;
          audio.onended = audio.onerror = audio.onplaying = null;
          resolve(ok);
        };
        settle = finish;
        // Hand over when the words end, skipping only the clip's trailing silence.
        const schedule = () => {
          clearTimeout(early);
          const d = audio.duration;
          if (!tail || !isFinite(d) || !d || audio.paused) return;
          const left = (d - tail - audio.currentTime) / (audio.playbackRate || 1);
          early = setTimeout(() => finish(true), Math.max(0, left * 1000));
        };
        tailP.then(t => { tail = t; schedule(); });
        audio.onplaying = () => { onStart(); schedule(); };
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        audioUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
        const rate = Number(opts().rate) || 1;
        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);
        audio.src = audioUrl;
        audio.defaultPlaybackRate = rate; audio.playbackRate = rate;
        audio.preservesPitch = audio.webkitPreservesPitch = true;
        const p = audio.play();
        if (p && p.then) p.then(onStart, () => finish(false));
      });
    }
    // Each piece is fetched once (a few ahead of time) and saved, then played in order.
    async function speakPlanEleven(plan, btn, id) {
      stop();
      const key = elevenKey();
      if (!key) return fallBack('no API key yet (add it in Settings)', plan, btn, id);
      primeAudio(); unlockSpeech();   // inside the tap, before any loading
      const my = token;
      current = { btn, id, my };
      mark(btn, 'loading');
      const started = () => { if (token === my && btn.classList.contains('loading')) mark(btn, true); };
      // Words with two readings (live, read, wind...) are fixed for the audio only: inline IPA on Eleven v4, a respelling on Flash.
      const jobs = plan.map(u => { const model = modelFor(u.role); return { text: Voices.pronounce(u.text, model === 'eleven_v4'), role: u.role, pause: !!u.pause, vid: elevenFor(u.role), model }; });
      const get = i => { const j = jobs[i]; if (j && !j.p) { j.p = elevenAudio(j.text, j.vid, key, j.model); j.p.catch(() => {}); } };
      for (let i = 0; i < jobs.length; i++) {
        get(i); get(i + 1); get(i + 2);
        let buf;
        try { buf = await jobs[i].p; } catch (err) { if (token === my) fallBack(err.message || 'something went wrong', jobs.slice(i), btn, id); return; }
        if (token !== my) return;
        // A short, natural pause before each new paragraph.
        if (i > 0 && jobs[i].pause) { await new Promise(r => setTimeout(r, PARAGRAPH_PAUSE * 1000 / (Number(opts().rate) || 1))); if (token !== my) return; }
        const ok = await playBuf(buf, my, started);
        if (token !== my) return;
        if (!ok) { fallBack('could not play the audio', jobs.slice(i), btn, id); return; }
      }
      if (token === my) { mark(btn, false); current = null; }
    }
    // Characters left on the plan (free to ask; needs the key's "User" read permission).
    let usageStamp = 0, usageFor = '', usageMsg = '';
    async function usage(force) {
      const key = elevenKey();
      if (!key) return '';
      if (!force && usageFor === key && Date.now() - usageStamp < 30000) return usageMsg;
      usageFor = key; usageStamp = Date.now();
      try {
        const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key } });
        if (!r.ok) { usageMsg = 'Characters left: unavailable (' + (await elevenProblem(r)) + ').'; return usageMsg; }
        const d = await r.json(), left = Math.max(0, (d.character_limit || 0) - (d.character_count || 0));
        const reset = d.next_character_count_reset_unix ? ' Resets ' + new Date(d.next_character_count_reset_unix * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + '.' : '';
        usageMsg = `${left.toLocaleString()} of ${(d.character_limit || 0).toLocaleString()} characters left on your ${d.tier ? d.tier + ' ' : ''}plan.${reset}`;
      } catch { usageMsg = 'Characters left: could not reach ElevenLabs.'; }
      return usageMsg;
    }
    // What each model costs on this account, in credits per character (free to ask).
    let ratesFor = '', ratesMsg = null;
    async function modelRates() {
      const key = elevenKey();
      if (!key) return null;
      if (ratesFor === key && ratesMsg) return ratesMsg;
      try {
        const r = await fetch('https://api.elevenlabs.io/v1/models', { headers: { 'xi-api-key': key } });
        if (!r.ok) return null;
        const list = await r.json(), out = {};
        (Array.isArray(list) ? list : []).forEach(m => { if (ELEVEN_MODELS[m.model_id] && m.model_rates && Number.isFinite(Number(m.model_rates.character_cost_multiplier))) out[m.model_id] = Number(m.model_rates.character_cost_multiplier) * (Number(m.model_rates.cost_discount_multiplier) || 1); });
        if (!Object.keys(out).length) return null;
        ratesFor = key; ratesMsg = out;
        return out;
      } catch { return null; }
    }
    return { supported, list, speak, speakPlan, speakEntry, stop, remark, isCurrent, usage, elevenFor, forget, tailSilence, clearAudio, modelRates };
  })();

  /* Who speaks each line of a reply (see js/voices.js). Lines the page cannot confirm get one
     small AI check, only when needed; its answer is saved with the reply. */
  // Default voices replaced since saved audio was made: [role]: old voice IDs.
  const REPLACED_VOICES = { dahl: ['WtFpVTQlSmPhgfIPa9QC'], ellis: ['QzgYVYSNBgksoEWDkpKt'], vega: ['RdxFXB4xnfjN5mIkMJKp'], raman: ['u74c2nEBhaSThKmcGmib'], tanaka: ['VrUPKj92idNr4XrmO032'] };

  const Speakers = (() => {
    const pending = new Map();
    const sig = t => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + '.' + t.length; };
    const checked = e => !!(e.speakerCheck && e.speakerCheck.sig === sig(e.text));
    function local(entry) {
      const res = Voices.resolve(entry.text, S.world);
      if (res.unsure.length && checked(entry)) Voices.applyCheck(res, entry.speakerCheck.answers, S.world);
      return res;
    }
    const needsCheck = (entry, res) => res.unsure.length > 0 && !checked(entry);
    function check(entry) {
      if (pending.has(entry.id)) return pending.get(entry.id);
      const p = (async () => {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
        try {
          const res = Voices.resolve(entry.text, S.world);
          const out = await AI.chat({ settings: { ...S.settings, temperature: 0 }, messages: Voices.checkMessages(res, S.world), maxTokens: 200, purpose: 'speakers', signal: ctl.signal });
          entry.speakerCheck = { sig: sig(entry.text), answers: Voices.parseAnswer(out) };
          save('campaign');
        } catch { /* unconfirmed lines stay in the narrator's voice */ }
        finally { clearTimeout(t); pending.delete(entry.id); }
        return local(entry);
      })();
      pending.set(entry.id, p);
      return p;
    }
    function forEntry(entry) { const res = local(entry); return needsCheck(entry, res) ? { res, wait: check(entry) } : { res }; }
    function afterReply(entry) { const res = local(entry); if (needsCheck(entry, res)) check(entry); }
    return { forEntry, afterReply, check, local };
  })();

  const lastTools = () => `<button class="btn ghost small" data-retry>↻ Retry</button><button class="btn ghost small" data-undo>⤺ Undo turn</button>`;
  const copyTool = () => `<button class="btn ghost small" data-copy aria-label="Copy this response"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg><span>Copy</span></button>`;
  const speakTool = () => (Voice.supported() || window.Audio) ? `<button class="btn ghost small" data-speak aria-pressed="false" aria-label="Read this response aloud"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a7.8 7.8 0 0 1 0 11"/></svg><span>Listen</span></button>` : '';
  const turnTools = isLast => `<div class="turn-tools">${isLast ? lastTools() : ''}${copyTool()}${speakTool()}</div>`;

  // Copy that works on phones: the Clipboard API first, then the older select-and-copy way.
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch {}
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }

  function renderFeed() {
    const feed = $('#feed'), log = S.campaign.log;
    if (!log.length) {
      const t = M.currentThread(S);
      feed.innerHTML = `<div class="intro card-flat"><div class="intro-glyph">✦</div><h2>${esc(S.world.city || 'The city')} awaits</h2>
        <p>${esc(S.world.cityDesc || '')}</p><p class="muted">${t ? esc(t.label + ' — ' + t.title) : ''}</p>
        <button class="btn primary" data-begin>Begin the story</button></div>`;
      return;
    }
    const lastNarr = log.map(e => e.role).lastIndexOf('narrator');
    const start = Math.max(0, log.length - feedLimit);
    feed.innerHTML = (start > 0 ? '<button class="btn ghost small more" data-more>Show earlier</button>' : '') +
      log.slice(start).map((e, i) => entryHTML(e, start + i === lastNarr && !busy)).join('');
    stick = true;
    scrollFeed(true);
    Voice.remark();
  }

  function scrollFeed(force) {
    const f = $('#feed');
    if (force || stick) f.scrollTop = f.scrollHeight;
  }

  /* Text that flows in gracefully: new characters are appended in small
     fading spans at a steady pace, then swapped for formatted text. */
  class Flow {
    constructor(el, animate) { this.el = el; this.animate = animate; this.target = ''; this.shown = ''; this.p = null; this.breaks = 0; this.raf = 0; this.waiters = []; }
    set(text) {
      this.target = text;
      if (!this.animate) { this.el.innerHTML = formatNarr(text); this.shown = text; scrollFeed(); return; }
      if (!text.startsWith(this.shown)) { this.el.innerHTML = ''; this.p = null; this.shown = ''; this.breaks = 0; }
      if (!this.raf) this.raf = requestAnimationFrame(this.tick);
    }
    tick = () => {
      this.raf = 0;
      const backlog = this.target.length - this.shown.length;
      if (backlog <= 0) { this.waiters.splice(0).forEach(f => f()); return; }
      const n = Math.min(backlog, Math.max(2, Math.ceil(backlog / 16)));
      const chunk = this.target.substr(this.shown.length, n);
      this.shown += chunk;
      for (const part of chunk.split(/(\n)/)) {
        if (!part) continue;
        if (part === '\n') { this.breaks++; continue; }
        if (!this.p || this.breaks >= 2) { this.p = document.createElement('p'); this.el.appendChild(this.p); }
        else if (this.breaks === 1) this.p.appendChild(document.createElement('br'));
        this.breaks = 0;
        const s = document.createElement('span');
        s.className = 'fl';
        s.textContent = part;
        this.p.appendChild(s);
      }
      scrollFeed();
      this.raf = requestAnimationFrame(this.tick);
    };
    settle() {
      if (!this.animate || this.shown === this.target || document.hidden) return Promise.resolve();
      return new Promise(r => { this.waiters.push(r); if (!this.raf) this.raf = requestAnimationFrame(this.tick); setTimeout(r, 8000); });
    }
  }

  function setBusy(v, label) {
    busy = v;
    $('#screen-play').classList.toggle('busy', v);
    updateContinue();
    $('#btn-send').disabled = v;
    $('#busy-pill').textContent = label || '';
    $('#busy-pill').classList.toggle('show', !!(v && label));
  }

  // Continue doubles as Stop while the narrator is writing.
  function updateContinue() {
    const canStop = busy && !!abortCtl, b = $('#btn-continue');
    b.disabled = busy && !canStop;
    b.classList.toggle('stopping', canStop);
    $('#continue-label').textContent = canStop ? 'Stop' : 'Continue';
  }

  // While someone waits for the god, the action chips that fit the moment glow too (at most two).
  function markFits() {
    const w = waitState(), fits = w.awaiting ? w.fits.slice(0, 2) : [];
    $$('#action-chips [data-mode]').forEach(b => b.classList.toggle('fit', fits.includes(b.dataset.mode)));
    if (fits.length && $('#act-panel').classList.contains('open')) showFits();
  }
  // Scroll the chip row so the glowing chips are in view (the best fit if both can't be).
  function showFits() {
    const row = $('#action-chips'), lit = $$('.chip.fit', row);
    if (!lit.length) return;
    const r = row.getBoundingClientRect(), pad = 8;
    const left = Math.min(...lit.map(b => b.getBoundingClientRect().left)) - r.left + row.scrollLeft;
    let right = Math.max(...lit.map(b => b.getBoundingClientRect().right)) - r.left + row.scrollLeft;
    if (right - left > r.width - pad * 2) right = lit[0].getBoundingClientRect().right - r.left + row.scrollLeft;
    let to = row.scrollLeft;
    if (left - pad < to) to = left - pad;
    else if (right + pad > to + r.width) to = right + pad - r.width;
    if (to !== row.scrollLeft) row.scrollTo({ left: Math.max(0, to), behavior: document.body.classList.contains('light-motion') ? 'auto' : 'smooth' });
  }
  function clearFits() {
    S.campaign.awaitFit = [];
    $$('#action-chips .chip.fit').forEach(b => b.classList.remove('fit'));
  }

  // The god's actions live in a panel that slides up from the dock.
  function setActOpen(open) {
    const p = $('#act-panel'), b = $('#btn-act');
    if (p.classList.contains('open') === open) return;
    p.classList.toggle('open', open);
    p.inert = !open;
    b.setAttribute('aria-expanded', String(open));
    if (open) showFits();
    if (!open && document.activeElement && p.contains(document.activeElement)) document.activeElement.blur();
  }

  function snapshot() { const { log, ...rest } = S.campaign; return JSON.stringify(rest); }

  /** One full turn: god entry → prompt → streamed narration → memory updates. */
  async function takeTurn(godEntry, opts = {}) {
    if (busy) return;
    repairPosition();
    const c = S.campaign;
    const before = snapshot();
    const pending = { ...godEntry, id: godEntry.id || uid('g'), role: 'god', at: Date.now() };
    const built = M.buildPrompt(S, pending, { rejected: opts.rejected });
    lastBuilt = { ...built, at: Date.now() };
    window.SOLWYN_DEBUG.lastPrompt = built;

    const thread = built.thread;
    if (pending.kind === 'action') { c.awaiting = false; $('#btn-act').classList.remove('beckon'); }
    if (pending.kind === 'action' || pending.kind === 'continue') clearFits();
    c.log.push(pending);
    c.turn++;
    if (current === 'play') {
      const feed = $('#feed');
      if (feed.querySelector('.intro')) feed.innerHTML = '';
      $$('.turn-tools [data-retry], .turn-tools [data-undo]', feed).forEach(x => x.remove());
      feed.insertAdjacentHTML('beforeend', entryHTML(pending));
    }
    const art = document.createElement('article');
    art.className = 'msg narr streaming';
    art.innerHTML = '<div class="narr-text"></div><div class="dots"><i></i><i></i><i></i></div>';
    $('#feed').appendChild(art);
    stick = true; scrollFeed(true);
    const flow = new Flow($('.narr-text', art), !reducedMotion());

    abortCtl = new AbortController();
    setBusy(true);
    let full = '';
    try {
      full = await AI.chat({
        settings: S.settings, messages: built.messages, signal: abortCtl.signal, purpose: 'narrate',
        demoContext: demoContext(pending, thread, built),
        onText: t => { art.classList.add('flowing'); flow.set(M.visibleText(t)); },
      });
    } catch (err) {
      abortCtl = null; updateContinue();
      const partial = err.code === 'ABORTED' && err.partial && M.visibleText(err.partial).length > 40;
      if (!partial) {
        // Roll back: remove the god entry and give the text back.
        Object.assign(c, JSON.parse(before)); c.log = c.log.filter(e => e.id !== pending.id);
        art.remove(); $(`[data-id="${pending.id}"]`)?.remove();
        if (pending.text) { $('#god-input').value = pending.text; setMode(pending.mode || 'free'); setActOpen(true); }
        setBusy(false);
        renderFeed();
        if (err.code !== 'ABORTED') toast(err.message, 'error', 6000);
        if (err.code === 'NO_KEY') setTimeout(() => go('settings'), 900);
        return;
      }
      full = err.partial;
      toast('Stopped. The partial reply was kept.');
    }
    abortCtl = null; updateContinue();
    setBusy(true);
    full = Voices.cleanReply(full);   // the narrator's own planning or a first draft never gets saved

    // Memory updates
    const entry = { id: uid('n'), role: 'narrator', text: full, at: Date.now(), before };
    c.log.push(entry);
    if (pending.mode === 'weather' && pending.text) c.city.weather = pending.text.slice(0, 60);
    const { beatDone, changes } = M.applyTags(S, full, thread);
    Speakers.afterReply(entry);
    const met = M.autoMeet(S, M.visibleText(full), thread);
    met.forEach(n => changes.push('Met ' + n));
    entry.changes = [...new Set(changes)].filter(x => x !== 'A hint was revealed');
    let threadDone = false;
    if (beatDone && thread) {
      const holder = thread.kind === 'side' ? c.side : c.pos;
      holder.beat = Math.min(holder.beat + 1, M.beatsOf(thread.obj).length);
      const n = M.beatsOf(thread.obj).length;
      threadDone = n > 0 && holder.beat >= n;
    }
    flush('campaign');

    await flow.settle();
    art.classList.remove('streaming', 'flowing');
    art.dataset.id = entry.id;
    art.innerHTML = entryHTML(entry, false).replace(/^<article[^>]*>|<\/article>$/g, '');
    renderPlayHead();
    scrollFeed();

    try {
      if (threadDone) await completeThread(thread);
      else await maybeCompact(thread);
    } finally {
      setBusy(false);
      if (current === 'play') {
        const last = $$('#feed .msg.narr').pop();
        const tools = last && $('.turn-tools', last);
        if (last && !tools) last.insertAdjacentHTML('beforeend', turnTools(true));
        else if (tools && !$('[data-retry]', tools)) tools.insertAdjacentHTML('afterbegin', lastTools());
      }
    }
  }

  function demoContext(pending, thread, built) {
    const chars = (built.lore || []).filter(e => e.type === 'character');
    const places = (built.lore || []).filter(e => e.type === 'place');
    const beats = thread ? M.beatsOf(thread.obj) : [];
    const hint = thread && (thread.obj.hints || []).find(h => !S.campaign.revealed.includes(h.id));
    return {
      city: S.world.city, character: chars[0] && chars[0].name, place: places[0] && places[0].name,
      beat: beats[thread ? thread.beat : 0], hintId: hint && hint.id,
      action: pending.kind === 'action' ? pending : null,
    };
  }

  /** Mid-chapter memory: fold older turns into a running summary when they grow too long. */
  async function maybeCompact(thread) {
    const c = S.campaign;
    const firstUnsum = (() => { for (let i = c.log.length - 1; i >= 0; i--) if (c.log[i].summarized) return i + 1; return 0; })();
    const open = c.log.slice(firstUnsum).filter(e => e.role !== 'marker');
    const chars = open.reduce((n, e) => n + (e.text || '').length, 0);
    const limit = (Number(S.settings.contextChars) || CFG.defaults.contextChars) * 0.4;
    if (chars < limit || open.length < 10) return;
    const fold = open.slice(0, open.length - 6);
    setBusy(true, '✧ remembering');
    try {
      const text = await AI.chat({ settings: S.settings, messages: M.summaryMessages(S, 'running', fold, thread ? thread.title : 'the story'), purpose: 'compact',
        demoContext: { city: S.world.city, threadTitle: thread && thread.title, recap: c.soFar } });
      c.soFar = M.visibleText(text);
      fold.forEach(e => e.summarized = true);
      flush('campaign');
    } catch (err) {
      console.warn('Compaction failed; will retry next turn', err);
    }
  }

  /** End of a chapter or side story: automatic summary, then move on. */
  async function completeThread(thread) {
    const c = S.campaign;
    setBusy(true, '✧ writing the chapter into memory');
    const open = c.log.filter(e => !e.summarized && e.role !== 'marker');
    const title = (thread.kind === 'side' ? 'Side story: ' : thread.label + ': ') + thread.title;
    let text;
    try {
      text = M.visibleText(await AI.chat({ settings: S.settings, messages: M.summaryMessages(S, 'chapter', open, title), purpose: 'summary',
        demoContext: { city: S.world.city, threadTitle: thread.title, recap: c.soFar || (open.filter(e => e.role === 'narrator').slice(-1)[0] || {}).text?.slice(0, 160) } }));
    } catch (err) {
      const lastNarr = open.filter(e => e.role === 'narrator').slice(-2).map(e => M.visibleText(e.text)).join(' ');
      text = ((c.soFar ? c.soFar + ' ' : '') + lastNarr).slice(0, 900);
      toast('Could not write the chapter summary; saved a short version instead. You can edit it in the Chronicle.', 'error', 6000);
    }
    c.summaries.push({ threadId: thread.id, title, text, at: Date.now() });
    // Keep the last two turns unsummarized for continuity across the break.
    const keep = new Set(open.slice(-2).map(e => e.id));
    open.forEach(e => { if (!keep.has(e.id)) e.summarized = true; });
    c.done.push(thread.id);
    const unlockedBefore = new Set(M.availableSides({ ...S, campaign: { ...c, done: c.done.slice(0, -1) } }).map(s => s.id));

    if (thread.kind === 'side') {
      c.side = null;
      c.soFar = c.mainSoFar || '';
      c.mainSoFar = '';
      c.log.push({ id: uid('m'), role: 'marker', text: 'Side story complete', sub: thread.title });
    } else {
      c.soFar = '';
      c.log.push({ id: uid('m'), role: 'marker', text: thread.label + ' complete', sub: thread.title });
      const list = M.chapterList(S.story);
      const next = list.find(x => !c.done.includes(x.chapter.id));
      if (next) {
        c.pos = { chapterId: next.chapter.id, beat: 0 };
        c.log.push({ id: uid('m'), role: 'marker', text: `Act ${next.ai + 1} · Chapter ${next.ci + 1}`, sub: next.chapter.title });
      } else {
        c.finished = true;
        c.log.push({ id: uid('m'), role: 'marker', text: 'The story is complete', sub: 'The city lives on' });
      }
    }
    M.availableSides(S).filter(s => !unlockedBefore.has(s.id)).forEach(s =>
      c.log.push({ id: uid('m'), role: 'marker', text: 'A side story is open', sub: s.title + ' — follow it from the Chronicle' }));
    await flush('campaign');
    if (current === 'play') { renderPlayHead(); renderFeed(); }
    toast('Chapter saved to memory.', 'success');
  }

  async function undoLastTurn(silent) {
    const c = S.campaign;
    let ni = -1;
    for (let i = c.log.length - 1; i >= 0; i--) if (c.log[i].role === 'narrator' && c.log[i].before) { ni = i; break; }
    if (ni < 0) return null;
    if (!silent && !await confirmDialog('Undo the last turn? Its effects on the chronicle are undone too.', 'Undo')) return null;
    const cut = ni > 0 && c.log[ni - 1].role === 'god' ? ni - 1 : ni;
    const god = c.log[cut].role === 'god' ? c.log[cut] : null;
    const log = c.log.slice(0, cut);
    log.forEach(e => { /* entries summarized later than the snapshot stay summarized; harmless */ });
    S.campaign = { ...JSON.parse(c.log[ni].before), log };
    await flush('campaign');
    renderers.play();
    return { ...(god || { kind: 'continue' }), rejected: c.log[ni].text };
  }

  function setMode(m) {
    mode = MODES[m] ? m : 'free';
    $$('#action-chips [data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    $('#god-input').placeholder = MODES[mode].ph;
    $('#weather-opts').classList.toggle('open', mode === 'weather');
  }

  function bindPlay() {
    $('#action-chips').innerHTML = Object.entries(MODES).map(([k, m]) => `<button class="chip" data-mode="${k}"><span>${m.icon}</span>${m.label}</button>`).join('');
    $('#weather-opts').innerHTML = WEATHER.map(w => `<button class="chip small" data-weather="${esc(w)}">${esc(w)}</button>`).join('');
    setMode('free');

    $('#action-chips').addEventListener('click', e => {
      const b = e.target.closest('[data-mode]');
      if (b) { setMode(b.dataset.mode === mode && mode !== 'free' ? 'free' : b.dataset.mode); $('#god-input').focus({ preventScroll: true }); }
    });
    $('#weather-opts').addEventListener('click', e => {
      const b = e.target.closest('[data-weather]');
      if (b) { $('#god-input').value = b.dataset.weather; autoGrow($('#god-input')); }
    });
    const input = $('#god-input');
    input.addEventListener('input', () => autoGrow(input));
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); }
    });
    $('#btn-send').addEventListener('click', send);
    $('#btn-continue').addEventListener('click', () => {
      if (busy) { if (abortCtl) abortCtl.abort(); return; }
      setActOpen(false);
      takeTurn({ kind: S.campaign.log.length ? 'continue' : 'begin' });
    });
    $('#btn-act').addEventListener('click', () => setActOpen(!$('#act-panel').classList.contains('open')));
    // Tapping anywhere outside the dock tucks the actions away again.
    document.addEventListener('pointerdown', e => {
      if ($('#act-panel').classList.contains('open') && !e.target.closest('#dock') && !e.target.closest('#modal, #toasts')) setActOpen(false);
    }, { passive: true });
    $('#btn-chronicle').addEventListener('click', () => openChronicle());
    $('#faith-chip').addEventListener('click', () => openChronicle('faith'));

    const feed = $('#feed');
    // The top card shrinks to a slim bar while reading, and grows back at the top.
    const scr = $('#screen-play'), head = $('.play-head');
    feed.addEventListener('scroll', () => {
      stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
      const st = feed.scrollTop, compact = scr.classList.contains('compact');
      if (!compact && st > 48) scr.classList.add('compact');
      else if (compact && st <= 4) scr.classList.remove('compact');
    }, { passive: true });
    // The story runs under the top card; these keep its soft fade lined up with the card's edge.
    const measureHead = () => {
      const h = head.offsetTop + head.offsetHeight;
      if (!h) return;
      scr.style.setProperty('--head-now', h + 'px');
      if (!scr.classList.contains('compact')) scr.style.setProperty('--head-full', h + 'px');
    };
    if (window.ResizeObserver) new ResizeObserver(measureHead).observe(head);
    measureHead();
    feed.addEventListener('click', async e => {
      if (e.target.closest('[data-begin]')) return takeTurn({ kind: 'begin' });
      const sp = e.target.closest('[data-speak]');
      if (sp) {
        const msg = sp.closest('.msg'), id = msg.dataset.id || '';
        const entry = S.campaign.log.find(x => x.id === id && x.role === 'narrator');
        if (Voice.isCurrent(id) || sp.classList.contains('speaking')) Voice.stop();
        else if (entry) Voice.speakEntry(entry, sp, id);
        else Voice.speak(($('.narr-text', msg) || {}).innerText || '', sp, id);
        return;
      }
      const cp = e.target.closest('[data-copy]');
      if (cp) {
        const text = ($('.narr-text', cp.closest('.msg')) || {}).innerText || '';
        if (text.trim() && await copyText(text.trim())) {
          const label = $('span', cp);
          cp.classList.add('copied'); label.textContent = 'Copied';
          clearTimeout(cp._t); cp._t = setTimeout(() => { cp.classList.remove('copied'); label.textContent = 'Copy'; }, 1600);
        } else toast('Could not copy. Press and hold the text to copy it instead.', 'error');
        return;
      }
      if (e.target.closest('[data-more]')) { feedLimit += 80; const h = feed.scrollHeight; renderFeed(); feed.scrollTop = feed.scrollHeight - h; return; }
      if (busy) return;
      if (e.target.closest('[data-undo]')) { const g = await undoLastTurn(); if (g && g.text) { input.value = g.text; setMode(g.mode); autoGrow(input); setActOpen(true); } return; }
      if (e.target.closest('[data-retry]')) { const g = await undoLastTurn(true); if (g) takeTurn({ kind: g.kind, mode: g.mode, text: g.text }, { rejected: g.rejected }); }
    });
  }

  function send() {
    if (busy) return;
    const input = $('#god-input');
    const text = input.value.trim();
    if (!text) {
      input.classList.remove('nudge'); void input.offsetWidth; input.classList.add('nudge');
      toast('Write what you do, or tap Continue to let the story move on.');
      return;
    }
    input.value = ''; autoGrow(input);
    const m = mode;
    setMode('free');
    setActOpen(false);
    takeTurn({ kind: 'action', mode: m, text });
  }

  /* ================= Chronicle (memory) sheet ================= */
  let chronTab = 'path';
  function openChronicle(tab) {
    if (tab) chronTab = tab;
    renderChronicle();
    $('#chronicle').classList.add('open');
    $('#sheet-overlay').classList.add('open');
  }
  function closeChronicle() {
    $('#chronicle').classList.remove('open');
    $('#sheet-overlay').classList.remove('open');
  }

  function renderChronicle() {
    const c = S.campaign, tr = c.tracker, t = M.currentThread(S);
    $$('#chron-tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === chronTab));
    const del = (list, i) => `<button class="x" data-del-item="${list}:${i}" aria-label="Remove">×</button>`;
    const empty = s => `<p class="muted small">${s}</p>`;
    let h = '';
    if (chronTab === 'path') {
      const beats = t ? M.beatsOf(t.obj) : [];
      const sides = M.availableSides(S);
      const allHints = [...M.chapterList(S.story).flatMap(x => x.chapter.hints || []), ...(S.story.sideStories || []).flatMap(s => s.hints || [])];
      h = `<h4>${t ? esc(t.label) + ' — ' + esc(t.title) : c.finished ? 'The story is complete' : 'No chapter'}</h4>
        <ol class="beats">${beats.map((b, i) => `<li class="${i < t.beat ? 'done' : i === t.beat ? 'now' : ''}">${esc(b)}</li>`).join('')}</ol>
        ${t ? `<button class="btn soft small" data-finish>Finish this ${t.kind === 'side' ? 'side story' : 'chapter'} now</button>` : ''}
        ${c.side ? '<button class="btn ghost small" data-leave-side>Pause side story, back to main quest</button>' : ''}
        <h4>Side stories</h4>
        ${sides.length ? sides.map(s => `<div class="side-row"><div><b>${esc(s.title)}</b><p class="small muted">${esc(s.summary)}</p></div>${c.side && c.side.id === s.id ? '<span class="tag now">now</span>' : c.side ? '' : `<button class="btn soft small" data-follow="${s.id}">Follow</button>`}</div>`).join('') : empty('None open yet. They unlock as chapters finish.')}
        <h4>Clues revealed</h4>
        ${c.revealed.length ? '<ul class="plain">' + c.revealed.map(id => allHints.find(x => x.id === id)).filter(Boolean).map(x => `<li>${esc(x.text)}</li>`).join('') + '</ul>' : empty('None yet.')}
        <h4>This part so far <small class="muted">(running summary)</small></h4>
        <textarea class="mem" data-edit="soFar" rows="3" placeholder="Filled in automatically when a chapter grows long.">${esc(c.soFar)}</textarea>
        <h4>Story so far <small class="muted">(chapter summaries, editable)</small></h4>
        ${c.summaries.length ? c.summaries.map((s, i) => `<div class="sum"><div class="sum-h"><b>${esc(s.title)}</b>${del('summaries', i)}</div><textarea class="mem" data-edit="summary:${i}" rows="3">${esc(s.text)}</textarea></div>`).join('') : empty('A summary is written automatically at the end of each chapter.')}
        <div class="danger-zone"><button class="btn ghost danger small" data-restart>Start the story over</button></div>`;
    } else if (chronTab === 'people') {
      h = `<h4>Characters met</h4>${tr.met.length ? '<ul class="items">' + tr.met.map((m, i) => `<li><div><b>${esc(m.name)}</b>${m.note ? ' — ' + esc(m.note) : ''}<small>${esc(m.where || '')}</small></div>${del('met', i)}</li>`).join('') + '</ul>' : empty('Nobody yet.')}
        <h4>The fallen</h4>${tr.deaths.length ? '<ul class="items">' + tr.deaths.map((d, i) => `<li><div><b>${esc(d.name)}</b>${d.how ? ' — ' + esc(d.how) : ''}<small>${esc(d.where || '')}</small></div>${del('deaths', i)}</li>`).join('') + '</ul>' : empty('No deaths. May it stay that way.')}`;
    } else if (chronTab === 'promises') {
      h = `<h4>Promises</h4>${tr.promises.length ? '<ul class="items">' + tr.promises.map((p, i) => `<li><div>${esc(p.text)}</div><select data-promise="${i}">${['open', 'kept', 'broken'].map(s => `<option${s === p.status ? ' selected' : ''}>${s}</option>`).join('')}</select>${del('promises', i)}</li>`).join('') + '</ul>' : empty('No promises yet. The narrator records them when you make one.')}
        <form class="add-row" data-add="promises"><input placeholder="Add a promise by hand" maxlength="200"><button class="btn soft small">Add</button></form>`;
    } else if (chronTab === 'city') {
      h = `<h4>Weather</h4><input class="mem" data-edit="weather" value="${esc(c.city.weather)}">
        <h4>Lasting changes</h4>${tr.changes.length ? '<ul class="items">' + tr.changes.map((x, i) => `<li><div>${esc(x.text)}<small>${esc(x.where || '')}</small></div>${del('changes', i)}</li>`).join('') + '</ul>' : empty('The city is as it was.')}
        <form class="add-row" data-add="changes"><input placeholder="Add a change by hand" maxlength="200"><button class="btn soft small">Add</button></form>`;
    } else if (chronTab === 'faith') {
      h = `<div class="faith-big">${faithBar(tr.faith)}</div>
        <h4>How the people feel about you</h4><input class="mem" data-edit="mood" value="${esc(tr.mood)}">
        <h4>Recent shifts</h4>${tr.faithLog.length ? '<ul class="items">' + tr.faithLog.slice().reverse().slice(0, 30).map(f => `<li><div><b class="${f.delta > 0 ? 'up' : 'down'}">${f.delta > 0 ? '+' : ''}${f.delta}</b> ${esc(f.reason || '')}</div></li>`).join('') + '</ul>' : empty('Nothing yet.')}`;
    } else if (chronTab === 'memory') {
      const b = lastBuilt;
      h = `<p class="small muted">What the narrator was sent on the last turn. Limit: ${(Number(S.settings.contextChars)).toLocaleString()} characters (change it in Settings).</p>
        ${b ? `<div class="meter"><i style="width:${Math.min(100, b.total / b.budget * 100)}%"></i></div>
        <p class="small">${b.total.toLocaleString()} of ${b.budget.toLocaleString()} characters</p>
        <ul class="items">${b.report.map(r => `<li><div><b>${esc(r.name)}</b><small>${r.dropped ? 'left out (no room)' : r.chars.toLocaleString() + ' chars' + (r.trimmed ? ' · trimmed' : '')}</small></div></li>`).join('')}</ul>
        <p class="small">Lore pulled in: ${b.lore.length ? b.lore.map(e => esc(e.name)).join(', ') : 'none'}</p>
        <details class="raw"><summary>View the full prompt</summary><pre>${esc(b.messages.map(m => `── ${m.role.toUpperCase()} ──\n${m.content}`).join('\n\n'))}</pre></details>`
        : empty('Play a turn first.')}
        <button class="btn soft small" data-preview>Preview the next prompt</button>`;
    }
    $('#chron-body').innerHTML = h;
    growAll($('#chron-body'));
  }

  function bindChronicle() {
    $('#sheet-overlay').addEventListener('click', closeChronicle);
    $('#chron-close').addEventListener('click', closeChronicle);
    $('#chron-tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (b) { chronTab = b.dataset.tab; renderChronicle(); $('#chron-body').scrollTop = 0; }
    });
    const body = $('#chron-body');
    body.addEventListener('input', e => {
      const t = e.target, c = S.campaign;
      if (t.tagName === 'TEXTAREA') autoGrow(t);
      const k = t.dataset.edit;
      if (!k) return;
      if (k === 'soFar') c.soFar = t.value;
      else if (k === 'weather') c.city.weather = t.value;
      else if (k === 'mood') c.tracker.mood = t.value;
      else if (k.startsWith('summary:')) c.summaries[+k.split(':')[1]].text = t.value;
      save('campaign');
      if (current === 'play') renderPlayHead();
    });
    body.addEventListener('change', e => {
      if (e.target.dataset.promise) { S.campaign.tracker.promises[+e.target.dataset.promise].status = e.target.value; save('campaign'); }
    });
    body.addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target, v = $('input', f).value.trim();
      if (!v) return;
      const c = S.campaign;
      if (f.dataset.add === 'promises') c.tracker.promises.push({ text: v, status: 'open', turn: c.turn });
      if (f.dataset.add === 'changes') c.tracker.changes.push({ text: v, where: 'added by hand', turn: c.turn });
      save('campaign'); renderChronicle();
    });
    body.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const c = S.campaign;
      if (b.dataset.delItem) {
        const [list, i] = b.dataset.delItem.split(':');
        (list === 'summaries' ? c.summaries : c.tracker[list]).splice(+i, 1);
        save('campaign'); renderChronicle(); return;
      }
      if (busy && (b.dataset.follow || 'finish' in b.dataset || 'leaveSide' in b.dataset || 'restart' in b.dataset)) { toast('Wait for the narrator to finish.'); return; }
      if (b.dataset.follow) {
        const s = M.findSide(S.story, b.dataset.follow);
        c.mainSoFar = c.soFar; c.soFar = '';
        c.side = { id: s.id, beat: 0 };
        c.log.push({ id: uid('m'), role: 'marker', text: 'Side story', sub: s.title });
        await flush('campaign'); closeChronicle(); go('play'); renderers.play();
        toast('Tap Continue to begin the side story.');
      } else if ('leaveSide' in b.dataset) {
        const s = M.findSide(S.story, c.side.id);
        c.side = null; c.soFar = c.mainSoFar || ''; c.mainSoFar = '';
        c.log.push({ id: uid('m'), role: 'marker', text: 'Back to the main quest', sub: s ? s.title + ' is paused' : '' });
        await flush('campaign'); renderChronicle(); renderers.play();
      } else if ('finish' in b.dataset) {
        const t = M.currentThread(S);
        if (!t || !await confirmDialog(`Close "${t.title}" now and write its summary?`, 'Finish')) return;
        closeChronicle();
        setBusy(true);
        try { await completeThread(t); } finally { setBusy(false); }
      } else if ('restart' in b.dataset) {
        if (!await confirmDialog('Start the story over? Progress, chronicle and story log are erased. Your world and story map stay.', 'Start over', true)) return;
        S.campaign = M.newCampaign(S.story);
        await flush('campaign'); closeChronicle(); renderers.play();
      } else if ('preview' in b.dataset) {
        const built = M.buildPrompt(S, { kind: 'continue' });
        lastBuilt = { ...built, at: Date.now() };
        renderChronicle();
      }
    });
  }

  /* ================= Settings ================= */
  renderers.settings = () => {
    const s = S.settings;
    const sel = $('#set-provider');
    sel.innerHTML = Object.entries(CFG.providers).map(([k, p]) => `<option value="${k}"${k === s.provider ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    renderProviderFields();
    $('#set-temp').value = s.temperature;
    $('#set-temp-v').textContent = Number(s.temperature).toFixed(2);
    $('#set-ctx').value = s.contextChars;
    $('#set-ctx-v').textContent = `${Number(s.contextChars).toLocaleString()} chars ≈ ${Math.round(s.contextChars / 4).toLocaleString()} tokens`;
    $$('[data-len]').forEach(b => b.classList.toggle('on', b.dataset.len === s.replyLength));
    $$('[data-motion]').forEach(b => b.classList.toggle('on', b.dataset.motion === s.motion));
    renderVoices();
    const last = Number(localStorage.getItem(CFG.dbName + ':last-backup') || 0);
    $('#last-backup').textContent = last ? 'Last backup: ' + new Date(last).toLocaleString() : 'No backup made yet.';
  };

  const PREVIEW_TEXT = 'By the will of the One Above, the city wakes above the clouds.';
  function renderVoices() {
    const ok = Voice.supported();
    const v = { uri: '', rate: 1, pitch: 1, engine: 'browser', elevenVoice: ELEVEN_VOICE, ...(S.settings.voice || {}) };
    const eleven = v.engine === 'eleven';
    $$('[data-engine]').forEach(b => b.classList.toggle('on', b.dataset.engine === v.engine));
    $('#eleven-fields').hidden = !eleven;
    if (eleven) {
      const k = $('#set-eleven-key'), key = (S.settings.apiKeys || {}).elevenlabs || '';
      if (k.value !== key && document.activeElement !== k) k.value = key;
      refreshUsage();
      const st = v.stability ?? ELEVEN_STABILITY;
      $('#set-stability').value = st; $('#set-stability-v').textContent = Number(st).toFixed(2);
      const nm = ELEVEN_MODELS[v.narratorModel] ? v.narratorModel : ELEVEN_NARRATOR_MODEL;
      $$('[data-eleven-model]').forEach(b => b.classList.toggle('on', b.dataset.elevenModel === nm));
      refreshModelCost();
    }
    $('#voice-note').textContent = eleven
      ? 'Tap Listen under any reply to hear it. Each reply\u2019s audio is saved after its first play, so replaying it costs nothing.'
      : ok ? 'Tap Listen under any reply to hear it. Uses the voices built into your device, free and offline.' : 'Built-in voices are not available in this browser.';
    $('#voice-controls').hidden = !ok && !eleven;
    $('#voice-pick-field').hidden = eleven || !ok;
    $('#pitch-field').hidden = eleven;
    $('#set-rate').value = v.rate; $('#set-rate-v').textContent = Number(v.rate).toFixed(2) + '×';
    renderCast(v, eleven, ok);
    if (!ok) return;
    $('#set-pitch').value = v.pitch; $('#set-pitch-v').textContent = Number(v.pitch).toFixed(2);
    const lang = (navigator.language || 'en').slice(0, 2).toLowerCase();
    const voices = Voice.list().sort((a, b) => ((b.lang || '').toLowerCase().startsWith(lang) - (a.lang || '').toLowerCase().startsWith(lang)) || (a.lang || '').localeCompare(b.lang || '') || a.name.localeCompare(b.name));
    const chosen = voices.find(x => x.voiceURI === v.uri);
    $('#voice-current').textContent = chosen ? chosen.name : 'Device default';
    const row = (uri, name, sub) => `<div class="voice-row${uri === (chosen ? v.uri : '') ? ' on' : ''}"><button class="voice-pick" type="button" role="option" aria-selected="${uri === (chosen ? v.uri : '')}" data-voice="${esc(uri)}"><span><b>${esc(name)}</b><small>${esc(sub)}</small></span></button><button class="btn ghost small" type="button" data-preview="${esc(uri)}" data-idle="Preview"><span>Preview</span></button></div>`;
    $('#voice-list').innerHTML = row('', 'Device default', 'Whatever your device picks') +
      (voices.length ? voices.map(x => row(x.voiceURI, x.name, (x.lang || '') + (x.localService === false ? ' · online' : '') + (x.default ? ' · default' : ''))).join('')
        : '<p class="note" style="padding:8px 12px;margin:0">No voices found yet. Your device may still be loading them.</p>');
  }

  // Settings → Character voices: one row per role, a voice picker for the chosen engine, and Preview.
  function renderCast(v, eleven, ok) {
    const list = $('#cast-list');
    $('#cast-field').hidden = !eleven && !ok;
    if (list.contains(document.activeElement) && document.activeElement.matches('input')) return;
    const voices = ok ? Voice.list() : [];
    const cast = v.cast || {};
    list.innerHTML = castRoles().map(([role, name, sub]) => {
      let pick;
      if (eleven) {
        const val = (cast[role] && cast[role].eleven) || (role === 'narrator' ? v.elevenVoice || ELEVEN_VOICE : CAST_VOICES[role]);
        pick = `<input type="text" data-cast-eleven="${role}" value="${esc(val)}" autocomplete="off" spellcheck="false" aria-label="${esc(name)} voice ID">`;
      } else {
        const cur = role === 'narrator' ? v.uri : (cast[role] && cast[role].uri) || '';
        pick = `<select data-cast-uri="${role}" aria-label="${esc(name)} voice"><option value="">${role === 'narrator' ? 'Device default' : 'Narrator\u2019s voice, ' + (role === 'female' || (Voices.CAST.find(c => c.id === role) || {}).g === 'f' ? 'higher' : 'lower')}</option>${voices.map(x => `<option value="${esc(x.voiceURI)}"${x.voiceURI === cur ? ' selected' : ''}>${esc(x.name)} (${esc(x.lang || '')})</option>`).join('')}</select>`;
      }
      return `<div class="cast-row" data-role="${role}"><div class="cast-who"><b>${esc(name)}</b><small>${esc(sub)}</small></div>${pick}<button class="btn ghost small" type="button" data-cast-preview="${role}" data-idle="Preview"><span>Preview</span></button></div>`;
    }).join('');
  }

  // The narrator model's price next to the setting: list prices, then this account's own rates.
  const MODEL_COST = 'Eleven v4 sounds the most natural and costs twice as much per character as Flash v2.5 ($0.08 vs $0.04 per 1,000 characters through the API). Character voices stay on Flash v2.5.';
  async function refreshModelCost() {
    const el = $('#eleven-model-cost');
    el.textContent = MODEL_COST;
    const r = await Voice.modelRates();
    if (!r || r.eleven_v4 == null || r.eleven_flash_v2_5 == null) return;
    const n = x => (Math.round(x * 100) / 100).toString(), per = x => n(x) + (x === 1 ? ' credit' : ' credits');
    el.textContent = `On your account: Eleven v4 uses ${per(r.eleven_v4)} per character, Flash v2.5 uses ${per(r.eleven_flash_v2_5)}${r.eleven_flash_v2_5 > 0 ? ' (' + n(r.eleven_v4 / r.eleven_flash_v2_5) + '\u00d7)' : ''}. Character voices stay on Flash v2.5.`;
  }
  async function refreshUsage(force) {
    const el = $('#eleven-usage');
    if (!(S.settings.apiKeys || {}).elevenlabs) { el.textContent = 'Add your key to see how many characters you have left.'; return; }
    const msg = await Voice.usage(force);
    if (msg) el.textContent = msg;
  }

  function renderProviderFields() {
    const s = S.settings, p = CFG.providers[s.provider];
    const isDemo = s.provider === 'demo';
    $('#key-field').hidden = isDemo;
    $('#model-field').hidden = isDemo;
    $('#demo-note').hidden = !isDemo;
    $('#key-label').textContent = `${p.name} API key`;
    $('#set-key').placeholder = p.keyHint;
    $('#set-key').value = s.apiKeys[s.provider] || '';
    $('#set-model').value = s.models[s.provider] || p.models[0] || '';
    $('#model-list').innerHTML = p.models.map(m => `<option value="${esc(m)}">`).join('');
  }

  function bindSettings() {
    const s = () => S.settings;
    const voice = () => (s().voice = { uri: '', rate: 1, pitch: 1, ...(s().voice || {}) });
    $('#voice-list').addEventListener('click', e => {
      const pv = e.target.closest('[data-preview]');
      if (pv) { if (pv.classList.contains('speaking')) Voice.stop(); else Voice.speak(PREVIEW_TEXT, pv, '', pv.dataset.preview); return; }
      const pick = e.target.closest('[data-voice]');
      if (pick) { voice().uri = pick.dataset.voice; save('settings', 0); renderVoices(); }
    });
    $$('[data-engine]').forEach(b => b.addEventListener('click', () => { Voice.stop(); voice().engine = b.dataset.engine; save('settings', 0); renderVoices(); }));
    let usageTimer = 0;
    $('#set-eleven-key').addEventListener('input', e => {
      s().apiKeys.elevenlabs = e.target.value.trim(); save('settings');
      clearTimeout(usageTimer); usageTimer = setTimeout(() => { refreshUsage(true); refreshModelCost(); }, 700);
    });
    $('#clear-audio').addEventListener('click', async () => {
      if (!confirm('Delete all saved audio? Replies will be made again, using ElevenLabs credits, the next time you play them.')) return;
      try { const n = await Voice.clearAudio(); toast(n ? 'Saved audio cleared.' : 'No saved audio to clear.', 'success'); }
      catch { toast('Could not clear the saved audio.', 'error'); }
    });
    $$('[data-eleven-model]').forEach(b => b.addEventListener('click', () => { Voice.stop(); voice().narratorModel = b.dataset.elevenModel; save('settings', 0); renderVoices(); }));
    $('#set-stability').addEventListener('input', e => { voice().stability = Number(e.target.value); $('#set-stability-v').textContent = voice().stability.toFixed(2); save('settings'); });
    $('#eleven-eye').addEventListener('click', () => { const k = $('#set-eleven-key'); k.type = k.type === 'password' ? 'text' : 'password'; });
    const castSet = (role, k, val) => { const c = voice().cast = { ...(voice().cast || {}) }; c[role] = { ...(c[role] || {}), [k]: val }; if (!val) delete c[role][k]; };
    $('#cast-list').addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.castEleven) { castSet(t.dataset.castEleven, 'eleven', t.value.trim()); save('settings'); }
    });
    $('#cast-list').addEventListener('focusout', e => {
      const t = e.target, role = t.dataset && t.dataset.castEleven;
      if (role && !t.value.trim()) t.value = role === 'narrator' ? voice().elevenVoice || ELEVEN_VOICE : CAST_VOICES[role];
    });
    $('#cast-list').addEventListener('change', e => {
      const t = e.target, role = t.dataset.castUri;
      if (!role) return;
      if (role === 'narrator') { voice().uri = t.value; save('settings', 0); renderVoices(); }
      else { castSet(role, 'uri', t.value); save('settings', 0); }
    });
    $('#cast-list').addEventListener('click', e => {
      const b = e.target.closest('[data-cast-preview]');
      if (!b) return;
      if (b.classList.contains('speaking')) Voice.stop();
      else Voice.speakPlan([{ text: PREVIEW_TEXT, role: b.dataset.castPreview }], b, '');
    });
    $('#set-rate').addEventListener('input', e => { voice().rate = Number(e.target.value); $('#set-rate-v').textContent = voice().rate.toFixed(2) + '×'; save('settings'); });
    $('#set-pitch').addEventListener('input', e => { voice().pitch = Number(e.target.value); $('#set-pitch-v').textContent = voice().pitch.toFixed(2); save('settings'); });
    // Voices often load a moment after the page does (and iPhones may never announce it).
    if (Voice.supported()) {
      const refresh = () => { if (current === 'settings') renderVoices(); };
      try { window.speechSynthesis.addEventListener('voiceschanged', refresh); } catch {}
      let tries = 0; const poll = setInterval(() => { tries++; if (Voice.list().length || tries > 20) { clearInterval(poll); refresh(); } }, 500);
    }
    $('#set-provider').addEventListener('change', e => { s().provider = e.target.value; renderProviderFields(); save('settings', 0); });
    $('#set-key').addEventListener('input', e => { s().apiKeys[s().provider] = e.target.value.trim(); save('settings'); });
    $('#set-model').addEventListener('input', e => { s().models[s().provider] = e.target.value.trim(); save('settings'); });
    $('#key-eye').addEventListener('click', () => { const k = $('#set-key'); k.type = k.type === 'password' ? 'text' : 'password'; });
    $('#set-temp').addEventListener('input', e => { s().temperature = Number(e.target.value); $('#set-temp-v').textContent = s().temperature.toFixed(2); save('settings'); });
    $('#set-ctx').addEventListener('input', e => { s().contextChars = Number(e.target.value); renderers.settings(); save('settings'); });
    $('#screen-settings').addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.len) { s().replyLength = b.dataset.len; save('settings', 0); renderers.settings(); }
      else if (b.dataset.motion) { s().motion = b.dataset.motion; save('settings', 0); applyMotion(); renderers.settings(); }
      else if (b.id === 'btn-export') exportBackup();
      else if (b.id === 'btn-import') $('#import-file').click();
      else if (b.id === 'btn-reset-world') {
        if (await confirmDialog('Replace your world bible with the sample world?', 'Replace', true)) { S.world = clone(window.SOLWYN_SAMPLE.world); await flush('world'); toast('World reset to the sample.'); }
      } else if (b.id === 'btn-reset-story') {
        if (await confirmDialog('Replace your story map with the sample story? Your story progress will also restart.', 'Replace', true)) {
          S.story = clone(window.SOLWYN_SAMPLE.story); S.campaign = M.newCampaign(S.story);
          await Promise.all([flush('story'), flush('campaign')]); toast('Story map reset to the sample.');
        }
      } else if (b.id === 'btn-wipe') {
        if (await confirmDialog('Erase EVERYTHING saved by this site in this browser, including your API keys? Make a backup first.', 'Erase all', true)) {
          await Store.clear(); location.hash = ''; location.reload();
        }
      }
    });
    $('#import-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importBackup(f); });
  }

  /* ================= Backups ================= */
  async function exportBackup() {
    flushAll();
    const { apiKeys, ...safeSettings } = S.settings;
    const data = { app: 'solwyn', version: 1, exportedAt: new Date().toISOString(), title: CFG.title,
      world: S.world, story: S.story, campaign: S.campaign, settings: safeSettings };
    const json = JSON.stringify(data, null, 2);
    const name = `solwyn-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const mark = () => { localStorage.setItem(CFG.dbName + ':last-backup', Date.now()); renderers.settings(); };
    // Mobile browsers (Opera GX, iOS) often ignore downloads; use the share sheet when possible.
    try {
      const file = new File([json], name, { type: 'application/json' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Solwyn backup' });
        mark(); toast('Backup ready. Choose "Save to Files".', 'success');
        return;
      }
    } catch (err) { if (err && err.name === 'AbortError') return; }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    mark(); toast('Backup downloaded.', 'success');
  }

  async function importBackup(file) {
    try {
      const data = JSON.parse(await file.text());
      if (!data || data.app !== 'solwyn' || !data.world || !Array.isArray(data.world.entries) || !data.story || !Array.isArray(data.story.acts)) {
        throw new Error('This is not a Solwyn backup file.');
      }
      if (!await confirmDialog('Import this backup? It replaces your current world, story map and progress. Your API keys are kept.', 'Import', true)) return;
      S.world = data.world;
      S.story = { finale: { title: '', notes: '' }, sideStories: [], ...data.story };
      S.campaign = data.campaign && Array.isArray(data.campaign.log) ? data.campaign : M.newCampaign(S.story);
      if (data.settings) S.settings = { ...S.settings, ...data.settings, apiKeys: S.settings.apiKeys, models: { ...S.settings.models, ...(data.settings.models || {}) } };
      await Store.setMany({ world: S.world, story: S.story, campaign: S.campaign, settings: S.settings });
      applyMotion();
      renderers[current] && renderers[current]();
      toast('Backup imported.', 'success');
    } catch (err) {
      toast('Import failed: ' + err.message, 'error', 6000);
    }
  }

  /* ================= Boot ================= */
  window.SOLWYN_DEBUG = { lastPrompt: null };
  window.SOLWYN = { S, go, takeTurn, Voice };
  init().catch(err => { console.error(err); document.body.innerHTML = `<p style="padding:2rem;color:#fff">Could not start: ${esc(err.message)}</p>`; });
})();
