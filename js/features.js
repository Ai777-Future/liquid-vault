// ============================================================
//  VAULT UPGRADE: versions, tags/status/fav, schema check, import/download, send to chat
// ============================================================
let lvFavOnly = false, lvVers = [], lvAdminTarget = null;
document.getElementById('sortSelect').insertAdjacentHTML('afterend',
  '<select class="sort-select" id="statusFilter" onchange="renderSections()"><option value="">All Status</option><option value="draft">Draft</option><option value="tested">Tested</option><option value="live">Live</option></select>' +
  '<span class="toolbar-spacer"></span>' +
  '<button class="btn btn-ghost" id="favBtn" onclick="lvToggleFav()"><i class="ti ti-star"></i> Favorites</button>' +
  '<button class="btn btn-ghost" onclick="lvImportClick()"><i class="ti ti-upload"></i> Import</button><input type="file" id="lvImportFile" accept=".json" hidden onchange="lvImport(event)">');
(function(){ const o = document.createElement('option'); o.value = 'popular'; o.textContent = 'Most Copied'; document.getElementById('sortSelect').appendChild(o); })();

function lvToggleFav(){ lvFavOnly = !lvFavOnly; document.getElementById('favBtn').classList.toggle('btn-primary', lvFavOnly); renderSections(); }
function lvFilter(a){
  const st = (document.getElementById('statusFilter') || {}).value || '';
  if (st) a = a.filter(s => (s.status || 'draft') === st);
  if (lvFavOnly) a = a.filter(s => s.is_fav);
  return a;
}
async function lvFav(id){
  const s = sections.find(x => x.id === id); if (!s) return;
  const n = !s.is_fav;
  const { error } = await sb.from('sections').update({ is_fav: n }).eq('id', id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  [sections, publicSections, adminSectionsCache].forEach(l => { const x = l.find(y => y.id === id); if (x) x.is_fav = n; });
  renderSections();
}
async function lvCount(s){
  if (!s || !currentUser || s.user_id !== currentUser.id) return;
  s.copy_count = (s.copy_count || 0) + 1;
  await sb.from('sections').update({ copy_count: s.copy_count }).eq('id', s.id);
}

function lvErrMsg(e){ const m=(e&&e.message)||'';
  return /css/i.test(m) ? 'CSS column missing: run the SQL in the Supabase SQL Editor (alter table sections add column css)' : 'Save error: '+m; }
function lvFillForm(s){
  document.getElementById('secCss').value = s ? (s.css || '') : '';
  const cur = s ? s.folder_id : (activeFolderId || (folders[0] && folders[0].id));
  document.getElementById('secFolder').innerHTML = folders.map(f => `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
  document.getElementById('secTags').value = s ? (s.tags || '') : '';
  document.getElementById('secStatus').value = s ? (s.status || 'draft') : 'draft';
  document.getElementById('secNotes').value = s ? (s.notes || '') : '';
  document.getElementById('histBtn').style.display = s ? '' : 'none';
  document.getElementById('secFolder').parentElement.style.display = lvAdminTarget ? 'none' : '';
}
const _lvOpenAdd = openAddModal; openAddModal = function(){ lvAdminTarget = null; _lvOpenAdd(); lvFillForm(null); };
const _lvEdit = editSection; editSection = function(id){ lvAdminTarget = null; _lvEdit(id); lvFillForm(sections.find(x => x.id === id)); };

async function lvCheckSchema(code, type){
  const issues = [];
  const m = code.match(/\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/);
  if (!m) { if (type === 'section') issues.push('{% schema %} block missing'); }
  else {
    try {
      const j = JSON.parse(m[1]);
      if (!j.name) issues.push('schema has no "name"');
      if (type === 'section' && !j.presets) issues.push('schema has no "presets" (will not show in Add section)');
    } catch (e) { issues.push('schema JSON is invalid: ' + e.message); }
  }
  const body = code.replace(/\{%-?\s*schema[\s\S]*?endschema\s*-?%\}/, '');
  if (/font-family\s*:/i.test(body)) issues.push('font-family is used (no font-family rule)');
  ['if', 'unless', 'for', 'case', 'capture', 'form', 'comment'].forEach(t => {
    const a = (body.match(new RegExp('\\{%-?\\s*' + t + '\\b', 'g')) || []).length;
    const b = (body.match(new RegExp('\\{%-?\\s*end' + t + '\\b', 'g')) || []).length;
    if (a !== b) issues.push('{% ' + t + ' %} opened ' + a + ' time(s) but closed ' + b);
  });
  if (!issues.length) return true;
  return confirm('Schema check found issues:\n\n- ' + issues.join('\n- ') + '\n\nSave anyway?');
}

async function lvSnapshot(id, newCode){
  const s = lvFind(id);
  if (!s || (s.code || '') === (newCode || '')) return;
  await sb.from('section_versions').insert({ section_id: id, user_id: currentUser.id, name: s.name, description: s.description || '', code: s.code || '' });
}
async function openVersions(){
  if (!editingId) return;
  show('verModal');
  const b = document.getElementById('verBody');
  b.innerHTML = '<div class="bin-empty">Loading...</div>';
  const { data, error } = await sb.from('section_versions').select('*').eq('section_id', editingId).order('created_at', { ascending: false }).limit(30);
  lvVers = data || [];
  if (error || !lvVers.length) { b.innerHTML = '<div class="bin-empty">No older versions yet. A version is saved every time you change the code and press SAVE.</div>'; return; }
  b.innerHTML = '<div class="bin-list">' + lvVers.map((v, i) => `<div class="bin-item"><div class="bin-info"><div class="bin-name">${esc(v.name)}</div><div class="bin-meta"><span>${chatTime(v.created_at)}</span><span>${(v.code || '').split('\n').length} lines</span></div><pre class="chat-code" id="vp_${i}" style="display:none"></pre></div><div class="bin-actions"><button class="phi-btn" onclick="lvVerView(${i})">View</button><button class="phi-btn" onclick="lvVerLoad(${i})">Load Into Editor</button></div></div>`).join('') + '</div>';
}
function lvVerView(i){
  const pre = document.getElementById('vp_' + i);
  if (pre.style.display === 'none') { pre.textContent = lvVers[i].code || ''; pre.style.display = 'block'; } else pre.style.display = 'none';
}
function lvVerLoad(i){
  document.getElementById('secCode').value = lvVers[i].code || '';
  closeModal('verModal');
  showToast('Old version loaded. Press SAVE to keep it.', 'warn');
}

function lvFind(id){ return [...sections, ...publicSections, ...adminSectionsCache].find(x => x.id === id); }
function lvFile(s){ return (s.name || 'section').replace(/[^\w.\-]/g, '-').replace(/\.liquid$/i, '') + '.liquid'; }
async function lvDownload(id){
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
 
  const s = lvFind(id); if (!s) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([s.code || ''], { type: 'text/plain' }));
  a.download = lvFile(s); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function lvSendChat(id){
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
 
  const s = lvFind(id); if (!s) return;
  if (new Blob([s.code || '']).size > CHAT_MAX) { showToast('This section is too large to send in chat (max 300 KB)', 'error'); return; }
  window._pendAtt = null;
  window._pendCard = {
    name: s.name || 'Section', type: s.type || 'section', description: s.description || '',
    code: s.code || '', css: s.css || '', tags: s.tags || '',
    imageData: lvSafeImg(s.image_data) || null
  };
  openChat();
  showToast('Pick a chat. The section card is attached, then press SEND.', 'warn');
}

function lvImportClick(){
  if (!folders.length) { showToast('Create a folder first', 'error'); return; }
  document.getElementById('lvImportFile').click();
}
async function lvImport(e){
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const list = j.sections || [];
    if (!list.length) { showToast('No sections in this file', 'warn'); return; }
    if (!confirm('Import ' + list.length + ' section(s)? Folders are matched or created by name.')) return;
    const fmap = {}; (j.folders || []).forEach(x => fmap[x.id] = x.name);
    let n = 0;
    for (const s of list) {
      const fname = fmap[s.folder_id] || 'Imported';
      let fo = folders.find(x => x.name === fname);
      if (!fo) {
        const { data, error } = await sb.from('folders').insert({ user_id: currentUser.id, name: fname }).select().single();
        if (error) continue; fo = data; folders.push(fo);
      }
      const { data, error } = await sb.from('sections').insert({ user_id: currentUser.id, folder_id: fo.id, name: s.name, type: s.type || 'section', description: s.description || '', code: s.code || '', image_data: await lvStoreImage(lvSafeImg(s.image_data) || null).catch(() => lvSafeImg(s.image_data) || null), is_public: false, tags: s.tags || '', status: s.status || 'draft', notes: s.notes || '', css: s.css || '' }).select().single();
      if (!error) { sections.unshift(data); n++; }
    }
    renderFolders(); renderSections(); updateStats();
    showToast(n + ' section(s) imported');
  } catch (err) { showToast('Invalid backup file', 'error'); }
}

document.addEventListener('paste', e => {
  if (document.getElementById('addModal').style.display === 'none') return;
  const it = [...((e.clipboardData && e.clipboardData.items) || [])].find(i => i.type.startsWith('image/'));
  if (it) { e.preventDefault(); readImageFile(it.getAsFile()); showToast('Image pasted'); }
});


// ============================================================
//  ADMIN: edit any user's section + bulk status
// ============================================================
async function lvAdminEdit(id){
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
  if (sections.find(x => x.id === id)) return editSection(id);
  if (!can('edit_all_sections')) return;
  const s = lvFind(id); if (!s) return;
  lvAdminTarget = s; editingId = id;
  setEl('modalTitle', 'Admin Edit: ' + (s._ownerName || 'user')); setEl('modalSub','Editing a section that belongs to another user.');
  document.getElementById('secName').value = s.name;
  document.getElementById('secType').value = s.type;
  document.getElementById('secDesc').value = s.description || '';
  document.getElementById('secVisibility').value = s.is_public ? 'public' : 'private';
  document.getElementById('secCode').value = s.code || '';
  resetImageUpload();
  if (s.image_data) { currentImageData = s.image_data; showImagePreview(s.image_data); }
  lvFillForm(s);
  show('addModal');
}
const _lvSave = saveSection;
saveSection = async function(){
  const wasAdmin = !!lvAdminTarget;
  const tgt = lvAdminTarget;
  const secNm = wasAdmin ? v('secName').trim() : '';
  await _lvSave();
  if (wasAdmin && document.getElementById('addModal').style.display === 'none') {
    lvAdminTarget = null;
    lvAudit('section_edited_by_admin', tgt.user_id, tgt._ownerName, secNm);
    if (adminViewOn) await loadAdminData();
    else { await loadPublicSections(); renderSections(); }
  }
};
async function lvBulkStatus(status, scope){
  if (!can('bulk_actions')) return;
  const label = scope === 'public' ? 'ALL sections in the Public Library' : 'EVERY section of EVERY user';
  if (!confirm('Set ' + label + ' to ' + status.toUpperCase() + '?')) return;
  let q = sb.from('sections').update({ status }).is('deleted_at', null).or('status.is.null,status.neq.' + status);
  if (scope === 'public') q = q.eq('is_public', true);
  const { data, error } = await q.select('id');
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  const n = (data || []).length;
  if (!n) { showToast('Nothing to change, all are already ' + status, 'warn'); return; }
  await loadSections(); await loadPublicSections(); await loadAdminData();
  renderFolders();
  lvAudit('bulk_status', null, null, n + ' section(s) set to ' + status + ' (' + (scope === 'public' ? 'public library' : 'every user') + ')');
  showToast(n + ' section(s) set to ' + status.toUpperCase());
}


// ============================================================
//  PERMISSIONS (delegated admin abilities)
// ============================================================
const PERM_LIST = [
  { k: 'admin_console',        t: 'Admin Console',          d: 'Open the Admin Console: user list and stats' },
  { k: 'view_all_sections',    t: 'View all sections',      d: "See every user's sections and folders" },
  { k: 'edit_all_sections',    t: 'Edit any section',       d: 'Edit sections that belong to other users' },
  { k: 'bulk_actions',         t: 'Bulk actions',           d: 'Bulk status and visibility changes' },
  { k: 'view_all_chats',       t: 'Monitor all chats',      d: 'Read-only view of every conversation' },
  { k: 'delete_conversations', t: 'Delete conversations',   d: 'Delete a whole conversation for both users' },
  { k: 'view_unsent',          t: 'See unsent messages',    d: 'See the originals of unsent messages' },
  { k: 'support_center',       t: 'Support Center',         d: 'View, reply to, resolve and delete tickets' },
  { k: 'view_login_logs',      t: 'Login activity',         d: 'See device and login logs' },
  { k: 'view_prompts',         t: 'User prompts',           d: 'See the prompt history of all users' },
  { k: 'edit_user_names',      t: 'Edit display names',     d: 'Change the display name of any user at any time' },
  { k: 'manage_users',         t: 'Manage users',           d: 'Block and unblock users, send password reset links' },
  { k: 'view_audit',           t: 'Audit log',              d: 'See who did what in the admin tools' },
  { k: 'broadcast',            t: 'Announcements',          d: 'Post announcements and switch maintenance mode on or off' },
  { k: 'hide_users',           t: 'Hide users',             d: 'Hide any user from all other users (lists, chat, library, online status)' }
];
// permission -> permissions it needs in order to be usable
const PERM_DEPS = {
  edit_all_sections: ['view_all_sections'],
  bulk_actions: ['admin_console', 'view_all_sections'],
  view_login_logs: ['admin_console'],
  view_prompts: ['admin_console'],
  edit_user_names: ['admin_console'],
  view_unsent: ['view_all_chats'],
  delete_conversations: ['view_all_chats'],
  manage_users: ['admin_console'],
  view_audit: ['admin_console'],
  broadcast: ['admin_console'],
  hide_users: ['admin_console']
};
const PERM_PRESETS = {
  full:      { full_admin: true },
  moderator: { admin_console: true, view_all_sections: true, view_all_chats: true, support_center: true },
  editor:    { view_all_sections: true, edit_all_sections: true },
  support:   { support_center: true },
  none:      {}
};

let isSuper = false, myPerms = {}, permProfiles = [], permRows = {}, permSel = null, permDraft = {}, permTimer = null;

const can = k => isSuper || !!myPerms.full_admin || !!myPerms[k];
const hasAnyPerm = () => isSuper || Object.values(myPerms).some(Boolean);

async function loadMyPerms() {
  if (isSuper) { myPerms = {}; return; }
  const { data, error } = await sb.from('user_permissions').select('perms').eq('user_id', currentUser.id).maybeSingle();
  if (error) { console.log('perm load error:', error.message); return; }
  myPerms = (data && data.perms) || {};
}

// re-check the signed-in user's own permissions every minute, so changes apply without a reload
function permWatchStart() { clearInterval(permTimer); permTimer = setInterval(permWatchTick, 60000); }
function permWatchStop()  { clearInterval(permTimer); }
async function permWatchTick() {
  if (!currentUser) return;
  if (!isSuper && await lvCheckBlocked()) return;
  lvBroadcastPoll();
  lvLoadHidden().then(() => { try { if (chatIsOpen()) chatRenderList(); } catch (e) {} });
  if (isSuper) return;
  const before = JSON.stringify(myPerms);
  await loadMyPerms();
  if (JSON.stringify(myPerms) === before) return;
  isAdmin = hasAnyPerm();
  applyPermUI();
  showToast('Your permissions were updated', 'warn');
}

function applyPermUI() {
  isAdmin ? show('adminBadge') : hide('adminBadge');
  can('admin_console') ? show('adminViewBtn') : hide('adminViewBtn');
  if (adminViewOn && !can('admin_console')) toggleAdminView();
  document.getElementById('chatTabAll').style.display = can('view_all_chats') ? '' : 'none';
  if (!can('view_all_chats') && chatTabSel === 'all') chatSetTab('mine');
  if (can('support_center')) { if (!supChan) supportStart(); } else supportStop();
  lvApplyAdminBoxes();
  lvMaintRender();
  fbBadges();
  renderSections();
}

// ---------- Permissions tab (main admin only) ----------
async function openPerms() {
  if (!isSuper) return;
  document.getElementById('permModal').style.display = 'flex';
  await permLoad();
  permRenderList();
  permRenderBody();
}

async function permLoad() {
  const [{ data: p }, { data: r }] = await Promise.all([
    sb.rpc('get_all_profiles').select('id,display_name,email').order('display_name'),
    sb.from('user_permissions').select('*')
  ]);
  permProfiles = p || [];
  permRows = {};
  (r || []).forEach(x => permRows[x.user_id] = x);
}

function permLabel(p) {
  if (p.email === ADMIN_EMAIL) return 'MAIN ADMIN';
  const pr = (permRows[p.id] || {}).perms || {};
  if (pr.full_admin) return 'FULL ADMIN';
  const n = PERM_LIST.filter(x => pr[x.k]).length;
  return n ? n + ' PERMISSION' + (n > 1 ? 'S' : '') : 'USER';
}


function permSelect(id) {
  if (!id) return;
  permSel = id;
  permDraft = { ...(((permRows[id] || {}).perms) || {}) };
  document.getElementById('permWrap').classList.add('open');
  permRenderList();
  permRenderBody();
}


function permToggle(k, on) {
  if (on) {
    permDraft[k] = true;
    (PERM_DEPS[k] || []).forEach(d => permDraft[d] = true);
  } else {
    delete permDraft[k];
    Object.keys(PERM_DEPS).forEach(x => { if (PERM_DEPS[x].includes(k)) delete permDraft[x]; });
  }
  permRenderBody();
}

function permPreset(name) {
  permDraft = { ...PERM_PRESETS[name] };
  permRenderBody();
}

async function permSave() {
  const uid = permSel;
  if (!isSuper || !uid) return;
  const perms = {};
  Object.keys(permDraft).forEach(k => { if (permDraft[k]) perms[k] = true; });
  const oldPerms = { ...(((permRows[uid] || {}).perms) || {}) };
  let error;
  if (!Object.keys(perms).length) {
    ({ error } = await sb.from('user_permissions').delete().eq('user_id', uid));
  } else {
    ({ error } = await sb.from('user_permissions').upsert({ user_id: uid, perms, updated_by: currentUser.id, updated_at: new Date().toISOString() }));
  }
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await permLoad();
  permRenderList();
  permRenderBody();
  lvAudit('permissions_changed', uid, (permProfiles.find(x => x.id === uid) || {}).display_name, lvPermDiff(oldPerms, perms));
  showToast('Permissions saved');
}
