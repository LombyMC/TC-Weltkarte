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
// Heimatland: immer „aufgedeckt“, zählt nicht als Reise, braucht kein Freirubbeln und kein Datum
const HOME = 'DE', HOME_COLOR = '#007aff';
const HOUSE_D = 'M4 11.2 12 4.6l8 6.6V20a1 1 0 0 1-1 1h-4.6v-5.6H9.6V21H5a1 1 0 0 1-1-1z';
const houseSvg = (size = 14, color = 'currentColor') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="vertical-align:-2px"><path d="${HOUSE_D}" fill="${color}"/></svg>`;
const status = c => c === HOME ? 'home' : (S.countries[c]?.status || null);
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
// Statusmeldung; optional mit „Rückgängig“-Aktion (statt Rückfrage bei harmlosen Änderungen)
function toast(msg, ms = 2200, action = null){
  const t = $('#toast'); clearTimeout(toastT);
  t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button>${esc(action.label)}</button>` : '');
  if (action) t.querySelector('button').onclick = () => { hideToast(); action.fn(); };
  t.classList.remove('hidden'); requestAnimationFrame(() => t.classList.add('show'));
  if (ms) toastT = setTimeout(hideToast, action ? Math.max(ms, 4500) : ms);
}
function hideToast(){ const t = $('#toast'); t.classList.remove('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 250); }
function show(id){ for (const s of ['#login','#nameScreen','#main']) $(s).classList.toggle('hidden', s !== id); }
function debounce(fn, ms){ let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ================= Bewegung (Federn, Schwung, weiche Ränder) ================= */
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
// Feder nach Apples Modell: damping (1 = kein Überschwingen) + response (Sekunden, kleiner = schneller).
// Startet immer vom aktuellen Wert und übernimmt die aktuelle Geschwindigkeit → jederzeit unterbrechbar.
class Spring {
  constructor(value, onUpdate, precision = .5){ this.x = value; this.v = 0; this.target = value; this.onUpdate = onUpdate; this.prec = precision; this.raf = 0; this.step = this.step.bind(this); }
  get running(){ return !!this.raf; }
  set(value){ this.stop(); this.x = value; this.v = 0; this.target = value; this.onUpdate(value); }
  to(target, { response = .38, damping = 1, velocity } = {}, onDone){
    this.target = target; this.response = response; this.damping = damping; this.onDone = onDone || null;
    if (velocity !== undefined) this.v = velocity;
    if (REDUCED.matches){ this.stop(); this.x = target; this.v = 0; this.onUpdate(target); const d = this.onDone; this.onDone = null; d && d(); return; }
    if (!this.raf){ this.last = performance.now(); this.raf = requestAnimationFrame(this.step); }
  }
  step(t){
    const dt = Math.min(.05, Math.max(0, (t - this.last) / 1000)); this.last = t;
    const k = Math.pow(2 * Math.PI / this.response, 2), c = 4 * Math.PI * this.damping / this.response;
    const n = Math.max(1, Math.ceil(dt / .004)), h = dt / n;
    for (let i = 0; i < n; i++){ const a = -k * (this.x - this.target) - c * this.v; this.v += a * h; this.x += this.v * h; }
    if (Math.abs(this.v) < this.prec * 6 && Math.abs(this.x - this.target) < this.prec){
      this.x = this.target; this.v = 0; this.onUpdate(this.x); this.raf = 0;
      const d = this.onDone; this.onDone = null; d && d(); return;
    }
    this.onUpdate(this.x);
    this.raf = requestAnimationFrame(this.step);
  }
  stop(){ if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
}
// Geschwindigkeit aus den letzten ~100 ms der Fingerbewegung
function velocityTracker(){
  const pts = [];
  return {
    reset(){ pts.length = 0; },
    add(x, y){ const t = performance.now(); pts.push({ x, y, t }); while (pts.length > 2 && t - pts[0].t > 100) pts.shift(); },
    get(){
      if (pts.length < 2) return { x:0, y:0 };
      const a = pts[0], b = pts[pts.length - 1];
      if (performance.now() - b.t > 70) return { x:0, y:0 }; // Finger lag still → kein Schwung
      const dt = Math.max(.008, (b.t - a.t) / 1000);
      return { x:(b.x - a.x) / dt, y:(b.y - a.y) / dt };
    }
  };
}
// Apples Projektion: wohin würde die Bewegung mit diesem Schwung auslaufen?
const project = (v, d = .998) => (v / 1000) * d / (1 - d);
// Gummiband: je weiter über den Rand, desto weniger folgt das Element
const rubberband = (over, dim, c = .55) => (over * dim * c) / (dim + c * Math.abs(over));
const soft = (v, min, max, dim) => v < min ? min - rubberband(min - v, dim) : v > max ? max + rubberband(v - max, dim) : v;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// :active-Feedback sofort beim Berühren (iOS braucht dafür einen touchstart-Listener)
document.addEventListener('touchstart', () => {}, { passive:true });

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
  // Haus-Markierung fürs Heimatland (bleibt beim Zoomen gleich groß)
  const h = S.byCode[HOME];
  if (h){
    const g = document.createElementNS(ns, 'g'); g.id = 'homeMark'; g.setAttribute('aria-hidden', 'true');
    g.innerHTML = `<circle r="12" fill="#fff" style="filter:drop-shadow(0 1px 3px rgba(0,0,0,.3))"/><path d="${HOUSE_D}" transform="translate(-8.4 -8.6) scale(.7)" fill="${HOME_COLOR}"/>`;
    svg.appendChild(g);
    HOME_PT.x = (h.b[0][0] + h.b[1][0]) / 2; HOME_PT.y = (h.b[0][1] + h.b[1][1]) / 2;
  }
}
const HOME_PT = { x:0, y:0 };
function paintMap(){
  for (const c of S.world){
    const p = pathEls[c.c], st = status(c.c);
    p.classList.toggle('v', st === 'visited' || st === 'home');
    p.style.fill = st === 'visited' ? colorFor(c.c) : st === 'home' ? HOME_COLOR : '';
    p.classList.toggle('sel', S.sheet?.code === c.c);
  }
  if (typeof requestDraw === 'function') requestDraw();
}

// Pan & Zoom – folgt dem Finger 1:1, läuft mit Schwung aus, federt an den Rändern zurück
const PZ = { k:1, x:0, y:0, ptrs:new Map(), moved:0, t0:0, pinch:null };
const KMAX = 30;
const vtMap = velocityTracker();
function renderPZ(){
  mapG.setAttribute('transform', `translate(${PZ.x.toFixed(2)} ${PZ.y.toFixed(2)}) scale(${PZ.k.toFixed(4)})`);
  const hm = document.getElementById('homeMark'), m = svg.getScreenCTM();
  if (hm && m) hm.setAttribute('transform', `translate(${(PZ.x + PZ.k * HOME_PT.x).toFixed(2)} ${(PZ.y + PZ.k * HOME_PT.y).toFixed(2)}) scale(${(1 / m.a).toFixed(4)})`);
}
const spX = new Spring(0, v => { PZ.x = v; renderPZ(); }, .05);
const spY = new Spring(0, v => { PZ.y = v; renderPZ(); }, .05);
const spK = new Spring(1, v => { PZ.k = v; renderPZ(); }, .0005);
function stopPZ(){ spX.stop(); spY.stop(); spK.stop(); }
function ctm(){ return svg.getScreenCTM(); }
function minK(){ const r = svg.getBoundingClientRect(); if (!r.width || !r.height) return 1; const a = r.width / 1000, b = r.height / 520; return Math.min(a, b) / Math.max(a, b); }
// erlaubter Bereich für die Verschiebung bei Zoomstufe k (in Kartenkoordinaten)
function bounds(k){
  const m = ctm(), r = svg.getBoundingClientRect(), s = m.a;
  const W = 1000 * k * s, H = 520 * k * s;
  const [l0, l1] = W <= r.width ? [r.left + (r.width - W) / 2, r.left + (r.width - W) / 2] : [r.right - W, r.left];
  const [t0, t1] = H <= r.height ? [r.top + (r.height - H) / 2, r.top + (r.height - H) / 2] : [r.bottom - H, r.top];
  return { minX:(l0 - m.e) / s, maxX:(l1 - m.e) / s, minY:(t0 - m.f) / s, maxY:(t1 - m.f) / s, dimX:r.width / s, dimY:r.height / s };
}
function applyPZ(){ // sofort in gültigen Bereich (z. B. nach Größenänderung)
  stopPZ(); PZ.k = clamp(PZ.k, minK(), KMAX);
  const b = bounds(PZ.k); PZ.x = clamp(PZ.x, b.minX, b.maxX); PZ.y = clamp(PZ.y, b.minY, b.maxY);
  spX.x = PZ.x; spY.x = PZ.y; spK.x = PZ.k; renderPZ();
}
function zoomAt(cx, cy, f){
  const m = ctm(), vx = (cx - m.e) / m.a, vy = (cy - m.f) / m.a;
  PZ.x = vx - (vx - PZ.x) * f; PZ.y = vy - (vy - PZ.y) * f; PZ.k *= f;
}
// animiert zu einer Ansicht; Geschwindigkeit des Fingers wird übernommen
function animateView(k, x, y, { vx = 0, vy = 0, response = .55, damping = 1 } = {}){
  spK.x = PZ.k; spX.x = PZ.x; spY.x = PZ.y;
  spK.to(k, { response, damping, velocity:0 });
  spX.to(x, { response, damping, velocity:vx });
  spY.to(y, { response, damping, velocity:vy });
}
function settle(cx, cy, vx = 0, vy = 0){
  const r = svg.getBoundingClientRect();
  if (cx == null){ cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
  const tk = clamp(PZ.k, minK(), KMAX), f = tk / PZ.k;
  const m = ctm(), px = (cx - m.e) / m.a, py = (cy - m.f) / m.a;
  let tx = px - (px - PZ.x) * f + project(vx), ty = py - (py - PZ.y) * f + project(vy);
  const b = bounds(tk);
  tx = clamp(tx, b.minX, b.maxX); ty = clamp(ty, b.minY, b.maxY);
  animateView(tk, tx, ty, { vx, vy, response:.6 });
}
// Startansicht: Europa, mittig im freien Bereich zwischen Kopfzeile und Kachel
const EUROPE = [[448, 44], [572, 152]]; // Kartenkoordinaten (Portugal/Irland bis Ukraine, Nordkap bis Zypern)
function europeView(){
  const m = ctm(), s = m.a, r = svg.getBoundingClientRect();
  const top = Math.max(r.top, ($('.top')?.getBoundingClientRect().bottom || 0)) + 8;
  const tile = $('#statTile').getBoundingClientRect();
  const bottom = (tile.height ? tile.top : r.bottom) - 8;
  const left = r.left + 12, right = r.right - 12;
  const [[x0, y0], [x1, y1]] = EUROPE;
  const k = clamp(Math.min((right - left) / ((x1 - x0) * s), (bottom - top) / ((y1 - y0) * s)), minK(), KMAX);
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  const b = bounds(k);
  return { k, x:clamp((cx - m.e) / s - k * (x0 + x1) / 2, b.minX, b.maxX), y:clamp((cy - m.f) / s - k * (y0 + y1) / 2, b.minY, b.maxY) };
}
function resetPZ(){ stopPZ(); const v = europeView(); PZ.k = v.k; PZ.x = v.x; PZ.y = v.y; applyPZ(); }
svg.addEventListener('pointerdown', e => {
  svg.setPointerCapture(e.pointerId);
  stopPZ(); // laufende Bewegung anhalten – man kann die Karte jederzeit „fangen“
  PZ.ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (PZ.ptrs.size === 1){ PZ.moved = 0; PZ.t0 = Date.now(); vtMap.reset(); vtMap.add(e.clientX, e.clientY); PZ.rx = PZ.x; PZ.ry = PZ.y; }
  if (PZ.ptrs.size === 2){ const [a, b] = [...PZ.ptrs.values()]; PZ.pinch = { d:Math.hypot(a.x - b.x, a.y - b.y), x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 }; PZ.moved = 99; }
});
svg.addEventListener('pointermove', e => {
  const prev = PZ.ptrs.get(e.pointerId); if (!prev) return;
  const cur = { x:e.clientX, y:e.clientY }; PZ.ptrs.set(e.pointerId, cur);
  const s = ctm().a;
  if (PZ.ptrs.size === 1 && !PZ.pinch){
    PZ.moved += Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
    PZ.rx += (cur.x - prev.x) / s; PZ.ry += (cur.y - prev.y) / s;
    const b = bounds(PZ.k);
    PZ.x = soft(PZ.rx, b.minX, b.maxX, b.dimX); PZ.y = soft(PZ.ry, b.minY, b.maxY, b.dimY);
    vtMap.add(cur.x, cur.y);
  } else if (PZ.ptrs.size === 2 && PZ.pinch){
    const [a, b] = [...PZ.ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    PZ.x += (mx - PZ.pinch.x) / s; PZ.y += (my - PZ.pinch.y) / s;
    let f = d / PZ.pinch.d;
    if ((PZ.k < minK() && f < 1) || (PZ.k > KMAX && f > 1)) f = Math.pow(f, .3); // weicher Widerstand jenseits der Grenzen
    zoomAt(mx, my, f);
    PZ.pinch = { d, x:mx, y:my };
  }
  renderPZ();
});
function ptrEnd(e){
  if (!PZ.ptrs.has(e.pointerId)) return;
  const wasPinch = !!PZ.pinch;
  PZ.ptrs.delete(e.pointerId);
  if (PZ.ptrs.size === 1 && wasPinch){ // ein Finger bleibt: weiterziehen ohne Sprung
    PZ.pinch = null; PZ.rx = PZ.x; PZ.ry = PZ.y; vtMap.reset(); PZ.settleC = { x:e.clientX, y:e.clientY }; return;
  }
  if (PZ.ptrs.size > 0) return;
  PZ.pinch = null;
  if (e.type === 'pointerup' && PZ.moved < 10 && Date.now() - PZ.t0 < 600){
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const p = el && el.closest && el.closest('path[data-c]');
    if (p) openCountry(p.dataset.c);
    settle(); return;
  }
  const v = vtMap.get(), s = ctm().a;
  if (wasPinch) settle(e.clientX, e.clientY);
  else settle(PZ.settleC?.x, PZ.settleC?.y, v.x / s, v.y / s);
  PZ.settleC = null;
}
svg.addEventListener('pointerup', ptrEnd);
svg.addEventListener('pointercancel', ptrEnd);
svg.addEventListener('wheel', e => { e.preventDefault(); stopPZ(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0022)); applyPZ(); }, { passive:false });
window.addEventListener('resize', () => requestAnimationFrame(applyPZ));

/* ================= 3D-Globus ================= */
// Canvas-Kugel (d3-geo, orthografisch). Drehen folgt dem Finger 1:1 und läuft mit Schwung aus,
// Zoomen mit zwei Fingern federt an den Grenzen zurück. Der Umschalter verwandelt die flache
// Karte über eine Projektions-Morph-Animation in die Kugel – ausgehend vom aktuellen Ausschnitt.
const globeCv = $('#globe'), gctx = globeCv.getContext('2d');
const G = { mode:'globe', t:1, rot:[-15, -48], R:300, cx:0, cy:0, W:0, H:0, dpr:1, low:[], high:[], ready:false,
  raf:0, moving:false, A:null, ptrs:new Map(), vel:[0, 0], spinRaf:0 };
const GRAT = window.d3 ? d3.geoGraticule10() : null;
let BASE = null; // flache Basisprojektion (identisch zur SVG-Karte)
const EU_OUTLINE = (() => { const pts = []; for (let l = -10; l <= 40; l += 5){ pts.push([l, 36], [l, 70]); } for (let p = 36; p <= 70; p += 4){ pts.push([-10, p], [40, p]); } return pts; })();
function initGlobe(t110, t50){
  const conv = t => topojson.feature(t, t.objects.countries).features.map(f => { f.c = f.properties.c || ''; return f; });
  G.low = conv(t110); G.high = conv(t50);
  // Grenzlinien ohne Antarktis und ohne künstliche Schnittkanten (Datumsgrenze/Pol) – die würden beim Abrollen als Streifen erscheinen
  const noAQ = (a, b) => a.properties.c !== 'AQ' && b.properties.c !== 'AQ';
  const clean = m => {
    const out = [];
    for (const line of m.coordinates){
      let cur = [];
      for (let i = 0; i < line.length; i++){
        const p = line[i], q = line[i - 1];
        const bad = q && ((Math.abs(p[0]) > 179.9 && Math.abs(q[0]) > 179.9) || (Math.abs(p[1]) > 89.5 && Math.abs(q[1]) > 89.5));
        if (bad){ if (cur.length > 1) out.push(cur); cur = [p]; } else cur.push(p);
      }
      if (cur.length > 1) out.push(cur);
    }
    return { type:'MultiLineString', coordinates:out };
  };
  G.meshLow = clean(topojson.mesh(t110, t110.objects.countries, noAQ)); G.meshHigh = clean(topojson.mesh(t50, t50.objects.countries, noAQ));
  const aq = (t, o) => topojson.mesh(t, o, (a, b) => a.properties.c === 'AQ' || b.properties.c === 'AQ');
  G.aqLow = clean(aq(t110, t110.objects.countries)); G.aqHigh = clean(aq(t50, t50.objects.countries));
  G.high.forEach(f => { f.bb = d3.geoBounds(f); });
  BASE = d3.geoNaturalEarth1().rotate([-10, 0]).fitExtent([[5, 5], [995, 515]], { type:'Sphere' });
  G.ready = true;
}
function usable(){
  const r = mapCard.getBoundingClientRect();
  const top = Math.max(r.top, ($('.top')?.getBoundingClientRect().bottom || 0)) + 6;
  const tile = $('#statTile').getBoundingClientRect();
  const bottom = (tile.height ? tile.top : r.bottom) - 6;
  return { left:r.left, top, right:r.right, bottom, cx:r.left + r.width / 2, cy:(top + bottom) / 2, r };
}
function resizeGlobe(){
  const r = mapCard.getBoundingClientRect(); if (!r.width) return;
  G.dpr = Math.min(window.devicePixelRatio || 1, 2); G.W = r.width; G.H = r.height;
  globeCv.width = Math.round(G.W * G.dpr); globeCv.height = Math.round(G.H * G.dpr);
  const u = usable(); G.cx = u.cx - r.left; G.cy = u.cy - r.top;
  G.gold = null; requestDraw();
}
const rMin = () => { const u = usable(); return Math.min(u.right - u.left, u.bottom - u.top) * .44; };
const rMax = () => rMin() * 40;
function europeGlobe(){
  const u = usable(), rot = [-15, -52];
  const p = d3.geoOrthographic().rotate(rot).scale(1).translate([0, 0]);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  EU_OUTLINE.forEach(q => { const [x, y] = p(q); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  const R = Math.min((u.right - u.left - 24) / (x1 - x0), (u.bottom - u.top - 16) / (y1 - y0));
  return { rot, R };
}
function wholeGlobe(){ return { rot:[G.rot[0], -25], R:rMin() }; }
const START_GLOBE = () => ({ rot:[-15, -42], R:rMin() }); // ganze Erde, Europa vorne
// Parameter der flachen Karte so, wie sie gerade auf dem Bildschirm liegt
function flatParams(){
  const m = ctm(), r = mapCard.getBoundingClientRect(), bt = BASE.translate();
  return { rot:[-10, 0], scale:BASE.scale() * m.a * PZ.k,
    tr:[m.e - r.left + m.a * (PZ.x + PZ.k * bt[0]), m.f - r.top + m.a * (PZ.y + PZ.k * bt[1])] };
}
const wrap180 = d => ((d % 360) + 540) % 360 - 180;
const NE = window.d3 && d3.geoNaturalEarth1Raw, OR = window.d3 && d3.geoOrthographicRaw;
function globeProj(){ return d3.geoOrthographic().rotate(G.rot).scale(G.R).translate([G.cx, G.cy]).clipAngle(90).precision(.6); }
// Verwandlung in zwei überlappenden Phasen (u = 0 flach … 1 Kugel):
//  1) aufrechtes Abrollen flach ↔ Kugel (ohne Neigung → keine Polkanten-Streifen)
//  2) Neigen der fertigen Kugel zum Ziel (reine Kugel → keine Artefakte)
// Der Fokuspunkt G.c bleibt dabei auf dem Bildschirm verankert.
const morphT = u => clamp(u / .8, 0, 1);
const tiltS = u => smooth((u - .66) / .34);
function currentProj(){
  const u = G.t;
  if (u >= .999 || !G.A) return globeProj();
  const A = G.A, t = morphT(Math.max(0, u)), sTilt = tiltS(u), c = G.c;
  const raw = t <= 0 ? NE : (l, p) => { const a = NE(l, p), b = OR(l, p); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const p = d3.geoProjection(raw)
    .rotate([A.rot[0] + wrap180(-c[0] - A.rot[0]) * t, -c[1] * sTilt])
    .scale(A.scale * Math.pow(G.R / A.scale, t) * (1 - .22 * Math.sin(Math.PI * t)))
    .translate([0, 0]).precision(.8);
  if (t > .02){
    // Rückseite wegschneiden UND an der Kartennaht trennen (sonst zieht z. B. Alaska Linien über die ganze Breite)
    const circ = d3.geoClipCircle(Math.max(90, 180 - 90 * t) * Math.PI / 180);
    p.preclip(t < .999 ? (st => circ(d3.geoClipAntimeridian(st))) : circ);
  }
  const q = p(c) || [0, 0];
  p.translate([G.pc0[0] + (G.cx - G.pc0[0]) * t - q[0], G.pc0[1] + (G.cy - G.pc0[1]) * t - q[1]]);
  return p;
}
const mix = (a, b, t) => { const pa = a.match(/\w\w/g).map(h => parseInt(h, 16)), pb = b.match(/\w\w/g).map(h => parseInt(h, 16)); return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`; };
function goldFill(){
  if (G.gold) return G.gold;
  const g = gctx.createLinearGradient(0, 0, G.W, G.H);
  const st = ['#f6e3a1', '#d9b45a', '#f2d98b', '#c0922f'];
  for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, st[i % 4]);
  const pc = document.createElement('canvas'); pc.width = pc.height = 8;
  const px = pc.getContext('2d'); px.fillStyle = '#e2c26e'; px.fillRect(0, 0, 8, 8);
  px.strokeStyle = '#ff7aa8'; px.lineWidth = 3; px.beginPath(); px.moveTo(-2, 10); px.lineTo(10, -2); px.moveTo(6, 10); px.lineTo(10, 6); px.moveTo(-2, 2); px.lineTo(2, -2); px.stroke();
  G.wish = gctx.createPattern(pc, 'repeat');
  return (G.gold = g);
}
function requestDraw(){ if (!G.raf && G.ready) G.raf = requestAnimationFrame(drawGlobe); }
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
function drawGlobe(){
  G.raf = 0;
  if (G.mode === 'flat' && !spMorph.running) return;
  if (!G.W) resizeGlobe();
  const ctx = gctx, t = clamp(G.t, 0, 1);
  // a = wie sehr es schon „Kugel“ ist. Meer, Atmosphäre, Licht und Antarktis erscheinen erst ganz am Ende,
  // vorher ist alles einfarbiges Meer → keine Ränder oder Streifen während der Verwandlung.
  const a = t >= .999 ? 1 : smooth((morphT(t) - .72) / .28);
  ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
  ctx.fillStyle = mix('eaf0f6', 'f3f5f9', a); ctx.fillRect(0, 0, G.W, G.H);
  const p = currentProj(), path = d3.geoPath(p, ctx);
  const R = p.scale(), [tx, ty] = p.translate();
  if (a > 0){
    const g = ctx.createRadialGradient(tx, ty, R * .96, tx, ty, R * 1.12);
    g.addColorStop(0, `rgba(120,165,230,${.35 * a})`); g.addColorStop(1, 'rgba(120,165,230,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(tx, ty, R * 1.12, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(tx, ty, R, 0, 7); ctx.fillStyle = mix('eaf0f6', 'd3e2f1', a); ctx.fill();
    if (GRAT){ ctx.beginPath(); path(GRAT); ctx.strokeStyle = `rgba(70,100,150,${.1 * a})`; ctx.lineWidth = .5; ctx.stroke(); }
  }
  const lowRes = G.moving || spMorph.running;
  const feats = lowRes ? G.low : G.high;
  const groups = new Map(), gold = goldFill();
  for (const f of feats){
    if (f.c === 'AQ' && a < .05) continue;
    const st = f.c ? status(f.c) : null;
    const key = f.c === 'AQ' ? 'ice' : st === 'visited' ? colorFor(f.c) : st === 'home' ? HOME_COLOR : 'gold';
    (groups.get(key) || groups.set(key, []).get(key)).push(f);
  }
  for (const [key, list] of groups){
    if (G.dbgNoFill) break;
    ctx.beginPath(); list.forEach(f => path(f));
    ctx.fillStyle = key === 'gold' ? gold : key === 'wish' ? G.wish : key === 'ice' ? `rgba(244,246,249,${a})` : key; ctx.fill();
  }
  if (!G.dbgNoStroke){ ctx.beginPath(); path(lowRes ? G.meshLow : G.meshHigh); }
  ctx.strokeStyle = 'rgba(150,115,45,.75)'; ctx.lineWidth = .5; ctx.stroke();
  if (a > .05){ ctx.beginPath(); path(lowRes ? G.aqLow : G.aqHigh); ctx.strokeStyle = `rgba(160,170,185,${.8 * a})`; ctx.stroke(); }
  const sel = S.sheet?.code;
  if (sel && t >= .999){ ctx.beginPath(); feats.filter(f => f.c === sel).forEach(f => path(f)); ctx.strokeStyle = '#1d1d1f'; ctx.lineWidth = 1.6; ctx.stroke(); }
  if (t >= .999){ // Haus-Markierung Heimatland
    const ll = [10.45, 51.16];
    if (d3.geoDistance(ll, [-G.rot[0], -G.rot[1]]) < Math.PI / 2 - .08){
      const [hx, hy] = p(ll);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
      ctx.beginPath(); ctx.arc(hx, hy, 11, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
      ctx.save(); ctx.translate(hx - 7.7, hy - 7.9); ctx.scale(.64, .64); ctx.fillStyle = HOME_COLOR; ctx.fill(new Path2D(HOUSE_D)); ctx.restore();
    }
  }
  if (a > 0){ // Licht & Schatten → räumliche Kugel
    ctx.save(); ctx.beginPath(); ctx.arc(tx, ty, R, 0, 7); ctx.clip();
    const g = ctx.createRadialGradient(tx - R * .35, ty - R * .4, R * .05, tx, ty, R * 1.05);
    g.addColorStop(0, `rgba(255,255,255,${.38 * a})`); g.addColorStop(.45, 'rgba(255,255,255,0)');
    g.addColorStop(.85, `rgba(20,40,80,${.08 * a})`); g.addColorStop(1, `rgba(20,40,80,${.22 * a})`);
    ctx.fillStyle = g; ctx.fillRect(tx - R * 1.1, ty - R * 1.1, R * 2.2, R * 2.2);
    ctx.restore();
  }
}
// --- Gesten auf dem Globus ---
const vtG = velocityTracker();
const spR = new Spring(300, v => { G.R = v; requestDraw(); }, .2);
const spRot0 = new Spring(0, v => { G.rot[0] = v; requestDraw(); }, .01);
const spRot1 = new Spring(0, v => { G.rot[1] = v; requestDraw(); }, .01);
function stopGlobe(){ cancelAnimationFrame(G.spinRaf); G.spinRaf = 0; spR.stop(); spRot0.stop(); spRot1.stop(); }
function settleDetail(){ if (!G.spinRaf && !spR.running && !spRot0.running && !spRot1.running && !G.ptrs.size){ G.moving = false; requestDraw(); } }
function animateGlobe(target, response = .6){
  stopGlobe(); G.moving = true;
  spRot0.x = G.rot[0]; spRot1.x = G.rot[1]; spR.x = G.R;
  spRot0.to(G.rot[0] + wrap180(target.rot[0] - G.rot[0]), { response }, settleDetail);
  spRot1.to(target.rot[1], { response }, settleDetail);
  spR.to(target.R, { response }, settleDetail);
}
const degPerPx = () => 180 / (Math.PI * G.R);
function spin(vx, vy){ // Schwung: exponentielles Auslaufen wie beim Scrollen (Rate 0.998/ms)
  if (REDUCED.matches){ settleDetail(); return; }
  let last = performance.now();
  const step = now => {
    const dt = Math.min(50, now - last); last = now;
    G.rot[0] += vx * dt / 1000; G.rot[1] = clamp(G.rot[1] + vy * dt / 1000, -89, 89);
    const f = Math.pow(.998, dt); vx *= f; vy *= f;
    requestDraw();
    if (Math.hypot(vx, vy) > 3) G.spinRaf = requestAnimationFrame(step); else { G.spinRaf = 0; settleDetail(); }
  };
  G.spinRaf = requestAnimationFrame(step);
}
globeCv.addEventListener('pointerdown', e => {
  if (G.mode !== 'globe' || spMorph.running) return;
  globeCv.setPointerCapture(e.pointerId); stopGlobe(); G.moving = true;
  G.ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (G.ptrs.size === 1){ G.moved = 0; G.t0 = Date.now(); vtG.reset(); vtG.add(e.clientX, e.clientY); }
  if (G.ptrs.size === 2){ const [a, b] = [...G.ptrs.values()]; G.pinch = { d:Math.hypot(a.x - b.x, a.y - b.y), x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 }; G.moved = 99; }
});
globeCv.addEventListener('pointermove', e => {
  const prev = G.ptrs.get(e.pointerId); if (!prev) return;
  const cur = { x:e.clientX, y:e.clientY }; G.ptrs.set(e.pointerId, cur);
  if (G.ptrs.size === 1 && !G.pinch){
    const dx = cur.x - prev.x, dy = cur.y - prev.y; G.moved += Math.abs(dx) + Math.abs(dy);
    G.rot[0] += dx * degPerPx(); G.rot[1] = clamp(G.rot[1] - dy * degPerPx(), -89, 89);
    vtG.add(cur.x, cur.y);
  } else if (G.ptrs.size === 2 && G.pinch){
    const [a, b] = [...G.ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    G.rot[0] += (mx - G.pinch.x) * degPerPx(); G.rot[1] = clamp(G.rot[1] - (my - G.pinch.y) * degPerPx(), -89, 89);
    let f = d / G.pinch.d;
    if ((G.R < rMin() && f < 1) || (G.R > rMax() && f > 1)) f = Math.pow(f, .3);
    G.R *= f; G.pinch = { d, x:mx, y:my };
  }
  requestDraw();
});
function globeEnd(e){
  if (!G.ptrs.has(e.pointerId)) return;
  const wasPinch = !!G.pinch; G.ptrs.delete(e.pointerId);
  if (G.ptrs.size === 1 && wasPinch){ G.pinch = null; vtG.reset(); return; }
  if (G.ptrs.size) return;
  G.pinch = null;
  if (e.type === 'pointerup' && G.moved < 10 && Date.now() - G.t0 < 600){ G.moving = false; requestDraw(); globeTap(e.clientX, e.clientY); return; }
  const R = clamp(G.R, rMin(), rMax());
  if (R !== G.R){ spR.x = G.R; spR.to(R, { response:.4 }, settleDetail); }
  if (wasPinch){ settleDetail(); return; }
  const v = vtG.get(), k = degPerPx();
  spin(v.x * k, -v.y * k);
}
globeCv.addEventListener('pointerup', globeEnd);
globeCv.addEventListener('pointercancel', globeEnd);
globeCv.addEventListener('wheel', e => { e.preventDefault(); if (G.mode !== 'globe') return; stopGlobe(); G.R = clamp(G.R * Math.exp(-e.deltaY * .0022), rMin(), rMax()); requestDraw(); }, { passive:false });
function globeTap(x, y){
  const r = mapCard.getBoundingClientRect(), p = globeProj();
  const ll = p.invert([x - r.left, y - r.top]);
  if (!ll || d3.geoDistance(ll, [-G.rot[0], -G.rot[1]]) > Math.PI / 2) return;
  const [lon, lat] = ll;
  const hit = G.high.find(f => {
    if (!f.c || !S.byCode[f.c]) return false;
    const [[w, s], [e2, n]] = f.bb;
    if (lat < s || lat > n) return false;
    if (w <= e2 ? (lon < w || lon > e2) : (lon < w && lon > e2)) return false;
    return d3.geoContains(f, ll);
  });
  if (hit) openCountry(hit.c);
}
// --- Umschalten 2D ↔ 3D mit Morph ---
const spMorph = new Spring(1, v => { G.t = v; requestDraw(); }, .001);
function applyModeClasses(){
  const morphing = spMorph.running;
  mapCard.classList.toggle('is-globe', G.mode === 'globe' || morphing);
  mapCard.classList.toggle('is-flat', G.mode === 'flat' && !morphing);
  $('#btnMode').textContent = G.mode === 'globe' ? '2D' : '3D';
  $('#btnMode').setAttribute('aria-label', G.mode === 'globe' ? 'Zur flachen Karte' : 'Zum Globus');
}
function setMode(mode){
  if (!G.ready || mode === G.mode) return;
  stopGlobe(); stopPZ(); G.moving = false;
  const m = ctm(), r = mapCard.getBoundingClientRect();
  if (mode === 'globe'){
    if (!spMorph.running){
      // Kugel übernimmt Mittelpunkt und Maßstab des aktuellen Kartenausschnitts
      G.A = flatParams();
      const u = usable(), vb = [(u.cx - m.e) / m.a, (u.cy - m.f) / m.a];
      const c = BASE.invert([(vb[0] - PZ.x) / PZ.k, (vb[1] - PZ.y) / PZ.k]) || [15, 50];
      G.rot = [-c[0], clamp(-c[1], -89, 89)];
      G.R = clamp(G.A.scale, rMin(), rMax());
      G.c = [-G.rot[0], -G.rot[1]]; G.pc0 = [u.cx - r.left, u.cy - r.top];
      spMorph.set(0);
    }
    G.mode = 'globe';
    spMorph.to(1, { response:.95, damping:1 }, () => { applyModeClasses(); requestDraw(); });
    applyModeClasses();
  } else {
    if (!spMorph.running){
      // flache Karte zentriert auf den Mittelpunkt der Kugel, gleicher Maßstab
      const k = clamp(G.R / (BASE.scale() * m.a), minK(), KMAX);
      const u = usable(), c = BASE([-G.rot[0], -G.rot[1]]);
      const b = bounds(k);
      PZ.k = k; PZ.x = clamp((u.cx - m.e) / m.a - k * c[0], b.minX, b.maxX); PZ.y = clamp((u.cy - m.f) / m.a - k * c[1], b.minY, b.maxY);
      spX.x = PZ.x; spY.x = PZ.y; spK.x = PZ.k; renderPZ();
      G.A = flatParams();
      G.c = [-G.rot[0], -G.rot[1]];
      const pf = d3.geoProjection(NE).rotate(G.A.rot).scale(G.A.scale).translate(G.A.tr);
      G.pc0 = pf(G.c) || [G.cx, G.cy];
    }
    G.mode = 'flat';
    spMorph.to(0, { response:.95, damping:1 }, () => { applyModeClasses(); });
    applyModeClasses();
  }
}
$('#btnMode').onclick = () => setMode(G.mode === 'globe' ? 'flat' : 'globe');
if (DEMO) window.__tc = { G, spMorph, drawGlobe, setMode, PZ, applyPZ, animateGlobe, wholeGlobe, europeGlobe }; // nur Demo-Modus: zum Testen
window.addEventListener('resize', () => requestAnimationFrame(resizeGlobe));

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
      <span><i class="lg gold"></i>Noch offen</span><span><i class="lg seen"></i>Bereist</span><span><i class="lg home"></i>Heimatland</span>
    </div>`;
  $('#sheetBody').querySelectorAll('.chip').forEach(b => b.onclick = () => openCountry(b.dataset.c));
}

/* ================= Chronik ================= */
// Eure Reisen als Zeitstrahl: nach Jahr gruppiert, neueste zuerst. Ohne Datum landen Länder am Ende.
function renderTimeline(){
  const body = $('#timelineBody');
  const visited = S.world.filter(c => status(c.c) === 'visited').map(c => ({ c, row:S.countries[c.c], ph:photosOf(c.c) }));
  if (!visited.length){
    body.innerHTML = `<div class="big-empty"><b>🧭</b>Noch keine Reisen.<br>Rubbel auf der Karte euer erstes Land frei – hier entsteht dann eure gemeinsame Chronik.</div>`;
    return;
  }
  const dated = visited.filter(v => v.row?.visited_on).sort((a, b) => b.row.visited_on.localeCompare(a.row.visited_on) || a.c.n.localeCompare(b.c.n, 'de'));
  const undated = visited.filter(v => !v.row?.visited_on).sort((a, b) => a.c.n.localeCompare(b.c.n, 'de'));
  const years = [];
  dated.forEach(v => { const y = v.row.visited_on.slice(0, 4); let g = years[years.length - 1]; if (!g || g.y !== y) years.push(g = { y, items:[] }); g.items.push(v); });
  const first = dated.length ? dated[dated.length - 1].row.visited_on.slice(0, 4) : null;
  const card = v => {
    const cover = v.ph[0];
    const meta = [v.row?.visited_on ? monthLabel(v.row.visited_on) : null, v.ph.length ? `${v.ph.length} ${v.ph.length === 1 ? 'Foto' : 'Fotos'}` : 'Noch keine Fotos'].filter(Boolean).join(' · ');
    return `<li class="tl-item"><span class="tl-dot" style="background:${colorFor(v.c.c)}"></span>
      <button class="tl-card ${cover ? 'has-cover' : ''}" data-c="${v.c.c}" style="--c:${colorFor(v.c.c)}">
        ${cover ? `<span class="tl-cover"><img data-p="${esc(cover.thumb_path)}" alt=""></span>` : `<span class="tl-flag">${flag(v.c.c)}</span>`}
        <span class="tl-info"><b>${cover ? flag(v.c.c) + ' ' : ''}${esc(v.c.n)}</b><small>${esc(meta)}</small></span>
        <span class="chev">›</span>
      </button></li>`;
  };
  body.innerHTML = `
    <div class="tl-top"><h1>Unsere Reisen</h1><p>${visited.length} ${visited.length === 1 ? 'Land' : 'Länder'}${first ? ` · seit ${first}` : ''}</p></div>
    ${years.map(g => `<section class="tl-year"><h2><b>${g.y}</b><span>${g.items.length} ${g.items.length === 1 ? 'Land' : 'Länder'}</span></h2><ol class="tl">${g.items.map(card).join('')}</ol></section>`).join('')}
    ${undated.length ? `<section class="tl-year undated"><h2><b>Ohne Datum</b><span>Tippen, um es einzutragen</span></h2><ol class="tl">${undated.map(card).join('')}</ol></section>` : ''}`;
  body.querySelectorAll('.tl-card').forEach(b => b.onclick = () => openCountry(b.dataset.c));
  fillImgs(body);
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
  if (!items.length){ $('#list').innerHTML = '<p class="empty" style="padding:1.25rem .25rem">Keine Länder gefunden.</p>'; return; }
  // nach Anfangsbuchstaben gruppiert (Ä → A usw.), Karten im Stil der Chronik
  const groups = [];
  items.forEach(c => {
    const L = c.n[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    let g = groups[groups.length - 1]; if (!g || g.L !== L) groups.push(g = { L, items:[] }); g.items.push(c);
  });
  const card = c => {
    const st = status(c.c), row = S.countries[c.c], n = st === 'visited' ? photosOf(c.c).length : 0;
    let sub;
    if (st === 'home') sub = `<em class="home">${houseSvg(13)} Heimatland</em>`;
    else if (st === 'visited') sub = `<em class="ok">Bereist</em>${row.visited_on ? ' · ' + esc(monthLabel(row.visited_on)) : ''}${n ? ` · ${n} ${n === 1 ? 'Foto' : 'Fotos'}` : ''}`;
    else if (st === 'wish') sub = `<em class="wish">♡ Wunschliste</em>${CONT[c.k] ? ' · ' + CONT[c.k] : ''}`;
    else sub = esc(CONT[c.k] || '');
    return `<li><button class="tl-card ${st === 'visited' || st === 'home' ? 'is-visited' : ''}" data-c="${c.c}" style="--c:${st === 'visited' ? colorFor(c.c) : st === 'home' ? HOME_COLOR : '#c7c7cc'}">
      <span class="tl-flag">${flag(c.c)}</span>
      <span class="tl-info"><b>${esc(c.n)}</b><small>${sub}</small></span><span class="chev">›</span></button></li>`;
  };
  $('#list').innerHTML = groups.map(g => `<li class="ls-sec"><h2><b>${g.L}</b><span>${g.items.length}</span></h2><ol class="ls">${g.items.map(card).join('')}</ol></li>`).join('');
}
$('#list').onclick = e => { const b = e.target.closest('[data-c]'); if (b) openCountry(b.dataset.c); };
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
  else if (b.dataset.v === 'viewTimeline') renderTimeline();
  else requestAnimationFrame(() => { applyPZ(); resizeGlobe(); });
  window.scrollTo(0, 0);
});

function renderAll(){
  paintMap(); renderStats(); renderHeaderAvatar();
  if (!$('#viewList').classList.contains('hidden')) renderList();
  if (!$('#viewPhotos').classList.contains('hidden')) renderPhotos();
  if (!$('#viewTimeline').classList.contains('hidden')) renderTimeline();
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
// Kommt von unten, geht nach unten. Folgt dem Finger 1:1, übernimmt den Schwung,
// lässt sich mitten in der Bewegung wieder greifen.
const sheetEl = $('#sheet'), scrimEl = $('#sheetBg');
let sheetH = 600;
const spSheet = new Spring(0, y => {
  sheetEl.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`;
  scrimEl.style.opacity = clamp(1 - y / sheetH, 0, 1).toFixed(3);
});
function openSheet(render, code = null){
  const wasOpen = !!S.sheet;
  S.sheet = { render, code };
  scrimEl.classList.remove('hidden'); sheetEl.classList.remove('hidden');
  sheetEl.scrollTop = 0; render(); paintMap();
  sheetH = sheetEl.offsetHeight || 600;
  if (!wasOpen && !spSheet.running) spSheet.set(sheetH);
  spSheet.to(0, { response:.38, damping:1 });
}
function closeSheet(velocity = 0){
  if (!S.sheet) return;
  S.sheet = null; paintMap();
  if (document.activeElement && sheetEl.contains(document.activeElement)) document.activeElement.blur();
  sheetH = sheetEl.offsetHeight || sheetH;
  spSheet.to(sheetH, { response:.32, damping:1, velocity }, () => {
    if (!S.sheet){ sheetEl.classList.add('hidden'); scrimEl.classList.add('hidden'); }
  });
}
scrimEl.onclick = () => closeSheet();
(() => {
  const vt = velocityTracker(); let d = null;
  sheetEl.addEventListener('touchstart', e => {
    if (!S.sheet) return;
    const t = e.touches[0];
    d = { x0:t.clientX, y0:t.clientY, start:spSheet.x, decided:false, active:false };
    vt.reset(); vt.add(0, t.clientY);
    if (spSheet.running){ spSheet.stop(); d.decided = d.active = true; } // mitten in der Bewegung gegriffen
  }, { passive:true });
  sheetEl.addEventListener('touchmove', e => {
    if (!d) return;
    const t = e.touches[0], dx = t.clientX - d.x0, dy = t.clientY - d.y0;
    if (!d.decided && Math.hypot(dx, dy) > 8){
      d.decided = true;
      const grab = e.target.closest('.grabber');
      d.active = (grab || sheetEl.scrollTop <= 0) && dy > 0 && Math.abs(dy) > Math.abs(dx);
      d.y0 = t.clientY; d.start = spSheet.x;
    }
    if (!d.active) return;
    e.preventDefault();
    let y = d.start + (t.clientY - d.y0);
    if (y < 0) y = -rubberband(-y, sheetH);
    spSheet.set(y); vt.add(0, t.clientY);
  }, { passive:false });
  const end = () => {
    if (!d) return; const was = d; d = null;
    if (!was.active) return;
    const v = vt.get().y, proj = spSheet.x + project(v);
    if (proj > sheetH * .45 && S.sheet) closeSheet(v);
    else spSheet.to(0, { response:.3, damping:Math.abs(v) > 300 ? .8 : 1, velocity:v });
  };
  sheetEl.addEventListener('touchend', end);
  sheetEl.addEventListener('touchcancel', end);
})();

function openCountry(code){
  const c = S.byCode[code]; if (!c) return;
  openSheet(() => renderCountry(code), code);
}
function renderCountry(code){
  const c = S.byCode[code], st = status(code), row = S.countries[code] || {};
  const body = $('#sheetBody');
  const sub = [CONT[c.k], st === 'home' ? 'Heimatland' : st === 'visited' ? (row.visited_on ? `Bereist im ${monthLabel(row.visited_on)}` : 'Bereist') : st === 'wish' ? 'Auf der Wunschliste' : 'Noch nicht bereist'].filter(Boolean).join(' · ');
  let html = `<div class="sh-head"><span class="flag">${flag(code)}</span><div><h3>${esc(c.n)}</h3><p>${esc(sub)}</p></div></div>`;
  const gallery = ph => `<div class="gal-head"><h2>Fotos${ph.length ? ` (${ph.length})` : ''}</h2><button class="add-btn" id="bAdd">+ Hinzufügen</button></div>
      ${ph.length ? `<div class="grid">${ph.map(p => `<button class="ph" data-id="${p.id}"><img data-p="${esc(p.thumb_path)}" alt="">${avatar(p.uploaded_by)}</button>`).join('')}</div>`
        : `<div class="gal-empty">Noch keine Fotos.<br>Füge eure ersten Erinnerungen hinzu.</div>`}`;
  if (st === 'home'){
    html += `<div class="home-card"><span class="hc-ic">${houseSvg(22, '#fff')}</span><span><b>Euer Zuhause</b><small>Hier startet jede Reise. Zählt nicht als bereistes Land.</small></span></div>
      ${gallery(photosOf(code))}`;
  } else if (st !== 'visited'){
    html += `<div class="stack">
      <button class="btn primary" id="bScratch">✨ Freirubbeln</button>
      <button class="btn tinted" id="bWish">${st === 'wish' ? 'Von der Wunschliste nehmen' : '♡ Auf die Wunschliste'}</button>
    </div>`;
  } else {
    const ph = photosOf(code);
    html += `
      <label class="date-row"><span class="dl">Bereist</span>
        <span class="dv ${row.visited_on ? '' : 'empty'}">${row.visited_on ? esc(monthLabel(row.visited_on)) : 'Datum hinzufügen'}</span><span class="chev">›</span>
        <input type="month" id="fMonth" value="${esc((row.visited_on || '').slice(0, 7))}" aria-label="Wann wart ihr dort?"></label>
      <div class="gal-head"><h2>Fotos${ph.length ? ` (${ph.length})` : ''}</h2><button class="add-btn" id="bAdd">+ Hinzufügen</button></div>
      ${ph.length ? `<div class="grid">${ph.map(p => `<button class="ph" data-id="${p.id}"><img data-p="${esc(p.thumb_path)}" alt="">${avatar(p.uploaded_by)}</button>`).join('')}</div>`
        : `<div class="gal-empty">Noch keine Fotos.<br>Füge eure ersten Erinnerungen hinzu.</div>`}
      <div class="sep"></div>
      <button class="btn danger" id="bUndo">Land wieder zurücksetzen</button>`;
  }
  body.innerHTML = html;

  if (st === 'home'){
    $('#bAdd').onclick = () => { S.uploadCode = code; $('#fileInput').value = ''; $('#fileInput').click(); };
    body.querySelectorAll('.grid .ph').forEach(b => b.onclick = () => { const list = photosOf(code); openViewer(list, list.findIndex(p => p.id === b.dataset.id)); });
    fillImgs(body);
  } else if (st !== 'visited'){
    $('#bScratch').onclick = () => scratch(code);
    $('#bWish').onclick = async () => {
      try {
        const undo = async () => { try { if (st === 'wish') await api.upsertCountry({ code, status:'wish' }); else await api.deleteCountry(code); await reload(); } catch {} };
        if (st === 'wish') await api.deleteCountry(code); else await api.upsertCountry({ code, status:'wish' });
        await reload(); toast(st === 'wish' ? 'Von der Wunschliste entfernt' : 'Auf die Wunschliste gesetzt', 2500, { label:'Rückgängig', fn:undo });
      } catch (e){ toast('Fehler: ' + (e.message || e)); }
    };
  } else {
    $('#fMonth').onchange = async e => {
      const v = e.target.value; e.target.blur(); try { await api.upsertCountry({ code, status:'visited', visited_on:v ? v + '-01' : null }); await reload(); toast(v ? `Gespeichert: ${monthLabel(v + '-01')}` : 'Datum entfernt'); } catch (err){ toast('Fehler beim Speichern'); }
    };
    $('#bAdd').onclick = () => { S.uploadCode = code; $('#fileInput').value = ''; $('#fileInput').click(); };
    body.querySelectorAll('.grid .ph').forEach(b => b.onclick = () => { const list = photosOf(code); openViewer(list, list.findIndex(p => p.id === b.dataset.id)); });
    fillImgs(body);
    $('#bUndo').onclick = async () => {
      const n = photosOf(code).length, prev = { ...row };
      // Nur mit Fotos ist es endgültig → dann nachfragen; sonst einfach rückgängig machbar
      if (n && !confirm(`${c.n} zurücksetzen? Dabei werden auch ${n} ${n === 1 ? 'Foto' : 'Fotos'} endgültig gelöscht.`)) return;
      const undo = async () => { try { await api.upsertCountry({ code, status:'visited', visited_on:prev.visited_on ?? null }); await reload(); openCountry(code); } catch {} };
      try { for (const p of photosOf(code)) await api.deletePhoto(p); await api.deleteCountry(code); await reload(); toast(`${c.n} zurückgesetzt`, 2500, n ? null : { label:'Rückgängig', fn:undo }); }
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
  ov.classList.remove('hidden', 'finished');
  cv.style.opacity = '1';
  if (!spScratch.running) spScratch.set(0);
  spScratch.to(1, { response:.4, damping:1 });

  const W = stage.offsetWidth, H = stage.offsetHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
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
  const pt = e => { const b = cv.getBoundingClientRect(); return { x:(e.clientX - b.left) * cv.width / b.width, y:(e.clientY - b.top) * cv.height / b.height }; };
  const finish = async () => {
    if (done) return; done = true; clearTimeout(revealT);
    cv.style.opacity = '0'; $('#scratchBar').style.width = '100%';
    ov.classList.add('finished');
    confetti();
    $('#scratchTitle').textContent = `${flag(code)} ${c.n} freigerubbelt!`;
    $('#scratchHint').textContent = '';
    try { await api.upsertCountry({ code, status:'visited', visited_on:null }); await reload(); }
    catch (e){ toast('Speichern fehlgeschlagen: ' + (e.message || e), 4000); }
    const m = document.createElement('div'); m.className = 'done-msg';
    m.innerHTML = `
      <p class="ask">Wann wart ihr dort?</p>
      <label class="date-row big"><span class="dv empty" id="dLabel">Monat auswählen</span><span class="chev">›</span>
        <input type="month" id="dMonth" aria-label="Wann wart ihr dort?"></label>
      <button class="btn primary" id="dSave" disabled>Speichern</button>
      <button class="btn plain" id="dSkip">Später</button>`;
    ov.appendChild(m);
    $('#dMonth').onchange = e => {
      const v = e.target.value;
      $('#dLabel').textContent = v ? monthLabel(v + '-01') : 'Monat auswählen';
      $('#dLabel').classList.toggle('empty', !v); $('#dSave').disabled = !v;
    };
    $('#dSave').onclick = async () => {
      const v = $('#dMonth').value; if (!v) return;
      $('#dSave').disabled = true;
      try { await api.upsertCountry({ code, status:'visited', visited_on:v + '-01' }); await reload(); }
      catch (e){ toast('Datum konnte nicht gespeichert werden'); }
      closeScratch(); openCountry(code);
    };
    $('#dSkip').onclick = () => { closeScratch(); openCountry(code); };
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
// Overlay „materialisiert“ sich: Deckkraft und Größe gemeinsam, beim Schließen derselbe Weg zurück
const spScratch = new Spring(0, p => {
  const ov = $('#scratch');
  ov.style.opacity = clamp(p, 0, 1).toFixed(3);
  $('#scratchStage').style.transform = `scale(${(.92 + .08 * p).toFixed(4)})`;
}, .002);
function closeScratch(){
  const ov = $('#scratch'); ov._cleanup?.();
  spScratch.to(0, { response:.3, damping:1 }, () => { ov.classList.add('hidden'); ov.querySelector('.done-msg')?.remove(); });
}
$('#scratchClose').onclick = closeScratch;
function flakeAt(x, y){
  const f = document.createElement('i'); f.className = 'flake';
  f.style.left = x + 'px'; f.style.top = y + 'px'; f.style.setProperty('--dx', (Math.random() * 60 - 30) + 'px');
  f.style.background = Math.random() < .5 ? '#f2d98b' : '#c99a3c';
  document.body.appendChild(f); setTimeout(() => f.remove(), 950);
}
function confetti(){
  if (REDUCED.matches) return;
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
// Öffnet sich aus dem angetippten Vorschaubild und kehrt beim Schließen dorthin zurück.
// Nach oben/unten wischen schließt (folgt dem Finger, übernimmt den Schwung). Tippen = Vollbild.
let V = { list:[], i:0, src:null };
const viewerEl = $('#viewer'), trackEl = $('#viewerTrack');
const VT = { tx:0, ty:0, sc:1, bd:0 };
const curImg = () => trackEl.children[V.i]?.querySelector('img');
function renderV(){
  const img = curImg();
  if (img) img.style.transform = `translate3d(${VT.tx.toFixed(1)}px,${VT.ty.toFixed(1)}px,0) scale(${VT.sc.toFixed(4)})`;
  viewerEl.style.setProperty('--bd', clamp(VT.bd, 0, 1).toFixed(3));
}
const svX = new Spring(0, v => { VT.tx = v; renderV(); }, .3);
const svY = new Spring(0, v => { VT.ty = v; renderV(); }, .3);
const svS = new Spring(1, v => { VT.sc = v; renderV(); }, .001);
const svB = new Spring(0, v => { VT.bd = v; renderV(); }, .002);
const vSprings = [svX, svY, svS, svB];
function syncV(){ svX.x = VT.tx; svY.x = VT.ty; svS.x = VT.sc; svB.x = VT.bd; }
function stopV(){ vSprings.forEach(s => s.stop()); }
// Position des Vorschaubilds relativ zum großen Bild
function thumbPose(){
  const p = V.list[V.i], img = curImg(); if (!p || !img) return null;
  const src = [...document.querySelectorAll(`.ph[data-id="${p.id}"]`)].find(el => {
    const r = el.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && !viewerEl.contains(el);
  });
  if (!src) return null;
  const saved = img.style.transform; img.style.transform = 'none';
  const f = img.getBoundingClientRect(); img.style.transform = saved;
  if (!f.width) return null;
  const r = src.getBoundingClientRect();
  return { tx:(r.left + r.width / 2) - (f.left + f.width / 2), ty:(r.top + r.height / 2) - (f.top + f.height / 2), sc:Math.max(r.width / f.width, r.height / f.height) };
}
async function openViewer(list, idx){
  stopV();
  V = { list, i:Math.max(0, idx) };
  trackEl.innerHTML = list.map(p => `<figure><img alt=""></figure>`).join('');
  viewerEl.classList.remove('immersive');
  Object.assign(VT, { tx:0, ty:0, sc:1, bd:0 }); renderV();
  viewerEl.classList.remove('hidden');
  trackEl.scrollLeft = V.i * trackEl.clientWidth; updViewer();
  const imgs = [...trackEl.querySelectorAll('img')];
  try {
    // erst das (schon geladene) Vorschaubild zeigen, dann das große Foto nachladen
    const thumbs = await api.urls(list.map(p => p.thumb_path));
    imgs.forEach((im, i) => { im.src = thumbs[list[i].thumb_path] || ''; });
    const cur = imgs[V.i];
    if (cur && !cur.complete) await Promise.race([new Promise(r => { cur.onload = cur.onerror = r; }), new Promise(r => setTimeout(r, 350))]);
  } catch {}
  const pose = thumbPose() || { tx:0, ty:40, sc:.92 };
  Object.assign(VT, pose, { bd:0 }); renderV(); syncV();
  svX.to(0, { response:.4 }); svY.to(0, { response:.4 }); svS.to(1, { response:.4 }); svB.to(1, { response:.35 });
  try {
    const full = await api.urls(list.map(p => p.path));
    imgs.forEach((im, i) => { const u = full[list[i].path]; if (!u) return; const pre = new Image(); pre.onload = () => { im.src = u; }; pre.src = u; });
  } catch { toast('Fotos konnten nicht geladen werden'); }
}
function closeViewer(v = { x:0, y:0 }){
  stopV(); syncV();
  const done = () => { viewerEl.classList.add('hidden'); trackEl.innerHTML = ''; };
  const pose = thumbPose();
  if (pose){
    svX.to(pose.tx, { response:.38, velocity:v.x }); svY.to(pose.ty, { response:.38, velocity:v.y });
    svS.to(pose.sc, { response:.38 }); svB.to(0, { response:.3 }, done);
  } else {
    const dir = (v.y || VT.ty) >= 0 ? 1 : -1;
    svY.to(dir * innerHeight, { response:.35, velocity:v.y }); svB.to(0, { response:.3 }, done);
  }
}
function updViewer(){
  const p = V.list[V.i]; if (!p) return;
  const c = S.byCode[p.country_code];
  $('#viewerCount').textContent = `${V.i + 1} von ${V.list.length}`;
  $('#viewerCap').innerHTML = `<b>${flag(p.country_code)} ${esc(c ? c.n : '')}</b><span>${avatar(p.uploaded_by)}${esc(userName(p.uploaded_by))}${p.created_at ? ' · ' + fmtDay.format(new Date(p.created_at)) : ''}</span>`;
  fillImgs($('#viewerCap'));
}
trackEl.addEventListener('scroll', debounce(() => {
  const i = Math.round(trackEl.scrollLeft / trackEl.clientWidth);
  if (i !== V.i){ trackEl.querySelectorAll('img').forEach(im => im.style.transform = ''); V.i = i; updViewer(); }
}, 60));
(() => {
  const vt = velocityTracker(); let d = null;
  trackEl.addEventListener('touchstart', e => {
    if (e.touches.length > 1){ d = null; return; }
    const t = e.touches[0];
    d = { x0:t.clientX, y0:t.clientY, t0:Date.now(), decided:false, active:false, moved:false };
    vt.reset(); vt.add(t.clientX, t.clientY);
    if (vSprings.some(s => s.running)){ stopV(); d.decided = d.active = true; } // mitten im Schließen wieder gegriffen
    d.sx = VT.tx; d.sy = VT.ty;
  }, { passive:true });
  trackEl.addEventListener('touchmove', e => {
    if (!d) return;
    const t = e.touches[0], dx = t.clientX - d.x0, dy = t.clientY - d.y0;
    if (Math.hypot(dx, dy) > 10) d.moved = true;
    if (!d.decided && d.moved){ d.decided = true; d.active = Math.abs(dy) > Math.abs(dx) * 1.2; }
    if (!d.active) return;
    e.preventDefault();
    VT.tx = d.sx + dx; VT.ty = d.sy + dy;
    VT.sc = 1 - Math.min(.3, Math.abs(VT.ty) / innerHeight * .6);
    VT.bd = clamp(1 - Math.abs(VT.ty) / (innerHeight * .45), 0, 1);
    renderV(); vt.add(t.clientX, t.clientY);
  }, { passive:false });
  const end = () => {
    if (!d) return; const was = d; d = null;
    if (!was.moved && !was.active && Date.now() - was.t0 < 350){ viewerEl.classList.toggle('immersive'); return; }
    if (!was.active) return;
    syncV();
    const v = vt.get(), proj = VT.ty + project(v.y);
    if (Math.abs(proj) > 150) closeViewer(v);
    else {
      const damping = Math.hypot(v.x, v.y) > 300 ? .8 : 1;
      svX.to(0, { response:.32, damping, velocity:v.x }); svY.to(0, { response:.32, damping, velocity:v.y });
      svS.to(1, { response:.32 }); svB.to(1, { response:.3 });
    }
  };
  trackEl.addEventListener('touchend', end);
  trackEl.addEventListener('touchcancel', end);
})();
$('#viewerClose').onclick = () => closeViewer();
$('#viewerDel').onclick = async () => {
  const p = V.list[V.i]; if (!p || !confirm('Dieses Foto für euch beide löschen? Das lässt sich nicht rückgängig machen.')) return;
  try {
    await api.deletePhoto(p); S.photos = S.photos.filter(x => x.id !== p.id);
    stopV(); viewerEl.classList.add('hidden'); trackEl.innerHTML = '';
    renderAll(); toast('Foto gelöscht'); reload().catch(() => {});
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
    <p class="muted small" style="text-align:center;margin-top:14px">Version 13</p>`;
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
// --- Profilfoto zuschneiden: Bild unter einem Kreis verschieben und zoomen (wie „Bewegen und skalieren“ in iOS) ---
function openCropper(img){
  return new Promise(resolve => {
    const ov = $('#cropper'), stage = $('#cropStage'), cv = $('#cropCanvas');
    // Vorschau-Bild (max. 1600 px), aus dem später auch zugeschnitten wird
    const k0 = Math.min(1, 1600 / Math.max(img.width, img.height));
    const W = Math.round(img.width * k0), H = Math.round(img.height * k0);
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, W, H);
    ov.classList.remove('hidden');
    const D = $('#cropCircle').offsetWidth;                    // Kreis-Durchmesser in px
    const sMin = D / Math.min(W, H), sMax = sMin * 6;
    const st = { s:sMin, x:(D - W * sMin) / 2, y:(D - H * sMin) / 2 };
    const render = () => { cv.style.transform = `translate3d(${st.x.toFixed(1)}px,${st.y.toFixed(1)}px,0) scale(${st.s.toFixed(5)})`; };
    const spX = new Spring(st.x, v => { st.x = v; render(); }, .3);
    const spY = new Spring(st.y, v => { st.y = v; render(); }, .3);
    const spS = new Spring(st.s, v => { st.s = v; render(); }, sMin * .0005);
    const stopAll = () => { spX.stop(); spY.stop(); spS.stop(); };
    const lim = s => ({ minX:D - W * s, maxX:0, minY:D - H * s, maxY:0 });
    render();
    // Ein- und Ausblenden
    const spO = new Spring(0, p => { ov.style.opacity = clamp(p, 0, 1).toFixed(3); $('#cropCircle').style.transform = `scale(${(.94 + .06 * p).toFixed(4)})`; }, .002);
    spO.to(1, { response:.35 });
    // Gesten
    const ptrs = new Map(), vt = velocityTracker(); let pinch = null, raw = null;
    const origin = () => $('#cropCircle').getBoundingClientRect();
    const down = e => {
      stage.setPointerCapture(e.pointerId); stopAll();
      ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
      raw = { x:st.x, y:st.y }; vt.reset(); vt.add(e.clientX, e.clientY);
      if (ptrs.size === 2){ const [a, b] = [...ptrs.values()]; pinch = { d:Math.hypot(a.x - b.x, a.y - b.y), x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 }; }
    };
    const move = e => {
      const prev = ptrs.get(e.pointerId); if (!prev) return;
      const cur = { x:e.clientX, y:e.clientY }; ptrs.set(e.pointerId, cur);
      if (ptrs.size === 1 && !pinch){
        raw.x += cur.x - prev.x; raw.y += cur.y - prev.y;
        const L = lim(st.s);
        st.x = soft(raw.x, L.minX, L.maxX, D); st.y = soft(raw.y, L.minY, L.maxY, D);
        vt.add(cur.x, cur.y);
      } else if (ptrs.size === 2 && pinch){
        const [a, b] = [...ptrs.values()], o = origin();
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        let f = d / pinch.d;
        if ((st.s < sMin && f < 1) || (st.s > sMax && f > 1)) f = Math.pow(f, .3); // Widerstand an den Grenzen
        const px = mx - o.left, py = my - o.top;              // Zoom um die Fingermitte
        st.x = px - (px - st.x) * f + (mx - pinch.x); st.y = py - (py - st.y) * f + (my - pinch.y); st.s *= f;
        pinch = { d, x:mx, y:my };
      }
      render();
    };
    const settle = (v = { x:0, y:0 }) => {
      const s = clamp(st.s, sMin, sMax), f = s / st.s, o = origin();
      const cxp = D / 2, cyp = D / 2; // um die Kreismitte auf gültige Größe bringen
      let tx = cxp - (cxp - st.x) * f + project(v.x, .99), ty = cyp - (cyp - st.y) * f + project(v.y, .99);
      const L = lim(s); tx = clamp(tx, L.minX, L.maxX); ty = clamp(ty, L.minY, L.maxY);
      spX.x = st.x; spY.x = st.y; spS.x = st.s;
      spS.to(s, { response:.4 }); spX.to(tx, { response:.4, velocity:v.x }); spY.to(ty, { response:.4, velocity:v.y });
    };
    const up = e => {
      if (!ptrs.has(e.pointerId)) return;
      const wasPinch = !!pinch; ptrs.delete(e.pointerId);
      if (ptrs.size === 1){ pinch = null; raw = { x:st.x, y:st.y }; vt.reset(); return; }
      if (ptrs.size) return;
      pinch = null; settle(wasPinch ? undefined : vt.get());
    };
    const wheel = e => { e.preventDefault(); stopAll(); const o = origin(), px = e.clientX - o.left, py = e.clientY - o.top, f = Math.exp(-e.deltaY * .002);
      st.x = px - (px - st.x) * f; st.y = py - (py - st.y) * f; st.s *= f; render(); clearTimeout(wheel.t); wheel.t = setTimeout(() => settle(), 120); };
    stage.addEventListener('pointerdown', down); stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', wheel, { passive:false });
    const finish = result => {
      stopAll();
      stage.removeEventListener('pointerdown', down); stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up); stage.removeEventListener('pointercancel', up); stage.removeEventListener('wheel', wheel);
      $('#cropCancel').onclick = $('#cropDone').onclick = null;
      spO.to(0, { response:.3 }, () => { ov.classList.add('hidden'); cv.width = cv.height = 1; });
      resolve(result);
    };
    $('#cropCancel').onclick = () => finish(null);
    $('#cropDone').onclick = () => {
      // gültigen Zustand nehmen (falls noch eine Feder läuft), dann 400×400 ausschneiden
      const s = clamp(st.s, sMin, sMax), L = lim(s);
      const x = clamp(spX.running ? spX.target : st.x, L.minX, L.maxX), y = clamp(spY.running ? spY.target : st.y, L.minY, L.maxY);
      const side = D / s, out = document.createElement('canvas'), size = Math.min(400, Math.round(side));
      out.width = out.height = size;
      const oc = out.getContext('2d'); oc.imageSmoothingQuality = 'high';
      oc.drawImage(cv, -x / s, -y / s, side, side, 0, 0, size, size);
      finish(out);
    };
  });
}
$('#avatarInput').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const img = await loadImage(f);
    const c = await openCropper(img);
    img.close?.();
    if (!c) return; // abgebrochen
    toast('Profilfoto wird hochgeladen …', 0);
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
function enterMain(){
  show('#main'); document.body.classList.add('mapmode');
  requestAnimationFrame(() => {
    resetPZ();
    if (G.ready){ G.mode = 'globe'; G.t = 1; spMorph.set(1); resizeGlobe(); const st = START_GLOBE(); G.rot = st.rot; G.R = st.R; spR.x = G.R; }
    else G.mode = 'flat';
    applyModeClasses(); requestDraw();
  });
}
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
    const [res, g1, g2] = await Promise.all(['countries.json?v=1', 'globe-110m.json?v=1', 'globe-50m.json?v=1'].map(u => fetch(u)));
    S.world = await res.json();
    try { if (window.d3 && window.topojson) initGlobe(await g1.json(), await g2.json()); } catch (e){ console.error('Globus nicht verfügbar', e); }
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
