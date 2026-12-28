// ============================================================
//  SUPPORT CENTER (tickets with threads)
// ============================================================
let supTickets = [], supMsgs = {}, supActive = null, supFilter = 'open', supChan = null, supTimer = null;
const supOpen = () => document.getElementById('supportModal').style.display === 'flex';

function supThread(t, msgs, vAdmin) {
  const items = [{ admin: false, body: t.message, at: t.created_at }];
  if (t.admin_reply && !msgs.some(m => m.sender_id !== t.user_id)) items.push({ admin: true, body: t.admin_reply, at: t.replied_at || t.created_at });
  msgs.forEach(m => items.push({ admin: m.sender_id !== t.user_id, body: m.body, at: m.created_at }));
  return '<div class="sup-thread">' + items.map(i => {
    const mine = vAdmin ? i.admin : !i.admin;
    const who = i.admin ? 'Admin' : (vAdmin ? chatNm(t.user_id) : 'You');
    return `<div class="chat-msg${mine ? ' mine' : ''}"><div class="chat-who">${esc(who)} · ${chatTime(i.at)}</div><div class="chat-bubble"><div class="chat-text">${esc(i.body)}</div></div></div>`;
  }).join('') + '</div>';
}

function supLast(t) {
  const m = supMsgs[t.id] || [];
  if (m.length) { const l = m[m.length - 1]; return { admin: l.sender_id !== t.user_id, at: l.created_at, body: l.body }; }
  return t.admin_reply ? { admin: true, at: t.replied_at || t.created_at, body: t.admin_reply } : { admin: false, at: t.created_at, body: t.message };
}

async function supportStart() {
  if (!can('support_center')) return;
  document.getElementById('supportBtn').style.display = '';
  await supportLoad();
  if (supChan) sb.removeChannel(supChan);
  supChan = sb.channel('support-admin')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, () => supportLoad())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'feedback' }, () => supportLoad())
    .subscribe();
  clearInterval(supTimer);
  supTimer = setInterval(supportLoad, 30000);
}
function supportStop() {
  clearInterval(supTimer);
  if (supChan) { sb.removeChannel(supChan); supChan = null; }
  supTickets = []; supMsgs = {}; supActive = null;
  const b = document.getElementById('supportBtn'); if (b) b.style.display = 'none';
  closeModal('supportModal');
}

async function supportLoad() {
  if (!can('support_center') || !currentUser) return;
  const [{ data: t }, { data: m }] = await Promise.all([
    sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(300),
    sb.from('support_messages').select('*').order('created_at', { ascending: true }).limit(3000)
  ]);
  supTickets = t || []; supMsgs = {};
  (m || []).forEach(x => (supMsgs[x.ticket_id] = supMsgs[x.ticket_id] || []).push(x));
  adminOpenCount = supTickets.filter(x => x.status === 'open').length;
  const lvSig = supTickets.length + (m || []).filter(x => { const tk = supTickets.find(y => y.id === x.ticket_id); return tk && x.sender_id === tk.user_id; }).length;
  if (lvAdminSig !== null && lvSig > lvAdminSig) lvNotify('Support', 'New ticket or message from a user');
  lvAdminSig = lvSig;
  fbBadges();
  const waiting = supTickets.filter(x => x.status === 'open' && !supLast(x).admin).length;
  const bd = document.getElementById('supportBadge');
  if (bd) { bd.textContent = waiting; bd.style.display = waiting ? 'flex' : 'none'; }
  if (supOpen()) { supRenderList(); supRenderThread(); }
}

function openSupport() {
  document.getElementById('supportModal').style.display = 'flex';
  supSetFilter(supFilter);
  supRenderThread();
  supportLoad();
}

function supSetFilter(f) {
  supFilter = f;
  const c = s => supTickets.filter(x => x.status === s).length;
  document.getElementById('supTabOpen').textContent = 'Open (' + c('open') + ')';
  document.getElementById('supTabResolved').textContent = 'Resolved (' + c('resolved') + ')';
  document.getElementById('supTabAll').textContent = 'All (' + supTickets.length + ')';
  ['Open', 'Resolved', 'All'].forEach(n => document.getElementById('supTab' + n).classList.toggle('active', n.toLowerCase() === f));
  supRenderList();
}

function supRenderList() {
  const c = s => supTickets.filter(x => x.status === s).length;
  document.getElementById('supTabOpen').textContent = 'Open (' + c('open') + ')';
  document.getElementById('supTabResolved').textContent = 'Resolved (' + c('resolved') + ')';
  document.getElementById('supTabAll').textContent = 'All (' + supTickets.length + ')';
  const list = supTickets.filter(t => supFilter === 'all' || t.status === supFilter)
    .map(t => ({ t, l: supLast(t) })).sort((a, b) => new Date(b.l.at) - new Date(a.l.at));
  const el = document.getElementById('supList');
  if (!list.length) { el.innerHTML = '<div class="bin-empty">No tickets here</div>'; return; }
  el.innerHTML = list.map(({ t, l }) => {
    const wait = t.status === 'open' && !l.admin;
    return `<div class="chat-row${supActive === t.id ? ' active' : ''}" onclick="supOpenTicket('${t.id}')">
      <div class="chat-row-top"><span class="chat-row-name">${esc(fbTicketId(t.id))} · ${esc(chatNm(t.user_id))}</span>${wait ? '<span class="vis-tag sup-tag-wait">Reply</span>' : ''}</div>
      <div class="chat-row-prev"><b>${esc(FB_CATS[t.category] || 'FEEDBACK')}</b> · ${esc(l.body)}</div>
      <div class="chat-row-time">${t.status === 'resolved' ? 'RESOLVED · ' : ''}${chatTime(l.at)}</div>
    </div>`;
  }).join('');
}

function supOpenTicket(id) {
  supActive = id;
  document.getElementById('supWrap').classList.add('open');
  supRenderList(); supRenderThread();
}

function supRenderThread() {
  const t = supTickets.find(x => x.id === supActive);
  const head = document.getElementById('supHeadTitle'), acts = document.getElementById('supHeadActions');
  const el = document.getElementById('supMsgsEl'), comp = document.getElementById('supCompose');
  if (!t) {
    head.textContent = 'Select a ticket'; acts.innerHTML = ''; comp.style.display = 'none';
    el.innerHTML = '<div class="bin-empty">Select a ticket on the left</div>';
    return;
  }
  head.textContent = `${fbTicketId(t.id)} · ${chatNm(t.user_id)} · ${FB_CATS[t.category] || 'FEEDBACK'}`;
  acts.innerHTML = (t.status === 'open'
    ? '<button class="phi-btn" onclick="supSetStatus(\'resolved\')">Mark Resolved</button>'
    : '<button class="phi-btn" onclick="supSetStatus(\'open\')">Reopen</button>') +
    '<button class="phi-btn" style="color:var(--red)" onclick="supDelete()">Delete</button>';
  comp.style.display = 'block';
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  el.innerHTML = supThread(t, supMsgs[t.id] || [], true);
  if (atBottom || el.dataset.t !== t.id) el.scrollTop = el.scrollHeight;
  el.dataset.t = t.id;
}

async function supReply(resolve) {
  const t = supTickets.find(x => x.id === supActive);
  if (!t) return;
  const ta = document.getElementById('supInput'), body = ta.value.trim();
  if (!body && !resolve) { showToast('Write a reply first!', 'error'); return; }
  if (body) {
    const { error } = await sb.from('support_messages').insert({ ticket_id: t.id, sender_id: currentUser.id, body });
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
    ta.value = '';
  }
  if (resolve) {
    const { error } = await sb.from('feedback').update({ status: 'resolved' }).eq('id', t.id);
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
  }
  await supportLoad();
  showToast(resolve ? 'Reply sent and ticket resolved' : 'Reply sent');
}

async function supSetStatus(s) {
  const { error } = await sb.from('feedback').update({ status: s }).eq('id', supActive);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await supportLoad();
  showToast(s === 'resolved' ? 'Ticket resolved' : 'Ticket reopened');
}

async function supDelete() {
  if (!confirm('Delete this ticket and its whole conversation permanently?')) return;
  const { error } = await sb.from('feedback').delete().eq('id', supActive);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  lvAudit('ticket_deleted', null, null, 'Support ticket ' + fbTicketId(supActive));
  supActive = null;
  document.getElementById('supWrap').classList.remove('open');
  await supportLoad();
  showToast('Ticket deleted', 'error');
}

// user side: reply inside the widget
async function fbUserReply(id) {
  const ta = document.getElementById('fbrep_' + id);
  const body = ta.value.trim();
  if (!body) return;
  const { error } = await sb.from('support_messages').insert({ ticket_id: id, sender_id: currentUser.id, body });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  ta.value = '';
  await fbRefresh();
  showToast('Reply sent');
}

// ============================================================
//  PRESENCE (online / last seen / typing) + LOGIN LOGS
// ============================================================
let presChan = null, presState = {}, typingMap = {}, typingSentAt = 0, presBeat = null;
let chatLastSeen = {};

function detectDevice(){
  const ua = navigator.userAgent;
  let os = 'Unknown', browser = 'Unknown', device = 'Desktop';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\//.test(ua)) browser = 'Opera';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  if (/Mobi|Android|iPhone/i.test(ua)) device = 'Mobile';
  else if (/iPad|Tablet/i.test(ua)) device = 'Tablet';
  return { os, browser, device, ua, screen: screen.width + 'x' + screen.height,
           tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '' };
}

async function logLogin(){
  try{ if (sessionStorage.getItem('lv-logged')) return; }catch(e){}
  const d = detectDevice();
  const { error } = await sb.from('login_logs').insert({
    user_id: currentUser.id, device: d.device, os: d.os, browser: d.browser,
    user_agent: d.ua.slice(0, 400), screen: d.screen, tz: d.tz
  });
  if (!error) { try{ sessionStorage.setItem('lv-logged', '1'); }catch(e){} }
}

function presVisHandler(){
  if (!presChan) return;
  if (document.hidden) presChan.untrack();
  else presChan.track({ user_id: currentUser.id, at: new Date().toISOString() });
}
function presLeaveHandler(){ try{ sb.rpc('touch_last_seen'); }catch(e){} }

function presenceStart(){
  logLogin();
  sb.rpc('touch_last_seen');
  if (presChan) sb.removeChannel(presChan);
  presChan = sb.channel('presence-room', { config: { presence: { key: currentUser.id } } });
  presChan
    .on('presence', { event: 'sync' }, () => {
      presState = presChan.presenceState();
      presRefreshUI();
    })
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (!payload || payload.to !== currentUser.id) return;
      typingMap[payload.from] = Date.now();
      presRefreshUI();
      setTimeout(presRefreshUI, 3200);
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await presChan.track({ user_id: currentUser.id, at: new Date().toISOString() });
      }
    });
  clearInterval(presBeat);
  presBeat = setInterval(() => sb.rpc('touch_last_seen'), 60000);
  lvActStart();
  window.addEventListener('beforeunload', presLeaveHandler);
  document.addEventListener('visibilitychange', presVisHandler);
}

function presenceStop(){
  clearInterval(presBeat);
  lvActStop(); lvTrStop();
  if (presChan) { sb.removeChannel(presChan); presChan = null; }
  presState = {}; typingMap = {};
  window.removeEventListener('beforeunload', presLeaveHandler);
  document.removeEventListener('visibilitychange', presVisHandler);
  try{ sessionStorage.removeItem('lv-logged'); }catch(e){}
}

const isOnline = id => !chatHideFrom(id) && !!presState[id];
const isTyping = id => typingMap[id] && (Date.now() - typingMap[id] < 3000);

function lastSeenText(id){
  if (chatHideFrom(id)) return 'Offline';
  if (isOnline(id)) return 'Online';
  const ts = chatLastSeen[id];
  if (!ts) return 'Offline';
  const diff = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (diff < 1) return 'last seen just now';
  if (diff < 60) return 'last seen ' + diff + ' min ago';
  const d = new Date(ts);
  const sameDay = d.toDateString() === new Date().toDateString();
  const t = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? 'last seen today ' + t : 'last seen ' + d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + ' ' + t;
}

async function presLoadLastSeen(){
  const { data } = await sb.from('profiles').select('id,last_seen');
  (data || []).forEach(p => chatLastSeen[p.id] = p.last_seen);
}

function presOther(c){
  if (!c || !chatMember(c)) return null;
  return c.user_a === currentUser.id ? c.user_b : c.user_a;
}

function presRefreshUI(){
  lvPresAdminSync();
  try { Object.keys(presState).forEach(id => { chatLastSeen[id] = new Date().toISOString(); }); chatTicksRefresh(); } catch (e) {}
  const sub = document.getElementById('chatHeadSub');
  if (sub) {
    const other = presOther(chatActive);
    if (!other) { sub.textContent = (chatActive && chatActive._kind === 'group') ? chatGroupSub(chatActive) : ''; sub.className = 'p-sub'; }
    else if (isTyping(other)) { sub.textContent = 'typing...'; sub.className = 'p-sub p-typing'; }
    else { sub.textContent = lastSeenText(other); sub.className = 'p-sub' + (isOnline(other) ? ' on' : ''); }
  }
  document.querySelectorAll('#chatList .chat-row').forEach(row => {
    const id = row.getAttribute('data-uid');
    if (!id) return;
    const dot = row.querySelector('.pdot');
    if (dot) dot.classList.toggle('on', isOnline(id));
  });
}

function presSendTyping(){
  const other = presOther(chatActive);
  if (!other || !presChan) return;
  if (Date.now() - typingSentAt < 2000) return;
  typingSentAt = Date.now();
  presChan.send({ type: 'broadcast', event: 'typing', payload: { from: currentUser.id, to: other } });
}

async function loadLoginLogs(){
  if (!can('view_login_logs')) return;
  const { data, error } = await sb.from('login_logs').select('*').order('created_at', { ascending: false }).limit(100);
  const body = document.getElementById('loginLogsBody');
  if (!body) return;
  if (error || !data?.length) {
    body.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text3);padding:20px">No login logs yet</td></tr>';
    return;
  }
  body.innerHTML = data.map(l => {
    const dt = new Date(l.created_at).toLocaleString('en-IN', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', second:'2-digit' });
    return `<tr>
      <td style="color:var(--pink)">${esc(chatNm(l.user_id))}</td>
      <td>${dt}</td>
      <td>${esc(l.device||'--')}</td>
      <td>${esc(l.os||'--')}</td>
      <td>${esc(l.browser||'--')}</td>
      <td style="color:var(--text3)">${esc(l.screen||'--')}</td>
      <td style="color:var(--text3)">${esc(l.tz||'--')}</td>
    </tr>`;
  }).join('');
}

document.addEventListener('input', e => { if (e.target && e.target.id === 'chatInput') presSendTyping(); });
setInterval(() => { if (currentUser) presRefreshUI(); }, 30000);

const _origRenderThread = chatRenderThread;
chatRenderThread = function(...a){ _origRenderThread(...a); presRefreshUI(); };


// ============================================================
//  NOTIFICATIONS (sound + browser popup + tab title count)
// ============================================================
let lvAudio = null, lvLastDing = 0, lvSupCnt = null, lvAdminSig = null, lvNotifChan = null, lvAsked = false;
let lvSound = true;
try { lvSound = localStorage.getItem('lv-sound') !== 'off'; } catch (e) {}
const LV_TITLE = document.title;
const LV_ICON_ON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>';
const LV_ICON_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/></svg>';

function lvUnlock() {
  try {
    if (!lvAudio) lvAudio = new (window.AudioContext || window.webkitAudioContext)();
    if (lvAudio.state === 'suspended') lvAudio.resume();
  } catch (e) {}
  try {
    if (currentUser && !lvAsked && 'Notification' in window && Notification.permission === 'default') {
      lvAsked = true; Notification.requestPermission();
    }
  } catch (e) {}
}
['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, lvUnlock, { passive: true }));

function lvDing() {
  if (!lvSound || !lvAudio) return;
  const now = Date.now();
  if (now - lvLastDing < 1200) return;
  lvLastDing = now;
  try {
    if (lvAudio.state === 'suspended') lvAudio.resume();
    const t = lvAudio.currentTime;
    [[880, 0], [1175, 0.14]].forEach(([f, d]) => {
      const o = lvAudio.createOscillator(), g = lvAudio.createGain();
      o.type = 'sine'; o.frequency.value = f;
      o.connect(g); g.connect(lvAudio.destination);
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
      o.start(t + d); o.stop(t + d + 0.4);
    });
  } catch (e) {}
}

function lvNotify(title, body) {
  lvDing();
  try {
    if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
      const n = new Notification(title, { body: body || '', tag: 'lv-' + title, renotify: true });
      n.onclick = () => { window.focus(); n.close(); };
      setTimeout(() => n.close(), 8000);
    }
  } catch (e) {}
}

function lvRenderSoundBtn() {
  const b = document.getElementById('soundBtn');
  if (!b) return;
  b.innerHTML = lvSound ? LV_ICON_ON : LV_ICON_OFF;
  b.title = lvSound ? 'Notification sound: ON (click to mute)' : 'Notification sound: OFF (click to unmute)';
}
function toggleSound() {
  lvSound = !lvSound;
  try { localStorage.setItem('lv-sound', lvSound ? 'on' : 'off'); } catch (e) {}
  lvUnlock(); lvRenderSoundBtn();
  if (lvSound) lvDing();
}

function notifyStart() {
  lvRenderSoundBtn();
  if (lvNotifChan) { sb.removeChannel(lvNotifChan); lvNotifChan = null; }
  if (can('support_center')) return;
  lvNotifChan = sb.channel('notify-' + currentUser.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages' }, () => fbRefresh())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'feedback' }, () => fbRefresh())
    .subscribe();
}
function notifyStop() {
  if (lvNotifChan) { sb.removeChannel(lvNotifChan); lvNotifChan = null; }
  lvSupCnt = null; lvAdminSig = null;
}

setInterval(() => {
  if (!currentUser) { document.title = LV_TITLE; return; }
  let n = chatUnreadTotal() + fbUnread();
  if (can('support_center')) n += parseInt((document.getElementById('supportBadge') || {}).textContent) || 0;
  document.title = n ? '(' + n + ') ' + LV_TITLE : LV_TITLE;
}, 2000);
