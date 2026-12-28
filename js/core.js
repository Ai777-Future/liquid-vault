// ============================================================
//  CONFIG — ENTER YOUR VALUES HERE
// ============================================================
const SUPABASE_URL  = 'https://qukzwkpzijcaiuqmoxih.supabase.co';
const SUPABASE_KEY  = 'sb_publishable_WFq5GW5PugLkektc2PhJPg_JjTTIPeH';
const ADMIN_EMAIL   = 'aifuture7777@gmail.com';   // e.g. 'you@gmail.com'
// ============================================================

const { createClient } = supabase;
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// Password recovery: the e-mail link opens this page with a temporary recovery session.
let lvRecovery = /type=recovery/.test(location.hash + location.search);
sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { lvRecovery = true; if (typeof lvShowReset === 'function') lvShowReset(); }
});

let currentUser   = null;
let currentProfile= null;
let isAdmin       = false;
let adminViewOn   = false;
let folders       = [];
let sections      = [];
let activeFolderId= null;
let editingId     = null;
let viewingId     = null;
let viewingSection= null;
let currentImageData = null;
let publicViewOn  = false;
let publicSections = [];
let publicOwnerId = null;

// ============================================================
//  INIT
// ============================================================
async function init() {
  const { data: { session } } = await sb.auth.getSession();
  if (session && !lvRecovery) {
    await bootApp(session.user);
  } else {
    if (lvRecovery) { hide('loadingScreen'); show('authScreen'); lvAuthView('newpass'); }
    else gsOpen();
  }
}

async function bootApp(user) {
  currentUser = user;
  isSuper = (user.email === ADMIN_EMAIL);
  await loadMyPerms();
  isAdmin = hasAnyPerm();
  const { data: prof } = await sb.rpc('get_my_profile').single();
  currentProfile = prof;
  if (prof && prof.is_blocked && !isSuper) { lvShowBlocked(prof.blocked_reason); return; }

  // NOTE: is_admin is no longer self-set from the client — it's auto-assigned
  // server-side by the trg_auto_admin_signup trigger on profile creation, and
  // the column is REVOKEd from the authenticated role anyway (security hardening).

  // Update UI
  const name = prof?.display_name || user.email.split('@')[0];
  setEl('userAvatar', lvInit(name));
  setEl('userNameDisplay', name.toUpperCase());
  if (isAdmin) show('adminBadge');
  if (can('admin_console')) show('adminViewBtn');
  if (isSuper) show('permBtn');

  await loadFolders();
  await loadSections();
  await purgeExpiredTrash();
  await loadTrash();
  renderFolders();
  renderSections();
  updateStats();

  hide('loadingScreen'); hide('authScreen'); hide('guestScreen'); hide('guestModal');
  document.getElementById('mainApp').style.display = 'grid';
  fbStart();chatStart();presLoadLastSeen().then(presenceStart);notifyStart();permWatchStart();lvBroadcastPoll();lvReportsStart();
}

// ============================================================
//  GUEST LANDING - browse previews without login; code is never sent to guests
// ============================================================
let gsRows = [], gsEnd = false, gsLoading = false, gsTimer = null, gsReq = 0, gsAuto = 0;
let gsCat = 'all', gsSort = 'latest', gsMode = 'grid', gsTypeSel = '', gsTotal = null, gsCountTried = false;
const GS_PAGE = 24;
const GS_SOCIAL = { github: '', youtube: '', linkedin: '' };   // paste your profile links here; empty ones are hidden
const GS_CATS = [
  { id: 'all',        label: 'All Sections', ic: 'layout-grid' },
  { id: 'hero',       label: 'Hero',        ic: 'photo',          kw: ['hero', 'banner', 'slideshow', 'headline', 'landing'] },
  { id: 'product',    label: 'Product',     ic: 'shirt',          kw: ['product', 'slider', 'showcase', 'spotlight', 'apparel', 'pdp', 'carousel'] },
  { id: 'collection', label: 'Collection',  ic: 'folders',        kw: ['collection', 'category', 'shop by'] },
  { id: 'content',    label: 'Content',     ic: 'file-text',      kw: ['content', 'about', 'blog', 'brand', 'text', 'image with', 'story', 'philosoph', 'multicolumn', 'column', 'slider'] },
  { id: 'commerce',   label: 'Commerce',    ic: 'shopping-cart',  kw: ['cart', 'checkout', 'bundle', 'upsell', 'price', 'pricing', 'sale', 'offer', 'discount', 'shopify if'] },
  { id: 'marketing',  label: 'Marketing',   ic: 'speakerphone',   kw: ['newsletter', 'announcement', 'popup', 'countdown', 'promo', 'subscribe', 'instagram', 'testimonial', 'review', 'trust'] },
  { id: 'utility',    label: 'Utility',     ic: 'tool',           kw: ['faq', 'contact', 'header', 'footer', 'navigation', 'menu', 'form', 'marquee', 'breadcrumb', 'search', 'cursor', 'nav'] }
];
function gsCatOf(s){
  if (s._cat) return s._cat;
  const tags = (s.tags || '').toLowerCase().split(',').map(x => x.trim());
  let hit = GS_CATS.find(c => c.id !== 'all' && (tags.includes(c.id) || tags.includes(c.label.toLowerCase())));
  if (!hit) {
    const hay = ((s.name || '') + ' ' + (s.tags || '')).toLowerCase();
    for (const id of ['hero', 'collection', 'marketing', 'commerce', 'utility', 'product', 'content']) {
      const c = GS_CATS.find(x => x.id === id);
      if (c.kw.some(k => hay.includes(k))) { hit = c; break; }
    }
  }
  if (!hit) hit = GS_CATS.find(c => c.id === ({ header: 'utility', snippet: 'utility', template: 'content' }[s.type] || 'content'));
  return (s._cat = hit.id);
}
function gsCatLabel(id){ return (GS_CATS.find(c => c.id === id) || {}).label || 'Content'; }
function gsBadgeOf(s){
  const tags = (s.tags || '').toLowerCase();
  if (tags.includes('premium')) return '<span class="gs-badge prem"><i class="ti ti-crown"></i> Premium</span>';
  const day = 864e5, now = Date.now();
  const cr = s.created_at ? new Date(s.created_at).getTime() : 0;
  const up = s.updated_at ? new Date(s.updated_at).getTime() : 0;
  if (cr && now - cr < 14 * day) return '<span class="gs-badge new">New</span>';
  if (up && cr && up - cr > day && now - up < 30 * day) return '<span class="gs-badge upd">UPDATE</span>';
  return '';
}
function gsOpen(){
  hide('loadingScreen'); hide('authScreen'); show('guestScreen');
  const y = document.getElementById('gsYear'); if (y) y.textContent = new Date().getFullYear();
  gsRenderCats(); gsRenderSocial();
  const sq = document.getElementById('gsSearch'); if (sq && /@/.test(sq.value)) sq.value = '';
  if (!gsRows.length) gsLoad(true);
  gsCountTotal();
}
function gsToLogin(tab){
  closeModal('guestModal'); hide('guestScreen'); show('authScreen');
  lvAuthView(tab === 'signup' ? 'signup' : 'login');
}
function gsScroll(id){ const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function gsGoSections(type){
  if (gsTypeSel !== type) gsSetType(type); else gsRender();
  gsScroll('gsCats');
}
function gsRenderSocial(){
  const ic = { github: 'brand-github', youtube: 'brand-youtube', linkedin: 'brand-linkedin' };
  document.getElementById('gsSocial').innerHTML = Object.keys(GS_SOCIAL).filter(k => GS_SOCIAL[k])
    .map(k => '<a href="' + esc(GS_SOCIAL[k]) + '" target="_blank" rel="noopener" aria-label="' + k + '"><i class="ti ti-' + ic[k] + '"></i></a>').join('');
}
function gsRenderCats(){
  document.getElementById('gsCats').innerHTML = GS_CATS.map(c =>
    '<button class="gs-cat' + (gsCat === c.id ? ' on' : '') + '" role="tab" onclick="gsSetCat(\'' + c.id + '\')"><i class="ti ti-' + c.ic + '"></i> ' + c.label + '</button>').join('');
}
function gsSetCat(id){ gsCat = id; gsAuto = 0; gsRenderCats(); gsRender(); }
function gsSetSort(v2){ gsSort = v2; gsRender(); }
function gsSetMode(m){
  gsMode = m;
  document.getElementById('gsModeGrid').classList.toggle('on', m === 'grid');
  document.getElementById('gsModeList').classList.toggle('on', m === 'list');
  gsRender();
}
function gsSetType(t){ gsTypeSel = t; gsAuto = 0; gsLoad(true); }
function gsSearchSoon(){ clearTimeout(gsTimer); gsAuto = 0; gsTimer = setTimeout(() => gsLoad(true), 350); }
function gsClear(){
  document.getElementById('gsSearch').value = '';
  gsCat = 'all'; gsTypeSel = ''; gsAuto = 0; gsRenderCats(); gsLoad(true);
}
async function gsCountTotal(){
  if (gsCountTried) return; gsCountTried = true;
  try {
    const { count, error } = await sb.from('sections').select('id', { count: 'exact', head: true }).eq('is_public', true).is('deleted_at', null);
    if (!error && count > 0) { gsTotal = count; gsStats(); }
  } catch (e) {}
}
function gsStats(){
  const n = gsTotal != null ? gsTotal : gsRows.length;
  const el = document.getElementById('gsStatN');
  if (el) el.textContent = n ? (n + ((gsTotal == null && !gsEnd) ? '+' : '') + ' Sections') : 'Growing';
  const owners = new Set(gsRows.map(s => s.owner_name).filter(Boolean)).size;
  const c = document.getElementById('gsCreators');
  if (c) c.textContent = owners ? (owners + (gsEnd ? '' : '+')) : 'our';
}
function gsSkeleton(){
  const one = '<div class="gs-skel"><i class="a"></i><i class="b"></i><i class="c"></i></div>';
  return one.repeat(8);
}
async function gsLoad(reset){
  if (gsLoading && !reset) return;
  const my = ++gsReq;
  gsLoading = true;
  const btn = document.getElementById('gsMoreBtn');
  if (reset) { gsRows = []; gsEnd = false; document.getElementById('gsGrid').innerHTML = gsSkeleton(); document.getElementById('gsMoreWrap').style.display = 'none'; }
  else if (btn) { btn.disabled = true; btn.innerHTML = 'Loading...'; }
  const { data, error } = await sb.rpc('guest_public_sections', {
    p_limit: GS_PAGE, p_offset: gsRows.length,
    p_q: v('gsSearch').trim() || null, p_type: gsTypeSel || null
  });
  if (my !== gsReq) return;
  gsLoading = false;
  if (btn) { btn.disabled = false; btn.innerHTML = 'Load More <i class="ti ti-chevron-down"></i>'; }
  if (error) {
    document.getElementById('gsGrid').innerHTML = '<div class="gs-empty"><i class="ti ti-cloud-off"></i><b>Library is not available right now</b>Please try again in a moment.</div>';
    document.getElementById('gsMoreWrap').style.display = 'none'; return;
  }
  const rows = Array.isArray(data) ? data : [];
  if (rows.length < GS_PAGE) gsEnd = true;
  gsRows = gsRows.concat(rows);
  gsRender();
}
function gsList(){
  let a = gsRows.map((s, i) => ({ s, i }));
  if (gsCat !== 'all') a = a.filter(x => gsCatOf(x.s) === gsCat);
  const t = x => (x.s.created_at ? new Date(x.s.created_at).getTime() : 0);
  if (gsSort === 'az') a.sort((p, q) => (p.s.name || '').localeCompare(q.s.name || ''));
  else if (gsSort === 'za') a.sort((p, q) => (q.s.name || '').localeCompare(p.s.name || ''));
  else if (gsSort === 'oldest') a.sort((p, q) => (t(p) && t(q)) ? t(p) - t(q) : q.i - p.i);
  else a.sort((p, q) => (t(p) && t(q)) ? t(q) - t(p) : p.i - q.i);
  return a.map(x => x.s);
}
function gsRender(){
  const grid = document.getElementById('gsGrid');
  const list = gsList();
  grid.className = 'gs-grid' + (gsMode === 'list' ? ' list' : '');
  const act = document.getElementById('gsActive');
  act.classList.toggle('on', !!gsTypeSel);
  if (gsTypeSel) document.getElementById('gsActiveTxt').textContent = 'Showing: ' + gsTypeSel.charAt(0).toUpperCase() + gsTypeSel.slice(1) + 's';
  if (!list.length && gsLoading) { grid.innerHTML = gsSkeleton(); return; }
  grid.innerHTML = list.length ? list.map(gsCard).join('')
    : '<div class="gs-empty"><i class="ti ti-search-off"></i><b>No sections found</b>Try another category or search.<button class="btn btn-ghost" onclick="gsClear()">Clear filters</button></div>';
  document.getElementById('gsMoreWrap').style.display = (gsRows.length && !gsEnd) ? 'flex' : 'none';
  gsStats();
  // a category can hide most of the loaded page, so keep pulling pages until the grid has enough
  if (gsCat !== 'all' && list.length < 12 && !gsEnd && !gsLoading && gsAuto < 8) { gsAuto++; gsLoad(false); }
}
function gsCard(s, i){
  const img = lvSafeImg(s.image_data);
  const imgHtml = img ? '<img src="' + img + '" alt="' + esc(s.name) + '" loading="lazy" decoding="async" />'
    : '<div class="gs-noimg"><i class="ti ti-photo-off"></i><span>No preview</span></div>';
  const id = esc(s.id);
  return '<article class="gs-card" style="animation-delay:' + Math.min(i, 11) * 35 + 'ms" onclick="gsView(\'' + id + '\')">' +
    '<div class="gs-thumb">' + imgHtml + gsBadgeOf(s) + '</div>' +
    '<div class="gs-cbody">' +
      '<h3 class="gs-ctitle">' + esc(s.name) + '</h3>' +
      '<div class="gs-meta"><span class="gs-chip">' + gsCatLabel(gsCatOf(s)) + '</span><span class="gs-by">by ' + esc(s.owner_name || 'user') + '</span></div>' +
      '<div class="gs-cact" onclick="event.stopPropagation()">' +
        '<button class="gs-view" onclick="gsView(\'' + id + '\')"><i class="ti ti-eye"></i> View <i class="ti ti-arrow-right"></i></button>' +
        '<button class="gs-ic" onclick="gsView(\'' + id + '\',true)" title="Log in to copy code" aria-label="Copy code (login required)"><i class="ti ti-copy"></i></button>' +
        '<button class="gs-ic" onclick="gsView(\'' + id + '\',true)" title="Log in to save" aria-label="Save (login required)"><i class="ti ti-bookmark"></i></button>' +
      '</div>' +
    '</div></article>';
}
function gsView(id, flash){
  const s = gsRows.find(x => String(x.id) === String(id)); if (!s) return;
  setEl('gsmTitle', s.name);
  setEl('gsmSub', gsCatLabel(gsCatOf(s)) + ' \u00b7 ' + (s.type || 'section').toUpperCase() + ' by ' + (s.owner_name || 'user'));
  setEl('gsmDesc', s.description || 'No description');
  const img = lvSafeImg(s.image_data);
  document.getElementById('gsmImgWrap').style.display = img ? 'block' : 'none';
  document.getElementById('gsmImg').src = img;
  document.getElementById('gsmTags').innerHTML = (s.tags || '').split(',').map(x => x.trim()).filter(Boolean)
    .map(t => `<span class="card-owner-tag" style="color:var(--text2);background:var(--bg3);border-color:var(--border)">#${esc(t)}</span>`).join('');
  show('guestModal');
  const lk = document.querySelector('#guestModal .gs-lock');
  if (lk && flash) { lk.classList.remove('flash'); void lk.offsetWidth; lk.classList.add('flash'); lk.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
const GS_LEGAL = {
  privacy: { title: 'Privacy Policy', sub: 'How LIQUID.VAULT handles your information', body: [
    ['What we collect', 'When you create an account we store your email address, display name and password (the password is handled by our authentication provider and is never visible to us). While you use the tool we store the sections, folders and chat messages you create, your last-seen time, and basic sign-in details such as device, operating system, browser, screen size and time zone.'],
    ['What visitors can see', 'You can browse the public library without an account. Visitors only receive previews, names, descriptions and tags. The Liquid code of a section is never sent to visitors; it is only available after login.'],
    ['Public sections', 'A section you mark as public is visible to everyone, together with your display name. Private sections stay visible only to you and to administrators who manage the service.'],
    ['How we use it', 'We use this information to run your account, show your content, keep the service secure, prevent abuse and fix problems. We do not sell your data.'],
    ['Storage and security', 'Data is stored with Supabase and is protected by access rules, so users can only read what they are allowed to read. No online service can promise perfect security, so please use a strong, unique password.'],
    ['Your choices', 'You can edit your display name, delete your own sections and folders, or ask an administrator to remove your account and data through the in-app Support option after you log in.']
  ] },
  terms: { title: 'Terms of Use', sub: 'Please read these before using LIQUID.VAULT', body: [
    ['Using the service', 'LIQUID.VAULT is a tool to store, organise and share Shopify section code. You must provide accurate account details and keep your password safe. You are responsible for activity on your account.'],
    ['Your content', 'You keep ownership of the code you upload. By marking a section public you allow other users of the library to view it and, after login, copy it for their own Shopify stores. Only publish code that you have the right to share.'],
    ['Not allowed', 'Do not upload malware, code that steals data, content that infringes someone else\u2019s rights, or anything illegal or abusive. Do not misuse chat or reports, and do not try to break or overload the service.'],
    ['Moderation', 'Administrators may hide or remove content, and may block accounts that break these terms or harm other users.'],
    ['No warranty', 'Sections are shared by the community and are provided \u201cas is\u201d. Always test code on a duplicate theme before using it on a live store. We are not liable for losses caused by using code from the library.'],
    ['Changes', 'We may update these terms as the service grows. Continuing to use LIQUID.VAULT after a change means you accept the updated terms.']
  ] }
};
function gsLegal(k){
  const d = GS_LEGAL[k]; if (!d) return;
  setEl('gsLegalTitle', d.title); setEl('gsLegalSub', d.sub);
  document.getElementById('gsLegalBody').innerHTML = d.body.map(x => '<h4>' + esc(x[0]) + '</h4><p>' + esc(x[1]) + '</p>').join('') +
    '<p style="margin-top:18px;font-size:12px;color:var(--text3)">Last updated: ' + new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + '</p>';
  show('gsLegalModal');
}

// ============================================================
// ============================================================
//  AUTH
// ============================================================
function switchAuthTab(tab) {
  document.getElementById('loginForm').style.display  = tab==='login'  ? 'block' : 'none';
  document.getElementById('signupForm').style.display = tab==='signup' ? 'block' : 'none';
  document.getElementById('loginTab').className  = 'auth-tab' + (tab==='login'  ? ' active' : '');
  document.getElementById('signupTab').className = 'auth-tab' + (tab==='signup' ? ' active' : '');
}

async function doLogin() {
  const email = v('loginEmail'), pass = v('loginPass');
  if (!email||!pass) { showAuthErr('loginErr','Fill in all fields'); return; }
  setBtn('loginBtn', true, 'Logging in...');
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  setBtn('loginBtn', false, 'Enter Vault');
  if (error) { showAuthErr('loginErr', error.message); return; }
  hide('loginErr');
  await bootApp(data.user);
}

async function doSignup() {
  const name = v('signupName'), email = v('signupEmail'), pass = v('signupPass');
  if (!name||!email||!pass) { showAuthErr('signupErr','Fill in all fields'); return; }
  if (pass.length < 6) { showAuthErr('signupErr','Password min 6 chars'); return; }
  setBtn('signupBtn', true, 'Creating...');
  const { data, error } = await sb.auth.signUp({
    email, password: pass,
    options: { data: { display_name: name } }
  });
  setBtn('signupBtn', false, 'Create Account');
  if (error) { showAuthErr('signupErr', error.message); return; }
  hide('signupErr');
  showToast('Account created! Check email to verify.');
  // Auto-login if no email confirm needed (Supabase default)
  if (data.session) await bootApp(data.user);
  else showAuthErr('signupErr', 'Check your email to confirm signup, then login.');
}

async function doLogout() {
  try{await sb.rpc('touch_last_seen');}catch(e){}
  await sb.auth.signOut();
  currentUser = null; currentProfile = null; isAdmin = false; adminViewOn = false;
  isSuper = false; myPerms = {}; permWatchStop();
  ['adminBadge', 'adminViewBtn', 'permBtn'].forEach(id => hide(id));
  folders = []; sections = []; trashFolders = []; trashSections = [];
  publicSections = []; publicViewOn = false; publicOwnerId = null;
  document.getElementById('publicLibBtn').classList.remove('active');
  fbStop();chatStop();presenceStop();notifyStop();lvBroadcastReset();lvReportsStop();
  document.getElementById('mainApp').style.display = 'none';
  gsOpen();
}
