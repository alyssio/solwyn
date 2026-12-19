/* Who says each line of dialogue, so read-aloud can give characters their own voices.
   The narrator marks every spoken line with a hidden tag, [[V: id]], placed right before the
   opening quote mark. The site never trusts a tag blindly: it checks each quoted line against
   the text around it (names, "she said", who is in the scene). Lines it still cannot confirm are
   listed for one small AI check, and anything left unconfirmed is read in the narrator's voice,
   never in a guessed character's voice.
   Pure functions, no page access: tests/voices.test.mjs runs them in Node. */
window.Voices = (() => {
  // Fixed IDs for the major characters, with every way the story refers to them.
  const CAST = [
    { id: 'sovereign', entry: 'e_sovereign', g: 'f', name: 'the Sovereign', refs: ['Sovereign of Solwyn', 'Sovereign', 'Her Majesty'] },
    { id: 'brandt', entry: 'e_h1', g: 'm', name: 'Mikhail Brandt (First Hand)', refs: ['Mikhail Brandt', 'Mikhail', 'Brandt', 'First Hand'] },
    { id: 'orlova', entry: 'e_h2', g: 'f', name: 'Nadia Orlova (Second Hand)', refs: ['Nadia Orlova', 'Nadia', 'Orlova', 'Second Hand'] },
    { id: 'dahl', entry: 'e_h3', g: 'm', name: 'Viktor Dahl (Third Hand)', refs: ['Viktor Dahl', 'Viktor', 'Dahl', 'Third Hand'] },
    { id: 'voss', entry: 'e_h4', g: 'f', name: 'Clara Voss (Fourth Hand)', refs: ['Clara Voss', 'Clara', 'Voss', 'Fourth Hand'] },
    { id: 'marsh', entry: 'e_h5', g: 'm', name: 'Leon Marsh (Fifth Hand)', refs: ['Leon Marsh', 'Leon', 'Marsh', 'Fifth Hand'] },
    { id: 'novak', entry: 'e_h6', g: 'f', name: 'Ilse Novak (Sixth Hand)', refs: ['Ilse Novak', 'Ilse', 'Novak', 'Sixth Hand'] },
    { id: 'weiss', entry: 'e_h7', g: 'm', name: 'Anton Weiss (Seventh Hand)', refs: ['Anton Weiss', 'Anton', 'Weiss', 'Seventh Hand'] },
    { id: 'ellis', entry: 'e_h8', g: 'f', name: 'Mara Ellis (Eighth Hand)', refs: ['Mara Ellis', 'Mara', 'Ellis', 'Eighth Hand'] },
    { id: 'hale', entry: 'e_h9', g: 'm', name: 'Theo Hale (Ninth Hand)', refs: ['Theo Hale', 'Theo', 'Hale', 'Ninth Hand'] },
    { id: 'vega', entry: 'e_t_coast', g: 'f', name: 'Marisol Vega (Throne of the Coastlands)', refs: ['Marisol Vega', 'Marisol', 'Vega', 'Throne of the Coastlands', 'Coastlands Throne'] },
    { id: 'raman', entry: 'e_t_river', g: 'f', name: 'Priya Raman (Throne of the River States)', refs: ['Priya Raman', 'Priya', 'Raman', 'Throne of the River States', 'River States Throne'] },
    { id: 'haddad', entry: 'e_t_south', g: 'm', name: 'Karim Haddad (Throne of the Southern Reach)', refs: ['Karim Haddad', 'Karim', 'Haddad', 'Throne of the Southern Reach', 'Southern Reach Throne'] },
    { id: 'tanaka', entry: 'e_t_isles', g: 'f', name: 'Mei Tanaka (Throne of the Eastern Isles)', refs: ['Mei Tanaka', 'Mei', 'Tanaka', 'Throne of the Eastern Isles', 'Eastern Isles Throne'] },
    { id: 'hoffmann', entry: 'e_t_iron', g: 'f', name: 'Greta Hoffmann (Throne of the Ironlands)', refs: ['Greta Hoffmann', 'Greta', 'Hoffmann', 'Throne of the Ironlands', 'Ironlands Throne'] },
    { id: 'whitaker', entry: 'e_t_storm', g: 'm', name: 'Caleb Whitaker (Throne of the High Plains)', refs: ['Caleb Whitaker', 'Caleb', 'Whitaker', 'Throne of the High Plains', 'High Plains Throne'] },
  ];
  const ROLES = ['narrator', ...CAST.map(c => c.id), 'male', 'female'];
  const GENERIC = { male: 'm', female: 'f' };

  const TAG_RE = /\[\[\s*([A-Za-z_]+)\s*(?::\s*([\s\S]*?))?\]\]/g;
  const VERBS = 'said|says|asked|asks|replied|replies|answered|answers|whispered|whispers|murmured|murmurs|muttered|mutters|called|calls|shouted|shouts|snapped|snaps|added|adds|continued|continues|told|tells|began|begins|admitted|admits|agreed|agrees|warned|warns|insisted|insists|offered|offers|laughed|laughs|sighed|sighs|breathed|repeated|repeats|demanded|demands|countered|counters|observed|noted|notes|explained|explains|pressed|mused|interrupted|yelled|cried|hissed|growled|joked|teased|protested|promised|announced|declared|conceded|corrected|confirmed|guessed|suggested|ventured|managed|finished|went on|cut in|spoke|reported|reminded|whimpered|grumbled|chuckled|scoffed|sang|prayed|read|recited|echoed|tried|exclaimed|blurted|stammered';
  const FEMALE = 'woman|women|girl|lady|mother|grandmother|grandma|sister|daughter|aunt|wife|widow|granddaughter|niece|matron|nun|queen|princess|mistress|maid';
  const MALE = 'man|men|boy|gentleman|father|grandfather|grandpa|brother|son|uncle|husband|widower|grandson|nephew|king|prince|lad|monk';
  const PERSON = 'guard|vendor|seller|child|kid|voice|stranger|clerk|priest|chaplain|worker|mechanic|conductor|officer|aide|envoy|attendant|driver|merchant|soldier|citizen|page|servant|messenger|porter|baker|keeper|crew|captain|guide|doctor|nurse|student|teacher|scholar|courier|operator|engineer|apprentice|elder|pilgrim|singer|musician|cook|farmer|sailor|trader|watchman|figure|someone|somebody|one|passenger|neighbor|official|secretary|assistant|steward|scribe|archivist|reporter|journalist|' + FEMALE + '|' + MALE;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const OPEN = '“"', CLOSE = '”"';

  /* ---------- Who can speak: the fixed cast, plus the world's other named characters ---------- */
  function genderOf(entry) {
    const d = String(entry && entry.details || '');
    if (/^\s*Woman\b|\(she\/her\)/.test(d)) return 'f';
    if (/^\s*Man\b|\(he\/him\)/.test(d)) return 'm';
    return '';
  }
  function castFor(world) {
    const entries = (world && world.entries) || [];
    const people = CAST.map(c => {
      const e = entries.find(x => x.id === c.entry);
      const refs = new Set(c.refs);
      if (e && e.type === 'character' && e.name && c.id !== 'sovereign') {
        refs.add(e.name);
        const parts = e.name.split(/\s+/);
        if (parts.length > 1) { refs.add(parts[0]); refs.add(parts[parts.length - 1]); }
      }
      if (e) String(e.aliases || '').split(',').map(s => s.trim()).filter(s => s.length > 2).forEach(s => refs.add(s));
      return { ...c, major: true, refs: [...refs] };
    });
    const majorEntries = new Set(CAST.map(c => c.entry));
    entries.filter(e => e.type === 'character' && !majorEntries.has(e.id) && e.name).forEach(e => {
      const refs = new Set([e.name]);
      const parts = e.name.split(/\s+/);
      if (parts.length > 1) { refs.add(parts[0]); refs.add(parts[parts.length - 1]); }
      String(e.aliases || '').split(',').map(s => s.trim()).filter(s => s.length > 2).forEach(s => refs.add(s));
      people.push({ id: 'minor:' + e.id, entry: e.id, g: genderOf(e), name: e.name, refs: [...refs], major: false });
    });
    // A name shared by two people (two "Clara"s) is not a safe way to tell them apart: drop it.
    const owners = new Map();
    people.forEach(p => p.refs.forEach(r => { const k = r.toLowerCase(); owners.set(k, owners.has(k) && owners.get(k) !== p ? null : p); }));
    const lookup = new Map([...owners].filter(([, p]) => p));
    const alts = [...lookup.keys()].sort((a, b) => b.length - a.length).map(k => {
      // Names keep their capital letter; "the" in front of a title is allowed in either case.
      const orig = people.flatMap(p => p.refs).find(r => r.toLowerCase() === k);
      return esc(orig);
    });
    const refRe = alts.length ? new RegExp('(^|[^\\w’\'])((?:[Tt]he\\s+)?(?:' + alts.join('|') + '))(?![\\w])', 'g') : null;
    return { people, lookup, refRe, byId: new Map(people.map(p => [p.id, p])) };
  }

  /** Every mention of a known person in a piece of narration. */
  function mentions(text, cast) {
    const out = [];
    if (!cast.refRe || !text) return out;
    cast.refRe.lastIndex = 0;
    let m;
    while ((m = cast.refRe.exec(text))) {
      const full = m[2], start = m.index + m[1].length;
      const p = cast.lookup.get(full.replace(/^the\s+/i, '').toLowerCase());
      if (!p) continue;
      const after = text.slice(start + full.length, start + full.length + 2);
      out.push({ p, start, end: start + full.length, possessive: /^['’]s?\b/.test(after) || /^['’]$/.test(after.trim()) });
    }
    return out;
  }

  // Is position i the start of a sentence (allowing "Then", "At last," and the like in front)?
  function sentenceStart(text, i) {
    let before = text.slice(0, i).replace(/(?:^|\s)(?:then|now|finally|still|at last|slowly|quietly|softly|beside (?:him|her)|behind (?:him|her)|across the (?:room|table)|and)[,]?\s*$/i, ' ');
    return /(^|[.!?…:;—–]["”’)]*)\s*$/.test(before);
  }

  /* ---------- Splitting a reply into narration and quoted lines ---------- */
  /** Two quote marks in a row (the narrator's own curly quote plus the tag rule's straight one, with or
   *  without a speaker tag between them, like “[[V: x]]"Words or ?"”) become one, with the tag in front. */
  function fixQuotes(raw) {
    return String(raw).replace(/([“”"])(\[\[\s*V\s*:[^\]]*\]\])?([“”"])/g, (m, a, tag, b, off, all) => {
      if (a === '”' && b === '“') return m;   // a closing and an opening mark: two lines touching
      const opening = /[^\s“”"]/.test(all[off + m.length] || '') && !/\w/.test(all[off - 1] || '');
      const keep = opening ? (a !== '”' ? a : b) : (a !== '“' ? a : b);
      return (tag || '') + keep;
    });
  }

  /** Do a paragraph's quote marks add up? Every opening mark must be closed, curly marks the right way
   *  round, no empty quotes. If not, the whole paragraph is read by the narrator. Returns 'open' when the
   *  only gap is a speech left open at the end (fine if the next paragraph opens with a quote mark). */
  function quotesBalanced(line) {
    let inQ = false, empty = false;
    const t = line.replace(/\u0001[^\u0002]*\u0002/g, '');
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (ch !== '“' && ch !== '”' && ch !== '"') { if (inQ && /\S/.test(ch)) empty = false; continue; }
      if (!inQ) { if (ch === '”') return false; inQ = true; empty = true; }
      else { if (ch === '“' || empty) return false; inQ = false; }
    }
    return inQ ? 'open' : true;
  }

  function parse(raw) {
    const text = fixQuotes(cleanReply(raw)).replace(TAG_RE, (_, name, arg) => name.toUpperCase() === 'V' ? '\u0001' + String(arg || '').trim() + '\u0002' : '');
    const paras = [];
    let carry = false;   // previous paragraph ended inside an open quote
    const lines = text.split(/\n+/).filter(l => l.replace(/\u0001[^\u0002]*\u0002/g, '').trim());
    lines.forEach((line, li) => {
      const ok = quotesBalanced(line);
      const opensNext = /^\s*(?:\u0001[^\u0002]*\u0002\s*)*[“"]/.test(lines[li + 1] || '');
      if (!ok || (ok === 'open' && !opensNext)) {   // a stray quote mark must never flip who reads what
        paras.push({ segs: [{ k: 'n', t: line.replace(/\u0001[^\u0002]*\u0002/g, '') }] });
        carry = false;
        return;
      }
      const segs = [];
      let buf = '', inQ = false, pending = null, q = null;
      const pushNarr = () => { if (buf) segs.push({ k: 'n', t: buf }); buf = ''; };
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '\u0001') {
          const j = line.indexOf('\u0002', i);
          const v = line.slice(i + 1, j < 0 ? line.length : j);
          i = j < 0 ? line.length : j;
          if (inQ) { if (!q.t.trim() && !q.tag) q.tag = v; }   // tag just inside the quote mark
          else pending = { v, loose: false };
          continue;
        }
        if (!inQ && OPEN.includes(ch)) {
          pushNarr();
          q = { k: 'q', t: '', tag: pending ? pending.v : null, loose: !!(pending && pending.loose), cont: carry && !segs.length };
          pending = null; inQ = true; continue;
        }
        if (inQ && CLOSE.includes(ch)) { segs.push(q); q = null; inQ = false; continue; }
        if (inQ) q.t += ch;
        else { buf += ch; if (pending && /\S/.test(ch)) pending.loose = true; }
      }
      if (inQ) { q.openEnd = true; segs.push(q); }
      pushNarr();
      carry = inQ;
      paras.push({ segs });
    });
    return paras;
  }

  /* ---------- Working out the speaker of each quoted line ---------- */
  const verbRe = new RegExp('^(?:' + VERBS + ')\\b');
  const nounSubject = new RegExp('^(?:the|a|an|one|another|some)\\s+(?:[a-z’\'-]+\\s+){0,2}?(' + PERSON + ')\\b', 'i');
  const personAnywhere = new RegExp('\\b(?:the|a|an|one|another|some)\\s+(?:[a-z’\'-]+\\s+){0,2}?(?:' + PERSON + ')\\b|\\b(?:someone|somebody)\\b', 'i');
  const genderOfNoun = n => new RegExp('^(?:' + FEMALE + ')$', 'i').test(n) ? 'f' : new RegExp('^(?:' + MALE + ')$', 'i').test(n) ? 'm' : '';

  // "…," Orlova said / said Orlova / she said / the old woman said
  function attrAfter(text, cast) {
    let t = text.replace(/^[\s,—–-]+/, '');
    t = t.split(/(?<=[.!?…])\s|["“”]/)[0] || '';
    const ms = mentions(t, cast).filter(m => !m.possessive);
    const first = ms[0];
    if (first && first.start === t.search(/\S/)) {
      const rest = t.slice(first.end).trimStart().replace(/^\w+ly\s+/, '');
      if (verbRe.test(rest)) return { who: first.p };
    }
    const v = t.match(new RegExp('^(?:\\w+ly\\s+)?(?:' + VERBS + ')\\s+(?:\\w+ly\\s+)?'));
    if (v) {
      const tail = t.slice(v[0].length);
      const m2 = mentions(tail, cast).find(m => m.start === 0 && !m.possessive);
      if (m2) return { who: m2.p };
      const n = tail.match(nounSubject);
      if (n) return { noun: n[1], g: genderOfNoun(n[1]) };
    }
    const pr = t.match(new RegExp('^(she|he)\\s+(?:\\w+ly\\s+)?(?:' + VERBS + ')\\b', 'i'));
    if (pr) return { pronoun: /^she$/i.test(pr[1]) ? 'f' : 'm' };
    const n = t.match(nounSubject);
    if (n && verbRe.test(t.slice(n[0].length).trimStart().replace(/^\w+ly\s+/, ''))) return { noun: n[1], g: genderOfNoun(n[1]) };
    return null;
  }

  // Orlova leaned in and said, "…"   /   She said: "…"
  function attrBefore(text, cast) {
    const parts = text.split(/(?<=[.!?…])\s+/);
    let frag = (parts[parts.length - 1] || '').trim();
    if (!/[,:—–]$/.test(frag)) return null;
    if (!new RegExp('\\b(?:' + VERBS + ')\\b').test(frag)) return null;
    frag = frag.replace(/^(?:then|now|finally|still|at last|and)[,]?\s+/i, '');
    const ms = mentions(frag, cast).filter(m => !m.possessive);
    if (ms[0] && ms[0].start === 0) return { who: ms[0].p };
    if (/^(she)\b/i.test(frag)) return { pronoun: 'f' };
    if (/^(he)\b/i.test(frag)) return { pronoun: 'm' };
    const n = frag.match(nounSubject);
    if (n) return { noun: n[1], g: genderOfNoun(n[1]) };
    return null;
  }

  // Who acts as the subject of a sentence in this narration, and is anyone unnamed doing things?
  function subjects(text, cast) {
    const who = new Set(), pronouns = new Set();
    let generic = false;
    let prevSubj = null;   // "Orlova and Voss stood...": both are subjects
    mentions(text, cast).forEach(m => {
      const joined = prevSubj && /^\s*(?:,|and|,\s*and)\s*$/.test(text.slice(prevSubj.end, m.start));
      if (!m.possessive && (sentenceStart(text, m.start) || joined)) { who.add(m.p); prevSubj = m; } else prevSubj = null;
    });
    text.split(/(?<=[.!?…;:—])\s+|^/).forEach(s => {
      const t = s.trim().replace(/^(?:then|now|finally|still|at last|and)[,]?\s+/i, '');
      if (/^she\b/i.test(t)) pronouns.add('f');
      if (/^he\b/i.test(t)) pronouns.add('m');
    });
    // Anyone unnamed in the scene ("a mechanic", "the guard") could be the one talking.
    if (personAnywhere.test(text)) generic = true;
    return { who: [...who], pronouns, generic };
  }

  const genderOfSpeaker = (s, cast) => GENERIC[s] || (cast.byId.get(s) || {}).g || '';

  /** The narrator's private cast record for one reply, written before the story:
   *  [[CAST: calder = Ruth Calder, woman | clerk = the young clerk, man]]  ->  Map id -> { name, g } */
  function castRecord(raw) {
    const rec = new Map();
    String(raw).replace(/\[\[\s*CAST\s*:([\s\S]*?)\]\]/gi, (_, body) => {
      body.split(/[|;\n]/).forEach(item => {
        const m = item.match(/^\s*([^=]+?)\s*=\s*(.+?)\s*$/);
        if (!m) return;
        const id = m[1].trim().toLowerCase().replace(/^the\s+/, '');
        const parts = m[2].split(',').map(x => x.trim()).filter(Boolean);
        let g = '';
        const last = (parts[parts.length - 1] || '').toLowerCase();
        if (/^(?:a\s+)?(?:woman|female|girl|she|she\/her|lady|f)$/.test(last)) { g = 'f'; parts.pop(); }
        else if (/^(?:a\s+)?(?:man|male|boy|he|he\/him|m)$/.test(last)) { g = 'm'; parts.pop(); }
        if (id) rec.set(id, { name: parts.join(', '), g });
      });
      return '';
    });
    return rec;
  }

  /** Map a tag's text to a speaker id: an exact id, an id from the reply's cast record, or an exact full name or title. */
  function tagSpeaker(v, cast, record) {
    if (v == null) return null;
    const k = String(v).trim().toLowerCase().replace(/^the\s+/, '');
    if (!k) return null;
    if (k === 'narrator' || k === 'male' || k === 'female') return k;
    if (cast.byId.has(k)) return k;
    const rec = record && record.get(k);
    if (rec) {
      // A known person keeps their own voice (or their entry's gender); anyone else gets the default voice by gender.
      const who = cast.lookup.get(rec.name.toLowerCase().replace(/^the\s+/, '')) || cast.lookup.get(k);
      if (who && (who.major || who.g)) return who.id;
      if (rec.g) return rec.g === 'f' ? 'female' : 'male';
      if (who) return who.id;
      return null;
    }
    if (/^npc[_ -]?m(ale)?$/.test(k) || k === 'man') return 'male';
    if (/^npc[_ -]?f(emale)?$/.test(k) || k === 'woman') return 'female';
    const p = cast.lookup.get(k);
    return p ? p.id : null;
  }

  // Two different answers about the same line?
  function clash(a, b, cast) {
    if (!a || !b || a === b) return false;
    const ga = genderOfSpeaker(a, cast), gb = genderOfSpeaker(b, cast);
    const generic = x => x === 'male' || x === 'female';
    const minor = x => String(x).startsWith('minor:');
    // "female" and a named minor woman are the same voice; a major character is never generic.
    if ((generic(a) && minor(b)) || (generic(b) && minor(a))) return ga !== gb;
    return true;
  }

  function fromAttr(a, ctx) {
    if (!a) return null;
    if (a.who) return { s: a.who.id, sure: true, how: 'name' };
    if (a.noun) return a.g ? { s: a.g === 'f' ? 'female' : 'male', sure: true, how: 'noun' } : { s: null, sure: false, how: 'noun' };
    if (a.pronoun) {
      // "she said": only safe when exactly one person of that gender is the subject of the
      // narration just before this line in the same paragraph, and nobody unnamed is around.
      const cands = ctx.beforeSubjects.who.filter(p => p.g === a.pronoun);
      if (cands.length === 1 && !ctx.beforeSubjects.generic && !ctx.paraSubjects.generic) return { s: cands[0].id, sure: true, how: 'pronoun', g: a.pronoun };
      return { s: null, sure: false, how: 'pronoun', g: a.pronoun };
    }
    return null;
  }

  /**
   * Work out who speaks every quoted line.
   * Returns { segs: [{ t, s, q, how, sure, n }], unsure: [n…] } where q marks a quoted line,
   * s is a speaker id ('narrator', a cast id, 'minor:<entry>', 'male' or 'female'), n numbers the quotes.
   */
  function resolve(raw, world, cast = castFor(world)) {
    const paras = parse(raw);
    const record = castRecord(raw);
    const segs = [];
    const quotes = [];
    let lastQ = null;
    paras.forEach((p, pi) => {
      const narrAll = p.segs.filter(s => s.k === 'n').map(s => s.t).join(' ');
      const paraSubjects = subjects(narrAll, cast);
      let prevInPara = null;
      p.segs.forEach((s, si) => {
        if (s.k === 'n') { segs.push({ t: s.t, s: 'narrator', pi }); return; }
        const before = si > 0 && p.segs[si - 1].k === 'n' ? p.segs[si - 1].t : '';
        const after = si + 1 < p.segs.length && p.segs[si + 1].k === 'n' ? p.segs[si + 1].t : '';
        const beforeAll = p.segs.slice(0, si).filter(x => x.k === 'n').map(x => x.t).join(' ');
        const ctx = { paraSubjects, beforeSubjects: subjects(beforeAll, cast) };
        const attr = fromAttr(attrAfter(after, cast) || attrBefore(before, cast), ctx);
        const tag = tagSpeaker(s.tag, cast, record);
        const recorded = !!(s.tag && record.has(String(s.tag).trim().toLowerCase().replace(/^the\s+/, '')));
        const r = { t: s.t, q: true, n: quotes.length + 1, s: null, sure: false, how: '', pi, para: p };
        const words = s.t.trim().split(/\s+/).filter(Boolean).length;
        const inline = !attr && before && !/[,:—–]\s*$/.test(before) && /\S\s*$/.test(before) && !/[.!?…]["”’)]*\s*$/.test(before) && words <= 5;

        if (tag && tag !== 'narrator') {
          if (attr && attr.s && clash(tag, attr.s, cast)) Object.assign(r, { s: null, how: 'conflict', hint: [tag, attr.s] });
          else if (attr && attr.g && !attr.s && genderOfSpeaker(tag, cast) && genderOfSpeaker(tag, cast) !== attr.g) Object.assign(r, { s: null, how: 'conflict', hint: [tag] });
          else if (s.loose && !recorded && !(attr && attr.s === tag) && !(paraSubjects.who.length === 1 && paraSubjects.who[0].id === tag)) Object.assign(r, { s: null, how: 'loose-tag', hint: [tag] });
          else Object.assign(r, { s: tag, sure: true, how: 'tag' });
        } else if (tag === 'narrator') {
          if (attr && (attr.s || attr.g)) Object.assign(r, { s: null, how: 'conflict', hint: attr.s ? [attr.s] : [] });
          else Object.assign(r, { s: 'narrator', sure: true, how: 'tag' });
        } else if (attr && attr.sure) {
          Object.assign(r, { s: attr.s, sure: true, how: attr.how });
        } else if (s.cont && lastQ && lastQ.sure) {
          Object.assign(r, { s: lastQ.s, sure: true, how: 'continued' });
        } else if (!attr && prevInPara && prevInPara.sure && prevInPara.s !== 'narrator'
          && subjects(p.segs.slice(p.segs.indexOf(prevInPara.src) + 1, si).filter(x => x.k === 'n').map(x => x.t).join(' '), cast).who.every(w => w.id === prevInPara.s)) {
          Object.assign(r, { s: prevInPara.s, sure: true, how: 'same-paragraph' });
        } else if (!attr && paraSubjects.who.length === 1 && !paraSubjects.generic
          && [...paraSubjects.pronouns].every(g => g === paraSubjects.who[0].g)) {
          Object.assign(r, { s: paraSubjects.who[0].id, sure: true, how: 'actor' });
        } else if (inline) {
          Object.assign(r, { s: 'narrator', sure: true, how: 'inline' });
        } else {
          // Not confirmed. A two-person exchange gives a hint for the AI check, nothing more.
          const hint = [];
          if (s.tag) r.badTag = s.tag;
          if (attr && attr.g) r.g = attr.g;
          const prev = quotes.filter(x => x.sure && x.s !== 'narrator').slice(-2);
          if (prev.length === 2 && prev[0].s !== prev[1].s) hint.push(prev[0].s);
          Object.assign(r, { s: null, how: attr ? attr.how : 'none', hint });
        }
        r.src = s;
        quotes.push(r);
        segs.push(r);
        prevInPara = r;
        lastQ = r;
      });
    });
    return { segs, quotes, unsure: quotes.filter(q => !q.sure).map(q => q.n) };
  }

  /* ---------- The small AI check, only for lines still unclear ---------- */
  function checkMessages(res, world, cast = castFor(world)) {
    const people = cast.people.map(p => `${p.id}: ${p.name}${p.g ? (p.g === 'f' ? ' (woman)' : ' (man)') : ''}`).join('\n');
    let passage = '', lastPi = -1;
    res.segs.forEach(s => {
      if (s.q && s.pi !== lastPi && passage) passage += '';
      if (s.q) passage += `[Q${s.n}${s.sure && s.s !== 'narrator' ? '=' + s.s : ''}]“${s.t}”`;
      else passage += s.t;
      if (s.q) lastPi = s.pi;
    });
    // Rebuild paragraph breaks from the parse.
    passage = res.segs.reduce((acc, s, i) => {
      const brk = i > 0 && s.pi !== undefined && res.segs[i - 1].pi !== undefined && s.pi !== res.segs[i - 1].pi ? '\n' : '';
      return acc + brk + (s.q ? `[Q${s.n}${s.sure && s.s !== 'narrator' ? '=' + s.s : ''}]“${s.t}”` : s.t);
    }, '');
    const ask = res.unsure.map(n => 'Q' + n).join(', ');
    return [
      { role: 'system', content: 'You label who speaks each quoted line in a story passage. Reply with JSON only.' },
      { role: 'user', content:
`SPEAKERS (id: who)
${people}
male: any other man or boy
female: any other woman or girl
narrator: not spoken aloud (a sign, a written line, a quoted word or title), or you cannot tell for sure

PASSAGE (every quoted line is marked [Qn]; [Qn=id] lines are already known)
${passage}

Who speaks ${ask}? Reply only with JSON like {"Q1":"orlova","Q2":"male"}, using only the ids above. If you are not sure, use "narrator".` },
    ];
  }

  function applyCheck(res, answers, world, cast = castFor(world)) {
    const a = answers && typeof answers === 'object' ? answers : {};
    res.quotes.forEach(q => {
      if (q.sure) return;
      const v = tagSpeaker(a['Q' + q.n] ?? a[q.n], cast);
      // Even the AI's answer must agree with a "she said"/"he said" next to the line.
      if (v && v !== 'narrator' && !(q.g && genderOfSpeaker(v, cast) && genderOfSpeaker(v, cast) !== q.g)) Object.assign(q, { s: v, sure: true, how: 'ai-check' });
    });
    res.unsure = res.quotes.filter(q => !q.sure).map(q => q.n);
    return res;
  }

  function parseAnswer(text) {
    const m = String(text || '').match(/\{[\s\S]*\}/);
    if (!m) return {};
    try { return JSON.parse(m[0]); } catch { return {}; }
  }

  /** The voice a speaker uses: a cast id, 'male'/'female' for everyone else, or 'narrator'. */
  function voiceRole(s, cast) {
    if (!s || s === 'narrator') return 'narrator';
    if (s === 'male' || s === 'female') return s;
    const p = cast.byId.get(s);
    if (!p) return 'narrator';
    if (p.major) return p.id;
    return p.g === 'f' ? 'female' : p.g === 'm' ? 'male' : 'narrator';
  }

  /** What to read aloud, in order: [{ text, role }], unconfirmed lines in the narrator's voice. */
  /** Backup for the no-dash rule: em dashes (and spaced en dashes or "--") become an ellipsis
   *  inside spoken lines and commas in narration. inQuote: true/false for one piece, or left out
   *  to follow the quote marks through a whole reply. */
  function undash(text, inQuote) {
    const DASH = /\s*(?:—|(?<=\S)\s+[–-]{1,2}\s+(?=\S)|(?<!-)--(?!-)|–(?!\d))\s*/y;
    let out = '', q = false, i = 0;
    const s = String(text);
    while (i < s.length) {
      DASH.lastIndex = i;
      const m = (s[i] === '—' || /\s|-|–/.test(s[i])) ? DASH.exec(s) : null;
      if (m && m[0].length) {
        const before = out.replace(/[ \t]+$/, ''), after = s.slice(i + m[0].length);
        const inside = inQuote === undefined ? q : inQuote;
        const lineStart = !before || /[\n“‘(\[]$/.test(before) || (q && before.endsWith('"'));
        const afterStop = /[.!?…]["”’)]*$/.test(before);
        const lineEnd = /^\s*$/.test(after) || /^[\n”’)\]]/.test(after) || (inside && after[0] === '"');
        if (lineStart) out = before;
        else if (afterStop && !/^\s*$/.test(after)) out = before + ' ';
        else if (lineEnd || inside) out = before.replace(/[,;:]$/, '') + (lineEnd ? '...' : '... ');
        else out = before.replace(/[,;:]$/, '') + ', ';
        i += m[0].length;
        continue;
      }
      const ch = s[i];
      if (ch === '“') q = true; else if (ch === '”') q = false; else if (ch === '"') q = !q; else if (ch === '\n') { if (/\n$/.test(out)) q = false; }
      out += ch; i++;
    }
    return out.replace(/,\s*([,.!?;:…])/g, '$1').replace(/\.\.\.\s*([,.!?;:])/g, '...');
  }

  // Pieces never run across a paragraph break; the first piece of each new paragraph is marked
  // pause: true, so a short natural pause can be left before it.
  function readingPlan(res, world, cast = castFor(world)) {
    const out = [];
    res.segs.forEach(s => {
      const role = s.q ? (s.sure ? voiceRole(s.s, cast) : 'narrator') : 'narrator';
      const t = undash(s.t.replace(/\s+/g, ' '), !!s.q).replace(/^[\s,;:—–-]+/, '').trim();
      if (!t || !/[\p{L}\p{N}]/u.test(t)) return;
      const last = out[out.length - 1];
      if (last && last.role === role && !s.q && !last.q && last.pi === s.pi) last.text += ' ' + t;
      else out.push({ text: t, role, q: !!s.q, pi: s.pi, pause: !!last && last.pi !== s.pi });
    });
    return out.map(({ text, role, pause }) => pause ? { text, role, pause } : { text, role });
  }

  /** The dialogue rules added to the narrator's instructions. */
  function narratorRule() {
    return `SPEAKER TAGS (hidden from the player; required)
- BEFORE writing the reply, work out exactly who will speak in it. Start the reply with a private cast record on its own first line, listing every speaker with an id, their name or a short description, and their gender:
  [[CAST: ellis = Mara Ellis, woman | calder = Ruth Calder, woman | clerk = the young clerk, man]]
  Use the fixed ids below for those characters. For anyone else, make a short lowercase id (calder, clerk, guard2). The record is only for your own records and the voices: it is hidden, so never mention it or refer to it in the story.
- Put a speaker tag right before the opening quote mark of EVERY line of spoken dialogue, with no space: [[V: id]]"Words." Every id must match someone in this reply's CAST record.
- Use exactly ONE quote mark to open and ONE to close. Never put a quote mark before the tag or a second one after it. Wrong: “[[V: id]]"Words." or [[V: id]]“"Words." Right: [[V: id]]"Words."
- If one line is split by narration ("Wait," she said, "listen."), tag both halves.
- ids: ${CAST.map(c => c.id + ' = ' + c.name).join('; ')}.
- Quoted words nobody says aloud (a sign, a letter, a title): [[V: narrator]].
- Use only ids from the record (or narrator). Never write tags anywhere else, and never mention them.`;
  }

  /** Does an [[AWAIT: id]] tag hold up? The named speaker must actually say something in the reply
   *  (a line confirmed as theirs, or one whose speaker is still unconfirmed). */
  function awaitHolds(text, id, world, cast = castFor(world)) {
    id = String(id || '').trim().toLowerCase();
    if (!id || id === 'narrator') return false;
    const res = resolve(String(text).replace(/\[\[\s*AWAIT[^\]]*\]\]/gi, ''), world, cast);
    const quotes = res.segs.filter(s => s.q);
    if (!quotes.length) return false;
    const known = id === 'male' || id === 'female' || cast.byId.has(id);
    if (!known) return true;   // a speaker outside the cast list: any spoken line will do
    return quotes.some(s => !s.sure || s.s === id || voiceRole(s.s, cast) === id);
  }

  /* ---------- Words spelled the same but said two ways (audio only) ---------- */
  // For each word: when the context clearly calls for the less usual reading, the audio text gets
  // Eleven v4's inline IPA (/.../) or, on models without pronunciation support, a respelling.
  // The text on screen is never touched. Anything unclear is left as it is.
  const HOMO = {
    live:    { ipa: '/laɪv/',     say: 'lyve' },
    read:    { ipa: '/rɛd/',      say: 'red' },
    lead:    { ipa: '/lɛd/',      say: 'led' },
    wind:    { ipa: '/waɪnd/',    say: 'wynd' },
    winds:   { ipa: '/waɪndz/',   say: 'wynds' },
    tear:    { ipa: '/tɛr/',      say: 'tair' },
    tears:   { ipa: '/tɛrz/',     say: 'tairs' },
    bow:     { ipa: '/boʊ/',      say: 'boe' },
    close:   { ipa: '/kloʊs/',    say: 'clohss' },
    wound:   { ipa: '/waʊnd/',    say: 'wownd' },
    minute:  { ipa: '/maɪˈnuːt/', say: 'my-noot' },
    record:  { ipa: '/rɪˈkɔrd/',  say: 'ri-cord' },
    records: { ipa: '/rɪˈkɔrdz/', say: 'ri-cords' },
  };
  const MODAL = "to|will|would|can|could|should|must|might|may|'ll|n't|not|please|let's|i|we|you|they";
  const WEATHER_WIND = 'the|a|cold|colder|high|strong|bitter|icy|east|west|north|south|northern|southern|eastern|western|mountain|winter|night|morning|evening|sea|warm|biting';
  const TIME = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|\\d';
  const WIND_ON = 'up|down|through|along|around|round|its|their|between|past|toward|towards|back|away|into|across|over|the|it|them|a|his|her';
  const RULES = {
    live: (b, a) => new RegExp(`^(?:broadcast|broadcasts|feed|show|shows|music|wire|wires|coverage|audience|television|tv|radio|camera|cameras|stream|report|reports|event|performance|recording|round|rounds|ammunition|shell|shells|bait|cable|line|current|signal|mic|microphone|update|updates|on air|at (?:${TIME})|from|tonight|now\\b)`).test(a)
      || /(?:^|\s)(?:broadcast|broadcasts|broadcasting|aired|airs|airing|stream|streams|streamed|streaming|cover|covers|covered|covering|film|films|filmed|filming|report|reports|reported|reporting|watch|watched|watching)(?: (?:it|them|this|that|everything|the \w+))?$/.test(b) && /^(?:[,.!?;:]|$|on |at |from |to |tonight|now)/.test(a)
      || /(?:^|\s)(?:go|goes|going|went|gone|we're|we are|you're|you are|they're|they are|it's|it is|is|are|was|were|be|being|been|still)$/.test(b) && /^(?:[,.!?;:]|$|on |at |from |in (?:five|ten|a|one|two|three)|now|tonight)/.test(a),
    read: (b, a) => /(?:^|\s)(?:had|has|have|having|'d|'ve|was|were|been|being|is|are|be|get|got|well|already|just|once|i've|she's|he's|they've|we've|you've)$/.test(b)
      || /^(?:[^.!?]*\b(?:yesterday|last (?:night|week|month|year|time)|ago|earlier today|this morning|that morning)\b)/.test(a) && /(?:^|\s)(?:i|he|she|we|they|you)$/.test(b),
    lead: (b, a) => /^(?:pipe|pipes|paint|weight|weights|lining|lined|roof|roofs|shot|bullet|bullets|poisoning|seal|seals|sheet|sheets|ingot|ingots|ore|glass|crystal|soldier|soldiers|box|crate|casing|plate|plates|apron)\b/.test(a)
      || /(?:^|\s)(?:of|like|as|with|molten|pencil|solid|heavy)$/.test(b) && !/^(?:the|a|role|roles|singer|story|stories|in|on|to)\b/.test(a),
    wind: (b, a) => !new RegExp(`(?:^|\\s)(?:${WEATHER_WIND})$`).test(b) && (new RegExp(`(?:^|\\s)(?:${MODAL})$`).test(b) && new RegExp(`^(?:${WIND_ON})\\b`).test(a) || /^(?:it|them) up\b|^up the\b|^down the\b|^the (?:clock|watch|key|rope|cable|crank|spring)\b/.test(a)),
    winds: (b, a) => !new RegExp(`(?:^|\\s)(?:${WEATHER_WIND})$`).test(b) && /(?:road|path|river|stream|line|track|trail|street|stair|stairs|staircase|lane|route|cable|corridor|hall|queue|procession|she|he|it|that|which|who)$/.test(b) && /^(?:up|down|through|along|around|round|its|their|between|past|toward|towards|back|away|into|across|over)\b/.test(a),
    tear: (b, a) => /^(?:apart|open|off|away|loose|free|down|through|into|out of|it\b|them\b|the (?:paper|letter|page|seal|envelope|fabric|cloth|door|wall|roof|banner|banners|poster|posters)|(?:up|at) (?:the|it|a|an|his|her|their|my|your|our|them|that|this))/.test(a) || /(?:^|\s)(?:wear and|to|will|would|could|can|'ll|n't|must|might)$/.test(b),
    tears: (b, a) => !/(?:^|\s)(?:in|her|his|their|my|your|our|of|the|with|through|into|back|holding)$/.test(b) && /^(?:apart|open|off|away|loose|free|down|through|into|out of|it\b|them\b|up (?:the|it|a|an|his|her|their|my|your|our|them|that|this)|at (?:the|it|a|an|his|her|their|my|your|our|them|that|this) (?:paper|letter|page|seal|envelope|fabric|cloth|door|wall|banner|poster|knot|rope))/.test(a),
    bow: (b, a) => /^(?:tie|ties|and arrow|and arrows|string|strings)\b/.test(a) || /(?:silk|satin|ribbon|velvet|paper|hair|neat|tidy|tied|tie|tying|knotted|in a|into a|with a ribbon)$/.test(b) && !/^(?:to|before|low|deeply|her|his|their|your|my)\b/.test(a),
    close: (b, a) => /^(?:to|by|behind|beside|together|enough|call|calls|friend|friends|range|quarters|attention|eye|watch|second|race|relative|relatives|family|ally|allies|contact|look|by\b)/.test(a)
      || /(?:^|\s)(?:too|so|very|quite|that|this|up|stay|stays|stayed|staying|come|comes|came|get|gets|got|stand|stands|stood|draw|draws|drew|keep|keeps|kept|hold|holds|held|sit|sits|sat|lean|leans|leaned|is|are|was|were|it's|feel|feels|felt|seem|seems|seemed|be)$/.test(b) && /^(?:[,.!?;:]|$|and\b|but\b|now\b|enough|together|behind|beside|to|by)/.test(a),
    wound: (b, a) => !/(?:^|\s)(?:a|the|his|her|their|my|your|our|its|old|fresh|deep|open|this|that)$/.test(b) && (/^(?:up|down|around|round|through|along|its way|their way|back|tight|tightly|the (?:clock|watch|key|rope|cable|crank|spring))\b/.test(a) || /(?:^|\s)(?:tightly|tight|had|was|were|been|is)$/.test(b) && /^(?:[,.!?;:]|$|up|around|round|tight)/.test(a)),
    minute: (b, a) => /(?:^|\s)(?:a|the|so|too|most|in)$/.test(b) && /^(?:detail|details|amount|amounts|change|changes|difference|differences|fraction|crack|cracks|trace|traces|particle|particles|flaw|flaws|adjustment|adjustments|movement|movements|tremor|tremors|shift|shifts|quantity|quantities|variation|variations|scale|error|errors)\b/.test(a) || /(?:^|\s)(?:so|too|most|very)$/.test(b),
    record: (b, a) => new RegExp(`(?:^|\\s)(?:${MODAL}|and|or|also|still|always|never|carefully|quietly)$`).test(b) && /^(?:it|them|everything|every|what|each|this|that|the|his|her|their|a|an|our|my|your|whatever|how|who|where|when|[,.!?;:]|$)/.test(a),
    records: (b, a) => /(?:^|\s)(?:she|he|it|who|which|that|and|also|still|always|never|carefully|quietly)$/.test(b) && /^(?:it|them|everything|every|what|each|this|that|the|his|her|their|a|an|our|whatever|how|who|where|when)\b/.test(a),
  };
  /** Audio-only text: fixes the reading of live, read, lead, wind, tear, bow, close, wound, minute and record
   *  from context. ipa = true for models that read inline IPA (Eleven v4); otherwise a respelling. */
  function pronounce(text, ipa) {
    const src = String(text);
    return src.replace(/\b(live|read|lead|winds|wind|tears|tear|bow|close|wound|minute|records|record)\b/gi, (w, _, off) => {
      const k = w.toLowerCase(), rule = RULES[k];
      const b = src.slice(Math.max(0, off - 40), off).toLowerCase().replace(/[’]/g, "'").split(/[.!?;:"“”]/).pop().replace(/[,—–-]/g, ' ').replace(/\s+/g, ' ').trim();
      const a = src.slice(off + w.length, off + w.length + 60).toLowerCase().replace(/^[\s"”’']+/, '').replace(/\s+/g, ' ');
      if (!rule || !rule(b, a)) return w;
      const alt = ipa ? HOMO[k].ipa : HOMO[k].say;
      return !ipa && /^[A-Z]/.test(w) ? alt[0].toUpperCase() + alt.slice(1) : alt;
    });
  }

  /* ---------- The narrator's own planning must never reach the story ---------- */
  // A line is self-talk when, outside dialogue, tags and *italic thoughts*, it talks about the reply itself:
  // first person ("Let me add...", "I should..."), tag names ("no AWAIT"), notes ("Faith: maybe..."), "Good." alone.
  const META_START = /^(?:faith|mood|beat|hint|hints|tags?|speaker tags?|cast|await|weather|note|notes|draft|plan|check|checklist|reminder|wait|hmm+|okay|ok|good|great|fine|actually|done|revised?|revision|final(?: version| draft)?|rewrite|rewriting|scene|reply|response|word count|length)\s*(?:[:.,!?-]|$|\.\.\.)/i;
  const META_FIRST_PERSON = /\b(?:let me|let's|i'll|i will|i need to|i should|i must|i think|i'm going to|i am going to|i can|i want to|i'd|we need to|we should|now i|now let)\b/i;
  const META_TALK = /\b(?:the (?:user|player|god action|prompt|instructions|rules|reply|response|draft|narration|current beat)|this reply|my reply|my response|first draft|second draft|another draft|try again|start over|rewrite (?:it|this|the)|add (?:the |a |an )?(?:tag|await|faith|beat|hint)|no tag|present tense|em dash(?:es)?|speaker tag)\b/i;
  const TAG_NAMES = /\b(?:AWAIT|FAITH|MOOD|BEAT|HINT|CAST|PROMISE|KEPT|BROKEN|DEATH|CHANGE|WEATHER)\b/;
  function isSelfTalk(line) {
    const out = String(line).replace(/\[\[[\s\S]*?\]\]/g, ' ').replace(/[“"][^“”"]*(?:[”"]|$)/g, ' ').replace(/\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!out) return false;
    return META_START.test(out) || META_FIRST_PERSON.test(out) || META_TALK.test(out) || TAG_NAMES.test(out);
  }
  const visibleLen = t => t.replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\s+/g, ' ').trim().length;
  const opening = t => t.replace(/\[\[[\s\S]*?\]\]/g, ' ').toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, 7).join(' ');

  /** Remove planning and self-talk, and keep only the final draft if the scene was written twice. */
  function cleanReply(raw) {
    let t = String(raw).replace(/<think>[\s\S]*?<\/think>\s*/gi, '');
    const open = t.search(/<think>/i);
    if (open !== -1) t = t.slice(0, open);   // still thinking: show nothing of it
    t = t.replace(/<\/?think>/gi, '');
    const lines = t.split('\n');
    const meta = lines.map(isSelfTalk);
    let keep = lines.map((l, i) => !meta[i]);
    let from = 0;
    const lastMeta = meta.lastIndexOf(true);
    if (lastMeta !== -1) {
      const before = lines.slice(0, lastMeta).filter((l, i) => !meta[i]).join('\n');
      const after = lines.slice(lastMeta + 1).join('\n');
      // Story on both sides of the planning: the part after it is the final draft.
      if (visibleLen(after) >= 80 && visibleLen(before) >= 80) from = lastMeta + 1;
    }
    // The same scene started again without any notes in between: keep the last start.
    const story = lines.map((l, i) => ({ l, i })).filter(x => x.i >= from && keep[x.i] && visibleLen(x.l) >= 30);
    if (story.length > 1) {
      const first = opening(story[0].l);
      const again = story.slice(1).filter(x => first.split(' ').length >= 5 && opening(x.l) === first).pop();
      if (again && visibleLen(lines.slice(again.i).join('\n')) >= 80) from = again.i;
    }
    let out = lines.filter((l, i) => i >= from && keep[i]).join('\n');
    // Keep the cast record (voices need it) if only the dropped draft had one.
    if (from > 0 && !/\[\[\s*CAST\s*:/i.test(out)) {
      const rec = lines.slice(0, from).join('\n').match(/\[\[\s*CAST\s*:[\s\S]*?\]\]/i);
      if (rec) out = rec[0] + '\n' + out;
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }

  return { CAST, ROLES, castFor, parse, resolve, checkMessages, applyCheck, parseAnswer, readingPlan, voiceRole, narratorRule, tagSpeaker, castRecord, pronounce, cleanReply, undash, awaitHolds, fixQuotes, quotesBalanced };
})();
