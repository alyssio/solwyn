/* ============================================================
   Solwyn — lore sync
   When the built-in sample world / story map is updated, merge the
   new version into a game in progress without touching progress:
   - fields the player never edited take the new sample's text
   - fields the player edited keep the player's version
   - things the player added are kept; the campaign is never reset
   "Edited" is judged against the sample version the game last synced
   with (stored as loreBase). Games from before lore sync have no
   loreBase, so js/lore-history.js lists fingerprints of every earlier
   sample version: a value found there counts as unedited.
   ============================================================ */
window.LoreSync = (() => {
  const W_FIELDS = ['region', 'planet', 'regionDesc', 'city', 'cityDesc', 'playerGod', 'tone'];
  const W_LISTS = ['rules', 'values', 'never'];
  const E_FIELDS = ['type', 'name', 'aliases', 'summary', 'details'];
  const F_FIELDS = ['title', 'notes'];
  const A_FIELDS = ['title', 'summary'];
  const C_FIELDS = ['title', 'goal', 'beats'];
  const S_FIELDS = ['title', 'summary', 'unlockAfter', 'beats'];
  const H_FIELDS = ['text', 'finale'];

  const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  const str = v => typeof v === 'string' ? v : JSON.stringify(v === undefined ? null : v);
  const same = (a, b) => str(a) === str(b);
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  const key = (path, v) => fnv(path + '\u0000' + str(v));
  const versionOf = sample => fnv(JSON.stringify(sample));

  /** Every (path, value) leaf of a world + story: used for history fingerprints. */
  function leaves(world, story) {
    const out = [], hints = (list) => (list || []).forEach(h => H_FIELDS.forEach(f => out.push([`s.h.${h.id}.${f}`, h[f]])));
    W_FIELDS.forEach(f => out.push(['w.' + f, world[f]]));
    W_LISTS.forEach(f => (world[f] || []).forEach(x => out.push([`w.${f}[]`, x])));
    (world.entries || []).forEach(e => E_FIELDS.forEach(f => out.push([`w.e.${e.id}.${f}`, e[f]])));
    F_FIELDS.forEach(f => out.push(['s.f.' + f, (story.finale || {})[f]]));
    (story.acts || []).forEach(a => {
      A_FIELDS.forEach(f => out.push([`s.a.${a.id}.${f}`, a[f]]));
      (a.chapters || []).forEach(c => { C_FIELDS.forEach(f => out.push([`s.c.${c.id}.${f}`, c[f]])); hints(c.hints); });
    });
    (story.sideStories || []).forEach(s => { S_FIELDS.forEach(f => out.push([`s.s.${s.id}.${f}`, s[f]])); hints(s.hints); });
    return out;
  }
  const fingerprints = (world, story) => [...new Set(leaves(world, story).map(([p, v]) => key(p, v)))];

  /**
   * user: { world, story, campaign }   next: the new sample { world, story }
   * base: the sample the game last synced with ({ world, story }) or null
   * Returns { world, story, campaign, changed }.
   */
  function merge(user, next, base, history) {
    const hist = new Set(history || []);
    const hasBase = !!(base && base.world && base.story);
    const unedited = (path, uv, bv) => hasBase ? same(uv, bv) : hist.has(key(path, uv));
    const pick = (path, uv, nv, bv) => (uv === undefined || unedited(path, uv, bv)) ? clone(nv) : uv;

    function fields(prefix, u, n, b, list) {
      const r = { ...u };
      list.forEach(f => { const v = pick(prefix + f, u[f], n[f], b ? b[f] : undefined); if (v === undefined) delete r[f]; else r[f] = v; });
      return r;
    }
    const allUnedited = (prefix, u, b, list) => list.every(f => unedited(prefix + f, u[f], b ? b[f] : undefined));

    function list(path, u, n, b) {
      u = u || []; n = n || []; b = b || [];
      const fromSample = x => hasBase ? b.includes(x) : hist.has(key(path, x));
      const out = n.filter(x => !(hasBase && b.includes(x) && !u.includes(x)));   // keep the player's removals
      u.forEach(x => { if (!fromSample(x) && !out.includes(x)) out.push(x); });   // keep the player's additions and edits
      return out;
    }

    /** Merge two id-keyed lists. mergeItem(u, n, b) merges one item; removable(u, b) says if a
        player copy of an item the new sample dropped can go (untouched and not in use). */
    function byId(u, n, b, mergeItem, removable) {
      u = u || []; n = n || [];
      const um = new Map(u.map(x => [x.id, x])), nm = new Map(n.map(x => [x.id, x])), bm = new Map((b || []).map(x => [x.id, x]));
      const out = [];
      n.forEach(ni => {
        const ui = um.get(ni.id);
        if (ui) out.push(mergeItem(ui, ni, bm.get(ni.id)));
        else if (!(hasBase && bm.has(ni.id))) out.push(clone(ni));               // new in the sample (not deleted by the player)
      });
      u.forEach(ui => {
        if (nm.has(ui.id)) return;
        const bi = bm.get(ui.id);
        const fromSample = hasBase ? !!bi : true;
        if (!(fromSample && removable(ui, bi))) out.push(ui);                    // player-made or still needed: keep
      });
      return out;
    }

    const inUse = new Set([user.campaign && user.campaign.pos && user.campaign.pos.chapterId,
      user.campaign && user.campaign.side && user.campaign.side.id].filter(Boolean));

    const hintMerge = (u, n, b) => fields(`s.h.${n.id}.`, u, n, b, H_FIELDS);
    const hintGone = (u, b) => allUnedited(`s.h.${u.id}.`, u, b, H_FIELDS);
    const hintsOf = (u, n, b) => byId(u.hints, n.hints, b && b.hints, hintMerge, hintGone);

    // World
    const uw = user.world || {}, nw = next.world, bw = hasBase ? base.world : null;
    const world = fields('w.', uw, nw, bw, W_FIELDS);
    W_LISTS.forEach(f => { world[f] = list(`w.${f}[]`, uw[f], nw[f], bw && bw[f]); });
    world.entries = byId(uw.entries, nw.entries, bw && bw.entries,
      (u, n, b) => fields(`w.e.${n.id}.`, u, n, b, E_FIELDS),
      (u, b) => allUnedited(`w.e.${u.id}.`, u, b, E_FIELDS));

    // Story map
    const us = user.story || {}, ns = next.story, bs = hasBase ? base.story : null;
    const story = { ...us };
    story.finale = fields('s.f.', us.finale || {}, ns.finale || {}, bs && bs.finale, F_FIELDS);
    const chapterMerge = (u, n, b) => { const r = fields(`s.c.${n.id}.`, u, n, b, C_FIELDS); r.hints = hintsOf(u, n, b); return r; };
    const chapterGone = (u, b) => !inUse.has(u.id) && allUnedited(`s.c.${u.id}.`, u, b, C_FIELDS) && (u.hints || []).every(h => hintGone(h, b && (b.hints || []).find(x => x.id === h.id)));
    story.acts = byId(us.acts, ns.acts, bs && bs.acts,
      (u, n, b) => { const r = fields(`s.a.${n.id}.`, u, n, b, A_FIELDS); r.chapters = byId(u.chapters, n.chapters, b && b.chapters, chapterMerge, chapterGone); return r; },
      (u, b) => allUnedited(`s.a.${u.id}.`, u, b, A_FIELDS) && (u.chapters || []).every(c => chapterGone(c, b && (b.chapters || []).find(x => x.id === c.id))));
    story.sideStories = byId(us.sideStories, ns.sideStories, bs && bs.sideStories,
      (u, n, b) => { const r = fields(`s.s.${n.id}.`, u, n, b, S_FIELDS); r.hints = hintsOf(u, n, b); return r; },
      (u, b) => !inUse.has(u.id) && allUnedited(`s.s.${u.id}.`, u, b, S_FIELDS));

    // Progress is never reset: only keep the place inside a chapter valid if its beats changed.
    const campaign = clone(user.campaign);
    if (campaign) {
      const beatsOf = id => { for (const a of story.acts || []) for (const c of a.chapters || []) if (c.id === id) return c.beats || []; return null; };
      const mb = campaign.pos && beatsOf(campaign.pos.chapterId);
      if (mb && campaign.pos.beat > mb.length) campaign.pos.beat = mb.length;
      const sd = campaign.side && (story.sideStories || []).find(s => s.id === campaign.side.id);
      if (sd && campaign.side.beat > (sd.beats || []).length) campaign.side.beat = (sd.beats || []).length;
    }

    const changed = !same(world, uw) || !same(story, us) || !same(campaign, user.campaign);
    return { world, story, campaign, changed };
  }

  return { merge, versionOf, fingerprints };
})();
