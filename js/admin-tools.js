// ============================================================
//  ADMIN TOOLS v2: block users, audit log, announcements, maintenance mode,
//  better users table, analytics.
//  Needs admin_tools.sql to be run once in the Supabase SQL Editor.
// ============================================================
const LV_SQL_HINT = 'Run admin_tools.sql in the Supabase SQL Editor first.';
function lvDbErr(e){
  const m = (e && e.message) || '';
  if (e && (e.code === '42P01' || e.code === 'PGRST202' || e.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(m))) return LV_SQL_HINT;
  return m || 'Something went wrong';
}
const lvIsUuid = x => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x || '');
function lvFmtTime(ts, withSec){
  const o = { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' };
  if (withSec) o.second = '2-digit';
  return ts ? new Date(ts).toLocaleString('en-IN', o) : '--';
}
function lvLvlCls(l){ return l === 'critical' ? 'red' : (l === 'warning' ? 'amber' : 'blue'); }

// show or hide the admin boxes that depend on a permission
function lvApplyAdminBoxes(){
  const set = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
  set('adBroadcastBox', can('broadcast'));
  set('adAuditBox', can('view_audit'));
  set('adAppealsBox', can('manage_users'));
  set('adReportsBox', can('manage_users'));
  set('chatDefGroup', can('full_admin'));
  if (can('full_admin')) cdRender();
  try { lvAdminTabsSync(); } catch (e) {}
}

// ---------- Audit log ----------
const LV_AUDIT_LABELS = {
  display_name_changed: 'Display name changed',
  user_blocked: 'User blocked',
  user_unblocked: 'User unblocked',
  user_hidden: 'User hidden',
  user_unhidden: 'User made visible',
  appeal_submitted: 'Appeal submitted',
  appeal_ignored: 'Appeal ignored',
  reset_link_sent: 'Reset link sent',
  permissions_changed: 'Permissions changed',
  bulk_status: 'Bulk status change',
  bulk_visibility: 'Bulk visibility change',
  section_deleted: 'Section deleted',
  section_edited_by_admin: 'Section edited by admin',
  announcement_posted: 'Announcement posted',
  announcement_toggled: 'Announcement switched',
  announcement_removed: 'Announcement deleted',
  maintenance_on: 'Maintenance turned on',
  maintenance_off: 'Maintenance turned off',
  ticket_deleted: 'Ticket deleted',
  conversation_deleted: 'Conversation deleted',
  report_resolved: 'Chat report resolved',
  report_dismissed: 'Chat report dismissed',
  chat_default_theme: 'Chat default background changed'
};
const LV_AUDIT_GROUPS = {
  names: ['display_name_changed'],
  users: ['user_blocked', 'user_unblocked', 'user_hidden', 'user_unhidden', 'reset_link_sent', 'appeal_submitted', 'appeal_ignored', 'report_resolved', 'report_dismissed'],
  perms: ['permissions_changed'],
  bulk: ['bulk_status', 'bulk_visibility'],
  sections: ['section_deleted', 'section_edited_by_admin'],
  broadcast: ['announcement_posted', 'announcement_toggled', 'announcement_removed', 'maintenance_on', 'maintenance_off', 'chat_default_theme'],
  support: ['ticket_deleted', 'conversation_deleted']
};
const LV_AUDIT_RED = ['user_blocked', 'section_deleted', 'ticket_deleted', 'conversation_deleted', 'maintenance_on'];
let lvAuditRows = [];

// Writes one entry. Never throws and never blocks the action that called it.
async function lvAudit(action, targetId, targetName, details){
  try {
    if (!currentUser || !hasAnyPerm()) return;
    await sb.from('audit_logs').insert({
      actor_id: currentUser.id,
      actor_name: (currentProfile && currentProfile.display_name) || (currentUser.email || '').split('@')[0],
      action,
      target_id: lvIsUuid(targetId) ? targetId : null,
      target_name: targetName ? String(targetName).slice(0, 120) : null,
      details: details ? String(details).slice(0, 500) : null
    });
    if (adminViewOn && can('view_audit')) lvAuditLoad();
  } catch (e) {}
}

function lvPermDiff(oldP, newP){
  const title = k => k === 'full_admin' ? 'Full admin' : ((PERM_LIST.find(x => x.k === k) || {}).t || k);
  const keys = ['full_admin'].concat(PERM_LIST.map(x => x.k));
  const added = keys.filter(k => newP[k] && !oldP[k]).map(title);
  const removed = keys.filter(k => oldP[k] && !newP[k]).map(title);
  const parts = [];
  if (added.length) parts.push('Added: ' + added.join(', '));
  if (removed.length) parts.push('Removed: ' + removed.join(', '));
  return parts.join(' | ') || 'No change';
}

async function lvAuditLoad(){
  if (!can('view_audit')) return;
  const { data, error } = await sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
  const body = document.getElementById('auditBody');
  if (!body) return;
  if (error) {
    lvAuditRows = [];
    body.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:20px">' + esc(lvDbErr(error)) + '</td></tr>';
    return;
  }
  lvAuditRows = data || [];
  lvAuditRender();
}

function lvAuditRender(){
  const body = document.getElementById('auditBody');
  if (!body) return;
  const q = v('auditSearch').trim().toLowerCase(), g = v('auditFilter');
  const rows = lvAuditRows.filter(r => {
    if (g !== 'all' && !(LV_AUDIT_GROUPS[g] || []).includes(r.action)) return false;
    if (!q) return true;
    return [r.actor_name, r.target_name, r.details, LV_AUDIT_LABELS[r.action] || r.action].join(' ').toLowerCase().includes(q);
  });
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:20px">' + (lvAuditRows.length ? 'No matching entries' : 'No activity recorded yet') + '</td></tr>';
    return;
  }
  body.innerHTML = rows.map(r => {
    const label = LV_AUDIT_LABELS[r.action] || r.action;
    return `<tr>
      <td style="white-space:nowrap">${lvFmtTime(r.created_at, true)}</td>
      <td style="color:var(--pink)">${esc(r.actor_name || chatNm(r.actor_id))}</td>
      <td><span class="lv-tag ${LV_AUDIT_RED.includes(r.action) ? 'red' : ''}">${esc(label)}</span></td>
      <td>${esc(r.target_name || '--')}</td>
      <td style="color:var(--text2);min-width:180px">${esc(r.details || '')}</td>
    </tr>`;
  }).join('');
}

// ---------- Users table: search, sort, last seen, block, reset link ----------
let lvPresSig = '';
function lvPresAdminSync(){
  if (!adminViewOn) return;
  const sig = Object.keys(presState).sort().join(',');
  if (sig === lvPresSig) return;
  lvPresSig = sig;
  lvOnlineStat();
  lvTrLive();
  lvRenderUsers();
}

function lvRenderUsers(){
  const body = document.getElementById('usersTableBody');
  if (!body) return;
  const profiles = window.lvAdminProfiles || [];
  const secs = adminSectionsCache || [], fols = window.lvAdminFolders || [];
  const sc = {}, fc = {};
  secs.forEach(x => { sc[x.user_id] = (sc[x.user_id] || 0) + 1; });
  fols.forEach(x => { fc[x.user_id] = (fc[x.user_id] || 0) + 1; });
  const q = (document.getElementById('adUserSearch').value || '').trim().toLowerCase();
  const sort = document.getElementById('adUserSort').value;
  const seen = p => isOnline(p.id) ? 9e15 : (chatLastSeen[p.id] ? new Date(chatLastSeen[p.id]).getTime() : 0);
  const sorters = {
    newest:   (a, b) => new Date(b.created_at) - new Date(a.created_at),
    oldest:   (a, b) => new Date(a.created_at) - new Date(b.created_at),
    name:     (a, b) => (a.display_name || a.email || '').localeCompare(b.display_name || b.email || ''),
    sections: (a, b) => (sc[b.id] || 0) - (sc[a.id] || 0),
    seen:     (a, b) => seen(b) - seen(a),
    blocked:  (a, b) => (b.is_blocked ? 1 : 0) - (a.is_blocked ? 1 : 0)
  };
  const list = profiles
    .filter(p => !q || (p.display_name || '').toLowerCase().includes(q) || (p.email || '').toLowerCase().includes(q))
    .sort(sorters[sort] || sorters.newest);
  setEl('adUsersCount', '(' + list.length + (list.length !== profiles.length ? ' of ' + profiles.length : '') + ')');
  if (!list.length) {
    body.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--text3);padding:20px">No users found</td></tr>';
    return;
  }
  body.innerHTML = list.map(p => {
    const isMain = p.email === ADMIN_EMAIL, isSelf = !!currentUser && p.id === currentUser.id;
    const on = isOnline(p.id);
    const joined = new Date(p.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
    const seenTxt = on ? 'Online' : (chatLastSeen[p.id] ? lastSeenText(p.id).replace('last seen ', '') : 'Never');
    const hiddenTag = p.is_hidden ? '<span class="user-status" style="color:var(--amber);border-color:var(--amber);margin-right:4px" title="Hidden from other users">Hidden</span>' : '';
    const status = hiddenTag + (p.is_blocked
      ? `<span class="user-status status-blocked"${p.blocked_reason ? ' title="' + esc(p.blocked_reason) + '"' : ''}>Blocked</span>`
      : `<span class="user-status ${isMain ? 'status-admin' : 'status-user'}">${isMain ? 'ADMIN' : 'USER'}</span>`);
    const canMod = can('manage_users') && !isMain && !isSelf;
    const canHide = can('hide_users') && !isMain && !isSelf;
    const acts = `<div class="lv-user-acts">
      <button class="phi-btn" onclick="openProfile('${p.id}')">${can('edit_user_names') ? 'Edit Name' : 'View'}</button>
      ${canMod ? `<button class="phi-btn${p.is_blocked ? '' : ' danger'}" onclick="lvBlockUser('${p.id}')">${p.is_blocked ? 'Unblock' : 'Block'}</button>` : ''}
      ${canMod && p.email ? `<button class="phi-btn" onclick="lvSendReset('${p.id}')">Reset Link</button>` : ''}
      ${canHide ? `<button class="phi-btn" onclick="lvHideUser('${p.id}')">${p.is_hidden ? 'Unhide' : 'Hide'}</button>` : ''}
    </div>`;
    return `<tr>
      <td><div style="display:flex;align-items:center;gap:10px"><span class="avatar sm ${lvAvClass(p.id)}">${esc(lvInit(p.display_name || p.email))}</span><span style="font-weight:600">${esc(p.display_name || '--')}</span><span class="pdot${on ? ' on' : ''}" style="margin:0" title="${on ? 'Online' : 'Offline'}"></span></div></td>
      <td style="color:var(--text2)">${esc(p.email || '--')}</td>
      <td style="color:var(--cyan)">${sc[p.id] || 0}</td>
      <td>${fc[p.id] || 0}</td>
      <td style="color:var(--text3)">${joined}</td>
      <td style="color:${on ? '#22c55e' : 'var(--text3)'};white-space:nowrap">${esc(seenTxt)}</td>
      <td>${status}</td>
      <td>${acts}</td>
    </tr>`;
  }).join('');
}

async function lvHideUser(id){
  if (!can('hide_users')) return;
  const p = (window.lvAdminProfiles || []).find(x => x.id === id);
  if (!p) return;
  const nm = p.display_name || p.email || 'this user';
  const hide = !p.is_hidden;
  if (!confirm(hide ? 'Hide ' + nm + ' from all other users?\n\nThey will not appear in chat, user lists, online status or the public library for non-admins.' : 'Make ' + nm + ' visible to everyone again?')) return;
  const { error } = await sb.rpc('admin_set_hidden', { target_id: p.id, hide });
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  p.is_hidden = hide;
  if (hide) chatHiddenIds.add(p.id); else chatHiddenIds.delete(p.id);
  lvRenderUsers();
  lvAudit(hide ? 'user_hidden' : 'user_unhidden', p.id, nm, '');
  if (can('view_audit')) lvAuditLoad();
  showToast(hide ? 'User hidden' : 'User visible again', hide ? 'warn' : 'success');
}

async function lvBlockUser(id){
  if (!can('manage_users')) return;
  const p = (window.lvAdminProfiles || []).find(x => x.id === id);
  if (!p) return;
  const nm = p.display_name || p.email || 'this user';
  if (p.is_blocked) {
    if (!confirm('Unblock ' + nm + '? They will be able to use the app again.')) return;
    await lvSetBlocked(p, false, null);
  } else {
    const reason = prompt('Block ' + nm + '?\n\nOptional reason (the user will see it):', '');
    if (reason === null) return;
    await lvSetBlocked(p, true, reason.trim().slice(0, 200));
  }
}

async function lvSetBlocked(p, block, reason){
  const { error } = await sb.rpc('admin_set_blocked', { target_id: p.id, block, reason: reason || null });
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  p.is_blocked = block;
  p.blocked_reason = block ? (reason || null) : null;
  p.blocked_at = block ? new Date().toISOString() : null;
  lvRenderUsers();
  if (can('view_audit')) lvAuditLoad();
  if (can('manage_users')) { lvAppealsLoad(); lvReportsLoad(); }
  showToast(block ? 'User blocked' : 'User unblocked', block ? 'warn' : 'success');
}

async function lvSendReset(id){
  if (!can('manage_users')) return;
  const p = (window.lvAdminProfiles || []).find(x => x.id === id);
  if (!p || !p.email) return;
  if (!confirm('Send a password reset link to ' + p.email + '?')) return;
  const { error } = await sb.auth.resetPasswordForEmail(p.email, { redirectTo: location.origin + location.pathname });
  if (error) { showToast(error.message, 'error'); return; }
  lvAudit('reset_link_sent', p.id, p.display_name || p.email, p.email);
  showToast('Reset link sent to ' + p.email);
}

// ---------- Blocked account (signed-in user) ----------
let lvBlockedShown = false;
function lvShowBlocked(reason){
  lvBlockedShown = true;
  fbStop(); chatStop(); presenceStop(); notifyStop(); permWatchStop(); supportStop();
  document.getElementById('mainApp').style.display = 'none';
  document.querySelectorAll('.modal-overlay').forEach(m => { m.style.display = 'none'; });
  hide('loadingScreen'); hide('authScreen'); hide('maintScreen');
  setEl('blockedReason', reason || 'No reason was given.');
  document.getElementById('blockedScreen').style.display = 'flex';
  lvAppealState();
}
async function lvCheckBlocked(){
  if (!currentUser || isSuper) return false;
  const { data } = await sb.rpc('get_my_profile').maybeSingle();
  if (data && data.is_blocked) { lvShowBlocked(data.blocked_reason); return true; }
  return false;
}
function lvBlockedLogout(){
  hide('blockedScreen');
  lvBlockedShown = false;
  doLogout();
}

// ---------- Block appeals ----------
// User side (blocked screen)
async function lvAppealState(){
  const form = document.getElementById('appealForm'), st = document.getElementById('appealStatus');
  if (!form || !st || !currentUser) return;
  form.style.display = ''; st.style.display = 'none';
  const { data, error } = await sb.from('block_appeals').select('status,created_at').eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(1);
  if (error || !data || !data.length) return;
  const a = data[0];
  if (a.status === 'pending') {
    form.style.display = 'none';
    st.style.display = '';
    st.textContent = 'Your appeal was sent on ' + lvFmtTime(a.created_at) + ' and is waiting for review. Please check back later.';
  } else if (a.status === 'ignored') {
    st.style.display = '';
    st.textContent = 'Your last appeal was reviewed and not approved. You can send a new one once 24 hours have passed.';
  }
}
async function lvAppealSend(){
  const msg = v('appealText').trim();
  if (msg.length < 10) { showToast('Please write at least 10 characters', 'error'); return; }
  setBtn('appealBtn', true, 'Sending...');
  const { error } = await sb.from('block_appeals').insert({ user_id: currentUser.id, message: msg });
  setBtn('appealBtn', false, 'Send Appeal');
  if (error) {
    let m = lvDbErr(error);
    if (error.code === '42501') m = 'You can send only one appeal every 24 hours.';
    else if (error.code === '23505') m = 'You already have an appeal waiting for review.';
    showToast(m, 'error');
    return;
  }
  document.getElementById('appealText').value = '';
  showToast('Appeal sent');
  lvAppealState();
}

// Admin side
let lvAppeals = [], lvAppealPending = null;
async function lvAppealsLoad(){
  if (!can('manage_users')) return;
  const box = document.getElementById('appealList');
  if (!box) return;
  const { data, error } = await sb.from('block_appeals').select('*').order('created_at', { ascending: false }).limit(30);
  if (error) { box.innerHTML = '<div class="p-sub">' + esc(lvDbErr(error)) + '</div>'; return; }
  lvAppeals = data || [];
  lvAppealPending = lvAppeals.filter(a => a.status === 'pending').length;
  setEl('appealCount', '(' + lvAppealPending + ' pending)');
  const nameOf = id => { const p = (window.lvAdminProfiles || []).find(x => x.id === id); return p ? (p.display_name || p.email || 'user') : chatNm(id); };
  box.innerHTML = lvAppeals.length ? lvAppeals.map(a => {
    const p = (window.lvAdminProfiles || []).find(x => x.id === a.user_id);
    const stillBlocked = !p || p.is_blocked;
    const tag = a.status === 'pending' ? '<span class="lv-tag amber">Pending</span>' : (a.status === 'approved' ? '<span class="lv-tag blue">Approved</span>' : '<span class="lv-tag">Ignored</span>');
    const acts = a.status === 'pending'
      ? `<button class="phi-btn" onclick="lvAppealApprove('${a.id}')">Unblock User</button><button class="phi-btn" onclick="lvAppealIgnore('${a.id}')">Ignore</button>`
      : '';
    return `<div class="fb-item lv-ann-row">
      <div class="lv-ann-row-main">
        ${tag} <b>${esc(nameOf(a.user_id))}</b>${stillBlocked ? '' : ' <span class="p-sub">(currently unblocked)</span>'}
        <div class="lv-ann-row-msg">${esc(a.message)}</div>
        <div class="p-sub">${lvFmtTime(a.created_at)}</div>
      </div>
      <div class="lv-ann-row-act">${acts}</div>
    </div>`;
  }).join('') : '<div class="p-sub">No appeals yet</div>';
}
async function lvAppealsPoll(){
  const before = lvAppealPending;
  await lvAppealsLoad();
  if (before !== null && lvAppealPending > before) showToast('New block appeal received', 'warn');
}
async function lvAppealApprove(id){
  if (!can('manage_users')) return;
  const a = lvAppeals.find(x => x.id === id);
  const p = a && (window.lvAdminProfiles || []).find(x => x.id === a.user_id);
  if (!a || !p) { showToast('User not found, reload the console', 'error'); return; }
  if (!confirm('Unblock ' + (p.display_name || p.email) + ' and approve this appeal?')) return;
  await lvSetBlocked(p, false, null);
}
async function lvAppealIgnore(id){
  if (!can('manage_users')) return;
  const a = lvAppeals.find(x => x.id === id);
  if (!a) return;
  if (!confirm('Ignore this appeal? The user stays blocked and can appeal again after 24 hours.')) return;
  const { error } = await sb.from('block_appeals').update({ status: 'ignored', handled_by: currentUser.id, handled_at: new Date().toISOString() }).eq('id', id);
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  const p = (window.lvAdminProfiles || []).find(x => x.id === a.user_id);
  lvAudit('appeal_ignored', a.user_id, p ? (p.display_name || p.email) : null, a.message.slice(0, 200));
  await lvAppealsLoad();
  showToast('Appeal ignored', 'warn');
}

// ---------- Chat reports (admin side) ----------
let lvReports = [], lvReportPending = null;
async function lvReportsLoad(){
  if (!can('manage_users')) return;
  const box = document.getElementById('reportList');
  if (!box) return;
  const { data, error } = await sb.from('chat_reports').select('*').order('created_at', { ascending: false }).limit(40);
  if (error) { box.innerHTML = '<div class="p-sub">' + esc(lvDbErr(error)) + '</div>'; return; }
  lvReports = data || [];
  lvReportPending = lvReports.filter(r => r.status === 'pending').length;
  setEl('reportCount', '(' + lvReportPending + ' pending)');
  lvReportBadges();
  const nameOf = id => { const p = (window.lvAdminProfiles || []).find(x => x.id === id); return p ? (p.display_name || p.email || 'user') : chatNm(id); };
  box.innerHTML = lvReports.length ? lvReports.map(r => {
    const p = (window.lvAdminProfiles || []).find(x => x.id === r.reported_user_id);
    const tag = r.status === 'pending' ? '<span class="lv-tag amber">Pending</span>' : (r.status === 'resolved' ? '<span class="lv-tag blue">Resolved</span>' : '<span class="lv-tag">Dismissed</span>');
    const acts = r.status === 'pending'
      ? `<button class="phi-btn" onclick="lvReportHandle('${r.id}','resolved')">Resolved</button><button class="phi-btn" onclick="lvReportHandle('${r.id}','dismissed')">Dismiss</button>${p && !p.is_blocked && can('manage_users') ? `<button class="phi-btn" style="color:var(--red)" onclick="lvBlockUser('${r.reported_user_id}')">Block Account</button>` : ''}`
      : '';
    return `<div class="fb-item lv-ann-row">
      <div class="lv-ann-row-main">
        ${tag} <span class="lv-tag">${r.scope === 'group' ? 'Group' : '1-to-1'}</span> <b>${esc(nameOf(r.reported_user_id))}</b> <span class="p-sub">reported by ${esc(nameOf(r.reporter_id))}</span>
        <div class="lv-ann-row-msg"><b>${esc(r.reason)}</b>${r.details ? ': ' + esc(r.details) : ''}</div>
        <div class="lv-ann-row-msg" style="color:var(--text2)">Message: ${esc(r.snapshot || '')}</div>
        <div class="p-sub">${lvFmtTime(r.created_at)}</div>
      </div>
      <div class="lv-ann-row-act">${acts}</div>
    </div>`;
  }).join('') : '<div class="p-sub">No reports yet</div>';
}
function lvReportBadges(){
  const n = lvReportPending || 0;
  ['admReportsBadge', 'admViewBadge'].forEach(id => {
    const e = document.getElementById(id); if (!e) return;
    e.textContent = n > 99 ? '99+' : n;
    e.style.display = n ? 'inline-flex' : 'none';
  });
  const tab = document.getElementById('admReportsTab');
  if (tab) tab.classList.toggle('has-new', n > 0);
  // browser tab title shows the pending count so it is visible from other tabs too
  const base = document.title.replace(/^\(\d+\) /, '');
  document.title = n ? '(' + n + ') ' + base : base;
}
async function lvReportsPoll(){
  const before = lvReportPending;
  await lvReportsLoad();
  if (before !== null && lvReportPending > before) {
    showToast('New chat report received - open Admin View > Reports', 'warn');
    try { lvReportBeep(); } catch (e) {}
  }
}
function lvReportBeep(){
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  const c = new C(), o = c.createOscillator(), g = c.createGain();
  o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.06;
  o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.18);
  setTimeout(() => { try { c.close(); } catch (e) {} }, 400);
}
// admins get new reports instantly (realtime) with a 15s poll as a fallback
let lvReportTimer = null, lvReportChan = null;
function lvReportsStart(){
  lvReportsStop();
  const tick = () => {
    if (!currentUser || !can('manage_users')) return;
    if (!lvReportChan) {
      lvReportChan = sb.channel('reports-admin-' + currentUser.id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reports' }, () => lvReportsPoll())
        .subscribe();
    }
    lvReportsPoll();
  };
  setTimeout(tick, 1500);
  lvReportTimer = setInterval(tick, 15000);
}
function lvReportsStop(){
  clearInterval(lvReportTimer); lvReportTimer = null;
  if (lvReportChan) { try { sb.removeChannel(lvReportChan); } catch (e) {} lvReportChan = null; }
  lvReportPending = null; lvReports = [];
  try { lvReportBadges(); } catch (e) {}
}
async function lvReportHandle(id, status){
  if (!can('manage_users')) return;
  const r = lvReports.find(x => x.id === id);
  if (!r) return;
  const { error } = await sb.from('chat_reports').update({ status, handled_by: currentUser.id, handled_at: new Date().toISOString() }).eq('id', id);
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  const p = (window.lvAdminProfiles || []).find(x => x.id === r.reported_user_id);
  lvAudit(status === 'resolved' ? 'report_resolved' : 'report_dismissed', r.reported_user_id, p ? (p.display_name || p.email) : chatNm(r.reported_user_id), r.reason);
  await lvReportsLoad();
  showToast(status === 'resolved' ? 'Report marked resolved' : 'Report dismissed');
}

// ---------- Announcements ----------
let lvAnnList = [], lvAnnAdminRows = [];
const LV_ANN_LABEL = { info: 'INFO', warning: 'NOTICE', critical: 'IMPORTANT' };
function lvAnnDismissed(){
  try { return JSON.parse(localStorage.getItem('lv-ann-dismissed') || '[]'); } catch (e) { return []; }
}
function lvAnnDismiss(id){
  try {
    const d = lvAnnDismissed();
    if (!d.includes(id)) d.push(id);
    localStorage.setItem('lv-ann-dismissed', JSON.stringify(d.slice(-50)));
  } catch (e) {}
  lvAnnRender();
}
async function lvAnnLoad(){
  const { data, error } = await sb.from('announcements').select('*').eq('active', true).order('created_at', { ascending: false }).limit(5);
  if (error) return;
  const now = Date.now();
  lvAnnList = (data || []).filter(a => !a.expires_at || new Date(a.expires_at).getTime() > now);
  lvAnnRender();
}
function lvAnnRender(){
  const box = document.getElementById('lvAnnBox');
  if (!box) return;
  const dis = lvAnnDismissed();
  const x = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  box.innerHTML = lvAnnList.filter(a => !dis.includes(a.id)).slice(0, 3).map(a => {
    const lvl = LV_ANN_LABEL[a.level] ? a.level : 'info';
    return `<div class="lv-ann lv-ann-${lvl}" role="status">
      <span class="lv-ann-tag">${LV_ANN_LABEL[lvl]}</span>
      <span class="lv-ann-msg">${esc(a.message)}</span>
      <button class="lv-ann-x" onclick="lvAnnDismiss('${a.id}')" aria-label="Dismiss announcement" title="Dismiss">${x}</button>
    </div>`;
  }).join('');
}

async function lvAnnPost(){
  if (!can('broadcast')) return;
  const message = v('annText').trim();
  if (message.length < 3) { showToast('Write the announcement first', 'error'); return; }
  const hrs = parseInt(v('annExpiry'), 10) || 0;
  const { error } = await sb.from('announcements').insert({
    message,
    level: v('annLevel'),
    active: true,
    expires_at: hrs ? new Date(Date.now() + hrs * 3600000).toISOString() : null
  });
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  document.getElementById('annText').value = '';
  lvAudit('announcement_posted', null, null, message.slice(0, 200));
  await Promise.all([lvAnnAdminLoad(), lvAnnLoad()]);
  showToast('Announcement posted');
}

async function lvAnnAdminLoad(){
  if (!can('broadcast')) return;
  const box = document.getElementById('annList');
  if (!box) return;
  const { data, error } = await sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(15);
  if (error) { box.innerHTML = '<div class="p-sub">' + esc(lvDbErr(error)) + '</div>'; return; }
  lvAnnAdminRows = data || [];
  const now = Date.now();
  box.innerHTML = lvAnnAdminRows.length ? lvAnnAdminRows.map(a => {
    const expired = a.expires_at && new Date(a.expires_at).getTime() <= now;
    const state = !a.active ? 'OFF' : (expired ? 'Expired' : 'Live');
    return `<div class="fb-item lv-ann-row">
      <div class="lv-ann-row-main">
        <span class="lv-tag ${state === 'LIVE' ? 'blue' : ''}">${state}</span>
        <span class="lv-tag ${lvLvlCls(a.level)}">${esc((a.level || 'info').toUpperCase())}</span>
        <div class="lv-ann-row-msg">${esc(a.message)}</div>
        <div class="p-sub">${lvFmtTime(a.created_at)}${a.expires_at ? ', expires ' + lvFmtTime(a.expires_at) : ''}</div>
      </div>
      <div class="lv-ann-row-act">
        <button class="phi-btn" onclick="lvAnnToggle('${a.id}',${!a.active})">${a.active ? 'Turn off' : 'Turn on'}</button>
        <button class="phi-btn danger" style="color:var(--red)" onclick="lvAnnDelete('${a.id}')">Delete</button>
      </div>
    </div>`;
  }).join('') : '<div class="p-sub">No announcements yet</div>';
}

async function lvAnnToggle(id, active){
  if (!can('broadcast')) return;
  const a = lvAnnAdminRows.find(x => x.id === id);
  const { error } = await sb.from('announcements').update({ active }).eq('id', id);
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  lvAudit('announcement_toggled', null, null, (active ? 'Turned on: ' : 'Turned off: ') + (a ? a.message.slice(0, 160) : id));
  await Promise.all([lvAnnAdminLoad(), lvAnnLoad()]);
}

async function lvAnnDelete(id){
  if (!can('broadcast')) return;
  if (!confirm('Delete this announcement permanently?')) return;
  const a = lvAnnAdminRows.find(x => x.id === id);
  const { error } = await sb.from('announcements').delete().eq('id', id);
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  lvAudit('announcement_removed', null, null, a ? a.message.slice(0, 200) : id);
  await Promise.all([lvAnnAdminLoad(), lvAnnLoad()]);
  showToast('Announcement deleted', 'warn');
}

// ---------- Maintenance mode ----------
// Note: this is a screen for regular users, not a security lock. Admins are never locked out.
let lvMaint = { on: false, message: '' };
async function lvMaintLoad(){
  const { data, error } = await sb.from('app_settings').select('value').eq('key', 'maintenance').maybeSingle();
  if (error || !data) return;   // on a read error keep the previous state, never lock people out by accident
  const val = data.value || {};
  lvMaint = { on: !!val.on, message: String(val.message || '') };
}
function lvMaintRender(){
  const scr = document.getElementById('maintScreen');
  if (!scr) return;
  const lock = lvMaint.on && !!currentUser && !hasAnyPerm() && !lvBlockedShown;
  if (lock) {
    setEl('maintMsg', lvMaint.message || 'We are updating LIQUID.VAULT. Please check back in a few minutes.');
    scr.style.display = 'flex';
  } else {
    scr.style.display = 'none';
  }
}
function lvMaintFill(){
  const st = document.getElementById('maintState');
  if (!st) return;
  st.textContent = lvMaint.on ? 'ON: regular users see a "back soon" screen. Admins are not affected.' : 'OFF: the app is running normally.';
  st.style.color = lvMaint.on ? 'var(--red)' : '';
  const b = document.getElementById('maintBtn');
  b.textContent = lvMaint.on ? 'Turn Maintenance Off' : 'Turn Maintenance On';
  b.className = lvMaint.on ? 'btn btn-primary' : 'btn btn-ghost';
  const inp = document.getElementById('maintInput');
  if (document.activeElement !== inp) inp.value = lvMaint.message;
}
async function lvMaintToggle(){
  if (!can('broadcast')) return;
  const next = !lvMaint.on;
  if (!confirm(next ? 'Turn maintenance mode ON? Regular users will see a "back soon" screen until you turn it off. Admins are not affected.' : 'Turn maintenance mode OFF?')) return;
  const message = v('maintInput').trim().slice(0, 200);
  const { error } = await sb.from('app_settings').upsert({ key: 'maintenance', value: { on: next, message }, updated_by: currentUser.id, updated_at: new Date().toISOString() });
  if (error) { showToast(lvDbErr(error), 'error'); return; }
  lvMaint = { on: next, message };
  lvMaintFill();
  lvMaintRender();
  lvAudit(next ? 'maintenance_on' : 'maintenance_off', null, null, message || null);
  showToast(next ? 'Maintenance mode is ON' : 'Maintenance mode is OFF', next ? 'warn' : 'success');
}

async function lvBroadcastPoll(){
  if (!currentUser) return;
  await Promise.all([lvAnnLoad(), lvMaintLoad(), chatDefLoad()]);
  lvMaintRender();
  if (adminViewOn && can('broadcast')) lvMaintFill();
  if (can('manage_users')) { lvAppealsPoll(); lvReportsPoll(); }
}
function lvBroadcastReset(){
  lvAnnList = []; lvAnnAdminRows = [];
  lvMaint = { on: false, message: '' };
  lvBlockedShown = false; lvPresSig = ''; lvAuditRows = [];
  const box = document.getElementById('lvAnnBox');
  if (box) box.innerHTML = '';
  hide('maintScreen'); hide('blockedScreen');
}

// ---------- Analytics ----------
function lvDayKey(d){ return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
function lvDaily(list, days){
  const out = [], map = {};
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
    const o = { d, n: 0 };
    out.push(o); map[lvDayKey(d)] = o;
  }
  list.forEach(x => { const o = map[lvDayKey(new Date(x.created_at))]; if (o) o.n++; });
  return out;
}
function lvBars(series){
  const max = Math.max(1, ...series.map(x => x.n));
  return '<div class="lv-bars">' + series.map(x => {
    const h = x.n ? Math.max(4, Math.round(x.n / max * 100)) : 0;
    const tip = x.d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + ': ' + x.n;
    return `<div class="lv-bar-col" title="${esc(tip)}"><span class="lv-bar-val">${x.n || ''}</span><div class="lv-bar-track"><div class="lv-bar" style="height:${h}%"></div></div><span class="lv-bar-lbl">${x.d.getDate()}</span></div>`;
  }).join('') + '</div>';
}
function lvOnlineStat(){
  const el = document.getElementById('anOnline');
  if (el) el.textContent = Object.keys(presState).length;
}
