// ============================================================
//  MOBILE APP SHELL (bottom tabs, sheets, chips, filters)
// ============================================================
const M_B = document.body;
const mIsMobile = () => window.innerWidth <= 860;

function mCloseSheets(){ M_B.classList.remove('side-open','ai-open','more-open'); mSync(); }
function toggleSidebar(){ const o = M_B.classList.contains('side-open'); mCloseSheets(); if(!o) M_B.classList.add('side-open'); }
function closeSidebar(){ M_B.classList.remove('side-open'); }

function mCurrent(){
  if (M_B.classList.contains('more-open')) return 'more';
  if (M_B.classList.contains('ai-open')) return 'ai';
  if (publicViewOn) return 'lib';
  return 'vault';
}
function mBadgeNum(id){ const e = document.getElementById(id); return e && e.style.display === 'flex' ? (parseInt(e.textContent) || 0) : 0; }
function mSetBadge(id, n){ const e = document.getElementById(id); if(!e) return; e.textContent = n > 99 ? '99+' : n; e.style.display = n ? 'block' : 'none'; }
function mSync(){
  const cur = mCurrent();
  document.querySelectorAll('#bottomNav button').forEach(b => b.classList.toggle('on', b.dataset.tab === cur));
  const ch = document.getElementById('folderChips');
  if (ch) ch.style.display = (publicViewOn || adminViewOn) ? 'none' : '';
  mSetBadge('navChatBadge', mBadgeNum('chatBadge'));
  mSetBadge('navMoreBadge', mBadgeNum('fbBellBadge') + mBadgeNum('supportBadge') + (typeof lvReportPending === 'number' ? lvReportPending : 0));
}
setInterval(mSync, 1000);

async function mTab(t){
  const wasAI = M_B.classList.contains('ai-open'), wasMore = M_B.classList.contains('more-open');
  mCloseSheets();
  if (t === 'vault'){
    if (adminViewOn) await toggleAdminView();
    if (publicViewOn) await togglePublicLibrary();
    window.scrollTo(0, 0);
  } else if (t === 'lib'){
    if (adminViewOn) await toggleAdminView();
    if (!publicViewOn) await togglePublicLibrary();
    else if (publicOwnerId) closePublicOwner();
    window.scrollTo(0, 0);
  } else if (t === 'ai'){
    if (!wasAI){ M_B.classList.add('ai-open'); setTimeout(() => { const i = document.getElementById('promptInput'); if(i) i.focus(); }, 320); }
  } else if (t === 'chat'){
    openChat();
  } else if (t === 'more'){
    if (!wasMore) mOpenMore();
  }
  mSync();
}

function mOpenMore(){
  setEl('mName', document.getElementById('userNameDisplay').textContent);
  setEl('mAvatar', document.getElementById('userAvatar').textContent);
  setEl('mRole', isSuper ? 'MAIN ADMIN' : (isAdmin ? 'ADMIN' : 'USER'));
  document.querySelectorAll('#moreSheet [data-need]').forEach(b => {
    const el = document.getElementById(b.dataset.need);
    b.style.display = (el && el.style.display !== 'none') ? '' : 'none';
  });
  M_B.classList.add('more-open');
  mSync();
}

function mAct(a){
  mCloseSheets();
  setTimeout(() => {
    if (a === 'profile') openProfile();
    else if (a === 'admin'){ if (!adminViewOn) toggleAdminView(); }
    else if (a === 'support') openSupport();
    else if (a === 'perm') openPerms();
    else if (a === 'help') fbOpen('new');
    else if (a === 'history') openPromptHistory();
    else if (a === 'bin') openBin();
    else if (a === 'export') exportData();
    else if (a === 'theme') toggleTheme();
    else if (a === 'sound') toggleSound();
    else if (a === 'logout') doLogout();
    mSync();
  }, 90);
}

// folder chips
function mChips(){
  const el = document.getElementById('folderChips');
  if (!el) return;
  if (mIsMobile() && document.getElementById('headerTitle').textContent === 'Select a Folder' && !activeFolderId){
    setEl('headerTitle', 'All Sections'); setEl('headerPath', LV_SUB_ALL);
  }
  el.innerHTML = '<button class="fchip' + (activeFolderId ? '' : ' on') + '" onclick="mChipAll()">All <small>' + sections.length + '</small></button>' +
    folders.map(f => '<button class="fchip' + (activeFolderId === f.id ? ' on' : '') + '" onclick="selectFolder(\'' + f.id + '\')">' + esc(f.name) + ' <small>' + sections.filter(s => s.folder_id === f.id).length + '</small></button>').join('') +
    '<button class="fchip" onclick="mNewFolder()">+ Folder</button>';
  mSync();
}
function mChipAll(){ if (activeFolderId) selectFolder(activeFolderId); }
function mNewFolder(){ const n = prompt('Folder name'); if (n && n.trim()) createFolder(n.trim()); }
const _mRF = renderFolders; renderFolders = function(){ _mRF(); mChips(); };

// filters
function toggleFilters(){ document.querySelector('.search-bar').classList.toggle('fopen'); }

// AI sheet behaviour
const _mSP = sendPromptToClaude;
sendPromptToClaude = async function(){ await _mSP(); if (document.getElementById('promptInput').value === '') mCloseSheets(); };
const _mOH = openPromptHistory;
openPromptHistory = function(){ mCloseSheets(); return _mOH(); };
const _mRU = reUsePrompt;
reUsePrompt = function(){ _mRU.apply(null, arguments); if (mIsMobile()) { M_B.classList.add('ai-open'); mSync(); } };

document.addEventListener('click', function(e){
  if (!M_B.classList.contains('side-open')) return;
  const t = e.target;
  if (!t || !t.closest || t.closest('.folder-del')) return;
  if (t.closest('.sidebar .folder-item,.sidebar .public-lib-btn,.sidebar .admin-view-btn,.sidebar .bin-btn')) setTimeout(mCloseSheets, 60);
}, true);
document.addEventListener('keydown', function(e){ if (e.key === 'Escape') mCloseSheets(); });
window.addEventListener('resize', function(){ if (!mIsMobile()) mCloseSheets(); });

// ============================================================
//  NAVIGATION: back buttons, phone/browser back button, search toggle
// ============================================================
const LV_ARROW = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';

// a BACK button in the header of every window (modal)
document.querySelectorAll('.modal-overlay').forEach(ov => {
  const h = ov.querySelector('.modal-header');
  if (!h || h.querySelector('.modal-back')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'modal-back'; b.setAttribute('aria-label', 'Back');
  b.innerHTML = LV_ARROW + '<span>Back</span>';
  b.onclick = () => closeModal(ov.id);
  h.insertBefore(b, h.firstChild);
});

// back from Admin console / Public library
function lvViewBack(){
  if (publicViewOn && publicOwnerId) { closePublicOwner(); return; }
  if (adminViewOn) { toggleAdminView(); return; }
  if (publicViewOn) togglePublicLibrary();
}

// search icon in the top bar
function toggleSearch(){
  const on = document.body.classList.toggle('search-on');
  if (on) setTimeout(() => { const i = document.getElementById('searchInput'); if (i) i.focus(); }, 50);
}
function lvBackSync(){
  const b = document.getElementById('viewBackBtn');
  if (b) b.style.display = (adminViewOn || publicViewOn) ? 'flex' : 'none';
  document.body.classList.toggle('admin-on', !!adminViewOn);
  document.body.classList.toggle('lib-on', !!(publicViewOn && !publicOwnerId));
  const active = !!(document.getElementById('searchInput').value || (document.getElementById('statusFilter') || {}).value || lvFavOnly);
  const dot = document.getElementById('searchDot'); if (dot) dot.style.display = active ? 'block' : 'none';
  const sb = document.getElementById('searchBtn'); if (sb) sb.classList.toggle('on', document.body.classList.contains('search-on'));
}
setInterval(lvBackSync, 300);

// phone / browser back button closes the top-most window instead of leaving the app
const LVH = { stack: [], skip: 0 };
function lvPushLayer(key, close){
  if (LVH.stack.some(l => l.key === key)) return;
  LVH.stack.push({ key, close });
  try { history.pushState({ lv: key }, ''); } catch (e) {}
}
function lvLayerGone(key){
  const i = LVH.stack.findIndex(l => l.key === key);
  if (i < 0) return;
  LVH.stack.splice(i, 1);
  LVH.skip++;
  try { history.back(); } catch (e) { LVH.skip--; }
}
window.addEventListener('popstate', () => {
  if (LVH.skip > 0) { LVH.skip--; return; }
  const l = LVH.stack.pop();
  if (l) { try { l.close(); } catch (e) {} }
});
function lvVisible(el){ return !!el && !!el.style.display && el.style.display !== 'none'; }
function lvWatchOverlay(el, key, close){
  if (!el) return;
  new MutationObserver(() => {
    const v = lvVisible(el), has = LVH.stack.some(l => l.key === key);
    if (v && !has) lvPushLayer(key, close); else if (!v && has) lvLayerGone(key);
  }).observe(el, { attributes: true, attributeFilter: ['style'] });
}
document.querySelectorAll('.modal-overlay').forEach(ov => lvWatchOverlay(ov, 'm:' + ov.id, () => closeModal(ov.id)));
lvWatchOverlay(document.getElementById('fbPanel'), 'fb', () => { document.getElementById('fbPanel').style.display = 'none'; });

// drawer / AI sheet / More sheet
new MutationObserver(() => {
  const c = document.body.classList;
  const any = c.contains('side-open') || c.contains('ai-open') || c.contains('more-open');
  const has = LVH.stack.some(l => l.key === 'sheet');
  if (any && !has) lvPushLayer('sheet', () => mCloseSheets());
  else if (!any && has) lvLayerGone('sheet');
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

// chat / support / permissions: conversation pane -> list (phone only)
['chatWrap', 'supWrap', 'permWrap'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  new MutationObserver(() => {
    if (!mIsMobile()) return;
    const open = el.classList.contains('open'), key = 'pane:' + id, has = LVH.stack.some(l => l.key === key);
    if (open && !has) lvPushLayer(key, () => el.classList.remove('open'));
    else if (!open && has) lvLayerGone(key);
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
});

// full-page views: Admin console and Public library
const _lvTA = toggleAdminView, _lvTP = togglePublicLibrary;
function lvSyncViews(){
  if (adminViewOn) lvPushLayer('admin', () => { if (adminViewOn) _lvTA(); }); else lvLayerGone('admin');
  if (publicViewOn) lvPushLayer('lib', () => { if (publicViewOn) _lvTP(); }); else lvLayerGone('lib');
}
toggleAdminView = async function(){ await _lvTA.apply(this, arguments); lvSyncViews(); };
togglePublicLibrary = async function(){ await _lvTP.apply(this, arguments); lvSyncViews(); };
const _lvLO = doLogout;
doLogout = async function(){
  try { await _lvLO.apply(this, arguments); } catch (e) { console.log('logout error:', e); }
  if (currentUser) {
    // the original function did not finish: force a clean signed-out state
    try { await sb.auth.signOut(); } catch (e) {}
    currentUser = null; currentProfile = null; isAdmin = false; adminViewOn = false; isSuper = false; myPerms = {};
    try { fbStop(); chatStop(); presenceStop(); notifyStop(); permWatchStop(); } catch (e) {}
    document.getElementById('mainApp').style.display = 'none';
    show('authScreen');
  }
  LVH.stack = [];
  M_B.classList.remove('side-open', 'ai-open', 'more-open', 'search-on', 'admin-on');
};

// ============================================================
//  PROFILE: view own info, edit display name (admins with permission can edit any user)
// ============================================================
let profTarget = null, profOld = '';

function lvFmtDate(ts){
  return ts ? new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '--';
}

function openProfile(uid){
  if (!currentUser) return;
  const self = !uid || uid === currentUser.id;
  let p, secN, folN, role;
  if (self) {
    p = currentProfile || { id: currentUser.id, email: currentUser.email, display_name: '' };
    secN = sections.length; folN = folders.length;
    role = isSuper ? 'MAIN ADMIN' : (isAdmin ? 'ADMIN' : 'USER');
  } else {
    p = (window.lvAdminProfiles || []).find(x => x.id === uid);
    if (!p) return;
    secN = (adminSectionsCache || []).filter(x => x.user_id === uid).length;
    folN = (window.lvAdminFolders || []).filter(x => x.user_id === uid).length;
    role = p.email === ADMIN_EMAIL ? 'MAIN ADMIN' : 'USER';
  }
  profTarget = self ? currentUser.id : p.id;
  const name = p.display_name || (p.email || currentUser.email || '').split('@')[0];
  profOld = name;
  const canEdit = self || can('edit_user_names');
  setEl('profTitle', self ? 'My Profile' : 'User Profile'); lvProfTab('details');
  setEl('profAvatar', lvInit(name));
  setEl('profNameShow', name);
  setEl('profRole', role);
  document.getElementById('profName').value = name;
  document.getElementById('profName').readOnly = !canEdit;
  document.getElementById('profEmail').value = p.email || (self ? currentUser.email : '') || '--';
  document.getElementById('profJoined').value = lvFmtDate(p.created_at || (self ? currentUser.created_at : null));
  document.getElementById('profRoleIn').value = role;
  document.getElementById('profSections').value = secN;
  document.getElementById('profFolders').value = folN;
  setEl('profSecMini', secN); setEl('profFolMini', folN); setEl('profEmailShow', p.email || (self ? currentUser.email : '') || '');
  setEl('profHint', canEdit ? '2 to 40 characters. Other users will see this name.' : 'You do not have permission to edit this name.');
  document.getElementById('profSaveBtn').style.display = canEdit ? '' : 'none';
  document.getElementById('profileModal').style.display = 'flex';
  if (canEdit) setTimeout(() => { const i = document.getElementById('profName'); if (i && !mIsMobile()) i.select(); }, 50);
}

// Uses the SQL functions when they exist, otherwise falls back to a direct table update.
async function lvSetName(uid, name, self){
  const r = await (self
    ? sb.rpc('set_my_display_name', { new_name: name })
    : sb.rpc('admin_set_display_name', { target_id: uid, new_name: name }));
  if (!r.error) return null;
  const missing = r.error.code === 'PGRST202' || /function|schema cache/i.test(r.error.message || '');
  if (!missing) return r.error.message;
  const d = await sb.from('profiles').update({ display_name: name }).eq('id', uid).select('id');
  if (d.error) return d.error.message;
  if (!d.data || !d.data.length) return 'Not saved. Run the display name SQL in the Supabase SQL Editor.';
  return null;
}

function lvApplyName(uid, name){
  chatNames[uid] = name;
  if (currentProfile && uid === currentUser.id) {
    currentProfile.display_name = name;
    setEl('userAvatar', lvInit(name));
    setEl('userNameDisplay', name.toUpperCase());
    try { sb.auth.updateUser({ data: { display_name: name } }); } catch (e) {}
  }
  [publicSections, adminSectionsCache].forEach(list => list.forEach(x => { if (x.user_id === uid) x._ownerName = name; }));
  (permProfiles || []).forEach(x => { if (x.id === uid) x.display_name = name; });
  (window.lvAdminProfiles || []).forEach(x => { if (x.id === uid) x.display_name = name; });
  updateStats();
  if (chatIsOpen()) chatRenderList();
  if (adminViewOn) loadAdminData(); else renderSections();
}

async function saveProfileName(){
  if (!profTarget) return;
  const name = v('profName').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 40) { showToast('Name must be 2 to 40 characters', 'error'); return; }
  if (name === profOld) { showToast('Name is unchanged', 'warn'); return; }
  const btn = document.getElementById('profSaveBtn');
  btn.disabled = true;
  const err = await lvSetName(profTarget, name, profTarget === currentUser.id);
  btn.disabled = false;
  if (err) { showToast(err, 'error'); return; }
  lvApplyName(profTarget, name);
  profOld = name;
  setEl('profNameShow', name);
  setEl('profAvatar', lvInit(name));
  showToast('Display name updated');
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal('profileModal'); });

// ============================================================
//  AUTH: forgot password + set new password
// ============================================================
let lvAuthMsg = '';
(function(){
  const q = new URLSearchParams((location.hash || '').replace(/^#/, '') + '&' + (location.search || '').replace(/^\?/, ''));
  const d = q.get('error_description');
  if (d) lvAuthMsg = d.replace(/\+/g, ' ');
})();

const _lvSAT = switchAuthTab;
function lvAuthView(view){
  const lvCard = document.querySelector('.auth-card');
  if (lvCard) lvCard.classList.toggle('is-signup', view === 'signup');
  const isTab = view === 'login' || view === 'signup';
  document.querySelector('.auth-tabs').style.display = isTab ? '' : 'none';
  ['forgotForm', 'newpassForm'].forEach(id => { document.getElementById(id).style.display = (id === view + 'Form') ? 'block' : 'none'; });
  if (isTab) _lvSAT(view);
  else { document.getElementById('loginForm').style.display = 'none'; document.getElementById('signupForm').style.display = 'none'; }
  document.querySelectorAll('.auth-err').forEach(e => { e.style.display = 'none'; e.classList.remove('ok'); });
  const sub = document.querySelector('.auth-sub');
  if (sub) sub.textContent = view === 'forgot' ? 'Reset your password' : (view === 'newpass' ? 'Set a new password' : 'SHOPIFY SECTION MANAGER');
  if (view === 'forgot') {
    const fe = document.getElementById('forgotEmail'), le = document.getElementById('loginEmail');
    if (fe && !fe.value && le) fe.value = le.value;
  }
}
switchAuthTab = function(t){ lvAuthView(t); };

function lvShowReset(){
  hide('loadingScreen');
  document.getElementById('mainApp').style.display = 'none';
  show('authScreen');
  lvAuthView('newpass');
}

let lvForgotTimer = null;
async function doForgot(){
  const email = v('forgotEmail').trim();
  const el = document.getElementById('forgotErr');
  el.classList.remove('ok');
  if (!email) { showAuthErr('forgotErr', 'Enter your email'); return; }
  setBtn('forgotBtn', true, 'Sending...');
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) { setBtn('forgotBtn', false, 'Send Reset Link'); showAuthErr('forgotErr', error.message); return; }
  el.classList.add('ok');
  el.textContent = 'If an account exists for this email, a reset link has been sent. Check your inbox and spam folder.';
  el.style.display = 'block';
  let left = 60;
  clearInterval(lvForgotTimer);
  setBtn('forgotBtn', true, 'Resend in ' + left + 's');
  lvForgotTimer = setInterval(() => {
    left--;
    if (left <= 0) { clearInterval(lvForgotTimer); setBtn('forgotBtn', false, 'Send Reset Link'); }
    else setBtn('forgotBtn', true, 'Resend in ' + left + 's');
  }, 1000);
}

async function doNewPass(){
  const p1 = v('newPass'), p2 = v('newPass2');
  if (p1.length < 6) { showAuthErr('newPassErr', 'Password must be at least 6 characters'); return; }
  if (p1 !== p2) { showAuthErr('newPassErr', 'Passwords do not match'); return; }
  setBtn('newPassBtn', true, 'Updating...');
  const { error } = await sb.auth.updateUser({ password: p1 });
  setBtn('newPassBtn', false, 'Update Password');
  if (error) { showAuthErr('newPassErr', error.message); return; }
  lvRecovery = false;
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  document.getElementById('newPass').value = ''; document.getElementById('newPass2').value = '';
  showToast('Password updated');
  if (currentUser) { hide('authScreen'); document.getElementById('mainApp').style.display = 'grid'; return; }
  const { data: { session } } = await sb.auth.getSession();
  if (session) await bootApp(session.user);
  else lvAuthView('login');
}

// shows the reason when a reset link is expired or invalid
function lvAfterInit(){
  if (!lvAuthMsg) return;
  if (document.getElementById('authScreen').style.display !== 'none') { lvAuthView('login'); showAuthErr('loginErr', lvAuthMsg); }
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
}

// ============================================================
//  PROFILE: change password (own profile only)
// ============================================================
const _lvOP = openProfile;
openProfile = function(uid){
  _lvOP(uid);
  const self = !uid || (currentUser && uid === currentUser.id);
  document.getElementById('profPassBox').style.display = self ? '' : 'none';
  document.getElementById('profTabPass').style.display = self ? '' : 'none';
  document.getElementById('profPassForm').style.display = 'flex';
  ['curPass', 'chgPass', 'chgPass2'].forEach(id => { document.getElementById(id).value = ''; });
  setEl('profPassMsg', '');
};
function lvTogglePass(){
  const f = document.getElementById('profPassForm');
  const open = f.style.display === 'none';
  f.style.display = open ? 'flex' : 'none';
  if (open) setTimeout(() => { if (!mIsMobile()) document.getElementById('curPass').focus(); }, 50);
}
async function saveNewPassword(){
  const cur = v('curPass'), p1 = v('chgPass'), p2 = v('chgPass2');
  const msg = (t, ok) => { const e = document.getElementById('profPassMsg'); e.textContent = t; e.style.color = ok ? 'var(--green)' : 'var(--red)'; };
  if (!cur) { msg('Enter your current password'); return; }
  if (p1.length < 6) { msg('New password must be at least 6 characters'); return; }
  if (p1 !== p2) { msg('New passwords do not match'); return; }
  if (p1 === cur) { msg('New password must be different from the current one'); return; }
  const btn = document.getElementById('profPassBtn');
  btn.disabled = true; msg('');
  const chk = await sb.auth.signInWithPassword({ email: currentUser.email, password: cur });
  if (chk.error) { btn.disabled = false; msg('Current password is incorrect'); return; }
  const { error } = await sb.auth.updateUser({ password: p1 });
  btn.disabled = false;
  if (error) { msg(error.message); return; }
  ['curPass', 'chgPass', 'chgPass2'].forEach(id => { document.getElementById(id).value = ''; });
  msg('Password updated', true);
  showToast('Password changed');
}
