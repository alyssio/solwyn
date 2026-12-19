/* AI calls. OpenAI-compatible streaming (pattern from roleplay-app), plus an
   offline "demo" narrator so the site can be tried without a key. */
window.AI = (() => {
  const CFG = window.SOLWYN_CONFIG;

  function redact(value, key) {
    if (typeof value !== 'string') return '';
    const k = (key || '').trim();
    return (k ? value.split(k).join('[redacted]') : value).trim().slice(0, 300);
  }

  function parseLine(line, key) {
    const t = line.trim();
    if (!t.startsWith('data:')) return null;
    const data = t.slice(5).trim();
    if (data === '[DONE]') return { done: true };
    let ev;
    try { ev = JSON.parse(data); } catch { return null; }
    if (ev.error) throw new Error(redact(typeof ev.error === 'string' ? ev.error : ev.error.message, key) || 'The AI provider returned an error.');
    const choice = ev.choices && ev.choices[0];
    return { content: choice && choice.delta && choice.delta.content, finished: !!(choice && choice.finish_reason) };
  }

  /**
   * Stream a chat completion.
   * @param {object} o  { settings, messages, signal, onText(fullText), purpose, demoContext }
   * @returns {Promise<string>} the full reply text
   */
  async function chat(o) {
    const settings = o.settings;
    const provider = settings.provider || CFG.defaults.provider;
    if (provider === 'demo') return demoChat(o);

    const cfg = CFG.providers[provider];
    if (!cfg) throw new Error('Unknown AI provider.');
    const key = (settings.apiKeys && settings.apiKeys[provider] || '').trim();
    if (!key) {
      const e = new Error(`Add your ${cfg.name} API key in Settings (or choose the Demo provider).`);
      e.code = 'NO_KEY';
      throw e;
    }
    const model = (settings.models && settings.models[provider]) || cfg.models[0];
    const body = { model, temperature: Number(settings.temperature ?? CFG.defaults.temperature), stream: true, messages: o.messages };
    if (o.maxTokens) body.max_tokens = o.maxTokens;

    const controller = new AbortController();
    const outer = o.signal;
    const onOuterAbort = () => controller.abort();
    if (outer) { if (outer.aborted) controller.abort(); else outer.addEventListener('abort', onOuterAbort); }

    let timer = setTimeout(() => controller.abort(new Error('timeout')), CFG.firstTokenTimeout);
    const resetIdle = () => { clearTimeout(timer); timer = setTimeout(() => controller.abort(new Error('timeout')), CFG.idleTimeout); };

    let full = '';
    let reader = null;
    try {
      const res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${key}`,
          'HTTP-Referer': location.href,
          'X-Title': CFG.shortTitle,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const msg = redact((err.error && err.error.message) || err.message, key);
        throw new Error(res.status === 429 ? 'Rate limited. Wait a moment and try again.'
          : res.status === 401 ? 'The API key was rejected. Check it in Settings.'
          : `HTTP ${res.status}${msg ? ' — ' + msg : ''}`);
      }
      reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let done = false;
      const handle = line => {
        const ev = parseLine(line, key);
        if (!ev) return;
        if (ev.done || ev.finished) done = true;
        if (typeof ev.content === 'string' && ev.content) {
          full += ev.content;
          resetIdle();
          o.onText && o.onText(full);
        }
      };
      while (!done) {
        const r = await reader.read();
        if (r.done) break;
        buf += dec.decode(r.value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const l of lines) { handle(l); if (done) break; }
      }
      buf += dec.decode();
      if (buf && !done) handle(buf);
      if (!full.trim()) throw new Error('The AI ended the reply without any text.');
      return full;
    } catch (err) {
      if (outer && outer.aborted) { const e = new Error('Stopped.'); e.code = 'ABORTED'; e.partial = full; throw e; }
      if (controller.signal.aborted) throw new Error('The AI took too long to answer. Try again.');
      if (err instanceof TypeError) throw new Error('Could not reach the AI provider. Check your connection.');
      throw err;
    } finally {
      clearTimeout(timer);
      if (outer) outer.removeEventListener('abort', onOuterAbort);
      if (reader) { reader.cancel().catch(() => {}); }
    }
  }

  /* ---------- Demo narrator (offline) ---------- */
  const sleep = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('Stopped.'), { code: 'ABORTED' })); }, { once: true });
  });

  function demoText(o) {
    const c = o.demoContext || {};
    if (o.purpose === 'speakers') return '{}';
    if (o.purpose === 'summary' || o.purpose === 'compact') {
      return `In ${c.city || 'the city'}, ${c.threadTitle ? '"' + c.threadTitle + '"' : 'this part of the story'} unfolded: ` +
        (c.recap || 'the people went about their lives while the god watched.') +
        ' The god\u2019s signs were noticed, and the mystery deepened.';
    }
    const who = c.character || 'a passer-by';
    const place = c.place || 'the streets';
    const act = c.action;
    const p1 = act
      ? `The city feels it before anyone can name it. ${act.mode === 'weather' ? 'The sky shifts over the rooftops' : 'A warm hush rolls through ' + place}, and ${who} stops mid-step, one hand pressed to their chest. *Something answered.*`
      : `Evening settles over ${c.city || 'the city'} in soft layers of blue and gold. Cable cars hum along their wires, and a few slow snowflakes drift down ${place}.`;
    const p2 = `"Did you feel that?" ${who} whispers to no one in particular. Nearby, a lantern seller laughs it off, but she keeps glancing at the sky.`;
    const p3 = c.beat ? `Somewhere in the city, the story leans forward: ${c.beat.replace(/\.$/, '')}.` : 'The evening goes on, a little brighter than before.';
    const tags = ['[[FAITH: +' + (act ? 4 : 1) + ' | ' + (act ? 'the people noticed a sign' : 'a calm evening') + ']]'];
    if (c.character) tags.push(`[[MET: ${c.character} | noticed the god\u2019s presence]]`);
    if (c.beat) tags.push('[[BEAT]]');
    if (c.hintId) tags.push(`[[HINT: ${c.hintId}]]`);
    const asks = /One Above/i.test(((act && act.text) || '') + ' ' + (c.beat || ''));
    if (asks) tags.push('[[AWAIT: female | prayer]]');
    const talk = act && /\b(talk|speak|argue|discuss)/i.test(act.text || '');
    const p5 = talk ? '\n\nOrlova turns from the window of the Summit Chamber.\n\n[[V: orlova]]"You felt that too," she says.\n\n[[V: brandt]]"Everyone in the Spire felt it," Brandt says. "Even the snow stopped to listen."' : '';
    const p4 = asks ? `\n\n${who} looks up at the sky. [[V: female]]"If you are listening, please answer me."` : '';
    const rec = [talk ? 'orlova = Nadia Orlova, woman | brandt = Mikhail Brandt, man' : '', asks ? 'female = a woman in the street, woman' : ''].filter(Boolean).join(' | ');
    return `${rec ? '[[CAST: ' + rec + ']]\n' : ''}${p1}\n\n${p2}${p5}\n\n${p3}${p4}\n\n${tags.join('\n')}`;
  }

  async function demoChat(o) {
    const text = demoText(o);
    if (!o.onText) { await sleep(150, o.signal); return text; }
    let out = '';
    const parts = text.match(/\S+\s*/g) || [text];
    for (let i = 0; i < parts.length; i += 3) {
      await sleep(40, o.signal);
      out += parts.slice(i, i + 3).join('');
      o.onText(out);
    }
    return out;
  }

  return { chat };
})();
