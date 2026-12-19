/* Memory system: story position, chronicle tracker, lore lookup and the
   size-limited prompt builder. Pure functions over the app state. */
window.Memory = (() => {
  const CFG = window.SOLWYN_CONFIG;

  /* ---------------- Campaign + story position ---------------- */
  function newCampaign(story) {
    const first = chapterList(story)[0];
    return {
      startedAt: Date.now(),
      pos: { chapterId: first ? first.chapter.id : null, beat: 0 },
      side: null,                 // { id, beat } when following a side story
      done: [],                   // finished chapter / side-story ids
      finished: false,            // whole main story complete
      revealed: [],               // revealed hint ids
      summaries: [],              // [{ threadId, title, text, at }]
      soFar: '',                  // running summary of the current thread
      tracker: { met: [], promises: [], deaths: [], changes: [], faith: 10, mood: 'curious, unsure anyone is listening', faithLog: [] },
      city: { weather: 'clear dusk' },
      log: [],                    // [{ id, role:'narrator'|'god'|'marker', ... }]
      turn: 0,
    };
  }

  function chapterList(story) {
    const out = [];
    (story.acts || []).forEach((act, ai) => (act.chapters || []).forEach((chapter, ci) => out.push({ act, chapter, ai, ci })));
    return out;
  }

  function findChapter(story, id) { return chapterList(story).find(x => x.chapter.id === id) || null; }
  function findSide(story, id) { return (story.sideStories || []).find(s => s.id === id) || null; }

  function currentThread(state) {
    const { story, campaign } = state;
    if (campaign.side) {
      const side = findSide(story, campaign.side.id);
      if (side) return { kind: 'side', id: side.id, obj: side, beat: campaign.side.beat, title: side.title, label: 'Side story' };
    }
    if (campaign.finished) return null;
    const ch = findChapter(story, campaign.pos.chapterId);
    if (!ch) return null;
    return { kind: 'chapter', id: ch.chapter.id, obj: ch.chapter, act: ch.act, ai: ch.ai, ci: ch.ci, beat: campaign.pos.beat,
      title: ch.chapter.title, label: `Act ${ch.ai + 1} · Chapter ${ch.ci + 1}` };
  }

  function availableSides(state) {
    const { story, campaign } = state;
    return (story.sideStories || []).filter(s =>
      !campaign.done.includes(s.id) && (!s.unlockAfter || campaign.done.includes(s.unlockAfter)));
  }

  function beatsOf(obj) { return (obj.beats || []).map(b => String(b).trim()).filter(Boolean); }

  /* ---------------- Tags in narrator replies ---------------- */
  const TAG_RE = /\[\[\s*([A-Za-z_]+)\s*(?::\s*([\s\S]*?))?\]\]/g;

  function parseTags(text) {
    const tags = [];
    String(text).replace(TAG_RE, (_, name, arg) => { tags.push({ name: name.toUpperCase(), arg: (arg || '').trim() }); return ''; });
    return tags;
  }

  /** Text for display: complete tags removed, a trailing unfinished "[[" hidden. */
  function visibleText(text) {
    let t = String(window.Voices ? window.Voices.fixQuotes(window.Voices.cleanReply(text)) : text).replace(TAG_RE, '');
    if (window.Voices) t = window.Voices.undash(t);
    const open = t.lastIndexOf('[[');
    if (open !== -1 && t.indexOf(']]', open) === -1) t = t.slice(0, open);
    if (/\[$/.test(t)) t = t.slice(0, -1);
    return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  const splitPair = arg => { const [a, ...b] = arg.split('|'); return [a.trim(), b.join('|').trim()]; };
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();

  /** "prayer, bless" -> ['prayer', 'bless']: the god actions an [[AWAIT]] says fit, best first, at most two. */
  const FIT_WORDS = { speak: 'speak', answer: 'prayer', prayer: 'prayer', bless: 'bless', blessing: 'bless', punish: 'punish', weather: 'weather', free: 'free' };
  function actionFits(list) {
    const out = [];
    for (const part of String(list).toLowerCase().split(/[,/;+&]|\band\b/)) {
      const word = (part.match(/[a-z]+/g) || []).find(w => FIT_WORDS[w]);
      const k = word && FIT_WORDS[word];
      if (k && !out.includes(k)) out.push(k);
    }
    return out.slice(0, 2);
  }

  /** Is someone in this reply waiting for the god? Read only from the reply's own [[AWAIT: id | fits]] tag:
   *  it must name a speaker who really speaks in the reply and at least one god action that fits.
   *  Older tags ([[AWAIT]] or [[AWAIT: id]] with no actions) never count, and nothing is guessed from words. */
  function awaitOf(text, world) {
    if (window.Voices) text = window.Voices.cleanReply(text);
    for (const { name, arg } of parseTags(text)) {
      if (name !== 'AWAIT') continue;
      const [id = '', fits = ''] = arg.split('|').map(x => x.trim());
      const list = actionFits(fits);
      if (id && list.length && (!window.Voices || window.Voices.awaitHolds(text, id, world))) return { awaiting: true, fits: list };
    }
    return { awaiting: false, fits: [] };
  }

  /** Apply a narrator reply's tags to the campaign. Returns a list of what changed. */
  function applyTags(state, text, thread) {
    const c = state.campaign, tr = c.tracker;
    const changes = [];
    let beatDone = false;
    const where = thread ? thread.title : '';
    const wait = awaitOf(text, state.world);
    c.awaiting = wait.awaiting;   // someone is waiting for the god's answer
    c.awaitFit = wait.fits;       // which god actions fit that moment (at most two)
    for (const { name, arg } of parseTags(text)) {
      switch (name) {
        case 'BEAT': beatDone = true; break;
        case 'HINT': {
          const id = arg.split(/[\s|,]/)[0];
          const allowed = thread && (thread.obj.hints || []).some(h => h.id === id);
          if (allowed && !c.revealed.includes(id)) { c.revealed.push(id); changes.push('A hint was revealed'); }
          break;
        }
        case 'MET': {
          const [who, note] = splitPair(arg);
          if (!who) break;
          const ex = tr.met.find(m => norm(m.name) === norm(who));
          if (ex) { if (note) ex.note = note; }
          else { tr.met.push({ name: who, note, where, turn: c.turn }); changes.push(`Met ${who}`); }
          break;
        }
        case 'PROMISE': if (arg) { tr.promises.push({ text: arg, status: 'open', turn: c.turn }); changes.push('New promise'); } break;
        case 'KEPT': case 'BROKEN': {
          const p = matchPromise(tr.promises, arg);
          if (p) { p.status = name === 'KEPT' ? 'kept' : 'broken'; changes.push(`Promise ${p.status}`); }
          break;
        }
        case 'DEATH': {
          const [who, how] = splitPair(arg);
          if (who && !tr.deaths.some(d => norm(d.name) === norm(who))) { tr.deaths.push({ name: who, how, where, turn: c.turn }); changes.push(`${who} died`); }
          break;
        }
        case 'CHANGE': if (arg) { tr.changes.push({ text: arg, where, turn: c.turn }); changes.push('The city changed'); } break;
        case 'FAITH': {
          const [num, reason] = splitPair(arg);
          const d = Math.max(-15, Math.min(15, parseInt(num, 10) || 0));
          if (d) {
            tr.faith = Math.max(-100, Math.min(100, tr.faith + d));
            tr.faithLog.push({ delta: d, reason, turn: c.turn });
            if (tr.faithLog.length > 60) tr.faithLog.shift();
            changes.push(`Faith ${d > 0 ? '+' : ''}${d}`);
          }
          break;
        }
        case 'MOOD': if (arg) tr.mood = arg.slice(0, 120); break;
        case 'WEATHER': if (arg) c.city.weather = arg.slice(0, 60); break;
      }
    }
    return { beatDone, changes };
  }

  function matchPromise(list, text) {
    const open = list.filter(p => p.status === 'open');
    const t = norm(text);
    if (!t) return null;
    let best = null, bestScore = 0;
    const words = new Set(t.split(/\s+/).filter(w => w.length > 3));
    for (const p of open) {
      const pw = norm(p.text).split(/\s+/);
      const score = pw.filter(w => words.has(w)).length;
      if (score > bestScore) { best = p; bestScore = score; }
    }
    return best || (open.length === 1 ? open[0] : null);
  }

  /** Backstop: any known character named in the reply is added to "met". */
  function autoMeet(state, text, thread) {
    const tr = state.campaign.tracker;
    const added = [];
    for (const e of state.world.entries || []) {
      if (e.type !== 'character') continue;
      if (tr.met.some(m => norm(m.name) === norm(e.name) || namesOf(e).some(n => norm(n) === norm(m.name)))) continue;
      if (namesOf(e).some(n => mentions(text, n))) {
        tr.met.push({ name: e.name, note: e.summary || '', where: thread ? thread.title : '', turn: state.campaign.turn });
        added.push(e.name);
      }
    }
    return added;
  }

  /* ---------------- Lore lookup ---------------- */
  const STOP = new Set(['the', 'a', 'an', 'of', 'dr', 'mr', 'mrs', 'ms', 'mayor', 'old']);
  function namesOf(e) {
    const names = [e.name, ...String(e.aliases || '').split(',')].map(s => s.trim()).filter(Boolean);
    if (e.type === 'character') {
      const first = e.name.replace(/^(dr|mr|mrs|ms|mayor)\.?\s+/i, '').split(/\s+/)[0];
      if (first && first.length >= 3 && !STOP.has(first.toLowerCase())) names.push(first);
    }
    return [...new Set(names)];
  }
  function mentions(text, name) {
    const n = name.replace(/^the\s+/i, '').trim();
    if (n.length < 3) return false;
    const re = new RegExp('(^|[^\\p{L}])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}])', 'iu');
    return re.test(text);
  }

  function lookupLore(world, text) {
    return (world.entries || []).filter(e => e.name && e.type !== 'god' && namesOf(e).some(n => mentions(text, n)));
  }

  /* ---------------- Prompt building ---------------- */
  const LENGTH = { short: 'about 120-180 words', medium: 'about 220-320 words', long: 'about 400-550 words' };

  const lines = arr => (arr || []).map(s => String(s).trim()).filter(Boolean);
  const bullet = arr => lines(arr).map(s => '- ' + s).join('\n');

  function narratorRules(state) {
    const w = state.world;
    const len = LENGTH[state.settings.replyLength] || LENGTH.medium;
    return `You are the Narrator of a story-mode roleplay set in ${w.region || 'this region'}, in the city of ${w.city || 'the city'}.
The player is a god. You run the city on your own: its people, places, factions and daily life. You play every character yourself, with distinct voices, and move between places in the city as the story needs.

HOW TO NARRATE
- Always write in present tense, third person, vivid but easy to read. Never switch to past tense, not in long scenes, new scenes or retries (past tense only for things that happened before the scene, like memories or dialogue about the past). Reply length: ${len}. Use *asterisks* for small actions and "quotes" for speech.
- NEVER write the god's words, thoughts or decisions. The god acts only through the GOD ACTION messages. If no action is given, the god is silently watching.
- When the god acts, show how the city and its people react: believers, doubters, factions. Reactions must fit the world's rules, values and the people's current faith.
- When told to continue, move the story forward on your own: follow characters, show the city's life, and work toward the CURRENT BEAT.
- Punctuate dialogue the way people actually talk: an exclamation mark for excitement, anger, shouting or surprise, and a question mark for a real question. Keep it natural: most lines still end in a period, but not every line.
- Always use American English spelling (neighbor, color, honor, center, gray, realize).
- Never use em dashes (—) anywhere in the story, including dialogue. Use commas, periods, or ellipses (...) instead.
- Describe every scene fresh. Never reuse descriptive phrases, images, comparisons or sentence openings from your recent replies (see the DO NOT REUSE list), even when you return to the same place or write a scene again. Facts can come back, but in new words, and do not keep restating the same fact (like how many days are left) unless it changed.
- Avoid stock openings like "The room smells of...", "The air is thick with...", "The city breathes..." or starting a scene on a smell. Open on a person doing something, a line of dialogue, or one specific, unexpected detail.
- Stay strictly inside the WORLD BIBLE and the CHRONICLE. Facts in them are permanent. Dead characters stay dead. Never contradict an earlier event.

PACING (very important)
- Only work on the CURRENT BEAT of the current chapter. Never start later beats and never invent or resolve the finale.
- When the current beat has clearly happened in your reply, add the tag [[BEAT]]. At most one per reply. If it has not fully happened yet, do not add it.
- Plant listed hints subtly and naturally, at most one per reply. When you plant one, add [[HINT: id]].

BOOKKEEPING TAGS (put them on their own lines at the very end; they are hidden from the player)
[[MET: Name | short note]]  when a character meets the god's presence or appears for the first time
[[PROMISE: text]]  when the god makes a promise or a vow to someone
[[KEPT: promise text]] / [[BROKEN: promise text]]  when a promise is kept or broken
[[DEATH: Name | how]]  when someone dies
[[CHANGE: text]]  when something in the city lastingly changes
[[FAITH: +3 | reason]] or [[FAITH: -5 | reason]]  how the people's faith in the god shifts (-10..+10)
[[MOOD: a few words]]  how the people feel about their god now
[[WEATHER: words]]  if the weather changes
[[AWAIT: id | fits]]  ONLY when a character in this reply speaks directly TO the One Above (the god is the one being spoken to: a prayer, a question, a report or a plea addressed to the One Above) and then stops and waits for the god's answer. Both must be true. id = that character's speaker id (see SPEAKER TAGS). fits is required: the one or two god actions that best fit the moment, best first, from: speak, prayer, bless, punish, weather, free (prayer = answer a prayer; free = anything else). Examples: someone prays to the One Above -> [[AWAIT: ellis | prayer]]; the Sovereign reports and waits for a word -> [[AWAIT: sovereign | speak]]; someone asks for protection or good fortune -> [[AWAIT: female | bless, prayer]]. Never add it when characters only talk to each other or to a crowd, staff or audience; during rehearsals, ceremonies, services, sermons or festival preparations; for prayers or blessings recited as part of a scene, sung, quoted or muttered in passing; when the One Above is only mentioned or talked about; or when the scene moves on after the line. If the words are not spoken to the god, leave it out. When unsure, leave it out.${window.Voices ? '\n\n' + window.Voices.narratorRule() : ''}`;
  }

  function worldCore(world) {
    const gods = (world.entries || []).filter(e => e.type === 'god');
    return `# WORLD BIBLE (always true)
Region: ${world.region || ''}. ${world.regionDesc || ''}
The wider world: ${world.planet || ''}
City: ${world.city || ''}. ${world.cityDesc || ''}
The player god: ${world.playerGod || ''}
Tone: ${world.tone || ''}

## Rules of the world
${bullet(world.rules)}

## Values of the people
${bullet(world.values)}

## Gods
${gods.map(g => `- ${g.name}: ${g.summary}${g.details ? ' ' + g.details : ''}`).join('\n')}

## NEVER ALLOWED
${bullet(world.never)}`;
  }

  function entryIndex(world, skipIds) {
    const rest = (world.entries || []).filter(e => e.type !== 'god' && !skipIds.has(e.id));
    if (!rest.length) return '';
    return '## Who and what exists (short index)\n' + rest.map(e => `- ${e.name} (${e.type}): ${e.summary}`).join('\n');
  }

  function threadSection(state, thread) {
    const { campaign, story } = state;
    if (!thread) return '# WHERE THE STORY IS NOW\nThe main story is complete. Continue with quiet everyday life in the city and react to the god.';
    const beats = beatsOf(thread.obj);
    const beatLines = beats.map((b, i) =>
      i < thread.beat ? `  [done] ${i + 1}. ${b}` :
      i === thread.beat ? `  [CURRENT] ${i + 1}. ${b}  <- work toward this` :
      `  [later, do not start] ${i + 1}. ${b}`).join('\n');
    const hints = (thread.obj.hints || []).filter(h => !campaign.revealed.includes(h.id));
    const head = thread.kind === 'side'
      ? `# WHERE THE STORY IS NOW\nSide story: "${thread.title}". ${thread.obj.summary || ''}\n(The main chapter is paused. Do not advance it.)`
      : `# WHERE THE STORY IS NOW\nAct ${thread.ai + 1}: ${thread.act.title}. ${thread.act.summary || ''}\nChapter ${thread.ci + 1}: "${thread.title}". Goal: ${thread.obj.goal || ''}`;
    let s = `${head}\nBeats (in order):\n${beatLines || '  (no beats: let this chapter breathe)'}`;
    if (beats.length && thread.beat >= beats.length) s += '\nAll beats are done. Bring this part to a gentle close.';
    if (hints.length) s += `\nHints you may plant in this part:\n${hints.map(h => `  - id ${h.id}: ${h.text}`).join('\n')}`;
    const sides = availableSides(state).filter(sd => !(campaign.side && campaign.side.id === sd.id));
    if (sides.length) s += `\nOpen side threads (you may briefly foreshadow them, never resolve them): ${sides.map(sd => `"${sd.title}" — ${sd.summary}`).join(' | ')}`;
    return s;
  }

  function revealedSection(state) {
    const all = [...chapterList(state.story).flatMap(x => x.chapter.hints || []), ...(state.story.sideStories || []).flatMap(s => s.hints || [])];
    const rev = state.campaign.revealed.map(id => all.find(h => h.id === id)).filter(Boolean);
    return rev.length ? '## Clues already revealed to the people\n' + rev.map(h => '- ' + h.text).join('\n') : '';
  }

  function trackerSection(state, maxItems) {
    const c = state.campaign, tr = c.tracker;
    const last = (arr, n) => arr.slice(-n);
    const parts = [`# CHRONICLE (facts that must stay true)`,
      `Faith in the god: ${tr.faith} on a scale of -100 to 100. The people feel: ${tr.mood}.`,
      `Current weather: ${c.city.weather}.`];
    if (tr.met.length) parts.push('Characters met:\n' + last(tr.met, maxItems).map(m => `- ${m.name}${m.note ? ': ' + m.note : ''}`).join('\n'));
    const open = tr.promises.filter(p => p.status === 'open');
    if (open.length) parts.push('Open promises made by the god:\n' + last(open, maxItems).map(p => '- ' + p.text).join('\n'));
    const closed = tr.promises.filter(p => p.status !== 'open');
    if (closed.length) parts.push('Promises kept or broken:\n' + last(closed, maxItems).map(p => `- (${p.status}) ${p.text}`).join('\n'));
    if (tr.deaths.length) parts.push('DEAD (they stay dead):\n' + tr.deaths.map(d => `- ${d.name}${d.how ? ': ' + d.how : ''}`).join('\n'));
    if (tr.changes.length) parts.push('Lasting changes to the city:\n' + last(tr.changes, maxItems).map(x => '- ' + x.text).join('\n'));
    return parts.join('\n');
  }

  function loreSection(entries) {
    if (!entries.length) return '';
    return '## Lore for names in this scene\n' + entries.map(e =>
      `- ${e.name} (${e.type}${e.aliases ? '; also called ' + e.aliases : ''}): ${e.summary}${e.details ? ' ' + e.details : ''}`).join('\n');
  }

  const ACTION_LABELS = { speak: 'Speak', prayer: 'Answer a prayer', bless: 'Bless', punish: 'Punish', weather: 'Change the weather', free: 'Act' };

  function godMessage(entry) {
    if (entry.kind === 'begin') return '(Begin the story. Open the first scene of the current chapter in the city, and introduce it gently.)';
    if (entry.kind === 'continue') return '(The god watches in silence. Continue the story on your own.)';
    return `GOD ACTION — ${ACTION_LABELS[entry.mode] || 'Act'}: ${entry.text}`;
  }

  // Past replies keep their speaker tags, so the narrator sees the format it must keep using.
  function historyText(text) {
    const keep = [];
    const t = String(text).replace(TAG_RE, (m, name) => { if (!['V', 'CAST'].includes(name.toUpperCase())) return ''; keep.push(m); return '\u0001' + (keep.length - 1) + '\u0002'; });
    return visibleText(t).replace(/\u0001(\d+)\u0002/g, (_, i) => keep[i]);
  }

  function logToMessage(entry) {
    if (entry.role === 'god') return { role: 'user', content: godMessage(entry) };
    if (entry.role === 'narrator') return { role: 'assistant', content: historyText(entry.text) };
    return null;
  }

  /* ---- Freshness: phrases from recent replies the narrator must not reuse ---- */
  const COMMON = new Set(('a an the and or but if then than so as at by for from in into of on onto off out over to up with without about above after again against all am are '
    + 'be been being below between both can could did do does doing down during each few further had has have having he her here hers herself him himself his how i '
    + 'is it its itself just me more most my myself no nor not now once only other our ours ourselves own same she should some such that their theirs them themselves '
    + 'there these they this those through too under until very was we were what when where which while who whom why will would you your yours yourself yet still '
    + 'one says said asks asked like back around across toward towards before behind beside near again even much many every another something nothing').split(' '));
  const isContent = w => w.length > 2 && !COMMON.has(w.toLowerCase());
  const isName = w => /^[A-Z]/.test(w);

  /** Distinctive phrases from the last few replies: openings, phrases already repeated across replies,
   *  and descriptive clauses. Kept short; it is a reminder list, not a transcript. */
  function stalePhrases(texts, max = 24) {
    const plain = texts.map(t => visibleText(String(t)).replace(/\*/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim()).filter(Boolean);
    const openings = [], repeated = [], phrases = [];
    const seen = new Map();   // n-gram -> set of reply indexes
    plain.forEach((t, ri) => {
      const first = (t.split(/(?<=[.!?])\s+|\n+/)[0] || '').split(/\s+/).slice(0, 7).join(' ').replace(/[,;:"]+$/, '');
      if (first.split(' ').length >= 3) openings.push(first);
      for (const clause of t.split(/[.,;:!?"()\n]+/)) {
      const orig = clause.replace(/[^A-Za-z' ]+/g, ' ').split(/\s+/).filter(Boolean), words = orig.map(w => w.toLowerCase());
      for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= words.length; i++) {
        const g = words.slice(i, i + n), o = orig.slice(i, i + n);
        if (!isContent(g[0]) || !isContent(g[n - 1]) || g.filter(isContent).length < 2 || o.every(isName)) continue;
        const k = g.join(' ');
        if (!seen.has(k)) seen.set(k, new Set());
        seen.get(k).add(ri);
      }
      }
      // descriptive clauses from the narration (not dialogue): 3 to 10 words with at least 3 content words
      t.replace(/"[^"]*"/g, ' | ').split(/[.,;:!?|\n()]+/).map(x => x.trim()).forEach(cl => {
        const w = cl.split(/\s+/);
        if (w.length >= 3 && w.length <= 10 && w.filter(isContent).length >= 3 && !w.every(isName)) phrases.push(cl);
      });
    });
    // n-grams used in two or more replies, longest first, skipping ones inside a longer pick
    [...seen].filter(([, r]) => r.size >= 2).map(([k]) => k).sort((a, b) => b.split(' ').length - a.split(' ').length)
      .forEach(k => { if (!repeated.some(r => r.includes(k))) repeated.push(k); });
    const out = [], has = x => out.some(y => y.toLowerCase().includes(x.toLowerCase()) || x.toLowerCase().includes(y.toLowerCase()));
    for (const x of [...repeated.slice(0, 10), ...phrases.reverse()]) { if (out.length >= max) break; if (!has(x)) out.push(x); }
    return { openings: [...new Set(openings)].slice(-6), phrases: out };
  }

  /** The "do not reuse" note sent with every turn, plus a stronger note on Retry. */
  function freshnessNote(state, rejected) {
    const recent = state.campaign.log.filter(e => e.role === 'narrator').slice(-6).map(e => e.text);
    const { openings, phrases } = stalePhrases([...new Set(rejected ? [...recent, rejected] : recent)]);
    let note = '';
    if (rejected) {
      const first = stalePhrases([rejected]).openings[0];
      note += `RETRY: the player rejected your last attempt at this reply. Write it noticeably differently: a different opening, different details and images, different sentence shapes.${first ? ` The rejected attempt began "${first}..." so do not begin that way.` : ''}\n`;
    }
    if (phrases.length || openings.length) {
      note += 'DO NOT REUSE these phrases and images from your recent replies, or close variations of them; describe things fresh:\n'
        + phrases.map(p => `- "${p}"`).join('\n')
        + (openings.length ? '\nDo not open the way recent replies opened:\n' + openings.map(p => `- "${p}..."`).join('\n') : '');
    }
    return note;
  }

  const clip = (s, n) => s.length <= n ? s : s.slice(0, Math.max(0, n - 20)) + '\n[…trimmed]';

  /**
   * Build the narrator prompt within the size limit.
   * Required: rules, world core, current thread, the pending god message.
   * Then by priority: chronicle, running summary, lore lookups, revealed clues,
   * entry index, past summaries (newest first), recent turns (newest first).
   */
  function buildPrompt(state, pending, opts = {}) {
    const budget = Math.max(6000, Number(state.settings.contextChars) || CFG.defaults.contextChars);
    const thread = currentThread(state);
    const c = state.campaign;
    const report = [];
    let used = 0;

    const take = (name, text, max) => {
      if (!text) return '';
      const room = Math.max(0, Math.min(max ?? Infinity, budget - used));
      if (room < 80) { report.push({ name, chars: 0, full: text.length, dropped: true }); return ''; }
      const t = clip(text, room);
      used += t.length;
      report.push({ name, chars: t.length, full: text.length, trimmed: t.length < text.length });
      return t;
    };

    const pendingMsg = godMessage(pending) + (window.Voices ? '\n\n(Reminder: present tense only. Start with the hidden [[CAST: ...]] record of everyone who speaks, then put [[V: id]] from that record right before the opening quote mark of every spoken line. No em dashes. Add [[AWAIT: id | fits]] only if a character speaks directly TO the One Above and then waits for an answer from the god; never for rehearsals, ceremonies, or talk about the god.)' : '');
    const fresh = freshnessNote(state, opts.rejected);
    const pendingFull = fresh ? pendingMsg + '\n\n(' + fresh.trim() + ')' : pendingMsg;
    used += pendingFull.length;
    const rules = take('Narrator rules', narratorRules(state));
    const core = take('World bible', worldCore(state.world), budget * 0.45);
    const where = take('Current chapter', threadSection(state, thread), budget * 0.15);
    const chron = take('Chronicle tracker', trackerSection(state, 25), budget * 0.15);
    const soFar = take('This chapter so far', c.soFar ? '# THIS PART SO FAR (summary)\n' + c.soFar : '', budget * 0.1);

    // Lore lookup: names in the god's action, the last few turns and the current beat.
    const recentText = c.log.slice(-4).map(e => e.text || '').join('\n');
    const beatText = thread ? (beatsOf(thread.obj)[thread.beat] || '') + ' ' + (thread.obj.goal || thread.obj.summary || '') : '';
    const found = lookupLore(state.world, [pending.text || '', recentText, beatText].join('\n'));
    const lore = take('Lore lookup', loreSection(found), budget * 0.15);
    const clues = take('Revealed clues', revealedSection(state), budget * 0.06);
    const index = take('Entry index', entryIndex(state.world, new Set(found.map(e => e.id))), budget * 0.08);

    // Past chapter summaries, newest first, until a share of the budget is used.
    const sumBudget = budget * 0.15;
    let sumUsed = 0;
    const sums = [];
    for (let i = c.summaries.length - 1; i >= 0; i--) {
      const s = `- ${c.summaries[i].title}: ${c.summaries[i].text}`;
      if (sumUsed + s.length > sumBudget || used + s.length > budget) break;
      sums.unshift(s); sumUsed += s.length; used += s.length;
    }
    if (c.summaries.length) report.push({ name: 'Story so far', chars: sumUsed, full: c.summaries.length + ' summaries', trimmed: sums.length < c.summaries.length });

    // Recent turns, newest first. Summarized turns are skipped (their content lives in summaries).
    const recent = [];
    let recentChars = 0;
    for (let i = c.log.length - 1; i >= 0; i--) {
      const e = c.log[i];
      if (e.summarized) break;
      const m = logToMessage(e);
      if (!m) continue;
      if (used + m.content.length > budget) break;
      recent.unshift(m); used += m.content.length; recentChars += m.content.length;
    }
    report.push({ name: 'Recent turns', chars: recentChars, full: recent.length + ' messages' });

    const system = [rules, core, index, lore, sums.length ? '# STORY SO FAR (earlier chapters)\n' + sums.join('\n') : '', clues, chron, soFar, where]
      .filter(Boolean).join('\n\n');
    const messages = [{ role: 'system', content: system }, ...recent, { role: 'user', content: pendingFull }];
    const total = messages.reduce((n, m) => n + m.content.length, 0);
    return { messages, report, total, budget, thread, lore: found };
  }

  /* ---------------- Summaries ---------------- */
  function transcript(entries) {
    return entries.map(e => e.role === 'god' ? 'GOD: ' + godMessage(e) : e.role === 'narrator' ? 'NARRATOR: ' + visibleText(e.text) : '')
      .filter(Boolean).join('\n\n');
  }

  function summaryMessages(state, kind, entries, title) {
    const sys = `You are the archivist of an ongoing story set in ${state.world.city || 'a city'}, ${state.world.region || ''}. You write short, factual summaries that a storyteller will rely on to never forget what happened. Plain prose, no headings, no tags.`;
    const prev = state.campaign.soFar ? `Summary of earlier events in this part:\n${state.campaign.soFar}\n\n` : '';
    const ask = kind === 'chapter'
      ? `Write the final summary of "${title}" in 100-180 words. Include: key events, what the god did and how people reacted, who was met, promises, deaths, lasting changes, and open questions.`
      : `Update the running summary of "${title}" with the new events, in at most 220 words. Keep every important fact from the earlier summary.`;
    return [{ role: 'system', content: sys }, { role: 'user', content: `${prev}New events:\n${clip(transcript(entries), 16000)}\n\n${ask}` }];
  }

  return {
    newCampaign, chapterList, findChapter, findSide, currentThread, availableSides, beatsOf,
    parseTags, visibleText, awaitOf, stalePhrases, applyTags, autoMeet, lookupLore, buildPrompt, summaryMessages, transcript,
    ACTION_LABELS,
  };
})();
