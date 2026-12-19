(() => {
'use strict';
const $ = s => document.querySelector(s);
const CFG = window.TC_CONFIG || {};
const DEMO = !CFG.supabaseUrl || !CFG.supabaseKey;
const CONT = { EU:'Europa', AS:'Asien', AF:'Afrika', NA:'Nordamerika', SA:'Südamerika', OC:'Ozeanien', AN:'Antarktis' };
const COLORS = ['#4fc3a1','#5da9e9','#f28ca8','#9b8cf2','#f6a55e','#7fd36b','#e8736f','#4dd0e1','#f4cf5d','#c78cf2','#6fb7a8','#ff9f80'];
const USER_COLORS = ['#f2d98b','#ff9cc0','#8fd3ff','#a6f0c6'];
const fmtMonth = new Intl.DateTimeFormat('de-DE', { month:'long', year:'numeric' });
const fmtDay = new Intl.DateTimeFormat('de-DE', { day:'numeric', month:'short', year:'numeric' });

const S = { me:null, profiles:{}, countries:{}, photos:[], world:[], byCode:{}, filter:'all', sheet:null, uploadCode:null };
let api;

/* ================= Helpers ================= */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flag = c => /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map(ch => 127397 + ch.charCodeAt(0))) : '🏳️';
const colorFor = c => { let h = 0; for (const ch of c) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const status = c => S.countries[c]?.status || null;
const photosOf = c => S.photos.filter(p => p.country_code === c);
function userName(id){ return S.profiles[id]?.display_name || '?'; }
function userColor(id){ const ids = Object.keys(S.profiles).sort(); const i = ids.indexOf(id); return USER_COLORS[(i < 0 ? 0 : i) % USER_COLORS.length]; }
function avatar(id, cls = 'who'){
  const p = S.profiles[id];
  const inner = p?.avatar_path ? `<img data-p="${esc(p.avatar_path)}" alt="">` : esc((p?.display_name || '?')[0]);
  return `<span class="${cls}" style="background:${userColor(id)}">${inner}</span>`;
}
function monthLabel(d){ if (!d) return ''; const [y,m] = d.split('-').map(Number); return fmtMonth.format(new Date(y, m - 1, 1)); }
let toastT;
function toast(msg, ms = 2200){ const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); if (ms) toastT = setTimeout(() => t.classList.add('hidden'), ms); }
function show(id){ for (const s of ['#login','#nameScreen','#main']) $(s).classList.toggle('hidden', s !== id); }
function debounce(fn, ms){ let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ================= API: Supabase ================= */
function supabaseApi(){
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth:{ persistSession:true, autoRefreshToken:true } });
  const cache = new Map();
  const chk = r => { if (r.error) throw r.error; return r.data; };
  return {
    async session(){ const { data } = await sb.auth.getSession(); return data.session?.user || null; },
    async signIn(email, password){ return chk(await sb.auth.signInWithPassword({ email, password })).user; },
    async signOut(){ await sb.auth.signOut(); },
    async loadAll(){
      const [c, p, pr] = await Promise.all([
        sb.from('countries').select('*'),
        sb.from('photos').select('*').order('created_at', { ascending:false }),
        sb.from('profiles').select('*')
      ]);
      return { countries:chk(c), photos:chk(p), profiles:chk(pr) };
    },
    async upsertCountry(row){ chk(await sb.from('countries').upsert({ ...row, updated_by:S.me.id, updated_at:new Date().toISOString() })); },
    async deleteCountry(code){ chk(await sb.from('countries').delete().eq('code', code)); },
    async updateProfile(fields){
      // Profil existiert schon → nur die geänderten Felder aktualisieren (upsert würde display_name = null einfügen wollen)
      if (S.profiles[S.me.id]) chk(await sb.from('profiles').update(fields).eq('id', S.me.id));
      else chk(await sb.from('profiles').insert({ id:S.me.id, ...fields }));
    },
    async uploadAvatar(img){
      const path = `avatars/${S.me.id}/${Date.now()}.jpg`;
      chk(await sb.storage.from('photos').upload(path, img.blob, { contentType:'image/jpeg', cacheControl:'31536000' }));
      return path;
    },
    async removeFiles(paths){ if (paths.length) await sb.storage.from('photos').remove(paths); },
    async uploadPhoto(code, full, thumb){
      const id = crypto.randomUUID();
      const path = `${code}/${id}.jpg`, thumb_path = `${code}/${id}_t.jpg`;
      chk(await sb.storage.from('photos').upload(path, full.blob, { contentType:'image/jpeg', cacheControl:'31536000' }));
      chk(await sb.storage.from('photos').upload(thumb_path, thumb.blob, { contentType:'image/jpeg', cacheControl:'31536000' }));
      return chk(await sb.from('photos').insert({ id, country_code:code, path, thumb_path, width:full.w, height:full.h, uploaded_by:S.me.id }).select().single());
    },
    async deletePhoto(p){
      await sb.storage.from('photos').remove([p.path, p.thumb_path]);
      chk(await sb.from('photos').delete().eq('id', p.id));
    },
    async urls(paths){
      const now = Date.now(), ttl = 6 * 3600;
      const need = [...new Set(paths)].filter(p => !(cache.get(p)?.exp > now + 120000));
      for (let i = 0; i < need.length; i += 100){
        const data = chk(await sb.storage.from('photos').createSignedUrls(need.slice(i, i + 100), ttl));
        data.forEach(d => { if (d.signedUrl) cache.set(d.path, { url:d.signedUrl, exp:now + ttl * 1000 }); });
      }
      return Object.fromEntries(paths.map(p => [p, cache.get(p)?.url]));
    },
    subscribe(cb){
      sb.channel('tc-weltkarte')
        .on('postgres_changes', { event:'*', schema:'public', table:'countries' }, cb)
        .on('postgres_changes', { event:'*', schema:'public', table:'photos' }, cb)
        .on('postgres_changes', { event:'*', schema:'public', table:'profiles' }, cb)
        .subscribe();
    }
  };
}

/* ================= API: Demo (lokal, zum Ausprobieren) ================= */
function demoApi(){
  const KEY = 'tc_demo_v1';
  const blobs = new Map();
  const db = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = d => localStorage.setItem(KEY, JSON.stringify(d));
  const me = { id:'demo-user', email:'demo@tc' };
  return {
    async session(){ return db().loggedIn ? me : null; },
    async signIn(){ const d = db(); d.loggedIn = true; save(d); return me; },
    async signOut(){ const d = db(); d.loggedIn = false; save(d); },
    async loadAll(){
      const d = db();
      const photos = (d.photos || []).filter(p => blobs.has(p.path));
      return { countries:Object.values(d.countries || {}), photos, profiles:Object.values(d.profiles || {}) };
    },
    async upsertCountry(row){ const d = db(); d.countries = d.countries || {}; d.countries[row.code] = { ...(d.countries[row.code] || {}), ...row, updated_by:me.id }; save(d); },
    async deleteCountry(code){ const d = db(); delete (d.countries || {})[code]; save(d); },
    async updateProfile(fields){ const d = db(); d.profiles = d.profiles || {}; d.profiles[me.id] = { ...(d.profiles[me.id] || { id:me.id }), ...fields }; save(d); },
    async uploadAvatar(img){ const path = `avatars/${me.id}/${Date.now()}.jpg`; blobs.set(path, URL.createObjectURL(img.blob)); return path; },
    async removeFiles(){},
    async uploadPhoto(code, full, thumb){
      const id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
      const row = { id, country_code:code, path:`${code}/${id}.jpg`, thumb_path:`${code}/${id}_t.jpg`, width:full.w, height:full.h, uploaded_by:me.id, created_at:new Date().toISOString() };
      blobs.set(row.path, URL.createObjectURL(full.blob)); blobs.set(row.thumb_path, URL.createObjectURL(thumb.blob));
      const d = db(); d.photos = [row, ...(d.photos || [])]; save(d); return row;
    },
    async deletePhoto(p){ const d = db(); d.photos = (d.photos || []).filter(x => x.id !== p.id); save(d); },
    async urls(paths){ return Object.fromEntries(paths.map(p => [p, blobs.get(p)])); },
    subscribe(){}
  };
}

/* ================= Daten laden ================= */
async function reload(){
  const d = await api.loadAll();
  S.countries = Object.fromEntries(d.countries.map(r => [r.code, r]));
  S.photos = d.photos.slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  S.profiles = Object.fromEntries(d.profiles.map(p => [p.id, p]));
  renderAll();
}
const reloadSoon = debounce(() => reload().catch(console.error), 400);

/* ================= Karte ================= */
const svg = $('#map'), mapG = $('#mapG'), mapCard = $('#mapCard');
const pathEls = {};
function buildMap(){
  const ns = 'http://www.w3.org/2000/svg';
  const frag = document.createDocumentFragment();
  for (const c of S.world){
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', c.d); p.dataset.c = c.c;
    pathEls[c.c] = p; frag.appendChild(p);
  }
  mapG.appendChild(frag);
}
function paintMap(){
  for (const c of S.world){
    const p = pathEls[c.c], st = status(c.c);
    p.classList.toggle('v', st === 'visited');
    p.classList.toggle('w', st === 'wish');
    p.style.fill = st === 'visited' ? colorFor(c.c) : '';
    p.classList.toggle('sel', S.sheet?.code === c.c);
  }
}

// Pan & Zoom
const PZ = { k:1, x:0, y:0, ptrs:new Map(), moved:0, t0:0, pinch:null };
function ctm(){ return svg.getScreenCTM(); }
function minK(){ const r = svg.getBoundingClientRect(); if (!r.width || !r.height) return 1; const a = r.width / 1000, b = r.height / 520; return Math.min(a, b) / Math.max(a, b); }
function clampPZ(){
  const m = ctm(); if (!m) return;
  const r = svg.getBoundingClientRect(), s = m.a;
  PZ.k = Math.max(minK(), Math.min(30, PZ.k));
  const W = 1000 * PZ.k * s, H = 520 * PZ.k * s;
  let L = m.e + s * PZ.x, T = m.f + s * PZ.y;
  L = W <= r.width ? r.left + (r.width - W) / 2 : Math.min(r.left, Math.max(r.right - W, L));
  T = H <= r.height ? r.top + (r.height - H) / 2 : Math.min(r.top, Math.max(r.bottom - H, T));
  PZ.x = (L - m.e) / s; PZ.y = (T - m.f) / s;
}
function applyPZ(){ clampPZ(); mapG.setAttribute('transform', `translate(${PZ.x.toFixed(2)} ${PZ.y.toFixed(2)}) scale(${PZ.k.toFixed(4)})`); }
function zoomAt(cx, cy, f){
  const m = ctm(); const nk = Math.max(minK(), Math.min(30, PZ.k * f)); f = nk / PZ.k;
  const vx = (cx - m.e) / m.a, vy = (cy - m.f) / m.a;
  PZ.x = vx - (vx - PZ.x) * f; PZ.y = vy - (vy - PZ.y) * f; PZ.k = nk;
}
function resetPZ(){ PZ.k = 1; PZ.x = 0; PZ.y = 0; applyPZ(); }
function zoomToCountry(code){
  const c = S.byCode[code]; if (!c) return;
  const [[x0, y0], [x1, y1]] = c.b;
  const k = Math.max(1, Math.min(12, 0.5 * Math.min(1000 / Math.max(x1 - x0, 1), 520 / Math.max(y1 - y0, 1))));
  PZ.k = k; PZ.x = 500 - k * (x0 + x1) / 2; PZ.y = 260 - k * (y0 + y1) / 2; applyPZ();
}
svg.addEventListener('pointerdown', e => {
  svg.setPointerCapture(e.pointerId);
  PZ.ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (PZ.ptrs.size === 1){ PZ.moved = 0; PZ.t0 = Date.now(); }
  if (PZ.ptrs.size === 2){ const [a, b] = [...PZ.ptrs.values()]; PZ.pinch = { d:Math.hypot(a.x - b.x, a.y - b.y), x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 }; PZ.moved = 99; }
});
svg.addEventListener('pointermove', e => {
  const prev = PZ.ptrs.get(e.pointerId); if (!prev) return;
  const cur = { x:e.clientX, y:e.clientY }; PZ.ptrs.set(e.pointerId, cur);
  const s = ctm().a;
  if (PZ.ptrs.size === 1){
    PZ.x += (cur.x - prev.x) / s; PZ.y += (cur.y - prev.y) / s;
    PZ.moved += Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
  } else if (PZ.ptrs.size === 2 && PZ.pinch){
    const [a, b] = [...PZ.ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    PZ.x += (mx - PZ.pinch.x) / s; PZ.y += (my - PZ.pinch.y) / s;
    zoomAt(mx, my, d / PZ.pinch.d);
    PZ.pinch = { d, x:mx, y:my };
  }
  applyPZ();
});
function ptrEnd(e){
  if (!PZ.ptrs.has(e.pointerId)) return;
  PZ.ptrs.delete(e.pointerId);
  if (PZ.ptrs.size < 2) PZ.pinch = null;
  if (PZ.ptrs.size === 0 && e.type === 'pointerup' && PZ.moved < 10 && Date.now() - PZ.t0 < 600){
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const p = el && el.closest && el.closest('path[data-c]');
    if (p) openCountry(p.dataset.c);
  }
}
svg.addEventListener('pointerup', ptrEnd);
svg.addEventListener('pointercancel', ptrEnd);
svg.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0022)); applyPZ(); }, { passive:false });
svg.addEventListener('dblclick', e => { zoomAt(e.clientX, e.clientY, 2); applyPZ(); });
$('#btnReset').onclick = () => {
  // wechselt zwischen ganzer Welt und normaler Ansicht
  if (PZ.k > minK() * 1.05){ PZ.k = minK(); PZ.x = 500 * (1 - PZ.k); PZ.y = 260 * (1 - PZ.k); applyPZ(); }
  else resetPZ();
};
window.addEventListener('resize', () => requestAnimationFrame(applyPZ));

/* ================= Übersicht ================= */
function statData(){
  const vis = S.world.filter(c => status(c.c) === 'visited');
  const area = vis.reduce((s, c) => s + c.a, 0);
  const conts = {};
  vis.forEach(c => { if (c.k) conts[c.k] = (conts[c.k] || 0) + 1; });
  const wish = S.world.filter(c => status(c.c) === 'wish');
  const pct = area >= 10 ? area.toFixed(0) : area.toFixed(1).replace('.', ',');
  return { vis, area, pct, conts, wish };
}
function renderStats(){
  const d = statData();
  $('#statTile').innerHTML = `<span class="num">${d.vis.length}</span>
    <span class="lbl">${d.vis.length === 1 ? 'Land' : 'Länder'} bereist<small>${d.vis.length ? 'Tippen für mehr' : 'Tipp auf ein Land zum Freirubbeln'}</small></span>
    <span class="pct"><b>${d.pct} %</b>der Welt</span><span class="chev">⌃</span>`;
}
$('#statTile').onclick = () => openSheet(renderStatsSheet);
function renderStatsSheet(){
  const d = statData(), nc = Object.keys(d.conts).length;
  $('#sheetBody').innerHTML = `
    <div class="stats">
      <div class="stat hero"><div><b>${d.vis.length}</b><span>${d.vis.length === 1 ? 'Land' : 'Länder'} bereist</span></div>
        <div style="text-align:right"><b style="font-size:22px">${d.pct} %</b><span>der Welt</span><div class="bar"><i style="width:${Math.min(100, d.area)}%"></i></div></div></div>
      <div class="stat"><b>${nc}</b><span>${nc === 1 ? 'Kontinent' : 'Kontinente'}</span></div>
      <div class="stat"><b>${S.photos.length}</b><span>Fotos</span></div>
      <div class="stat"><b>${d.wish.length}</b><span>Wunschliste</span></div>
    </div>
    ${nc ? `<div class="cont-chips">${Object.entries(d.conts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span>${CONT[k]} <b>${n}</b></span>`).join('')}</div>` : ''}
    <h2>Wunschliste</h2>
    <div class="chips">${d.wish.length ? d.wish.map(c => `<button class="chip" data-c="${c.c}">${flag(c.c)} ${esc(c.n)}</button>`).join('')
      : '<p class="empty">Noch leer – tipp ein Land an und setz es auf die Wunschliste.</p>'}</div>
    <div class="legend">
      <span><i class="lg gold"></i>Noch offen</span><span><i class="lg seen"></i>Bereist</span><span><i class="lg wishl"></i>Wunschliste</span>
    </div>`;
  $('#sheetBody').querySelectorAll('.chip').forEach(b => b.onclick = () => openCountry(b.dataset.c));
}

/* ================= Fotos-Reiter ================= */
function renderPhotos(){
  const body = $('#photosBody');
  if (S.album && !photosOf(S.album).length && status(S.album) !== 'visited') S.album = null;
  if (S.album){
    const code = S.album, c = S.byCode[code], ph = photosOf(code);
    body.innerHTML = `<div class="album-head"><button class="back" id="aBack">‹</button>
        <div class="t"><b>${flag(code)} ${esc(c.n)}</b><small>${ph.length} ${ph.length === 1 ? 'Foto' : 'Fotos'}${S.countries[code]?.visited_on ? ' · ' + monthLabel(S.countries[code].visited_on) : ''}</small></div>
        <button class="add-btn" id="aAdd">+ Hinzufügen</button></div>
      ${ph.length ? `<div class="grid">${ph.map(p => `<button class="ph" data-id="${p.id}"><img data-p="${esc(p.thumb_path)}" alt="">${avatar(p.uploaded_by)}</button>`).join('')}</div>`
        : '<div class="gal-empty">Noch keine Fotos in diesem Album.</div>'}`;
    $('#aBack').onclick = () => { S.album = null; renderPhotos(); window.scrollTo(0, 0); };
    $('#aAdd').onclick = () => { S.uploadCode = code; $('#fileInput').value = ''; $('#fileInput').click(); };
    body.querySelectorAll('.grid .ph').forEach(b => b.onclick = () => openViewer(ph, ph.findIndex(p => p.id === b.dataset.id)));
  } else {
    const groups = {};
    S.photos.forEach(p => (groups[p.country_code] ||= []).push(p));
    const codes = Object.keys(groups).filter(c => S.byCode[c]); // bereits nach Datum sortiert
    if (!codes.length){
      body.innerHTML = `<div class="big-empty"><b>📸</b>Noch keine Fotos.<br>Rubbel ein Land frei und füge eure ersten Erinnerungen hinzu.</div>`;
      return;
    }
    const recent = S.photos.filter(p => S.byCode[p.country_code]).slice(0, 12);
    body.innerHTML = `
      <div class="ph-top"><h2>Zuletzt hinzugefügt</h2><span>${S.photos.length} Fotos</span></div>
      <div class="strip" style="margin-bottom:24px">${recent.map(p => `<button class="ph" data-id="${p.id}"><img data-p="${esc(p.thumb_path)}" alt=""><span class="cn">${flag(p.country_code)}</span>${avatar(p.uploaded_by)}</button>`).join('')}</div>
      <div class="ph-top"><h2>Alben</h2><span>${codes.length} ${codes.length === 1 ? 'Land' : 'Länder'}</span></div>
      <div class="albums">${codes.map(code => {
        const g = groups[code];
        return `<button class="album" data-c="${code}"><img data-p="${esc(g[0].thumb_path)}" alt="">
          <span class="ov"><b>${flag(code)} ${esc(S.byCode[code].n)}</b><small>${g.length} ${g.length === 1 ? 'Foto' : 'Fotos'}</small></span></button>`;
      }).join('')}</div>`;
    body.querySelectorAll('.strip .ph').forEach(b => b.onclick = () => {
      const p = S.photos.find(x => x.id === b.dataset.id); if (!p) return;
      const list = photosOf(p.country_code); openViewer(list, list.indexOf(p));
    });
    body.querySelectorAll('.album').forEach(b => b.onclick = () => { S.album = b.dataset.c; renderPhotos(); window.scrollTo(0, 0); });
  }
  fillImgs(body);
}
async function fillImgs(root){
  const imgs = [...root.querySelectorAll('img[data-p]')]; if (!imgs.length) return;
  try {
    const urls = await api.urls(imgs.map(i => i.dataset.p));
    imgs.forEach(i => { const u = urls[i.dataset.p]; if (u && i.src !== u){ i.onload = () => i.classList.add('ok'); i.src = u; } });
  } catch (e){ console.error(e); }
}

/* ================= Länderliste ================= */
function renderList(){
  const q = $('#search').value.trim().toLowerCase();
  const items = S.world.filter(c => {
    const st = status(c.c);
    if (S.filter === 'visited' && st !== 'visited') return false;
    if (S.filter === 'wish' && st !== 'wish') return false;
    return !q || c.n.toLowerCase().includes(q);
  });
  $('#list').innerHTML = items.length ? items.map(c => {
    const st = status(c.c), n = st === 'visited' ? photosOf(c.c).length : 0;
    const sub = st === 'visited' ? [monthLabel(S.countries[c.c].visited_on), n ? `${n} ${n === 1 ? 'Foto' : 'Fotos'}` : ''].filter(Boolean).join(' · ') : (CONT[c.k] || '');
    const tag = st === 'visited' ? '<span class="tag v">Bereist</span>' : st === 'wish' ? '<span class="tag w">Wunsch</span>' : '';
    return `<li data-c="${c.c}"><span class="flag">${flag(c.c)}</span><span class="nm">${esc(c.n)}<small>${esc(sub)}</small></span>${tag}</li>`;
  }).join('') : '<p class="empty" style="padding:20px 4px">Keine Länder gefunden.</p>';
}
$('#list').onclick = e => { const li = e.target.closest('li[data-c]'); if (li) openCountry(li.dataset.c); };
$('#search').oninput = renderList;
$('#seg').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  S.filter = b.dataset.f; $('#seg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderList();
};
document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabbar button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('hidden', v.id !== b.dataset.v));
  document.body.classList.toggle('mapmode', b.dataset.v === 'viewMap');
  if (b.dataset.v === 'viewList') renderList();
  else if (b.dataset.v === 'viewPhotos') renderPhotos();
  else requestAnimationFrame(applyPZ);
  window.scrollTo(0, 0);
});

function renderAll(){
  paintMap(); renderStats(); renderHeaderAvatar();
  if (!$('#viewList').classList.contains('hidden')) renderList();
  if (!$('#viewPhotos').classList.contains('hidden')) renderPhotos();
  if (S.sheet){
    const a = document.activeElement;
    if (!(a && $('#sheet').contains(a) && /INPUT|TEXTAREA/.test(a.tagName))) S.sheet.render();
  }
}

function renderHeaderAvatar(){
  const p = S.me && S.profiles[S.me.id], b = $('#btnSettings');
  if (p?.avatar_path){
    if (b.dataset.av !== p.avatar_path){ b.dataset.av = p.avatar_path; b.innerHTML = `<img data-p="${esc(p.avatar_path)}" alt="">`; fillImgs(b); }
  } else if (b.dataset.av !== ''){
    b.dataset.av = ''; b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
  }
}

/* ================= Bottom Sheet ================= */
function openSheet(render, code = null){
  S.sheet = { render, code };
  $('#sheetBg').classList.remove('hidden'); $('#sheet').classList.remove('hidden');
  $('#sheet').scrollTop = 0; render(); paintMap();
}
function closeSheet(){
  S.sheet = null; $('#sheetBg').classList.add('hidden'); $('#sheet').classList.add('hidden'); paintMap();
}
$('#sheetBg').onclick = closeSheet;
(() => { // nach unten wischen zum Schließen
  let y0 = null; const sh = $('#sheet');
  sh.addEventListener('touchstart', e => { y0 = sh.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive:true });
  sh.addEventListener('touchmove', e => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy > 0) sh.style.transform = `translateY(${dy}px)`; }, { passive:true });
  sh.addEventListener('touchend', e => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; sh.style.transform = ''; y0 = null; if (dy > 110) closeSheet(); });
})();

function openCountry(code){
  const c = S.byCode[code]; if (!c) return;
  openSheet(() => renderCountry(code), code);
}
function renderCountry(code){
  const c = S.byCode[code], st = status(code), row = S.countries[code] || {};
  const body = $('#sheetBody');
  const sub = [CONT[c.k], st === 'visited' ? 'Bereist' : st === 'wish' ? 'Auf der Wunschliste' : 'Noch nicht bereist'].filter(Boolean).join(' · ');
  let html = `<div class="sh-head"><span class="flag">${flag(code)}</span><div><h3>${esc(c.n)}</h3><p>${esc(sub)}</p></div></div>`;
  if (st !== 'visited'){
    html += `<div class="stack">
      <button class="btn gold" id="bScratch">✨ Freirubbeln</button>
      <button class="btn rose" id="bWish">${st === 'wish' ? 'Von der Wunschliste nehmen' : '♡ Auf die Wunschliste'}</button>
    </div>`;
  } else {
    const ph = photosOf(code);
    html += `
      <div class="field"><label>Wann wart ihr dort?</label><input type="month" id="fMonth" value="${esc((row.visited_on || '').slice(0, 7))}"></div>
      <div class="field"><label>Notiz</label><textarea id="fNote" rows="2" placeholder="z. B. Roadtrip mit dem Mietwagen …">${esc(row.note || '')}</textarea></div>
      <div class="gal-head"><h2>Fotos${ph.length ? ` (${ph.length})` : ''}</h2><button class="add-btn" id="bAdd">+ Hinzufügen</button></div>
      ${ph.length ? `<div class="grid">${ph.map(p => `<button class="ph" data-id="${p.id}"><img data-p="${esc(p.thumb_path)}" alt="">${avatar(p.uploaded_by)}</button>`).join('')}</div>`
        : `<div class="gal-empty">Noch keine Fotos.<br>Füge eure ersten Erinnerungen hinzu.</div>`}
      <div class="sep"></div>
      <button class="btn danger" id="bUndo">Land wieder zurücksetzen</button>`;
  }
  body.innerHTML = html;

  if (st !== 'visited'){
    $('#bScratch').onclick = () => scratch(code);
    $('#bWish').onclick = async () => {
      try {
        if (st === 'wish') await api.deleteCountry(code); else await api.upsertCountry({ code, status:'wish' });
        await reload(); toast(st === 'wish' ? 'Von der Wunschliste entfernt' : 'Auf die Wunschliste gesetzt ♡');
      } catch (e){ toast('Fehler: ' + (e.message || e)); }
    };
  } else {
    $('#fMonth').onchange = async e => {
      const v = e.target.value; try { await api.upsertCountry({ code, status:'visited', visited_on:v ? v + '-01' : null, note:row.note ?? null }); await reload(); } catch (err){ toast('Fehler beim Speichern'); }
    };
    const saveNote = debounce(async v => { try { await api.upsertCountry({ code, status:'visited', visited_on:S.countries[code]?.visited_on ?? null, note:v || null }); S.countries[code].note = v; } catch { toast('Fehler beim Speichern'); } }, 700);
    $('#fNote').oninput = e => saveNote(e.target.value);
    $('#fNote').onblur = () => reload().catch(() => {});
    $('#bAdd').onclick = () => { S.uploadCode = code; $('#fileInput').value = ''; $('#fileInput').click(); };
    body.querySelectorAll('.grid .ph').forEach(b => b.onclick = () => { const list = photosOf(code); openViewer(list, list.findIndex(p => p.id === b.dataset.id)); });
    fillImgs(body);
    $('#bUndo').onclick = async () => {
      const n = photosOf(code).length;
      if (!confirm(n ? `${c.n} zurücksetzen? Dabei werden auch ${n} ${n === 1 ? 'Foto' : 'Fotos'} gelöscht.` : `${c.n} wieder mit Gold überziehen?`)) return;
      try { for (const p of photosOf(code)) await api.deletePhoto(p); await api.deleteCountry(code); await reload(); toast('Zurückgesetzt'); }
      catch (e){ toast('Fehler: ' + (e.message || e)); }
    };
  }
}

/* ================= Rubbeln ================= */
function scratch(code){
  const c = S.byCode[code];
  closeSheet();
  const ov = $('#scratch'), stage = $('#scratchStage'), cv = $('#scratchCanvas'), sv = $('#scratchSvg');
  $('#scratchTitle').textContent = `Rubbel ${c.n} frei`;
  $('#scratchHint').textContent = 'Mit dem Finger freirubbeln';
  $('#scratchBar').style.width = '0';
  ov.querySelector('.done-msg')?.remove();
  ov.classList.remove('hidden');
  cv.style.opacity = '1';

  const r = stage.getBoundingClientRect(), W = r.width, H = r.height, dpr = Math.min(window.devicePixelRatio || 1, 2);
  const [[x0, y0], [x1, y1]] = c.b, bw = Math.max(x1 - x0, .5), bh = Math.max(y1 - y0, .5);
  const s = Math.min(W / bw, H / bh) * 0.84, tx = (W - bw * s) / 2 - x0 * s, ty = (H - bh * s) / 2 - y0 * s;
  const fat = 7; // macht winzige Inseln sichtbar
  sv.setAttribute('viewBox', `0 0 ${W} ${H}`);
  sv.innerHTML = `<path d="${c.d}" transform="matrix(${s} 0 0 ${s} ${tx} ${ty})" fill="${colorFor(code)}" stroke="${colorFor(code)}" stroke-width="${fat}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;

  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext('2d', { willReadFrequently:true });
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * tx, dpr * ty);
  const p2 = new Path2D(c.d);
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#f6e3a1'); g.addColorStop(.35, '#d9b45a'); g.addColorStop(.6, '#f2d98b'); g.addColorStop(1, '#b88a2e');
  ctx.fillStyle = g; ctx.strokeStyle = g; ctx.lineJoin = 'round';
  ctx.lineWidth = (fat + 4) / s;
  ctx.fill(p2); ctx.stroke(p2);
  // Glitzer-Textur
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 2600; i++){
    ctx.fillStyle = Math.random() < .5 ? `rgba(255,250,220,${Math.random() * .55})` : `rgba(120,85,20,${Math.random() * .35})`;
    const sz = (Math.random() * 2 + 1) * dpr;
    ctx.fillRect(Math.random() * cv.width, Math.random() * cv.height, sz, sz);
  }
  const count = () => { const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 32) if (d[i] > 40) n++; return n; };
  const total = count();

  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 38 * dpr;
  let last = null, moves = 0, done = false, revealT;
  const pt = e => { const b = cv.getBoundingClientRect(); return { x:(e.clientX - b.left) * dpr, y:(e.clientY - b.top) * dpr }; };
  const finish = async () => {
    if (done) return; done = true; clearTimeout(revealT);
    cv.style.opacity = '0'; $('#scratchBar').style.width = '100%';
    confetti();
    $('#scratchTitle').textContent = `${flag(code)} ${c.n} freigerubbelt!`;
    $('#scratchHint').textContent = '';
    try { await api.upsertCountry({ code, status:'visited', visited_on:null, note:null }); await reload(); }
    catch (e){ toast('Speichern fehlgeschlagen: ' + (e.message || e), 4000); }
    const m = document.createElement('div'); m.className = 'done-msg';
    m.innerHTML = `<button class="btn gold" id="dPhotos">Fotos hinzufügen</button><button class="btn ghost" id="dOk">Fertig</button>`;
    ov.appendChild(m);
    $('#dPhotos').onclick = () => { closeScratch(); openCountry(code); S.uploadCode = code; $('#fileInput').value = ''; $('#fileInput').click(); };
    $('#dOk').onclick = () => { closeScratch(); openCountry(code); };
  };
  cv.onpointerdown = e => { if (done) return; cv.setPointerCapture(e.pointerId); last = pt(e); ctx.beginPath(); ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, 7); ctx.fill(); };
  cv.onpointermove = e => {
    if (!last || done) return;
    const p = pt(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p;
    if (++moves % 3 === 0) flakeAt(e.clientX, e.clientY);
    if (moves % 8 === 0){
      const prog = total ? 1 - count() / total : 1;
      $('#scratchBar').style.width = Math.min(100, prog / .6 * 100) + '%';
      if (prog > .6) finish();
    }
  };
  cv.onpointerup = cv.onpointercancel = () => { last = null; };
  revealT = setTimeout(() => {
    if (done) return;
    $('#scratchHint').innerHTML = 'Mit dem Finger freirubbeln · <u id="revealAll">alles aufdecken</u>';
    $('#revealAll').onclick = finish;
  }, 7000);
  if (!total) finish();
  ov._cleanup = () => clearTimeout(revealT);
}
function closeScratch(){ const ov = $('#scratch'); ov._cleanup?.(); ov.classList.add('hidden'); ov.querySelector('.done-msg')?.remove(); }
$('#scratchClose').onclick = closeScratch;
function flakeAt(x, y){
  const f = document.createElement('i'); f.className = 'flake';
  f.style.left = x + 'px'; f.style.top = y + 'px'; f.style.setProperty('--dx', (Math.random() * 60 - 30) + 'px');
  f.style.background = Math.random() < .5 ? '#f2d98b' : '#c99a3c';
  document.body.appendChild(f); setTimeout(() => f.remove(), 950);
}
function confetti(){
  const box = $('#confetti'), cols = ['#f2d98b','#d9b45a','#ff7aa8','#5da9e9','#4fc3a1','#fff'];
  for (let i = 0; i < 90; i++){
    const d = document.createElement('i'); d.className = 'cf';
    d.style.left = Math.random() * 100 + 'vw'; d.style.background = cols[i % cols.length];
    d.style.setProperty('--dx', (Math.random() * 120 - 60) + 'px'); d.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    d.style.animationDuration = (1.6 + Math.random() * 1.6) + 's'; d.style.animationDelay = Math.random() * .4 + 's';
    box.appendChild(d); setTimeout(() => d.remove(), 3800);
  }
}

/* ================= Fotos hochladen ================= */
async function loadImage(file){
  try { return await createImageBitmap(file, { imageOrientation:'from-image' }); }
  catch {
    return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild konnte nicht gelesen werden')); i.src = URL.createObjectURL(file); });
  }
}
function toJpeg(img, scale, q){
  const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
  return new Promise((res, rej) => c.toBlob(b => b ? res({ blob:b, w, h }) : rej(new Error('Konvertierung fehlgeschlagen')), 'image/jpeg', q));
}
$('#fileInput').onchange = async e => {
  const files = [...e.target.files], code = S.uploadCode; if (!files.length || !code) return;
  let ok = 0;
  for (let i = 0; i < files.length; i++){
    toast(files.length > 1 ? `Foto ${i + 1} von ${files.length} wird hochgeladen …` : 'Foto wird hochgeladen …', 0);
    try {
      const img = await loadImage(files[i]);
      const long = Math.max(img.width, img.height), short = Math.min(img.width, img.height);
      const full = await toJpeg(img, Math.min(1, 2048 / long), .84);
      const thumb = await toJpeg(img, Math.min(1, 420 / short), .78);
      img.close?.();
      const row = await api.uploadPhoto(code, full, thumb);
      S.photos.unshift(row); ok++;
      renderAll();
    } catch (err){ console.error(err); toast('Fehler beim Hochladen: ' + (err.message || err), 3500); await new Promise(r => setTimeout(r, 1500)); }
  }
  if (ok) toast(ok === 1 ? 'Foto hinzugefügt 📸' : `${ok} Fotos hinzugefügt 📸`);
  reload().catch(() => {});
};

/* ================= Foto-Ansicht ================= */
let V = { list:[], i:0 };
async function openViewer(list, idx){
  V = { list, i:Math.max(0, idx) };
  const tr = $('#viewerTrack');
  tr.innerHTML = list.map(p => `<figure><img data-p="${esc(p.path)}" alt=""></figure>`).join('');
  $('#viewer').classList.remove('hidden');
  requestAnimationFrame(() => { tr.scrollLeft = V.i * tr.clientWidth; updViewer(); });
  try { const urls = await api.urls(list.map(p => p.path)); tr.querySelectorAll('img').forEach(i => { i.src = urls[i.dataset.p] || ''; }); } catch (e){ toast('Fotos konnten nicht geladen werden'); }
}
function updViewer(){
  const p = V.list[V.i]; if (!p) return;
  const c = S.byCode[p.country_code];
  $('#viewerCount').textContent = `${V.i + 1} / ${V.list.length}`;
  $('#viewerCap').innerHTML = `${flag(p.country_code)} ${esc(c ? c.n : '')}<br>${avatar(p.uploaded_by)}von ${esc(userName(p.uploaded_by))}${p.created_at ? ' · ' + fmtDay.format(new Date(p.created_at)) : ''}`;
  fillImgs($('#viewerCap'));
}
$('#viewerTrack').addEventListener('scroll', debounce(() => { const tr = $('#viewerTrack'); V.i = Math.round(tr.scrollLeft / tr.clientWidth); updViewer(); }, 60));
$('#viewerClose').onclick = () => { $('#viewer').classList.add('hidden'); $('#viewerTrack').innerHTML = ''; };
$('#viewerDel').onclick = async () => {
  const p = V.list[V.i]; if (!p || !confirm('Dieses Foto für euch beide löschen?')) return;
  try {
    await api.deletePhoto(p); S.photos = S.photos.filter(x => x.id !== p.id);
    $('#viewerClose').onclick(); renderAll(); toast('Foto gelöscht'); reload().catch(() => {});
  } catch (e){ toast('Fehler: ' + (e.message || e)); }
};

/* ================= Einstellungen / Profil ================= */
function renderProfile(){
  const me = S.profiles[S.me.id];
  $('#sheetBody').innerHTML = `
    ${avatar(S.me.id, 'avatar-big')}
    <div class="prof-name"><h3>${esc(me?.display_name || '')}</h3><p>${esc(S.me.email || '')}</p></div>
    <div class="stack" style="margin-bottom:18px">
      <button class="btn" id="bAvatar">${me?.avatar_path ? 'Profilfoto ändern' : '📷 Profilfoto hinzufügen'}</button>
      ${me?.avatar_path ? '<button class="btn danger" id="bAvatarDel" style="padding:8px">Profilfoto entfernen</button>' : ''}
    </div>
    ${DEMO ? '<p class="muted small">Demo-Modus: Daten werden nur auf diesem Gerät gespeichert, Fotos nur bis zum Neuladen.</p>' : ''}
    <div class="field"><label>Dein Name</label><input id="fName" maxlength="20" value="${esc(me?.display_name || '')}"></div>
    <div class="stack"><button class="btn" id="bName">Name speichern</button><button class="btn danger" id="bOut">Abmelden</button></div>
    <p class="muted small" style="text-align:center;margin-top:14px">Version 4</p>`;
  fillImgs($('#sheetBody'));
  $('#bAvatar').onclick = () => { $('#avatarInput').value = ''; $('#avatarInput').click(); };
  if ($('#bAvatarDel')) $('#bAvatarDel').onclick = async () => {
    try { const old = me.avatar_path; await api.updateProfile({ avatar_path:null }); await api.removeFiles([old]); await reload(); toast('Profilfoto entfernt'); }
    catch (e){ toast('Fehler: ' + (e.message || e)); }
  };
  $('#bName').onclick = async () => { const v = $('#fName').value.trim(); if (!v) return; try { await api.updateProfile({ display_name:v }); await reload(); toast('Gespeichert'); } catch { toast('Fehler beim Speichern'); } };
  $('#bOut').onclick = async () => { await api.signOut(); closeSheet(); location.reload(); };
}
$('#btnSettings').onclick = () => openSheet(renderProfile);
$('#avatarInput').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  toast('Profilfoto wird hochgeladen …', 0);
  try {
    const img = await loadImage(f);
    const side = Math.min(img.width, img.height), size = Math.min(400, side);
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    img.close?.();
    const blob = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Konvertierung fehlgeschlagen')), 'image/jpeg', .85));
    const old = S.profiles[S.me.id]?.avatar_path;
    const path = await api.uploadAvatar({ blob });
    await api.updateProfile({ avatar_path:path });
    if (old) api.removeFiles([old]).catch(() => {});
    await reload(); toast('Profilfoto gespeichert');
  } catch (err){
    console.error(err);
    toast(/avatar_path/.test(err.message || '') ? 'Datenbank-Update fehlt noch (SQL ausführen)' : 'Fehler: ' + (err.message || err), 4000);
  }
};

/* ================= Login & Start ================= */
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#loginErr').textContent = '';
  const btn = e.target.querySelector('button'); btn.disabled = true;
  try { const u = await api.signIn($('#loginEmail').value.trim(), $('#loginPw').value); await afterLogin(u); }
  catch (err){ $('#loginErr').textContent = /invalid/i.test(err.message || '') ? 'E-Mail oder Passwort falsch.' : 'Anmeldung fehlgeschlagen: ' + (err.message || err); }
  btn.disabled = false;
};
$('#nameForm').onsubmit = async e => {
  e.preventDefault(); const v = $('#nameInput').value.trim(); if (!v) return;
  try { await api.updateProfile({ display_name:v }); await reload(); enterMain(); } catch (err){ toast('Fehler: ' + (err.message || err)); }
};
function enterMain(){ show('#main'); document.body.classList.add('mapmode'); requestAnimationFrame(resetPZ); }
async function afterLogin(user){
  S.me = user;
  await reload();
  if (!S.profiles[user.id]) { show('#nameScreen'); setTimeout(() => $('#nameInput').focus(), 100); }
  else enterMain();
  api.subscribe(reloadSoon);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) reloadSoon(); });

async function boot(){
  try {
    const res = await fetch('countries.json?v=1');
    S.world = await res.json();
    S.world.forEach(c => S.byCode[c.c] = c);
    buildMap();
    api = DEMO ? demoApi() : supabaseApi();
    if (DEMO) $('#loginErr').textContent = 'Demo-Modus – beliebige Daten eingeben.';
    const u = await api.session();
    if (u) await afterLogin(u); else show('#login');
  } catch (e){
    console.error(e); show('#login'); $('#loginErr').textContent = 'Fehler beim Laden: ' + (e.message || e);
  }
}
boot();
})();
