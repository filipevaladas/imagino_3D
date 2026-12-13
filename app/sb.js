/* Imagino 3D Gestor: ligação ao Supabase.
   Faz de ponte entre o gestor (que foi escrito para a base de dados dos artefactos do Claude)
   e o Supabase: login, dados com cópia local para funcionar offline, fila de alterações
   feitas sem rede, sincronização em tempo real entre dispositivos e ficheiros (imagens). */
(function () {
  'use strict';
  const CFG = {
    url: 'https://wbgzclohezhklbrwjevw.supabase.co',
    key: 'sb_publishable_QXEOXc3-PPHjxRZ_YvSddg_D_Uev9fx',
    bucket: 'ficheiros'
  };
  const sb = window.supabase.createClient(CFG.url, CFG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'i3d-auth' }
  });
  const PUB = CFG.url + '/storage/v1/object/public/' + CFG.bucket + '/';
  window.SB = sb;
  window.BLOB = id => PUB + encodeURIComponent(id);

  /* ---------- sessão ---------- */
  let SESSION = null, readyOk;
  const READY = new Promise(r => { readyOk = r; });
  window.SBME = () => (SESSION && SESSION.user) || null;
  window.SBOUT = async () => {
    try { await sb.auth.signOut(); } catch (e) {}
    try { Object.keys(localStorage).filter(k => k.startsWith(LS) || k === QK).forEach(k => localStorage.removeItem(k)); } catch (e) {}
    location.reload();
  };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function loginScreen(msg) {
    let box = document.getElementById('sbauth');
    if (!box) { box = document.createElement('div'); box.id = 'sbauth'; document.body.appendChild(box); }
    box.innerHTML = `<form class="auth-card" autocomplete="on">
      <img src="img/logo-palavra.png" alt="IMAGINO 3D" class="auth-logo">
      <h1>Entrar</h1><p class="auth-sub">Gestor de negócio</p>
      <div class="fld"><label for="sb-e">Email</label><input id="sb-e" name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
      <div class="fld"><label for="sb-p">Password</label><input id="sb-p" name="password" type="password" autocomplete="current-password" required></div>
      <p class="auth-err" role="alert">${esc(msg || '')}</p>
      <button class="btn primary" type="submit">Entrar</button></form>`;
    const f = box.querySelector('form');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const bt = f.querySelector('button'), er = f.querySelector('.auth-err');
      bt.disabled = true; bt.textContent = 'A entrar…'; er.textContent = '';
      const { data, error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      if (error || !data.session) {
        bt.disabled = false; bt.textContent = 'Entrar';
        er.textContent = !navigator.onLine ? 'Sem ligação à internet. Tenta quando tiveres rede.' : 'Email ou password incorretos.';
        return;
      }
      SESSION = data.session; box.remove(); readyOk();
    });
    setTimeout(() => { const i = box.querySelector('#sb-e'); if (i) i.focus(); }, 50);
  }
  (async () => {
    let s = null;
    try { s = (await sb.auth.getSession()).data.session; } catch (e) {}
    if (s) { SESSION = s; readyOk(); return; }
    if (document.body) loginScreen(); else document.addEventListener('DOMContentLoaded', () => loginScreen());
  })();
  sb.auth.onAuthStateChange((ev, s) => {
    if (s) SESSION = s;
    if (ev === 'SIGNED_OUT') location.reload();
  });

  /* ---------- cópia local e fila offline ---------- */
  const LS = 'i3d-c:', QK = 'i3d-fila';
  const clone = o => JSON.parse(JSON.stringify(o == null ? {} : o));
  const MEM = {};      // col -> { id: data }
  const LIVE = {};     // col -> true quando já veio do servidor nesta sessão
  const SUBS = {};     // col -> Set(fn)
  const load = col => { if (!MEM[col]) { try { MEM[col] = JSON.parse(localStorage.getItem(LS + col)) || null; } catch (e) { MEM[col] = null; } } return MEM[col]; };
  const persist = col => { try { localStorage.setItem(LS + col, JSON.stringify(MEM[col] || {})); } catch (e) {} };
  let QUEUE = []; try { QUEUE = JSON.parse(localStorage.getItem(QK)) || []; } catch (e) { QUEUE = []; }
  const saveQ = () => { try { localStorage.setItem(QK, JSON.stringify(QUEUE)); } catch (e) {} if (window.SBSTATUS) SBSTATUS(); };
  window.SBPENDING = () => QUEUE.length;

  function applyOp(op) {
    const m = MEM[op.col] || (MEM[op.col] = {});
    if (op.op === 'set') m[op.id] = clone(op.data); else delete m[op.id];
  }
  function emit(col) {
    const m = MEM[col];
    const subs = SUBS[col]; if (!subs) return;
    const fromCache = !LIVE[col];
    subs.forEach(fn => { try { fn(m, fromCache); } catch (e) { console.error(e); } });
  }

  const isNet = err => !navigator.onLine || /fetch|network|load failed|timeout|offline/i.test(String(err && (err.message || err)));
  async function exec(op) {
    if (op.op === 'set') {
      const { error } = await sb.from('docs').upsert({ col: op.col, id: op.id, data: op.data, updated_at: new Date().toISOString() });
      if (error) throw error;
    } else {
      const { error } = await sb.from('docs').delete().eq('col', op.col).eq('id', op.id);
      if (error) throw error;
    }
  }
  let flushing = null;
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      while (QUEUE.length && navigator.onLine) {
        const op = QUEUE[0];
        try { await exec(op); QUEUE.shift(); saveQ(); }
        catch (e) {
          if (isNet(e)) break;
          console.error('Alteração recusada pelo servidor', e);
          QUEUE.shift(); saveQ();
          await fetchCol(op.col);
          if (window.toast) toast('Uma alteração não foi aceite pelo servidor e foi anulada.');
        }
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function fetchCol(col) {
    const out = {}; const step = 1000;
    for (let from = 0; ; from += step) {
      const { data, error } = await sb.from('docs').select('id,data').eq('col', col).range(from, from + step - 1);
      if (error) throw error;
      data.forEach(r => { out[r.id] = r.data; });
      if (data.length < step) break;
    }
    MEM[col] = out;
    QUEUE.filter(op => op.col === col).forEach(applyOp);   // alterações ainda por enviar ficam visíveis
    LIVE[col] = true; persist(col); emit(col);
  }
  async function refreshAll() {
    for (const col of Object.keys(SUBS)) { try { await fetchCol(col); } catch (e) {} }
  }

  /* tempo real: alterações feitas noutro dispositivo aparecem logo */
  let channel = null;
  function realtime() {
    if (channel) return;
    channel = sb.channel('docs-all')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
        const r = p.eventType === 'DELETE' ? p.old : p.new; if (!r || !r.col || !SUBS[r.col]) return;
        if (QUEUE.some(op => op.col === r.col && op.id === r.id)) return;
        const m = MEM[r.col] || (MEM[r.col] = {});
        if (p.eventType === 'DELETE') delete m[r.id]; else m[r.id] = r.data;
        persist(r.col); emit(r.col);
      })
      .subscribe();
  }
  async function resync() { if (!SESSION || !navigator.onLine) return; await flush(); await refreshAll(); if (window.SBSTATUS) SBSTATUS(); }
  window.addEventListener('online', resync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resync(); });

  function subscribe(col, fn, onErr) {
    (SUBS[col] || (SUBS[col] = new Set())).add(fn);
    const cached = load(col);
    if (cached) { QUEUE.filter(op => op.col === col).forEach(applyOp); setTimeout(() => fn(MEM[col], true), 0); }
    realtime();
    fetchCol(col).catch(e => { if (!cached && onErr) onErr(e); });
    return () => SUBS[col].delete(fn);
  }
  async function write(op) {
    load(op.col); applyOp(op); persist(op.col);
    QUEUE.push(op); saveQ(); emit(op.col);
    await flush();
    if (window.SBSTATUS) SBSTATUS();
  }

  /* ---------- API no formato que o gestor já usa ---------- */
  const mkDoc = (col, id) => ({
    id,
    set: data => write({ op: 'set', col, id, data: clone(data) }),
    delete: () => write({ op: 'del', col, id }),
    get: async () => { const m = load(col) || {}; return snapDoc(id, m[id]); },
    onSnapshot(cb, onErr) {
      return subscribe(col, (m, fromCache) => cb(Object.assign(snapDoc(id, m && m[id]), { metadata: { fromCache } })), onErr);
    }
  });
  const snapDoc = (id, d) => ({ id, exists: d !== undefined, data: () => (d === undefined ? undefined : clone(d)), metadata: { fromCache: false } });
  const DB = {
    collection: col => ({
      doc: id => mkDoc(col, id),
      onSnapshot(cb, onErr) {
        return subscribe(col, (m, fromCache) => {
          const docs = Object.keys(m || {}).map(id => snapDoc(id, m[id]));
          cb({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache } });
        }, onErr);
      }
    }),
    doc: path => { const [col, id] = String(path).split('/'); return mkDoc(col, id); }
  };
  window.SBDB = DB;
  window.SBFLUSH = resync;

  const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const ASSETS = {
    async upload(blob) {
      const id = hex(), type = blob.type || 'application/octet-stream';
      const { error } = await sb.storage.from(CFG.bucket).upload(id, blob, { contentType: type, upsert: false, cacheControl: '31536000' });
      if (error) throw error;
      return { id, url: window.BLOB(id), contentType: type, size: blob.size };
    },
    async put(id, blob) {
      const { error } = await sb.storage.from(CFG.bucket).upload(id, blob, { contentType: blob.type || 'application/octet-stream', upsert: true, cacheControl: '31536000' });
      if (error) throw error;
    },
    async delete(id) { await sb.storage.from(CFG.bucket).remove([id]); }
  };
  window.SBASSETS = ASSETS;

  const DOWNLOADS = {
    async save({ filename, data }) {
      const file = new File([data], filename, { type: data.type || 'application/octet-stream' });
      if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return; }
        catch (e) { if (e && e.name === 'AbortError') { const x = new Error('cancelado'); x.code = 'cancelled'; throw x; } }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  };

  const USER = { id: async () => (SESSION && SESSION.user.id) || null, can: async () => true, email: () => (SESSION && SESSION.user.email) || '' };

  /* ---------- assistente Imaginário e leituras da web (função "imaginario" no Supabase) ---------- */
  const fail = (code, message, text) => Object.assign(new Error(message), { code, text });
  async function callFn(payload, signal) {
    if (!navigator.onLine) throw fail('offline', 'Sem rede. Tenta quando tiveres ligação.');
    const { data } = await sb.auth.getSession();
    const tok = data && data.session && data.session.access_token;
    if (!tok) throw fail('session_expired', 'A sessão expirou.');
    let r;
    try {
      r = await fetch(CFG.url + '/functions/v1/imaginario', {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', apikey: CFG.key, Authorization: 'Bearer ' + tok },
        body: JSON.stringify(payload)
      });
    } catch (e) { if (e && e.name === 'AbortError') throw fail('cancelled', 'Interrompido.'); throw fail('offline', 'Sem ligação ao servidor.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = j.code || (r.status === 429 ? 'rate_limited' : r.status === 401 ? 'session_expired' : r.status === 404 ? 'tools_unavailable' : 'erro');
      throw fail(code, j.erro || j.error || ('Erro ' + r.status));
    }
    return j;
  }
  const toB64 = b => new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.onerror = ko; f.readAsDataURL(b); });
  const EFF = { quick: 'low', default: 'medium', complex: 'high' };
  async function SAMPLE(input, opts = {}) {
    const msgs = typeof input === 'string' ? [{ role: 'user', content: input }] : input.map(m => ({ role: m.role, content: m.content }));
    if (opts.images && opts.images.length) {
      const last = msgs[msgs.length - 1], blocks = [];
      for (const b of opts.images.slice(0, 4)) blocks.push({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await toB64(b) } });
      blocks.push({ type: 'text', text: typeof last.content === 'string' ? last.content : JSON.stringify(last.content) });
      msgs[msgs.length - 1] = { role: 'user', content: blocks };
    }
    const tdefs = opts.tools || [];
    const tools = tdefs.map(t => ({ name: t.name, description: t.description || '', input_schema: t.inputSchema || { type: 'object', properties: {} } }));
    let text = '';
    for (let i = 0; i < 15; i++) {
      if (opts.signal && opts.signal.aborted) throw fail('cancelled', 'Interrompido.', text);
      const r = await callFn({ tipo: 'claude', messages: msgs, tools, effort: EFF[opts.modelTier] || 'medium' }, opts.signal);
      const t = (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
      if (t) { text = text ? text + '\n\n' + t : t; if (opts.onText) opts.onText({ text, delta: t }); }
      if (r.stop_reason === 'refusal') throw fail('refused', 'O pedido não pôde ser respondido.', text);
      if (r.stop_reason !== 'tool_use') return { text, truncated: r.stop_reason === 'max_tokens' };
      msgs.push({ role: 'assistant', content: r.content });      // devolvido sem alterações (inclui o raciocínio)
      const results = [];
      for (const b of r.content.filter(x => x.type === 'tool_use')) {
        const tool = tdefs.find(x => x.name === b.name);
        try {
          if (!tool) throw new Error('Ferramenta desconhecida: ' + b.name);
          const out = await tool.execute(b.input || {}, { signal: opts.signal });
          results.push({ type: 'tool_result', tool_use_id: b.id, content: typeof out === 'string' ? out : JSON.stringify(out === undefined ? 'ok' : out) });
        } catch (e) { results.push({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: String((e && e.message) || e) }); }
      }
      msgs.push({ role: 'user', content: results });
    }
    return { text, truncated: true };
  }
  SAMPLE.limits = async () => ({ tools: true, images: { maxCount: 4 } });
  SAMPLE.json = async (prompt, opts = {}) => {
    const r = await SAMPLE(String(prompt) + '\n\nResponde apenas com JSON válido, sem texto antes nem depois.', opts);
    const m = r.text.match(/[\[{][\s\S]*[\]}]/);
    try { return JSON.parse(m ? m[0] : r.text); } catch (e) { throw fail('bad_json', 'Resposta sem JSON válido.', r.text); }
  };
  const MCP = {
    callTool: async (_server, _tool, args) => {
      const r = await callFn({ tipo: 'firecrawl', args });
      // a Firecrawl pode responder 200 com um erro dentro (ex.: termos por aceitar, sem créditos)
      const a = r && r.data && Array.isArray(r.data.alexandria) ? r.data.alexandria[0] : null;
      if (a && (a.error || a.data == null)) {
        const er = a.error || {};
        throw fail(er.code || 'erro', 'Firecrawl: ' + (er.message || er.code || JSON.stringify(a).slice(0, 200)));
      }
      if (r && r.success === false) throw fail('erro', 'Firecrawl: ' + (r.error || 'pedido recusado'));
      return r;
    }
  };

  /* O gestor pede as capacidades através de claude.use(nome). */
  window.claude = {
    use: async name => {
      await READY;
      return { db: DB, assets: ASSETS, user: USER, downloads: DOWNLOADS, sample: SAMPLE, mcp: MCP }[name] || null;
    }
  };
})();
