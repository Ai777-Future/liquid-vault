// ============================================================
//  PageKit x ToolVerse  -  launch popup, redirect button, click tracking
// ============================================================
const PK_TV_URL = 'https://toolverse-app-six.vercel.app/';
const PK_PROMO_LAST_KEY = 'pk_promo_last_shown_v2';   // when this browser last saw the popup
const PK_PROMO_DEFAULT  = { enabled: true, per_day: 24 };   // used until the admin saves settings (24/day = every hour)
const PK_PROMO_TICK_MS  = 60 * 1000;                 // how often we check if the popup is due
const PK_PROMO_CFG_TTL  = 5 * 60 * 1000;             // settings are re-read from Supabase every 5 min
let pkPromoSrc = 'popup_guest';

function pkLast(){ try{ return Number(localStorage.getItem(PK_PROMO_LAST_KEY)) || 0; }catch(e){ return 0; } }
function pkMarkShown(){ try{ localStorage.setItem(PK_PROMO_LAST_KEY, String(Date.now())); }catch(e){} }

function pkPromoOpen(src){
  const el = document.getElementById('pkPromo'); if (!el || el.classList.contains('on')) return;
  pkPromoSrc = src;
  el.classList.add('on');
  document.documentElement.style.overflow = 'hidden';
  setTimeout(() => { const b = document.getElementById('pkpGo'); if (b) b.focus({ preventScroll: true }); }, 50);
}
function pkPromoClose(){
  const el = document.getElementById('pkPromo'); if (!el) return;
  el.classList.remove('on');
  document.documentElement.style.overflow = '';
}
function pkPromoGo(){ pkPromoClose(); pkOpenToolVerse(pkPromoSrc); }

// ---- popup settings (admin controlled, stored in Supabase table promo_settings) ----
let pkCfg = null, pkCfgAt = 0;
function pkCfgNorm(d){
  const ok = d && typeof d === 'object' && !Array.isArray(d);
  const per = ok ? Number(d.per_day) : NaN;
  return { enabled: ok ? d.enabled !== false : PK_PROMO_DEFAULT.enabled,
           per_day: per >= 1 && per <= 24 ? Math.round(per) : PK_PROMO_DEFAULT.per_day };
}
async function pkPromoCfg(force){
  if (!force && pkCfg && Date.now() - pkCfgAt < PK_PROMO_CFG_TTL) return pkCfg;
  let d = null;
  try{ const r = await sb.from('promo_settings').select('*').eq('id', 1).maybeSingle(); d = r && r.data; }catch(e){}
  pkCfg = pkCfgNorm(d); pkCfgAt = Date.now();
  return pkCfg;
}
function pkIntervalMs(perDay){ return Math.round(24 * 60 * 60 * 1000 / perDay); }

// decides if the popup is due right now; runs on a timer, on tab focus and when a screen appears
let pkTickBusy = false;
async function pkPromoTick(){
  if (pkTickBusy || document.hidden) return;
  const el = document.getElementById('pkPromo'); if (!el || el.classList.contains('on')) return;
  const vis = id => { const n = document.getElementById(id); return !!(n && n.style.display && n.style.display !== 'none'); };
  const inApp = !!currentUser && vis('mainApp');
  const onGuest = !currentUser && vis('guestScreen');
  if (!inApp && !onGuest) return;
  const ae = document.activeElement;                                    // do not interrupt typing
  if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
  if ([...document.querySelectorAll('.modal-overlay')].some(m => m.style.display && m.style.display !== 'none')) return;
  pkTickBusy = true;
  try{
    const cfg = await pkPromoCfg();
    if (!cfg.enabled) return;
    if (Date.now() - pkLast() < pkIntervalMs(cfg.per_day)) return;
    if (document.hidden || el.classList.contains('on')) return;
    pkMarkShown();                                                      // counts from the moment it shows
    pkPromoOpen(currentUser ? 'popup_app' : 'popup_guest');
  } finally { pkTickBusy = false; }
}

// click tracking + redirect (opens ToolVerse in a new tab)
async function pkOpenToolVerse(source){
  const url = PK_TV_URL + '?utm_source=pagekit&utm_medium=' + encodeURIComponent(source || 'app');
  const w = window.open(url, '_blank');   // opened right inside the click so popup blockers allow it
  if (w) { try{ w.opener = null; }catch(e){} }
  const log = source === 'preview' ? Promise.resolve() : pkLogClick(source);
  if (!w) { try{ await Promise.race([log, new Promise(r => setTimeout(r, 1500))]); }catch(e){} location.href = url; }
  return log;
}
async function pkLogClick(source){
  try{
    let d = {}; try{ d = detectDevice(); }catch(e){}
    const u = (typeof currentUser !== 'undefined') ? currentUser : null;
    const name = (typeof currentProfile !== 'undefined' && currentProfile && currentProfile.display_name) || (u && u.email ? u.email.split('@')[0] : 'Guest');
    await sb.from('pagekit_clicks').insert({
      user_id: u ? u.id : null,
      email: u ? u.email : null,
      display_name: name,
      source: source || 'unknown',
      device: [d.device, d.os, d.browser].filter(Boolean).join(' / ').slice(0, 120) || null,
      user_agent: (navigator.userAgent || '').slice(0, 300)
    });
  }catch(e){ console.warn('toolverse click log failed', e); }
}

// show the popup when the front page / the dashboard becomes visible
(function(){
  const watch = (id, fn) => {
    const el = document.getElementById(id); if (!el) return;
    const check = () => { if (el.style.display && el.style.display !== 'none') fn(); };
    new MutationObserver(check).observe(el, { attributes: true, attributeFilter: ['style'] });
    check();
  };
  const later = () => setTimeout(pkPromoTick, 1200);
  watch('guestScreen', later);
  watch('mainApp',     later);
  setInterval(pkPromoTick, PK_PROMO_TICK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') pkPromoClose(); });
  const ov = document.getElementById('pkPromo');
  if (ov) ov.addEventListener('click', e => { if (e.target === ov) pkPromoClose(); });
  const y = new Date().getFullYear();
  document.querySelectorAll('.pk-year').forEach(n => n.textContent = y);
})();

// ---------------- admin: popup settings ----------------
async function pkSetLoad(){
  const cfg = await pkPromoCfg(true);
  const on = document.getElementById('pkSetOn'), per = document.getElementById('pkSetPer');
  if (on) on.checked = cfg.enabled;
  if (per) per.value = String(cfg.per_day);
  const can_ = (typeof isSuper !== 'undefined') && isSuper;
  ['pkSetOn','pkSetPer','pkSetSave'].forEach(id => { const n = document.getElementById(id); if (n) n.disabled = !can_; });
  const m = document.getElementById('pkSetMsg');
  if (m) m.textContent = can_ ? '' : 'Only the main admin can change these settings.';
  pkSetRender();
}
function pkSetRender(){
  const on = document.getElementById('pkSetOn'), per = document.getElementById('pkSetPer');
  if (!on || !per) return;
  const n = Number(per.value) || 24, hrs = 24 / n;
  const every = hrs === 1 ? 'every hour' : hrs < 1 ? 'every ' + Math.round(hrs * 60) + ' minutes' : 'every ' + (Number.isInteger(hrs) ? hrs : hrs.toFixed(1)) + ' hours';
  document.getElementById('pkSetOnLbl').textContent = on.checked ? 'ON' : 'OFF';
  document.getElementById('pkSetInfo').textContent = on.checked ? 'Popup shows ' + n + ' time' + (n > 1 ? 's' : '') + ' a day (' + every + ') for each visitor.' : 'Popup is turned off for everyone.';
  per.style.opacity = on.checked ? '1' : '.5';
}
async function pkSetSave(){
  const enabled = document.getElementById('pkSetOn').checked;
  const per_day = Number(document.getElementById('pkSetPer').value) || 24;
  const btn = document.getElementById('pkSetSave'); if (btn) btn.disabled = true;
  const { error } = await sb.from('promo_settings').upsert({ id: 1, enabled, per_day, updated_by: currentUser ? currentUser.id : null, updated_at: new Date().toISOString() });
  if (btn) btn.disabled = false;
  if (error) { showToast('Could not save: ' + (error.message || 'run pagekit_promo_settings.sql first'), 'error'); return; }
  pkCfg = { enabled, per_day }; pkCfgAt = Date.now();
  try{ localStorage.removeItem(PK_PROMO_LAST_KEY); }catch(e){}          // so the new schedule starts fresh
  showToast(enabled ? 'Saved: popup ' + per_day + ' time' + (per_day > 1 ? 's' : '') + ' a day' : 'Saved: popup turned off');
}
function pkSetPreview(){ pkPromoOpen('preview'); }

// ---------------- admin: PageKit Clicks ----------------
let pkClicks = [];
const PK_SRC = { popup_guest: 'Popup (front page)', popup_app: 'Popup (after login)', dashboard_btn: 'Dashboard button', mobile_menu: 'Mobile menu' };

async function pkAdminLoad(){
  pkSetLoad();
  const msg = document.getElementById('tvMsg'); if (msg) msg.innerHTML = '';
  const { data, error } = await sb.from('pagekit_clicks').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) {
    pkClicks = [];
    if (msg) msg.innerHTML = '<div class="auth-note" style="margin:8px 0">Could not load clicks. Run <b>pagekit_clicks.sql</b> in Supabase first (' + esc(error.message || 'error') + ').</div>';
  } else pkClicks = data || [];
  pkAdminRender();
}
function pkAdminRender(){
  const q = (document.getElementById('tvSearch')?.value || '').toLowerCase().trim();
  const src = document.getElementById('tvSource')?.value || 'all';
  const list = pkClicks.filter(c => (src === 'all' || c.source === src) &&
    (!q || (c.display_name || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q)));
  const today = new Date().toDateString();
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('tvKTotal', pkClicks.length);
  set('tvKUsers', new Set(pkClicks.filter(c => c.user_id).map(c => c.user_id)).size);
  set('tvKToday', pkClicks.filter(c => new Date(c.created_at).toDateString() === today).length);
  set('tvKGuest', pkClicks.filter(c => !c.user_id).length);
  const body = document.getElementById('tvBody'); if (!body) return;
  if (!list.length) { body.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:20px">No clicks yet</td></tr>'; return; }
  body.innerHTML = list.map(c => {
    const dt = new Date(c.created_at).toLocaleString('en-IN', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', second:'2-digit' });
    const guest = !c.user_id;
    return `<tr>
      <td style="color:var(--pink)">${esc(guest ? 'Guest (not logged in)' : (c.display_name || '--'))}</td>
      <td>${esc(c.email || '--')}</td>
      <td><span class="tv-src${guest ? ' g' : ''}">${esc(PK_SRC[c.source] || c.source || '--')}</span></td>
      <td>${dt}</td>
      <td style="color:var(--text3)">${esc(c.device || '--')}</td>
    </tr>`;
  }).join('');
}
(function(){
  const _tab = lvAdminTab;
  lvAdminTab = function(t){ _tab(t); if (t === 'toolverse') pkAdminLoad(); };
  const _sync = lvAdminTabsSync;
  lvAdminTabsSync = function(){
    _sync();
    const b = document.getElementById('admTvTab');
    const ok = (typeof isSuper !== 'undefined' && isSuper) || can('view_login_logs') || can('view_audit');
    if (b) b.style.display = ok ? '' : 'none';
    const p = document.getElementById('adminPanel');
    if (!ok && p && p.getAttribute('data-tab') === 'toolverse') lvAdminTab('overview');
  };
})();
