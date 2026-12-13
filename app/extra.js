/* Imagino 3D Gestor: funções só da web app (cópia de segurança, modo offline, instalação). */
'use strict';
(function () {
  /* ---------- estado da ligação ---------- */
  window.SBSTATUS = () => sched();
  window.addEventListener('online', () => sched());
  window.addEventListener('offline', () => sched());

  /* ---------- cópia de segurança ---------- */
  const BK = { file: null, data: null, busy: false, msg: '' };
  const count = j => Object.values(j.colecoes || {}).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0);
  window.bkHtml = () => `<div class="panel" style="padding:20px;margin-top:20px"><h3 class="sec-h" style="margin:0 0 6px">Cópia de segurança</h3>
    <p class="hint" style="margin:0 0 12px">Os dados ficam guardados no servidor e em cada dispositivo. Faz de vez em quando uma cópia completa para guardares à parte. A importação junta os registos da cópia aos atuais (os que têm o mesmo identificador são substituídos).</p>
    <div class="bk-r"><button class="btn" type="button" data-act="bkExp">Descarregar cópia completa</button>
    <label class="btn" for="bk-file">Importar cópia…</label><input id="bk-file" type="file" accept="application/json,.json" data-chg="bkFile" hidden>
    ${BK.data ? `<button class="btn pri" type="button" data-act="bkGo"${BK.busy ? ' disabled' : ''}>${BK.busy ? 'A importar…' : `Importar ${count(BK.data)} registos e ${Object.keys(BK.data.ficheiros || {}).length} ficheiros`}</button>` : ''}</div>
    <p class="hint" id="bk-msg" role="status" style="margin:8px 0 0">${esc(BK.msg)}</p></div>`;
  const say = m => { BK.msg = m; const e = document.getElementById('bk-msg'); if (e) e.textContent = m; };

  ACT.bkExp = async () => {
    const out = { app: 'imagino3d-gestor', versao: 1, criado: new Date().toISOString(), colecoes: {}, ficheiros: {} };
    for (const c of COLS) out.colecoes[c] = S[c].map(({ id, ...d }) => ({ id, data: d }));
    out.colecoes.config = [{ id: 'main', data: S.config || {} }];
    out.colecoes.utilizadores = ((window.AUTH && AUTH.st.users) || []).map(({ id, ...d }) => ({ id, data: d }));
    const dl = await claude.use('downloads');
    try { await dl.save({ filename: 'imagino3d-copia-' + today() + '.json', data: new Blob([JSON.stringify(out)], { type: 'application/json' }) }); say(''); toast('Cópia guardada'); }
    catch (e) { if (!e || e.code !== 'cancelled') say('Não foi possível guardar o ficheiro.'); }
  };
  CHG.bkFile = async t => {
    const f = t.files && t.files[0]; t.value = ''; if (!f) return;
    let j = null; try { j = JSON.parse(await f.text()); } catch (e) {}
    if (!j || j.app !== 'imagino3d-gestor' || !j.colecoes) { BK.data = null; say('Este ficheiro não é uma cópia do gestor.'); sched(); return; }
    BK.data = j; BK.msg = 'Cópia de ' + String(j.criado || '').slice(0, 10) + ' pronta a importar.'; sched();
  };
  ACT.bkGo = async () => {
    const j = BK.data; if (!j || BK.busy) return;
    if (!navigator.onLine) { say('Precisas de rede para importar.'); return; }
    BK.busy = true; sched();
    try {
      const ids = Object.keys(j.ficheiros || {}); let n = 0;
      for (const id of ids) {
        const f = j.ficheiros[id], bin = Uint8Array.from(atob(f.b64), c => c.charCodeAt(0));
        await SBASSETS.put(id, new Blob([bin], { type: f.tipo || 'application/octet-stream' }));
        say('A enviar ficheiros… ' + (++n) + '/' + ids.length);
      }
      // links antigos dos ficheiros (/_blob/…) passam a apontar para o Supabase
      const fix = v => typeof v === 'string' ? v.replace(/^\/_blob\/([0-9a-f]{32})$/, (m, id) => BLOB(id))
        : Array.isArray(v) ? v.map(fix) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)])) : v;
      const rows = [];
      for (const [col, list] of Object.entries(j.colecoes)) for (const d of list || []) if (d && d.id) rows.push({ col, id: String(d.id), data: fix(d.data || {}), updated_at: new Date().toISOString() });
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await SB.from('docs').upsert(rows.slice(i, i + 200)); if (error) throw error;
        say('A gravar registos… ' + Math.min(i + 200, rows.length) + '/' + rows.length);
      }
      await SBFLUSH();
      BK.data = null; say('Importação concluída: ' + rows.length + ' registos e ' + ids.length + ' ficheiros.'); toast('Dados importados');
    } catch (e) { console.error(e); say('A importação parou: ' + (e && e.message || 'erro desconhecido') + '. Podes repetir, não duplica nada.'); }
    BK.busy = false; sched();
  };

  /* ---------- funcionar offline e abrir rápido ---------- */
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
