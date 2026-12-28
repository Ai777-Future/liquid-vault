// ============================================================
//  CHAT ROOM v3
//  1-to-1 + group chats, reply, edit, reactions, search, date lines, new-messages line,
//  code blocks, section cards (save to vault), images (Supabase Storage), paste / drag-drop,
//  report, block, per-chat mute, pagination.
//  Needs the chat upgrade SQL (run once in Supabase) before it is used.
// ============================================================
const CHAT_MAX = 300 * 1024;
const CHAT_IMG_MAX = 3 * 1024 * 1024;
const CHAT_PAGE = 40;
const CHAT_EMOJI = '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😎 🤩 🥳 😏 😌 🤔 🤨 😐 😑 🙄 😬 😴 😢 😭 😤 😡 🤯 😱 😳 🥺 🤗 🤝 🙏 👍 👎 👏 🙌 💪 👌 ✌️ 🤞 👋 🔥 ✨ 💯 ✅ ❌ ⚠️ ❤️ 💙 💚 💛 🧡 💜 🖤 🎉 🎊 🚀 ⭐ 💡 📌 📎 💻 🛠️ 🐞 📦 🛒 🎨 ⏰ ☕ 🍕 👀 💬'.split(' ');
const CHAT_QUICK = ['👍', '❤️', '😂', '🎉', '🙏', '👀'];
const CHAT_SEND_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>';

let chatConvs = [], chatGroups = [], chatMembers = {}, chatNames = {}, chatUnreadMap = {};
let chatHiddenIds = new Set();
// true when this user must not see user `id` (hidden by an admin). Admins and the user themself always see.
const chatHideFrom = id => !!id && !isAdmin && !!currentUser && id !== currentUser.id && chatHiddenIds.has(id);
async function lvLoadHidden() {
  const { data, error } = await sb.from('profiles').select('id,is_hidden');
  if (error) return;
  chatHiddenIds = new Set((data || []).filter(p => p.is_hidden).map(p => p.id));
}
let chatActive = null, chatMsgs = [], chatArch = {}, chatHist = {}, chatReacts = {}, chatReplyCache = {};
let chatBlocked = new Set(), chatMuted = new Set(), chatSavedCards = new Set();
let chatTabSel = 'mine', chatChan = null, chatTimer = null;
let chatAttach = null, chatImage = null, chatCard = null, chatReply = null, chatEditing = null;
let chatHasOlder = false, chatAtLatest = true, chatLoadingMore = false, chatNewFromId = null, chatNewWhileUp = 0;
let chatStick = false, chatSending = false, chatOpenTok = 0, chatImgCache = {}, chatBound = false;
let chatSideQ = '', chatSideTimer = null, chatSearchTimer = null, chatRefreshTimer = null;
let chatMenuItems = [], chatMenuMid = null;

// ---------- small helpers ----------
const chatMe = () => currentUser.id;
const chatMember = c => c.user_a === currentUser.id || c.user_b === currentUser.id;
const chatSide = c => c.user_a === currentUser.id ? 'a' : 'b';
const chatHidden = c => chatMember(c) && !!c['hidden_' + chatSide(c)];
const chatCleared = c => chatMember(c) ? c['cleared_' + chatSide(c)] : null;
const chatGMember = g => (chatMembers[g.id] || []).some(x => x.user_id === currentUser.id);
const chatIsMember = c => !!c && (c._kind === 'group' ? chatGMember(c) : chatMember(c));
const chatTable = c => (c || chatActive)._kind === 'group' ? 'chat_group_messages' : 'chat_messages';
const chatNm = id => chatNames[id] || 'user';
const chatTime = ts => new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const chatClock = ts => new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const chatIsOpen = () => document.getElementById('chatModal').style.display === 'flex';
const chatMsgById = id => chatMsgs.find(m => m.id === id);
const chatGroupSub = g => (chatMembers[g.id] || []).length + ' members';
function chatTitle(c) {
  if (c._kind === 'group') return c.name;
  return chatMember(c) ? chatNm(c.user_a === currentUser.id ? c.user_b : c.user_a) : chatNm(c.user_a) + ' / ' + chatNm(c.user_b);
}
function chatDayLabel(ts) {
  const d = new Date(ts), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
function chatSnippet(m) {
  if (!m) return '';
  if (m.deleted_at) return 'This message was unsent';
  if (chatIsThemeMsg(m)) return 'Chat theme changed';
  if (m.body) return String(m.body).replace(/\s+/g, ' ').trim().slice(0, 120);
  if (m.card) return '[section] ' + (m.card.name || '');
  if (m.image_path) return '[image]';
  if (m.attachment_name) return '[file] ' + m.attachment_name;
  return '';
}
function chatUid() {
  try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
function chatLoadMuted() {
  try { chatMuted = new Set(JSON.parse(localStorage.getItem('lv-chat-muted') || '[]')); } catch (e) { chatMuted = new Set(); }
}
function chatSaveMuted() {
  try { localStorage.setItem('lv-chat-muted', JSON.stringify([...chatMuted])); } catch (e) {}
}
function chatUnreadTotal() {
  let n = 0;
  Object.keys(chatUnreadMap).forEach(id => { if (!chatMuted.has(id)) n += chatUnreadMap[id] || 0; });
  return n;
}

// ---------- tiny syntax highlighter (js / css / html / liquid) ----------
const CHAT_HL = {
  js: [/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|this|null|undefined|true|false)\b|(\b\d+(?:\.\d+)?\b)/g, ['c', 's', 'k', 'n']],
  css: [/(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(@[\w-]+)|([\w-]+(?=\s*:))|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|ms|s|deg|fr)?(?!\w))/g, ['c', 's', 'k', 't', 'n']],
  html: [/(<!--[\s\S]*?-->|\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\})|(=\s*"[^"]*"|=\s*'[^']*')|(\{%-?[\s\S]*?-?%\}|\{\{-?[\s\S]*?-?\}\})|(<\/?[a-zA-Z][\w:-]*|\/?>)/g, ['c', 's', 'l', 't']]
};
function chatLangKey(l) {
  l = String(l || '').toLowerCase().replace(/^\./, '');
  if (['js', 'javascript', 'ts', 'typescript', 'jsx', 'tsx', 'json', 'mjs', 'node'].includes(l)) return 'js';
  if (['css', 'scss', 'less', 'sass'].includes(l)) return 'css';
  if (['html', 'htm', 'liquid', 'xml', 'svg', 'vue', 'twig'].includes(l)) return 'html';
  return '';
}
const chatExt = name => { const m = /\.(\w+)$/.exec(name || ''); return m ? m[1] : ''; };
function chatHL(code, lang) {
  code = String(code == null ? '' : code);
  const k = chatLangKey(lang);
  if (!k || code.length > 60000) return esc(code);
  const re = CHAT_HL[k][0], cls = CHAT_HL[k][1];
  re.lastIndex = 0;
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    if (m.index > last) out += esc(code.slice(last, m.index));
    let c = '';
    for (let i = 1; i < m.length; i++) { if (m[i] !== undefined) { c = cls[i - 1]; break; } }
    out += '<span class="hl-' + c + '">' + esc(m[0]) + '</span>';
    last = re.lastIndex;
    if (m[0].length === 0) re.lastIndex++;
  }
  return out + esc(code.slice(last));
}
function chatCodeBlock(code, lang) {
  return '<div class="chat-cb"><div class="chat-cb-head"><span>' + esc(lang || 'code') + '</span><button class="chat-cb-copy" onclick="chatCopyBlock(this)">Copy</button></div><pre class="chat-cb-pre">' + chatHL(code, lang) + '</pre></div>';
}
function chatRich(body) {
  if (!body) return '';
  const text = t => {
    t = t.replace(/^\n+|\n+$/g, '');
    return t ? '<div class="chat-text">' + esc(t).replace(/`([^`\n]+)`/g, '<code class="chat-ic">$1</code>') + '</div>' : '';
  };
  const re = /```(?:([\w+#.-]+)[ \t]*\n|[ \t]*\n)?([\s\S]*?)```/g;
  let out = '', last = 0, m;
  while ((m = re.exec(body))) {
    out += text(body.slice(last, m.index));
    out += chatCodeBlock(m[2].replace(/\n$/, ''), m[1] || '');
    last = re.lastIndex;
  }
  return out + text(body.slice(last));
}
function chatCopyBlock(btn) {
  const pre = btn.closest('.chat-cb').querySelector('pre');
  navigator.clipboard.writeText(pre.textContent).then(() => showToast('Code copied!'));
}

// ---------- start / stop ----------
async function chatStart() {
  document.getElementById('chatTabAll').style.display = can('view_all_chats') ? '' : 'none';
  await lvLoadHidden();
  const { data } = await sb.from('profiles').select('id,display_name');
  (data || []).forEach(p => chatNames[p.id] = p.display_name || 'user');
  document.getElementById('chatEmoji').innerHTML = CHAT_EMOJI.map(e => `<button onclick="chatAddEmoji('${e}')">${e}</button>`).join('');
  chatLoadMuted();
  chatBind();
  await chatLoadBlocks();
  await chatRefresh();
  if (chatChan) sb.removeChannel(chatChan);
  chatChan = sb.channel('chat-' + currentUser.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, p => chatOnNew(p.new, 'dm'))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, p => chatOnUpdate(p.new, 'dm'))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_group_messages' }, p => chatOnNew(p.new, 'group'))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_group_messages' }, p => chatOnUpdate(p.new, 'group'))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_reactions' }, p => chatOnReact('add', p.new))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_reactions' }, p => chatOnReact('del', p.old))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_groups' }, () => chatRefreshSoon())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_group_members' }, () => chatRefreshSoon())
    .subscribe();
  clearInterval(chatTimer);
  chatTimer = setInterval(chatRefresh, 20000);
  supportStart();
  try { callStart(); } catch (e) { console.log('call start error', e); }
}

function chatStop() {
  clearInterval(chatTimer);
  clearTimeout(chatRefreshTimer);
  if (chatChan) { sb.removeChannel(chatChan); chatChan = null; }
  chatConvs = []; chatGroups = []; chatMembers = {}; chatMsgs = []; chatActive = null; chatUnreadMap = {};
  chatAttach = null; chatCard = null; chatReply = null; chatEditing = null; chatClearImage();
  chatBlocked = new Set(); chatReacts = {}; chatHist = {}; chatArch = {}; chatReplyCache = {}; chatTabSel = 'mine';
  chatOpenTok++;
  closeModal('chatModal'); closeModal('chatGroupModal'); closeModal('chatReportModal'); closeModal('chatThemeModal');
  chatMenuClose();
  chatBadge();
  try { callStop(); } catch (e) {}
  supportStop();
}

function chatRefreshSoon() {
  clearTimeout(chatRefreshTimer);
  chatRefreshTimer = setTimeout(chatRefresh, 400);
}

async function chatLoadBlocks() {
  const { data, error } = await sb.from('chat_blocks').select('blocked_id');
  if (error) { chatBlocked = new Set(); return; }
  chatBlocked = new Set((data || []).map(r => r.blocked_id));
}

async function chatRefresh() {
  if (!currentUser) return;
  const [cv, gr, gm] = await Promise.all([
    sb.from('chat_conversations').select('*').order('last_message_at', { ascending: false }),
    sb.from('chat_groups').select('*').order('last_message_at', { ascending: false }),
    sb.from('chat_group_members').select('*')
  ]);
  if (cv.error) { console.log('chat error:', cv.error.message); return; }
  chatConvs = (cv.data || []).map(c => { c._kind = 'dm'; return c; });
  chatGroups = gr.error ? [] : (gr.data || []).map(g => { g._kind = 'group'; return g; });
  chatMembers = {};
  (gm.error ? [] : (gm.data || [])).forEach(x => (chatMembers[x.group_id] = chatMembers[x.group_id] || []).push(x));
  chatUnreadMap = {};
  const mine = chatConvs.filter(c => chatMember(c) && !chatHidden(c)).map(c => c.id);
  if (mine.length) {
    const { data: um } = await sb.from('chat_messages').select('conversation_id,sender_id')
      .in('conversation_id', mine).neq('sender_id', currentUser.id).is('read_at', null).is('deleted_at', null);
    (um || []).forEach(m => {
      if (chatBlocked.has(m.sender_id)) return;
      chatUnreadMap[m.conversation_id] = (chatUnreadMap[m.conversation_id] || 0) + 1;
    });
  }
  if (chatGroups.some(chatGMember)) {
    const { data: gu } = await sb.rpc('chat_group_unread');
    (gu || []).forEach(r => { chatUnreadMap[r.group_id] = Number(r.n) || 0; });
  }
  if (chatActive) {
    const kind = chatActive._kind;
    const fresh = (kind === 'group' ? chatGroups : chatConvs).find(c => c.id === chatActive.id) || null;
    chatActive = fresh;
    if (!fresh) { chatMsgs = []; chatBack(); }
  }
  chatBadge();
  try { chatTicksRefresh(); } catch (e) {}
  if (chatIsOpen()) { chatRenderList(); if (!chatActive) chatRenderThread(); else chatRenderHead(); }
}

function chatBadge() {
  const n = chatUnreadTotal();
  const el = document.getElementById('chatBadge');
  if (!el) return;
  el.textContent = n; el.style.display = n ? 'flex' : 'none';
}

function openChat() {
  const sel = document.getElementById('chatUserSel');
  const users = Object.entries(chatNames).filter(([id]) => id !== currentUser.id && !chatHideFrom(id)).sort((a, b) => a[1].localeCompare(b[1]));
  sel.innerHTML = users.length ? users.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('') : '<option value="">No other users yet</option>';
  document.getElementById('chatModal').style.display = 'flex';
  chatSetTab(chatTabSel);
  chatRefresh().then(() => { if (chatActive) chatOpenConv(chatActive._kind, chatActive.id); else chatRenderThread(); });
}

function chatSetTab(t) {
  chatTabSel = t;
  document.getElementById('chatTabMine').classList.toggle('active', t === 'mine');
  document.getElementById('chatTabAll').classList.toggle('active', t === 'all');
  document.getElementById('chatNew').style.display = t === 'mine' ? 'flex' : 'none';
  chatSideClear();
  chatRenderList();
}

// ---------- chat list ----------
function chatItems() {
  const mineTab = chatTabSel === 'mine';
  const dms = chatConvs.filter(c => mineTab ? (chatMember(c) && !chatHidden(c) && !chatHideFrom(presOther(c))) : !chatMember(c));
  const gs = chatGroups.filter(g => mineTab ? chatGMember(g) : !chatGMember(g));
  return [...dms, ...gs].sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
}

function chatRenderList() {
  if (chatSideQ) return;
  const list = chatItems();
  const el = document.getElementById('chatList');
  if (!list.length) {
    el.innerHTML = '<div class="bin-empty">' + (chatTabSel === 'mine' ? 'No chats yet. Pick a user above and press Chat, or create a group.' : 'No chats between other users yet') + '</div>';
    return;
  }
  el.innerHTML = list.map(c => {
    const u = chatUnreadMap[c.id] || 0;
    const ou = presOther(c);
    const isG = c._kind === 'group';
    const active = chatActive && chatActive.id === c.id;
    const muted = chatMuted.has(c.id) ? '<span class="chat-row-mute" title="Muted"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M8.7 3A6 6 0 0 1 18 8c0 2.7.6 4.6 1.2 5.8M17 17H3s3-2 3-9c0-.7.1-1.4.3-2"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/></svg></span>' : '';
    const lead = '';
    return `<div class="chat-row${active ? ' active' : ''}" data-uid="${ou || ''}" onclick="chatOpenConv('${c._kind}','${c.id}')">
      <div class="cr-av"><span class="avatar ${lvAvClass(c.id)}">${isG ? '<i class="ti ti-users"></i>' : esc(lvInit(chatTitle(c)))}</span>${(!isG && ou) ? `<span class="pdot${isOnline(ou) ? ' on' : ''}"></span>` : ''}</div>
      <div class="chat-row-top"><span class="chat-row-name">${esc(chatTitle(c))}${muted}</span>${u ? `<span class="bin-count" style="display:flex">${u}</span>` : ''}</div>
      <div class="chat-row-prev">${esc(String(c.last_preview || '').startsWith(CT_PREFIX) ? 'Chat theme changed' : (c.last_preview || 'No messages yet'))}</div>
      <div class="chat-row-time">${c.last_preview ? chatTime(c.last_message_at) : ''}</div>
    </div>`;
  }).join('');
}

async function chatStartWith() {
  const other = v('chatUserSel');
  if (!other) return;
  let c = chatConvs.find(x => chatMember(x) && (x.user_a === other || x.user_b === other));
  if (!c) {
    const { data, error } = await sb.from('chat_conversations').insert({ user_a: currentUser.id, user_b: other }).select().single();
    if (error) { showToast('Error: ' + error.message, 'error'); await chatRefresh(); return; }
    data._kind = 'dm'; c = data; chatConvs.unshift(c);
  } else if (chatHidden(c)) {
    await sb.rpc('chat_unhide', { cid: c.id });
    c['hidden_' + chatSide(c)] = false;
  }
  chatSetTab('mine');
  chatOpenConv('dm', c.id);
}

// ---------- open a chat + load pages ----------
async function chatOpenConv(kind, id, opt) {
  opt = opt || {};
  const c = (kind === 'group' ? chatGroups : chatConvs).find(x => x.id === id);
  if (!c) return;
  const tok = ++chatOpenTok;
  chatActive = c; chatMsgs = []; chatReacts = {}; chatHist = {}; chatArch = {}; chatReplyCache = {};
  chatReply = null; chatEditing = null; chatNewFromId = null; chatNewWhileUp = 0; chatAtLatest = true; chatHasOlder = false;
  chatResetSearchUI();
  const member = chatIsMember(c);
  chatAttach = (member && window._pendAtt) || null; chatCard = (member && window._pendCard) || null;
  if (member) { window._pendAtt = null; window._pendCard = null; }
  chatClearImage();
  document.getElementById('chatInput').value = ''; chatAutoGrow();
  chatRenderAttach(); chatRenderBanner();
  document.getElementById('chatWrap').classList.add('open');
  chatThemeApply(null);
  if (kind === 'dm') chatThemeLoad(c.id, tok);
  document.getElementById('chatHeadTitle').textContent = chatTitle(c);
  document.getElementById('chatMsgsEl').innerHTML = '<div class="bin-empty">Loading...</div>';
  const ok = await chatLoadLatest(tok, true);
  if (!ok || tok !== chatOpenTok) return;
  await Promise.all([chatLoadReacts(tok), chatLoadHist(tok)]);
  if (tok !== chatOpenTok) return;
  if (opt.jump) { chatRenderThread(); await chatJumpTo(opt.jump); }
  else chatRenderThread({ divider: true });
  chatRenderList();
  chatMarkRead(true);
}

async function chatLoadLatest(tok, withDivider) {
  const c = chatActive;
  if (!c) return false;
  let q = sb.from(chatTable(c)).select('*').eq('conversation_id', c.id).order('created_at', { ascending: false }).limit(CHAT_PAGE);
  const cl = chatCleared(c);
  if (cl) q = q.gt('created_at', cl);
  const { data, error } = await q;
  if (tok !== chatOpenTok) return false;
  if (error) { showToast('Error: ' + error.message, 'error'); return false; }
  chatMsgs = (data || []).reverse();
  chatHasOlder = (data || []).length === CHAT_PAGE;
  chatAtLatest = true;
  if (withDivider && chatIsMember(c)) {
    let first;
    if (c._kind === 'group') {
      const mm = (chatMembers[c.id] || []).find(x => x.user_id === currentUser.id);
      const lr = mm ? new Date(mm.last_read_at).getTime() : Infinity;
      first = chatMsgs.find(m => m.sender_id !== currentUser.id && !m.deleted_at && new Date(m.created_at).getTime() > lr);
    } else {
      first = chatMsgs.find(m => m.sender_id !== currentUser.id && !m.read_at && !m.deleted_at);
    }
    chatNewFromId = first ? first.id : null;
  }
  await chatEnsureReply(chatMsgs);
  return tok === chatOpenTok;
}

async function chatEnsureReply(msgs) {
  const ids = [...new Set(msgs.map(m => m.reply_to).filter(Boolean))].filter(id => !chatMsgById(id) && !(id in chatReplyCache));
  if (!ids.length || !chatActive) return;
  const { data } = await sb.from(chatTable()).select('id,sender_id,body,card,image_path,attachment_name,deleted_at').in('id', ids);
  (data || []).forEach(r => chatReplyCache[r.id] = r);
  ids.forEach(id => { if (!(id in chatReplyCache)) chatReplyCache[id] = false; });
}

async function chatLoadOlder() {
  if (chatLoadingMore || !chatHasOlder || !chatMsgs.length || !chatActive) return;
  chatLoadingMore = true;
  const tok = chatOpenTok, c = chatActive;
  let q = sb.from(chatTable(c)).select('*').eq('conversation_id', c.id).lt('created_at', chatMsgs[0].created_at)
    .order('created_at', { ascending: false }).limit(CHAT_PAGE);
  const cl = chatCleared(c);
  if (cl) q = q.gt('created_at', cl);
  const { data, error } = await q;
  if (tok !== chatOpenTok) { chatLoadingMore = false; return; }
  if (error) { chatLoadingMore = false; showToast('Error: ' + error.message, 'error'); return; }
  const older = (data || []).reverse();
  chatHasOlder = (data || []).length === CHAT_PAGE;
  chatMsgs = [...older, ...chatMsgs];
  await chatEnsureReply(older);
  chatLoadingMore = false;
  if (tok === chatOpenTok) chatRenderThread();
}

async function chatLoadNewer() {
  if (chatLoadingMore || chatAtLatest || !chatMsgs.length || !chatActive) return;
  chatLoadingMore = true;
  const tok = chatOpenTok, c = chatActive;
  const { data, error } = await sb.from(chatTable(c)).select('*').eq('conversation_id', c.id)
    .gt('created_at', chatMsgs[chatMsgs.length - 1].created_at).order('created_at', { ascending: true }).limit(CHAT_PAGE);
  if (tok !== chatOpenTok) { chatLoadingMore = false; return; }
  if (error) { chatLoadingMore = false; return; }
  const newer = data || [];
  chatMsgs = [...chatMsgs, ...newer];
  if (newer.length < CHAT_PAGE) { chatAtLatest = true; chatNewWhileUp = 0; }
  await chatEnsureReply(newer);
  chatLoadingMore = false;
  if (tok === chatOpenTok) { chatRenderThread(); if (chatAtLatest) chatMarkRead(true); }
}

async function chatGoLatest() {
  if (!chatActive) return;
  chatNewWhileUp = 0;
  if (!chatAtLatest) {
    const tok = chatOpenTok;
    const ok = await chatLoadLatest(tok, false);
    if (!ok) return;
  }
  chatRenderThread({ bottom: true });
  chatMarkRead(true);
}

async function chatJumpTo(mid) {
  if (!chatActive) return;
  let el = document.getElementById('cm_' + mid);
  if (!el) {
    const tok = chatOpenTok, c = chatActive, table = chatTable(c);
    const { data: t } = await sb.from(table).select('*').eq('id', mid).maybeSingle();
    if (!t) { showToast('That message is not available', 'warn'); return; }
    const cl = chatCleared(c);
    let qo = sb.from(table).select('*').eq('conversation_id', c.id).lt('created_at', t.created_at).order('created_at', { ascending: false }).limit(20);
    let qn = sb.from(table).select('*').eq('conversation_id', c.id).gte('created_at', t.created_at).order('created_at', { ascending: true }).limit(CHAT_PAGE);
    if (cl) { qo = qo.gt('created_at', cl); qn = qn.gt('created_at', cl); }
    const [o, n] = await Promise.all([qo, qn]);
    if (tok !== chatOpenTok) return;
    const older = (o.data || []).reverse(), newer = n.data || [];
    chatMsgs = [...older, ...newer];
    chatHasOlder = (o.data || []).length === 20;
    chatAtLatest = newer.length < CHAT_PAGE;
    if (chatAtLatest) chatNewWhileUp = 0;
    await chatEnsureReply(chatMsgs);
    if (tok !== chatOpenTok) return;
    chatRenderThread();
    el = document.getElementById('cm_' + mid);
  }
  if (el) {
    chatStick = false;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('chat-flash');
    setTimeout(() => el.classList.remove('chat-flash'), 1900);
  }
}

async function chatLoadReacts(tok) {
  chatReacts = {};
  if (!chatActive) return;
  const { data, error } = await sb.from('chat_reactions').select('message_id,user_id,emoji').eq('conversation_id', chatActive.id).limit(5000);
  if (error || (tok != null && tok !== chatOpenTok)) return;
  (data || []).forEach(r => chatReactAdd(r));
}

async function chatLoadHist(tok) {
  chatHist = {}; chatArch = {};
  if (!can('view_unsent') || !chatActive) return;
  const id = chatActive.id, kind = chatActive._kind;
  const { data } = await sb.from('chat_message_history').select('*').eq('conversation_id', id).order('created_at', { ascending: true }).limit(1000);
  if (tok != null && tok !== chatOpenTok) return;
  (data || []).forEach(h => {
    const o = chatHist[h.message_id] = chatHist[h.message_id] || { edits: [] };
    if (h.kind === 'edit') o.edits.push(h); else o.unsent = h;
  });
  if (kind === 'dm') {
    const { data: a } = await sb.from('chat_unsent').select('*').eq('conversation_id', id);
    if (tok != null && tok !== chatOpenTok) return;
    (a || []).forEach(x => chatArch[x.message_id] = x);
  }
}

function chatBack() { document.getElementById('chatWrap').classList.remove('open'); }

async function chatMarkRead(force) {
  if (!chatActive || !chatIsMember(chatActive) || !chatIsOpen()) return;
  const id = chatActive.id;
  if (chatActive._kind === 'group') {
    if (!force && !chatUnreadMap[id]) return;
    await sb.rpc('chat_group_mark_read', { p_gid: id });
    chatUnreadMap[id] = 0;
    chatBadge(); chatRenderList();
    return;
  }
  if (!chatMsgs.some(m => m.sender_id !== currentUser.id && !m.read_at)) { if (chatUnreadMap[id]) { chatUnreadMap[id] = 0; chatBadge(); chatRenderList(); } return; }
  await sb.rpc('mark_chat_read', { cid: id });
  const now = new Date().toISOString();
  chatMsgs.forEach(m => { if (m.sender_id !== currentUser.id && !m.read_at) m.read_at = now; });
  chatUnreadMap[id] = 0;
  chatBadge(); chatRenderList();
}

// ---------- header ----------
function chatRenderHead() {
  if (!chatActive) return;
  const member = chatIsMember(chatActive);
  document.getElementById('chatHeadTitle').textContent = chatTitle(chatActive);
  const av = document.getElementById('chatHeadAv');
  if (av) { const isG = chatActive._kind === 'group'; av.className = 'avatar chat-head-av ' + lvAvClass(chatActive.id); av.innerHTML = isG ? '<i class="ti ti-users"></i>' : esc(lvInit(chatTitle(chatActive))); }
  const muted = chatMuted.has(chatActive.id);
  document.getElementById('chatHeadActions').innerHTML =
    chatCallBtns() +
    '<button class="phi-btn chat-ha-x" title="Search in this chat" onclick="chatToggleSearch()"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></button>' +
    (member ? `<button class="phi-btn chat-ha-x" title="${muted ? 'Unmute notifications' : 'Mute notifications for this chat'}" onclick="chatToggleMute()">${muted ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M8.7 3A6 6 0 0 1 18 8c0 2.7.6 4.6 1.2 5.8M17 17H3s3-2 3-9c0-.7.1-1.4.3-2"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/></svg>' : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>'}</button>` : '') +
    '<button class="phi-btn" title="More" onclick="chatHeadMenu(event)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg></button>';
}

function chatHeadMenu(ev) {
  if (!chatActive) return;
  const member = chatIsMember(chatActive), items = [];
  if (window.matchMedia('(max-width:860px)').matches) {
    items.push({ t: 'Search', f: () => chatToggleSearch() });
    if (member) items.push({ t: chatMuted.has(chatActive.id) ? 'Unmute notifications' : 'Mute notifications', f: () => chatToggleMute() });
  }
  if (chatActive._kind === 'group') {
    items.push({ t: 'Group info and members', f: () => chatGroupInfo() });
  } else if (member) {
    const o = presOther(chatActive), b = chatBlocked.has(o);
    items.push({ t: 'Chat theme', f: () => chatThemeOpen() });
    items.push({ t: b ? 'Unblock ' + chatNm(o) : 'Block ' + chatNm(o), d: !b, f: () => chatToggleBlock(o) });
    items.push({ t: 'Delete chat', d: true, f: () => chatDeleteChat() });
  } else if (can('delete_conversations')) {
    items.push({ t: 'Delete conversation', d: true, f: () => chatAdminDelete() });
  }
  chatShowMenu(ev.currentTarget, items, null);
}

function chatToggleMute() {
  if (!chatActive) return;
  const id = chatActive.id;
  if (chatMuted.has(id)) { chatMuted.delete(id); showToast('Notifications on for this chat'); }
  else { chatMuted.add(id); showToast('Chat muted. No sound or popups for it.', 'warn'); }
  chatSaveMuted();
  chatRenderHead(); chatRenderList(); chatBadge();
}

// ---------- thread rendering ----------
function chatNearBottom() {
  const el = document.getElementById('chatMsgsEl');
  return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
}

function chatRenderThread(opt) {
  opt = opt || {};
  const head = document.getElementById('chatHeadTitle');
  const acts = document.getElementById('chatHeadActions');
  const notice = document.getElementById('chatNotice');
  const comp = document.getElementById('chatCompose');
  const el = document.getElementById('chatMsgsEl');
  if (!chatActive) {
    head.textContent = 'Select a chat'; acts.innerHTML = '';
    const av0 = document.getElementById('chatHeadAv'); if (av0) av0.innerHTML = '';
    const sb0 = document.getElementById('chatHeadSub'); if (sb0) sb0.textContent = '';
    notice.style.display = 'none'; notice.textContent = '';
    comp.style.display = 'none';
    el.innerHTML = '<div class="bin-empty">Select a chat on the left or start a new one</div>';
    chatUpdateToLatest();
    return;
  }
  const member = chatIsMember(chatActive);
  const other = chatActive._kind === 'dm' ? presOther(chatActive) : null;
  const blockedDm = !!(other && chatBlocked.has(other));
  chatRenderHead();
  if (isAdmin && !member) {
    notice.style.display = 'block';
    notice.textContent = 'Admin monitoring view: read-only. You are not part of this conversation.';
  } else if (blockedDm) {
    notice.style.display = 'block';
    notice.innerHTML = 'You blocked ' + esc(chatNm(other)) + '. Their messages are hidden and you cannot send. <button class="phi-btn" style="display:inline-flex;margin-left:6px" onclick="chatToggleBlock(\'' + other + '\')">Unblock</button>';
  } else {
    notice.style.display = 'none'; notice.textContent = '';
  }
  comp.style.display = (member && !blockedDm) ? 'block' : 'none';

  const prevDist = el.scrollHeight - el.scrollTop;
  const me = currentUser.id;
  const visible = chatMsgs.filter(m => m.sender_id === me || !chatBlocked.has(m.sender_id));
  let html = '';
  if (chatHasOlder) html += '<div class="chat-older"><button class="phi-btn" onclick="chatLoadOlder()">Load Older Messages</button></div>';
  if (!visible.length) {
    html += '<div class="bin-empty">' + (chatMsgs.length ? 'Messages from blocked users are hidden' : 'No messages yet. Say hello!') + '</div>';
  } else {
    let lastDay = '';
    visible.forEach(m => {
      const dk = new Date(m.created_at).toDateString();
      if (dk !== lastDay) { html += '<div class="chat-day"><span>' + esc(chatDayLabel(m.created_at)) + '</span></div>'; lastDay = dk; }
      if (m.id === chatNewFromId) html += '<div class="chat-newline" id="chatNewLine"><span>New Messages</span></div>';
      html += chatMsgHtml(m, member);
    });
  }
  el.innerHTML = html;
  if (opt.bottom) { el.scrollTop = el.scrollHeight; chatStick = true; }
  else if (opt.divider) {
    const nl = document.getElementById('chatNewLine');
    if (nl) { el.scrollTop = nl.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 60; chatStick = false; }
    else { el.scrollTop = el.scrollHeight; chatStick = true; }
  } else el.scrollTop = el.scrollHeight - prevDist;
  chatHydrate();
  chatUpdateToLatest();
}

function chatImgSrc(path) {
  const c = chatImgCache[path];
  return c && Date.now() - c.t < 50 * 60 * 1000 ? c.u : '';
}

function chatSrcAttr(path) {
  const u = chatImgSrc(path);
  return u ? ' src="' + esc(u) + '"' : '';
}

function chatReactHtml(m, member) {
  const o = chatReacts[m.id];
  if (!o) return '';
  const chips = Object.keys(o).filter(e => o[e].length).map(e => {
    const users = o[e], mine = users.includes(currentUser.id);
    const names = users.map(chatNm).join(', ');
    return `<button class="chat-react${mine ? ' mine' : ''}" data-m="${m.id}" data-e="${esc(e)}" title="${esc(names)}" ${member ? '' : 'disabled'} onclick="chatReactEl(this)">${esc(e)} ${users.length}</button>`;
  }).join('');
  return chips ? '<div class="chat-reacts">' + chips + '</div>' : '';
}

// ---------- delivery / seen ticks (own messages only) ----------
const chatDelivered = new Set();
const CHAT_TICK_1 = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const CHAT_TICK_2 = '<svg width="18" height="16" viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 7 17l-5-5"/><path d="M26 6 15 17l-2.5-2.5"/></svg>';
function chatReached(uid, m) {
  // delivered = the person is online now, or was online after the message was sent
  if (presState[uid]) return true;
  const ls = chatLastSeen[uid];
  return !!ls && new Date(ls).getTime() >= new Date(m.created_at).getTime();
}
function chatTickState(m) {
  const c = chatActive;
  if (!c) return 'sent';
  const t = new Date(m.created_at).getTime();
  if (c._kind === 'group') {
    const others = (chatMembers[c.id] || []).filter(x => x.user_id !== currentUser.id);
    if (!others.length) return 'sent';
    if (others.every(x => x.last_read_at && new Date(x.last_read_at).getTime() >= t)) return 'seen';
    if (chatDelivered.has(m.id)) return 'delivered';
    if (others.every(x => chatReached(x.user_id, m))) { chatDelivered.add(m.id); return 'delivered'; }
    return 'sent';
  }
  if (m.read_at) return 'seen';
  if (chatDelivered.has(m.id)) return 'delivered';
  const other = c.user_a === currentUser.id ? c.user_b : c.user_a;
  if (chatReached(other, m)) { chatDelivered.add(m.id); return 'delivered'; }
  return 'sent';
}
const CHAT_TICK_TITLE = { sent: 'Sent', delivered: 'Delivered', seen: 'Seen' };
function chatTickInner(st) { return st === 'sent' ? CHAT_TICK_1 : CHAT_TICK_2; }
function chatTickHtml(m) {
  const st = chatTickState(m);
  return `<span class="chat-tick ${st}" data-m="${m.id}" title="${CHAT_TICK_TITLE[st]}">${chatTickInner(st)}</span>`;
}
function chatTicksRefresh() {
  document.querySelectorAll('#chatMsgsEl .chat-tick').forEach(el => {
    const m = chatMsgById(el.dataset.m);
    if (!m) return;
    const st = chatTickState(m);
    if (el.classList.contains(st)) return;
    el.className = 'chat-tick ' + st;
    el.title = CHAT_TICK_TITLE[st];
    el.innerHTML = chatTickInner(st);
  });
}

const CHAT_WHO_COL = ['#0891b2','#7c3aed','#d97706','#059669','#db2777','#2563eb','#ea580c'];
function chatWhoColor(id){ let h = 0; String(id || '').split('').forEach(c => { h = (h * 31 + c.charCodeAt(0)) >>> 0; }); return CHAT_WHO_COL[h % CHAT_WHO_COL.length]; }
function chatMsgHtml(m, member) {
  if (chatIsThemeMsg(m)) return chatThemeLineHtml(m);
  const mine = member && m.sender_id === currentUser.id;
  const del = !!m.deleted_at;
  const canSee = can('view_unsent');
  let inner = '';
  if (del) {
    const h = chatHist[m.id], a = (h && h.unsent) || chatArch[m.id];
    inner = '<div class="chat-text chat-unsent">This message was unsent</div>';
    if (canSee && a) {
      inner += '<div class="chat-arch"><b>Admin only, original:</b> ' + esc(a.body || '') +
        (a.attachment_name ? ' [file: ' + esc(a.attachment_name) + ']' : '') +
        (a.card ? ' [section card: ' + esc(a.card.name || '') + ']' : '') +
        (a.image_path ? '<br><img class="chat-img" data-path="' + esc(a.image_path) + '"' + chatSrcAttr(a.image_path) + ' alt="unsent image" onclick="chatOpenImg(this)" style="max-height:140px">' : '') + '</div>';
    }
  } else {
    if (m.reply_to) {
      const r = chatMsgById(m.reply_to) || chatReplyCache[m.reply_to];
      const nm = r ? chatNm(r.sender_id) : '';
      const sn = r ? chatSnippet(r) : 'Original message is not available';
      inner += `<div class="chat-quote" onclick="chatJumpTo('${m.reply_to}')"><b>${esc(nm || 'Reply')}</b><span>${esc(sn)}</span></div>`;
    }
    inner += chatRich(m.body);
    if (m.image_path) {
      inner += `<img class="chat-img" data-path="${esc(m.image_path)}" ${chatSrcAttr(m.image_path)} alt="${esc(m.image_name || 'image')}" onclick="chatOpenImg(this)" onload="chatImgLoaded()">`;
    }
    if (m.card) {
      const c = m.card;
      const prev = String(c.code || '').split('\n').slice(0, 6).join('\n').slice(0, 400);
      const saved = chatSavedCards.has(m.id);
      inner += `<div class="chat-card">
        ${c.thumb ? `<img class="chat-card-thumb" data-path="${esc(c.thumb)}" ${chatSrcAttr(c.thumb)} alt="" onclick="chatOpenImg(this)" onload="chatImgLoaded()">` : ''}
        <div class="chat-card-body">
          <div class="chat-card-top"><span class="vis-tag vis-public">${esc(String(c.type || 'section').toUpperCase())}</span><b>${esc(c.name || 'Untitled')}</b></div>
          ${c.description ? `<div class="chat-card-desc">${esc(String(c.description).slice(0, 160))}</div>` : ''}
          <pre class="chat-card-prev">${esc(prev)}</pre>
          <div class="chat-att-actions">
            <button class="phi-btn" onclick="chatCardAct('${m.id}','view')">View Code</button>
            <button class="phi-btn" onclick="chatCardAct('${m.id}','copy')">Copy</button>
            <button class="phi-btn" onclick="chatCardAct('${m.id}','download')">.LIQUID</button>
            ${c.css ? `<button class="phi-btn" onclick="chatCardAct('${m.id}','css')">CSS</button>` : ''}
            ${member ? `<button class="phi-btn" ${saved ? 'disabled' : ''} onclick="chatSaveCard('${m.id}')">${saved ? 'SAVED ' + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M20 6 9 17l-5-5"/></svg>' : 'Save to My Vault'}</button>` : ''}
          </div>
          <pre class="chat-code" id="cd_${m.id}" style="display:none"></pre>
        </div></div>`;
    }
    if (m.attachment_code != null) {
      inner += `<div class="chat-att">
        <div class="chat-att-name">${esc(m.attachment_name || 'code.txt')} <span>${String(m.attachment_code).split('\n').length} lines</span></div>
        <div class="chat-att-actions">
          <button class="phi-btn" onclick="chatToggleCode('${m.id}')">View</button>
          <button class="phi-btn" onclick="chatCopyCode('${m.id}')">Copy</button>
          <button class="phi-btn" onclick="chatDownload('${m.id}')">Download</button>
        </div>
        <pre class="chat-code" id="cc_${m.id}" style="display:none"></pre></div>`;
    }
  }
  let hist = '';
  const h = chatHist[m.id];
  if (!del && canSee && h && h.edits.length) {
    hist = '<div class="chat-arch"><b>Admin only, earlier versions:</b>' +
      h.edits.map(e => '<div>' + esc(e.body || '') + ' <span class="p-sub">(' + esc(chatTime(e.created_at)) + ')</span></div>').join('') + '</div>';
  }
  const more = del ? '' : `<button class="chat-more" onclick="chatMsgMenu(event,'${m.id}')" aria-label="Message options"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></button>`;
  const edited = m.edited_at && !del ? '<span class="chat-edited">edited</span>' : '';
  const showWho = !mine && (!member || (chatActive && chatActive._kind === 'group'));
  const who = showWho ? `<div class="chat-who" style="color:${chatWhoColor(m.sender_id)}">${esc(chatNm(m.sender_id))}</div>` : '';
  return `<div class="chat-msg${mine ? ' mine' : ''}" id="cm_${m.id}"><div class="chat-bubble">${who}${inner}<div class="chat-foot">${edited}<span class="chat-time">${chatClock(m.created_at)}</span>${mine && !del ? chatTickHtml(m) : ''}${more}</div></div>${chatReactHtml(m, member)}${hist}</div>`;
}

async function chatHydrate() {
  const imgs = [...document.querySelectorAll('#chatMsgsEl img[data-path]')];
  const need = [...new Set(imgs.map(i => i.dataset.path).filter(p => !chatImgSrc(p)))];
  if (need.length) {
    try {
      const { data } = await sb.storage.from('chat-images').createSignedUrls(need, 3600);
      (data || []).forEach(d => { if (d.signedUrl && d.path) chatImgCache[d.path] = { u: d.signedUrl, t: Date.now() }; });
    } catch (e) {}
  }
  imgs.forEach(i => { const u = chatImgSrc(i.dataset.path); if (u && i.getAttribute('src') !== u) i.src = u; });
}
function chatImgLoaded() {
  if (!chatStick) return;
  const el = document.getElementById('chatMsgsEl');
  el.scrollTop = el.scrollHeight;
}
function chatOpenImg(img) {
  const src = img.getAttribute('src');
  if (!src) return;
  const d = document.createElement('div');
  d.className = 'chat-lightbox'; d.id = 'chatLightbox';
  d.innerHTML = '<img alt="">'; d.firstChild.src = src;
  d.onclick = () => d.remove();
  document.body.appendChild(d);
}

function chatUpdateToLatest() {
  const b = document.getElementById('chatToLatest'), n = document.getElementById('chatToLatestN');
  if (!b) return;
  const el = document.getElementById('chatMsgsEl');
  const far = !!chatActive && (!chatAtLatest || el.scrollHeight - el.scrollTop - el.clientHeight > 240);
  b.style.display = far ? 'flex' : 'none';
  n.textContent = chatNewWhileUp ? chatNewWhileUp + ' new' : '';
}

function chatOnScroll() {
  const el = document.getElementById('chatMsgsEl');
  const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
  chatStick = dist < 120;
  if (dist < 80) {
    if (!chatAtLatest) chatLoadNewer();
    else if (chatNewWhileUp) { chatNewWhileUp = 0; chatMarkRead(true); }
  }
  if (el.scrollTop < 60 && chatHasOlder) chatLoadOlder();
  chatUpdateToLatest();
}

// ---------- message menu (reply, react, copy, edit, unsend, save, report, block) ----------
function chatMenuEl() {
  let m = document.getElementById('chatMenu');
  if (!m) { m = document.createElement('div'); m.id = 'chatMenu'; m.className = 'chat-menu'; document.body.appendChild(m); }
  return m;
}
function chatMenuClose() {
  const m = document.getElementById('chatMenu');
  if (m) m.style.display = 'none';
}
function chatShowMenu(anchor, items, mid) {
  chatMenuItems = items; chatMenuMid = mid || null;
  const m = chatMenuEl();
  let h = '';
  if (mid) h += '<div class="chat-menu-react">' + CHAT_QUICK.map(e => `<button data-e="${e}" onclick="chatMenuReact(this)">${e}</button>`).join('') + '</div>';
  items.forEach((it, i) => { h += `<button class="chat-menu-it${it.d ? ' danger' : ''}" onclick="chatMenuPick(${i})">${esc(it.t)}</button>`; });
  if (!h) return;
  m.innerHTML = h; m.style.display = 'block'; m.style.left = '0px'; m.style.top = '0px';
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  const x = Math.min(Math.max(8, r.right - mw), window.innerWidth - mw - 8);
  let y = r.bottom + 4;
  if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 4);
  m.style.left = x + 'px'; m.style.top = y + 'px';
}
function chatMenuPick(i) {
  const it = chatMenuItems[i];
  chatMenuClose();
  if (it && it.f) it.f();
}
function chatMenuReact(btn) {
  const mid = chatMenuMid;
  chatMenuClose();
  if (mid) chatReact(mid, btn.dataset.e);
}
function chatMsgMenu(ev, id) {
  ev.stopPropagation();
  const m = chatMsgById(id);
  if (!m || !chatActive) return;
  const member = chatIsMember(chatActive), mine = member && m.sender_id === currentUser.id, del = !!m.deleted_at;
  if (del || chatIsThemeMsg(m)) return;
  const items = [];
  if (member) items.push({ t: 'Reply', f: () => chatStartReply(id) });
  if (m.body) items.push({ t: 'Copy text', f: () => navigator.clipboard.writeText(m.body).then(() => showToast('Copied!')) });
  if (m.card && member) items.push({ t: chatSavedCards.has(id) ? 'Saved to your vault' : 'Save section to my vault', f: () => chatSaveCard(id) });
  if (mine) {
    items.push({ t: 'Edit', f: () => chatStartEdit(id) });
    items.push({ t: 'Unsend', d: true, f: () => chatUnsend(id) });
  } else if (member) {
    items.push({ t: 'Report message', d: true, f: () => chatReportOpen(id) });
    if (chatActive._kind === 'group') items.push({ t: 'Block ' + chatNm(m.sender_id), d: true, f: () => chatToggleBlock(m.sender_id) });
  }
  chatShowMenu(ev.currentTarget, items, member ? id : null);
}

// ---------- reply + edit ----------
function chatStartReply(id) {
  const m = chatMsgById(id);
  if (!m) return;
  chatEditing = null;
  chatReply = { id, name: chatNm(m.sender_id), snip: chatSnippet(m) };
  chatRenderBanner();
  document.getElementById('chatInput').focus();
}
function chatStartEdit(id) {
  const m = chatMsgById(id);
  if (!m || m.deleted_at) return;
  chatReply = null;
  chatEditing = { id };
  const ta = document.getElementById('chatInput');
  ta.value = m.body || ''; chatAutoGrow();
  chatRenderBanner();
  ta.focus();
}
function chatCancelMode() {
  if (chatEditing) { document.getElementById('chatInput').value = ''; chatAutoGrow(); }
  chatEditing = null; chatReply = null;
  chatRenderBanner();
}
function chatRenderBanner() {
  const b = document.getElementById('chatBanner'), btn = document.getElementById('chatSendBtn');
  if (!b) return;
  if (chatEditing) {
    const m = chatMsgById(chatEditing.id);
    b.innerHTML = `<div><b>Editing message</b><span>${esc(chatSnippet(m))}</span></div><button class="phi-btn" onclick="chatCancelMode()">Cancel</button>`;
    b.style.display = 'flex';
  } else if (chatReply) {
    b.innerHTML = `<div><b>Replying to ${esc(chatReply.name)}</b><span>${esc(chatReply.snip)}</span></div><button class="phi-btn" onclick="chatCancelMode()"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M18 6 6 18M6 6l12 12"/></svg></button>`;
    b.style.display = 'flex';
  } else { b.style.display = 'none'; b.innerHTML = ''; }
  if (btn) { btn.innerHTML = chatEditing ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : CHAT_SEND_SVG; btn.title = chatEditing ? 'Save' : 'Send'; }
}

async function chatSaveEdit() {
  if (!chatEditing || chatSending) return;
  const ta = document.getElementById('chatInput');
  const body = ta.value.trim();
  if (body.startsWith(CT_PREFIX)) { showToast('This text is reserved for the system', 'warn'); return; }
  const id = chatEditing.id, m = chatMsgById(id);
  if (!m) return;
  if (body === (m.body || '')) { chatCancelMode(); return; }
  chatSending = true;
  const { error } = await sb.rpc('chat_edit', { p_mid: id, p_body: body, p_scope: chatActive._kind === 'group' ? 'group' : 'dm' });
  chatSending = false;
  if (error) { showToast('Edit error: ' + error.message, 'error'); return; }
  m.body = body; m.edited_at = new Date().toISOString();
  ta.value = ''; chatAutoGrow();
  chatEditing = null; chatRenderBanner();
  await chatLoadHist();
  chatRenderThread();
  showToast('Message edited');
}

// ---------- send ----------
// ---------- Chat theme: one shared theme per one-to-one chat ----------
const CT_PREFIX = '@@theme@@';
const CT_COLORS = [
  { k: 'blue',   n: 'Blue',   l: '#2158d6', d: '#1c46ad' },
  { k: 'green',  n: 'Green',  l: '#15803d', d: '#166534' },
  { k: 'teal',   n: 'Teal',   l: '#0f766e', d: '#115e59' },
  { k: 'purple', n: 'Purple', l: '#7c3aed', d: '#6d28d9' },
  { k: 'pink',   n: 'Pink',   l: '#db2777', d: '#be185d' },
  { k: 'orange', n: 'Orange', l: '#c2410c', d: '#9a3412' },
  { k: 'red',    n: 'Red',    l: '#b91c1c', d: '#991b1b' },
  { k: 'slate',  n: 'Slate',  l: '#475569', d: '#334155' }
];
const CT_WALLS = [
  { k: 'default', n: 'Dots',     c: 'var(--bg)', i: 'radial-gradient(color-mix(in srgb,var(--text) 7%,transparent) 1px,transparent 1.3px)', s: '22px 22px' },
  { k: 'plain',   n: 'Plain',    c: 'var(--bg)', i: 'none', s: 'auto' },
  { k: 'ocean',   n: 'Ocean',    c: 'color-mix(in srgb,#0ea5e9 12%,var(--bg))', i: 'linear-gradient(160deg,color-mix(in srgb,#0ea5e9 24%,transparent),transparent 65%)', s: 'auto' },
  { k: 'forest',  n: 'Forest',   c: 'color-mix(in srgb,#16a34a 12%,var(--bg))', i: 'linear-gradient(160deg,color-mix(in srgb,#16a34a 24%,transparent),transparent 65%)', s: 'auto' },
  { k: 'sunset',  n: 'Sunset',   c: 'var(--bg)', i: 'linear-gradient(135deg,color-mix(in srgb,#f97316 26%,transparent),color-mix(in srgb,#ec4899 24%,transparent))', s: 'auto' },
  { k: 'dusk',    n: 'Dusk',     c: 'var(--bg)', i: 'linear-gradient(135deg,color-mix(in srgb,#6366f1 26%,transparent),color-mix(in srgb,#a855f7 24%,transparent))', s: 'auto' },
  { k: 'rose',    n: 'Rose',     c: 'color-mix(in srgb,#f43f5e 11%,var(--bg))', i: 'linear-gradient(160deg,color-mix(in srgb,#f43f5e 22%,transparent),transparent 65%)', s: 'auto' },
  { k: 'sand',    n: 'Sand',     c: 'color-mix(in srgb,#d6a35c 16%,var(--bg))', i: 'none', s: 'auto' },
  { k: 'grid',    n: 'Grid',     c: 'var(--bg)', i: 'linear-gradient(color-mix(in srgb,var(--text) 6%,transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in srgb,var(--text) 6%,transparent) 1px,transparent 1px)', s: '26px 26px' },
  { k: 'stripes', n: 'Stripes',  c: 'var(--bg)', i: 'repeating-linear-gradient(45deg,color-mix(in srgb,var(--text) 5%,transparent) 0 2px,transparent 2px 14px)', s: 'auto' }
];
let chatThemeCur = { c: 'blue', w: 'default', img: null, def: true };
let chatDefTheme = { c: 'blue', w: 'default', img: null };     // set by a full admin, stored in app_settings
let chatDefDraft = { c: 'blue', w: 'default', blob: null, url: '' }, chatDefDirty = false;
let cdCurUrl = '', cdCurPath = '';
let chatThemeUrl = '';
let ctDraft = { c: 'blue', w: 'default', blob: null, url: '' };
const CT_DIM = 'linear-gradient(color-mix(in srgb,var(--bg) 30%,transparent),color-mix(in srgb,var(--bg) 30%,transparent))';
function ctColor(k){ return CT_COLORS.find(x => x.k === k) || CT_COLORS[0]; }
function ctWall(k){ return CT_WALLS.find(x => x.k === k) || CT_WALLS[0]; }
function ctWallStyle(w){ return 'background-color:' + w.c + ';background-image:' + w.i + ';background-size:' + w.s; }
function ctPhotoStyle(url){ return 'background-image:' + CT_DIM + ',url("' + url + '");background-size:100% 100%,cover;background-position:center;background-repeat:no-repeat'; }
function ctSafeUrl(u){ return typeof u === 'string' && /^(https:|blob:)/.test(u) && !/["'()\s]/.test(u); }
async function ctSignedUrl(path){
  const c = chatImgCache[path];
  if (c && Date.now() - c.t < 50 * 60 * 1000) return c.u;
  const { data } = await sb.storage.from('chat-images').createSignedUrl(path, 3600);
  if (data && data.signedUrl) { chatImgCache[path] = { u: data.signedUrl, t: Date.now() }; return data.signedUrl; }
  return '';
}
function chatIsThemeMsg(m){ return !!m && typeof m.body === 'string' && m.body.startsWith(CT_PREFIX); }
function chatThemeLineHtml(m){
  const who = (m.sender_id === currentUser.id) ? 'You' : chatNm(m.sender_id);
  let reset = false;
  try { reset = !!JSON.parse(m.body.slice(CT_PREFIX.length)).r; } catch (e) {}
  return '<div class="chat-sys" id="cm_' + m.id + '"><span>' + esc(who) + (reset ? ' reset the chat theme' : ' changed the chat theme') + '</span></div>';
}
function chatThemeApply(t){
  // No theme row (or a plain blue/dots row, which is what "reset" gives) means: follow the admin default
  const unset = !t || (t.c === 'blue' && (!t.w || t.w === 'default') && !t.img);
  const src = unset ? chatDefTheme : t;
  const col = ctColor(src && src.c);
  const photo = (src && src.w === 'custom' && src.img) ? src.img : null;
  const custom = !!photo;
  const wall = ctWall(custom ? 'plain' : (src && src.w));
  chatThemeCur = { c: col.k, w: custom ? 'custom' : wall.k, img: custom ? photo : null, def: unset };
  chatThemeUrl = '';
  const el = document.getElementById('chatMsgsEl'); if (!el) return;
  el.style.setProperty('--ct-mine', col.l);
  el.style.setProperty('--ct-mine-d', col.d);
  el.style.setProperty('--cw-color', wall.c);
  el.style.setProperty('--cw-img', wall.i);
  el.style.setProperty('--cw-size', wall.s);
  el.style.setProperty('--cw-pos', '0 0');
  el.style.setProperty('--cw-rep', 'repeat');
  if (custom) {
    const path = photo;
    ctSignedUrl(path).then(u => {
      if (!ctSafeUrl(u) || chatThemeCur.img !== path) return;
      chatThemeUrl = u;
      el.style.setProperty('--cw-img', CT_DIM + ',url("' + u + '")');
      el.style.setProperty('--cw-size', '100% 100%,cover');
      el.style.setProperty('--cw-pos', 'center');
      el.style.setProperty('--cw-rep', 'no-repeat');
    }).catch(() => {});
  }
}
async function chatThemeLoad(cid, tok){
  const c = chatActive;
  if (!c || c.id !== cid || c._kind !== 'dm') return;
  const { data } = await sb.from('chat_themes').select('color,wall,wall_image').eq('conversation_id', cid).maybeSingle();
  if (!chatActive || chatActive.id !== cid) return;
  if (tok !== undefined && tok !== chatOpenTok) return;
  chatThemeApply(data ? { c: data.color, w: data.wall, img: data.wall_image } : null);
}
function chatThemeOpen(){
  if (!chatActive || chatActive._kind !== 'dm' || !chatIsMember(chatActive)) return;
  if (ctDraft.url) { try { URL.revokeObjectURL(ctDraft.url); } catch (e) {} }
  ctDraft = { c: chatThemeCur.c, w: chatThemeCur.w, blob: null, url: '' };
  ctRender();
  show('chatThemeModal');
}
function ctPick(kind, k){ ctDraft[kind] = k; ctRender(); }
async function ctPickFile(e){
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (!f.type || !f.type.startsWith('image/')) { showToast('Please choose an image file', 'error'); return; }
  try {
    let blob = await chatShrink(f, 1600, 0.8);
    if (blob.size > 1.5 * 1024 * 1024) blob = await chatShrink(f, 1200, 0.65);
    if (blob.size > CHAT_IMG_MAX) throw new Error('Image is too large');
    if (ctDraft.url) { try { URL.revokeObjectURL(ctDraft.url); } catch (x) {} }
    ctDraft.blob = blob; ctDraft.url = URL.createObjectURL(blob); ctDraft.w = 'custom';
    ctRender();
  } catch (err) { showToast(err.message || 'Could not use this image', 'error'); }
}
function ctRender(){
  document.getElementById('ctSwatches').innerHTML = CT_COLORS.map(c =>
    `<button type="button" class="${c.k === ctDraft.c ? 'on' : ''}" style="background:${c.l}" title="${c.n}" aria-label="${c.n}" onclick="ctPick('c','${c.k}')"></button>`).join('');
  const photoUrl = ctDraft.url || chatThemeUrl;
  const hasPhoto = ctSafeUrl(photoUrl);
  let tiles = `<button type="button" class="ct-wall ct-up" onclick="document.getElementById('ctFile').click()"><span><i class="ti ti-photo-up"></i> Upload photo</span></button>`;
  if (hasPhoto) tiles += `<button type="button" class="ct-wall${ctDraft.w === 'custom' ? ' on' : ''}" style="${esc(ctPhotoStyle(photoUrl))}" onclick="ctPick('w','custom')">${chatThemeCur.def && !ctDraft.url ? 'Default photo' : 'Your photo'}</button>`;
  tiles += CT_WALLS.map(w =>
    `<button type="button" class="ct-wall${w.k === ctDraft.w ? ' on' : ''}" style="${esc(ctWallStyle(w))}" onclick="ctPick('w','${w.k}')">${esc(w.n)}</button>`).join('');
  document.getElementById('ctWalls').innerHTML = tiles;
  const prev = document.getElementById('ctPrev'), col = ctColor(ctDraft.c);
  if (ctDraft.w === 'custom' && hasPhoto) prev.setAttribute('style', ctPhotoStyle(photoUrl));
  else prev.setAttribute('style', ctWallStyle(ctWall(ctDraft.w === 'custom' ? 'plain' : ctDraft.w)));
  prev.style.setProperty('--ct-mine', col.l);
  prev.style.setProperty('--ct-mine-d', col.d);
}
async function chatThemeSave(reset){
  if (!chatActive || chatActive._kind !== 'dm' || !chatIsMember(chatActive)) return;
  const t = reset ? { c: 'blue', w: 'default' } : { c: ctDraft.c, w: ctDraft.w };
  if (t.c === chatThemeCur.c && t.w === chatThemeCur.w && !(!reset && t.w === 'custom' && ctDraft.blob)) { closeModal('chatThemeModal'); return; }
  let blob = (!reset && t.w === 'custom') ? ctDraft.blob : null;
  if (!reset && t.w === 'custom' && !blob && chatThemeCur.def && chatThemeCur.img) {
    // the photo belongs to the admin default: make a private copy for this chat instead of pointing at it
    try { const u = chatThemeUrl || await ctSignedUrl(chatThemeCur.img); blob = await (await fetch(u)).blob(); }
    catch (err) { showToast('Could not copy the default photo', 'error'); return; }
  }
  const newPhoto = !!blob;
  let imgPath = null;
  if (!reset && t.w === 'custom') {
    if (newPhoto) {
      setBtn('chatThemeBtn', true, 'Uploading...');
      try { imgPath = await chatUpload(chatActive.id, blob, 'jpg'); }
      catch (err) { setBtn('chatThemeBtn', false, 'Apply'); showToast('Upload error: ' + (err.message || 'failed'), 'error'); return; }
    } else imgPath = chatThemeCur.img;
    if (!imgPath) { showToast('Choose a photo first', 'warn'); return; }
  }
  setBtn('chatThemeBtn', true, 'Applying...');
  const { error } = await sb.rpc('chat_set_theme', { p_cid: chatActive.id, p_color: t.c, p_wall: t.w, p_reset: !!reset, p_image: imgPath });
  setBtn('chatThemeBtn', false, 'Apply');
  if (error) {
    if (newPhoto && imgPath) { try { sb.storage.from('chat-images').remove([imgPath]); } catch (e) {} }
    showToast('Theme error: ' + error.message, 'error');
    return;
  }
  const old = chatThemeCur.def ? null : chatThemeCur.img;
  if (old && old !== imgPath && !String(old).startsWith('defaults/')) { try { sb.storage.from('chat-images').remove([old]); } catch (e) {} }
  closeModal('chatThemeModal');
  chatThemeApply({ c: t.c, w: t.w, img: imgPath });
  showToast(reset ? 'Chat theme reset' : 'Chat theme updated');
}

// ---------- Chat default theme (full admin only, applies to every chat without its own theme) ----------
async function chatDefLoad(){
  try {
    const { data, error } = await sb.from('app_settings').select('value').eq('key', 'chat_default_theme').maybeSingle();
    if (error) return;   // keep the previous default on a read error
    const val = (data && data.value) || {};
    const img = (typeof val.img === 'string' && /^defaults\/[\w.\-]+$/.test(val.img)) ? val.img : null;
    const isPhoto = val.w === 'custom' && !!img;
    const next = { c: ctColor(val.c).k, w: val.w === 'custom' ? (isPhoto ? 'custom' : 'default') : ctWall(val.w).k, img: isPhoto ? img : null };
    const changed = next.c !== chatDefTheme.c || next.w !== chatDefTheme.w || (next.img || '') !== (chatDefTheme.img || '');
    chatDefTheme = next;
    if (!chatDefDirty) { cdDraftReset(); if (document.getElementById('cdWalls')) cdRender(); }
    if (changed && chatActive && chatThemeCur.def) chatThemeApply(null);
  } catch (e) {}
}
function cdDraftReset(){
  if (chatDefDraft.url) { try { URL.revokeObjectURL(chatDefDraft.url); } catch (e) {} }
  chatDefDraft = { c: chatDefTheme.c, w: chatDefTheme.w, blob: null, url: '' };
}
function cdRender(){
  const sw = document.getElementById('cdSwatches'), wl = document.getElementById('cdWalls'), pv = document.getElementById('cdPrev');
  if (!sw || !wl || !pv) return;
  sw.innerHTML = CT_COLORS.map(c =>
    `<button type="button" class="${c.k === chatDefDraft.c ? 'on' : ''}" style="background:${c.l}" title="${c.n}" aria-label="${c.n}" onclick="cdPick('c','${c.k}')"></button>`).join('');
  let photoUrl = chatDefDraft.url || '';
  if (!photoUrl && chatDefTheme.img) {
    if (cdCurPath === chatDefTheme.img && cdCurUrl) photoUrl = cdCurUrl;
    else if (cdCurPath !== chatDefTheme.img) {
      cdCurPath = chatDefTheme.img; cdCurUrl = '';
      ctSignedUrl(cdCurPath).then(u => { if (cdCurPath === chatDefTheme.img && ctSafeUrl(u)) { cdCurUrl = u; cdRender(); } }).catch(() => {});
    }
  }
  const hasPhoto = ctSafeUrl(photoUrl);
  let tiles = `<button type="button" class="ct-wall ct-up" onclick="document.getElementById('cdFile').click()"><span><i class="ti ti-photo-up"></i> Upload photo</span></button>`;
  if (hasPhoto) tiles += `<button type="button" class="ct-wall${chatDefDraft.w === 'custom' ? ' on' : ''}" style="${esc(ctPhotoStyle(photoUrl))}" onclick="cdPick('w','custom')">Photo</button>`;
  tiles += CT_WALLS.map(w =>
    `<button type="button" class="ct-wall${w.k === chatDefDraft.w ? ' on' : ''}" style="${esc(ctWallStyle(w))}" onclick="cdPick('w','${w.k}')">${esc(w.n)}</button>`).join('');
  wl.innerHTML = tiles;
  const col = ctColor(chatDefDraft.c);
  if (chatDefDraft.w === 'custom' && hasPhoto) pv.setAttribute('style', ctPhotoStyle(photoUrl));
  else pv.setAttribute('style', ctWallStyle(ctWall(chatDefDraft.w === 'custom' ? 'plain' : chatDefDraft.w)));
  pv.style.setProperty('--ct-mine', col.l);
  pv.style.setProperty('--ct-mine-d', col.d);
}
function cdPick(kind, k){ chatDefDraft[kind] = k; chatDefDirty = true; cdRender(); }
async function cdPickFile(e){
  const f = e.target.files[0]; e.target.value = '';
  if (!f || !can('full_admin')) return;
  if (!f.type || !f.type.startsWith('image/')) { showToast('Please choose an image file', 'error'); return; }
  try {
    let blob = await chatShrink(f, 1600, 0.8);
    if (blob.size > 1.5 * 1024 * 1024) blob = await chatShrink(f, 1200, 0.65);
    if (blob.size > CHAT_IMG_MAX) throw new Error('Image is too large');
    if (chatDefDraft.url) { try { URL.revokeObjectURL(chatDefDraft.url); } catch (x) {} }
    chatDefDraft.blob = blob; chatDefDraft.url = URL.createObjectURL(blob); chatDefDraft.w = 'custom'; chatDefDirty = true;
    cdRender();
  } catch (err) { showToast(err.message || 'Could not use this image', 'error'); }
}
async function chatDefSave(reset){
  if (!can('full_admin')) { showToast('Only a full admin can change the default chat background', 'warn'); return; }
  if (!reset && chatDefDraft.w === 'custom' && !chatDefDraft.blob && !chatDefTheme.img) { showToast('Choose a photo first', 'warn'); return; }
  if (!confirm(reset ? 'Go back to the original blue + dots background for every chat that has no theme of its own?' : 'Use this as the default background for every chat that has no theme of its own?')) return;
  setBtn('cdBtn', true, 'Saving...');
  const oldImg = chatDefTheme.img;
  let val, uploaded = null;
  if (reset) val = { c: 'blue', w: 'default' };
  else if (chatDefDraft.w === 'custom') {
    let path = oldImg;
    if (chatDefDraft.blob) {
      try { path = uploaded = await chatUpload('defaults', chatDefDraft.blob, 'jpg'); }
      catch (err) { setBtn('cdBtn', false, 'Save for everyone'); showToast('Upload error: ' + (err.message || 'failed'), 'error'); return; }
    }
    val = { c: chatDefDraft.c, w: 'custom', img: path };
  } else val = { c: chatDefDraft.c, w: chatDefDraft.w };
  const { error } = await sb.from('app_settings').upsert({ key: 'chat_default_theme', value: val, updated_by: currentUser.id, updated_at: new Date().toISOString() });
  setBtn('cdBtn', false, 'Save for everyone');
  if (error) {
    if (uploaded) { try { sb.storage.from('chat-images').remove([uploaded]); } catch (e) {} }
    showToast(lvDbErr(error), 'error');
    return;
  }
  // the old default photo is not used by anything else (chats make their own copy), so free the storage
  if (oldImg && oldImg !== val.img) { try { sb.storage.from('chat-images').remove([oldImg]); } catch (e) {} }
  chatDefTheme = { c: val.c, w: val.w, img: val.img || null };
  chatDefDirty = false; cdDraftReset(); cdRender();
  if (chatActive && chatThemeCur.def) chatThemeApply(null);
  lvAudit('chat_default_theme', null, null, (val.w === 'custom' ? 'Photo' : ctWall(val.w).n) + ' / ' + ctColor(val.c).n);
  showToast(reset ? 'Default chat background reset' : 'Default chat background saved for everyone');
}

async function chatSend() {
  if (!chatActive || !chatIsMember(chatActive) || chatSending) return;
  if (chatEditing) return chatSaveEdit();
  const ta = document.getElementById('chatInput');
  const body = ta.value.trim();
  if (body.startsWith(CT_PREFIX)) { showToast('This text is reserved for the system', 'warn'); return; }
  if (!body && !chatAttach && !chatImage && !chatCard) return;
  const conv = chatActive, btn = document.getElementById('chatSendBtn');
  chatSending = true; btn.disabled = true;
  let imgPath = null, card = null;
  try {
    if (chatImage) imgPath = await chatUpload(conv.id, chatImage.blob, chatImage.ext);
    if (chatCard) card = await chatBuildCard(conv.id, chatCard);
  } catch (e) {
    chatSending = false; btn.disabled = false;
    if (imgPath) sb.storage.from('chat-images').remove([imgPath]);
    showToast('Upload error: ' + (e.message || e), 'error');
    return;
  }
  const row = {
    conversation_id: conv.id, sender_id: currentUser.id, body,
    attachment_name: chatAttach ? chatAttach.name : null,
    attachment_code: chatAttach ? chatAttach.code : null,
    reply_to: chatReply ? chatReply.id : null,
    image_path: imgPath, image_name: chatImage ? chatImage.name : null,
    card
  };
  const { data, error } = await sb.from(chatTable(conv)).insert(row).select().single();
  chatSending = false; btn.disabled = false;
  if (error) {
    const dead = [imgPath, card && card.thumb].filter(Boolean);
    if (dead.length) sb.storage.from('chat-images').remove(dead);
    showToast('Send error: ' + error.message, 'error');
    return;
  }
  ta.value = ''; chatAutoGrow();
  chatAttach = null; chatCard = null; chatReply = null; chatClearImage();
  chatRenderAttach(); chatRenderBanner();
  document.getElementById('chatEmoji').style.display = 'none';
  conv.last_preview = (body || chatSnippet(data)).slice(0, 80);
  conv.last_message_at = data.created_at;
  if (conv._kind === 'dm') { conv['hidden_a'] = false; conv['hidden_b'] = false; }
  chatConvs.sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
  chatGroups.sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
  if (chatActive && chatActive.id === conv.id) {
    if (!chatAtLatest) { await chatLoadLatest(chatOpenTok, false); }
    else if (!chatMsgs.some(x => x.id === data.id)) chatMsgs.push(data);
    chatNewWhileUp = 0;
    chatRenderThread({ bottom: true });
  }
  chatRenderList();
}

async function chatUnsend(id) {
  if (!confirm('Unsend this message? It will be removed for everyone in this chat.')) return;
  const isG = chatActive._kind === 'group';
  const { error } = await sb.rpc(isG ? 'chat_group_unsend' : 'chat_dm_unsend', { p_mid: id });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  const m = chatMsgById(id);
  if (m) {
    m.deleted_at = new Date().toISOString(); m.body = ''; m.attachment_name = null; m.attachment_code = null;
    m.image_path = null; m.image_name = null; m.card = null;
  }
  await chatLoadHist();
  chatRenderThread(); chatRefresh();
  showToast('Message unsent');
}

async function chatDeleteChat() {
  if (!chatActive || chatActive._kind !== 'dm' || !chatMember(chatActive)) return;
  if (!confirm('Delete this chat from your side? The other person keeps their copy. If they message you again, only new messages will appear.')) return;
  const { error } = await sb.rpc('chat_clear', { cid: chatActive.id });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  chatActive = null; chatMsgs = [];
  chatBack();
  await chatRefresh();
  chatRenderThread();
  showToast('Chat deleted', 'error');
}

async function chatAdminDelete() {
  if (!can('delete_conversations') || !chatActive || chatActive._kind !== 'dm') return;
  if (!confirm('Permanently delete this whole conversation for BOTH users? This cannot be undone.')) return;
  const { error } = await sb.from('chat_conversations').delete().eq('id', chatActive.id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  lvAudit('conversation_deleted', null, null, chatTitle(chatActive));
  chatActive = null; chatMsgs = []; chatBack();
  await chatRefresh(); chatRenderThread();
  showToast('Conversation deleted', 'error');
}

// ---------- realtime handlers ----------
async function chatOnNew(m, kind) {
  const act = !!chatActive && chatActive._kind === kind && m.conversation_id === chatActive.id;
  const isTheme = chatIsThemeMsg(m);
  if (isTheme && act && kind === 'dm') chatThemeLoad(m.conversation_id);
  const fromMe = m.sender_id === currentUser.id;
  const hiddenSender = !fromMe && chatBlocked.has(m.sender_id);
  if (act && !chatMsgs.some(x => x.id === m.id)) {
    if (chatAtLatest) {
      const near = chatNearBottom();
      chatMsgs.push(m);
      await chatEnsureReply([m]);
      chatRenderThread({ bottom: near || fromMe });
      if (!near && !fromMe && !hiddenSender) { chatNewWhileUp++; chatUpdateToLatest(); }
    } else if (!fromMe && !hiddenSender) { chatNewWhileUp++; chatUpdateToLatest(); }
  }
  if (act && !hiddenSender && chatIsMember(chatActive) && chatAtLatest && chatNearBottom()) await chatMarkRead(true);
  await chatRefresh();
  const c = (kind === 'group' ? chatGroups : chatConvs).find(x => x.id === m.conversation_id);
  const viewing = chatIsOpen() && act;
  if (c && chatIsMember(c) && !fromMe && !hiddenSender && !isTheme && !chatMuted.has(c.id)) {
    const who = kind === 'group' ? chatNm(m.sender_id) + ' in ' + c.name : chatNm(m.sender_id);
    if (!viewing) showToast('New message from ' + who, 'warn');
    lvNotify('New message from ' + who, '');
  }
}

async function chatOnUpdate(m, kind) {
  if (chatActive && chatActive._kind === kind && m.conversation_id === chatActive.id) {
    const x = chatMsgById(m.id);
    if (x) {
      Object.assign(x, m);
      if ((m.deleted_at || m.edited_at) && can('view_unsent')) await chatLoadHist();
      chatRenderThread();
    }
  }
  chatRefresh();
}

function chatOnReact(type, r) {
  if (!chatActive || !r || !r.message_id) return;
  if (type === 'add') {
    if (r.conversation_id !== chatActive.id) return;
    if (!chatReactAdd(r)) return;
  } else if (!chatReactDel(r)) return;
  chatRenderThread();
}

// ---------- reactions ----------
function chatReactAdd(r) {
  const o = chatReacts[r.message_id] = chatReacts[r.message_id] || {};
  const a = o[r.emoji] = o[r.emoji] || [];
  if (a.includes(r.user_id)) return false;
  a.push(r.user_id);
  return true;
}
function chatReactDel(r) {
  const o = chatReacts[r.message_id];
  if (!o || !o[r.emoji]) return false;
  const i = o[r.emoji].indexOf(r.user_id);
  if (i < 0) return false;
  o[r.emoji].splice(i, 1);
  if (!o[r.emoji].length) delete o[r.emoji];
  if (!Object.keys(o).length) delete chatReacts[r.message_id];
  return true;
}
function chatReactEl(btn) { chatReact(btn.dataset.m, btn.dataset.e); }
async function chatReact(mid, emoji) {
  if (!chatActive || !chatIsMember(chatActive)) return;
  const me = currentUser.id;
  const have = ((chatReacts[mid] || {})[emoji] || []).includes(me);
  const r = { message_id: mid, user_id: me, emoji };
  if (have) {
    chatReactDel(r); chatRenderThread();
    const { error } = await sb.from('chat_reactions').delete().eq('message_id', mid).eq('user_id', me).eq('emoji', emoji);
    if (error) { chatReactAdd(r); chatRenderThread(); showToast('Error: ' + error.message, 'error'); }
  } else {
    chatReactAdd(r); chatRenderThread();
    const { error } = await sb.from('chat_reactions').insert({ message_id: mid, conversation_id: chatActive.id, user_id: me, emoji });
    if (error) { chatReactDel(r); chatRenderThread(); showToast('Error: ' + error.message, 'error'); }
  }
}

// ---------- block + report ----------
async function chatToggleBlock(uid) {
  if (!uid || uid === currentUser.id) return;
  const nm = chatNm(uid);
  if (chatBlocked.has(uid)) {
    const { error } = await sb.from('chat_blocks').delete().eq('blocker_id', currentUser.id).eq('blocked_id', uid);
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
    chatBlocked.delete(uid);
    showToast(nm + ' unblocked');
  } else {
    if (!confirm('Block ' + nm + '? Their messages will be hidden for you and you will get no notifications from them. They are not told.')) return;
    const { error } = await sb.from('chat_blocks').insert({ blocker_id: currentUser.id, blocked_id: uid });
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
    chatBlocked.add(uid);
    showToast(nm + ' blocked', 'warn');
  }
  await chatRefresh();
  chatRenderThread();
  if (document.getElementById('chatGroupModal').style.display === 'flex' && chatGMode === 'info') chatGroupRender();
}

function chatReportOpen(mid) {
  const m = chatMsgById(mid);
  if (!m) return;
  window._reportMid = mid;
  document.getElementById('chatReportSnip').textContent = chatNm(m.sender_id) + ': ' + chatSnippet(m);
  document.getElementById('chatReportReason').selectedIndex = 0;
  document.getElementById('chatReportDetails').value = '';
  setBtn('chatReportBtn', false, 'Send Report');
  show('chatReportModal');
}
async function chatReportSend() {
  const mid = window._reportMid;
  if (!mid || !chatActive) return;
  setBtn('chatReportBtn', true, 'Sending...');
  const { error } = await sb.rpc('chat_report_message', {
    p_mid: mid, p_scope: chatActive._kind === 'group' ? 'group' : 'dm',
    p_reason: v('chatReportReason'), p_details: v('chatReportDetails').trim()
  });
  setBtn('chatReportBtn', false, 'Send Report');
  if (error) { showToast('Report error: ' + error.message, 'error'); return; }
  closeModal('chatReportModal');
  showToast('Report sent to the admins');
}

// ---------- search (in this chat + across all chats) ----------
async function chatSearchQuery(q, table, ids) {
  const pat = '"%' + q.replace(/[\\%_]/g, '\\$&').replace(/[\\"]/g, '\\$&') + '%"';
  const cols = 'id,conversation_id,sender_id,body,attachment_name,attachment_code,card,created_at,deleted_at';
  const run = filt => sb.from(table).select(cols).in('conversation_id', ids).is('deleted_at', null).or(filt)
    .order('created_at', { ascending: false }).limit(25);
  const base = 'body.ilike.' + pat + ',attachment_name.ilike.' + pat + ',attachment_code.ilike.' + pat;
  let r = await run(base + ',card->>name.ilike.' + pat);
  if (r.error) r = await run(base);
  return r.error ? [] : (r.data || []);
}
function chatSnip(m, q) {
  const lq = q.toLowerCase();
  const line = String(m.attachment_code || '').split('\n').find(l => l.toLowerCase().includes(lq));
  const pick = [m.body, m.attachment_name, m.card && m.card.name, line];
  let t = pick.find(x => x && String(x).toLowerCase().includes(lq)) || m.body || m.attachment_name || '';
  t = String(t).replace(/\s+/g, ' ').trim();
  const i = t.toLowerCase().indexOf(lq);
  if (i > 60) t = '…' + t.slice(i - 40);
  t = t.slice(0, 160);
  const eq = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return esc(t).replace(new RegExp(eq, 'ig'), x => '<mark>' + x + '</mark>');
}

function chatToggleSearch() {
  if (!chatActive) return;
  const bar = document.getElementById('chatSearchBar');
  if (bar.style.display === 'flex') { chatCloseSearch(); return; }
  bar.style.display = 'flex';
  document.getElementById('chatSearchIn').focus();
}
function chatResetSearchUI() {
  const bar = document.getElementById('chatSearchBar'), res = document.getElementById('chatSearchRes');
  if (bar) bar.style.display = 'none';
  if (res) { res.style.display = 'none'; res.innerHTML = ''; }
  const i = document.getElementById('chatSearchIn'); if (i) i.value = '';
}
function chatCloseSearch() { chatResetSearchUI(); }
function chatSearchInput() {
  clearTimeout(chatSearchTimer);
  chatSearchTimer = setTimeout(chatSearchRun, 300);
}
async function chatSearchRun() {
  const q = document.getElementById('chatSearchIn').value.trim();
  const res = document.getElementById('chatSearchRes');
  if (!chatActive || q.length < 2) { res.style.display = 'none'; res.innerHTML = ''; return; }
  const c = chatActive;
  res.style.display = 'block'; res.innerHTML = '<div class="bin-empty">Searching...</div>';
  let rows = await chatSearchQuery(q, chatTable(c), [c.id]);
  if (!chatActive || chatActive.id !== c.id || document.getElementById('chatSearchIn').value.trim() !== q) return;
  const cl = chatCleared(c);
  rows = rows.filter(r => (!cl || r.created_at > cl) && (r.sender_id === currentUser.id || !chatBlocked.has(r.sender_id)));
  res.innerHTML = rows.length ? rows.map(r => `<div class="chat-sr" onclick="chatSearchPick('${r.id}')">
      <div class="chat-sr-top"><span>${esc(chatNm(r.sender_id))}</span><span>${esc(chatTime(r.created_at))}</span></div>
      <div class="chat-sr-snip">${chatSnip(r, q)}</div></div>`).join('') : '<div class="bin-empty">No messages found</div>';
}
function chatSearchPick(mid) {
  chatResetSearchUI();
  chatJumpTo(mid);
}

function chatSideClear() {
  chatSideQ = '';
  const i = document.getElementById('chatSideSearch'); if (i) i.value = '';
}
function chatSideSearchInput() {
  clearTimeout(chatSideTimer);
  chatSideQ = document.getElementById('chatSideSearch').value.trim();
  if (!chatSideQ) { chatRenderList(); return; }
  chatSideTimer = setTimeout(chatSideSearchRun, 300);
}
async function chatSideSearchRun() {
  const q = chatSideQ, el = document.getElementById('chatList');
  if (!q) return;
  const lq = q.toLowerCase();
  const chats = chatItems().filter(c => chatTitle(c).toLowerCase().includes(lq));
  let h = '';
  if (chats.length) {
    h += '<div class="chat-sr-head">Chats</div>' + chats.map(c => `<div class="chat-sr" onclick="chatSearchPickGlobal('${c._kind}','${c.id}','')">
      <div class="chat-sr-snip">${c._kind === 'group' ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg> ' : ''}<b>${esc(chatTitle(c))}</b></div></div>`).join('');
  }
  if (q.length < 2) { el.innerHTML = h || '<div class="bin-empty">Type at least 2 characters to search messages</div>'; return; }
  el.innerHTML = h + '<div class="chat-sr-head">Messages</div><div class="bin-empty">Searching...</div>';
  const myDm = chatConvs.filter(chatMember).map(c => c.id), myG = chatGroups.filter(chatGMember).map(g => g.id);
  const [a, b] = await Promise.all([
    myDm.length ? chatSearchQuery(q, 'chat_messages', myDm) : [],
    myG.length ? chatSearchQuery(q, 'chat_group_messages', myG) : []
  ]);
  if (q !== chatSideQ) return;
  const conv = (k, id) => (k === 'group' ? chatGroups : chatConvs).find(x => x.id === id);
  const rows = [...a.map(r => ({ ...r, _k: 'dm' })), ...b.map(r => ({ ...r, _k: 'group' }))]
    .filter(r => { const c = conv(r._k, r.conversation_id); const cl = c && chatCleared(c); return c && (!cl || r.created_at > cl) && (r.sender_id === currentUser.id || !chatBlocked.has(r.sender_id)); })
    .sort((x, y) => new Date(y.created_at) - new Date(x.created_at)).slice(0, 40);
  h += '<div class="chat-sr-head">Messages</div>' + (rows.length ? rows.map(r => `<div class="chat-sr" onclick="chatSearchPickGlobal('${r._k}','${r.conversation_id}','${r.id}')">
      <div class="chat-sr-top"><span>${r._k === 'group' ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg> ' : ''}${esc(chatTitle(conv(r._k, r.conversation_id)))} · ${esc(chatNm(r.sender_id))}</span><span>${esc(chatTime(r.created_at))}</span></div>
      <div class="chat-sr-snip">${chatSnip(r, q)}</div></div>`).join('') : '<div class="bin-empty">No messages found</div>');
  el.innerHTML = h;
}
function chatSearchPickGlobal(kind, cid, mid) {
  chatSetTab('mine');
  chatOpenConv(kind, cid, mid ? { jump: mid } : {});
}

// ---------- composer: emoji, files, images, code blocks, paste, drag and drop ----------
function chatToggleEmoji() {
  const e = document.getElementById('chatEmoji');
  e.style.display = e.style.display === 'grid' ? 'none' : 'grid';
}
function chatAddEmoji(e) {
  const ta = document.getElementById('chatInput');
  const s = ta.selectionStart ?? ta.value.length, en = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0, s) + e + ta.value.slice(en);
  ta.focus(); ta.selectionStart = ta.selectionEnd = s + e.length;
}
function chatAutoGrow() {
  const ta = document.getElementById('chatInput');
  if (!ta) return;
  ta.style.height = 'auto';
  const h = Math.min(ta.scrollHeight, 140);
  ta.style.height = h + 'px';
  ta.style.overflowY = ta.scrollHeight > 140 ? 'auto' : 'hidden';
}
function chatInsertText(txt, selStart, selEnd) {
  const ta = document.getElementById('chatInput');
  ta.focus();
  let ok = false;
  try { ok = document.execCommand('insertText', false, txt); } catch (e) {}
  if (!ok) { ta.setRangeText(txt, ta.selectionStart, ta.selectionEnd, 'end'); }
  if (selStart != null) {
    const base = ta.selectionStart - txt.length;
    ta.selectionStart = base + selStart; ta.selectionEnd = base + (selEnd != null ? selEnd : selStart);
  }
  chatAutoGrow();
}
function chatInsertCode() {
  if (!chatActive || !chatIsMember(chatActive)) return;
  chatInsertText('```\n\n```', 4, 4);
}

function chatPickFile(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (f) chatTakeFile(f);
}
function chatPickImageEv(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (f) chatTakeFile(f);
}
async function chatTakeFile(f) {
  if (!chatActive || !chatIsMember(chatActive)) return;
  if (chatEditing) { showToast('Finish editing first', 'warn'); return; }
  if (f.type && f.type.startsWith('image/')) {
    try {
      const p = await chatPrepImage(f);
      chatClearImage();
      chatImage = { ...p, url: URL.createObjectURL(p.blob) };
      chatRenderAttach();
    } catch (err) { showToast(err.message || 'Image error', 'error'); }
    return;
  }
  if (f.size > CHAT_MAX) { showToast('File too large (max 300 KB)', 'error'); return; }
  let txt = '';
  try { txt = await f.text(); } catch (e) { showToast('Could not read this file', 'error'); return; }
  if (txt.includes('\u0000')) { showToast('Only text / code files and images are supported', 'error'); return; }
  chatAttach = { name: f.name, code: txt }; chatRenderAttach();
}

function chatShrink(src, maxDim, quality) {
  return new Promise((resolve, reject) => {
    const isBlob = typeof src !== 'string';
    const url = isBlob ? URL.createObjectURL(src) : src;
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight;
      const k = Math.min(1, maxDim / Math.max(w, h));
      w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, w, h);
      cx.drawImage(img, 0, 0, w, h);
      if (isBlob) URL.revokeObjectURL(url);
      cv.toBlob(b => b ? resolve(b) : reject(new Error('Could not process this image')), 'image/jpeg', quality);
    };
    img.onerror = () => { if (isBlob) URL.revokeObjectURL(url); reject(new Error('Could not read this image')); };
    img.src = url;
  });
}
async function chatPrepImage(f) {
  const ext0 = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[f.type];
  if (!ext0) throw new Error('Only PNG, JPG, WEBP or GIF images are supported');
  let blob = f, ext = ext0;
  if (f.type !== 'image/gif' && f.size > 1.2 * 1024 * 1024) {
    blob = await chatShrink(f, 1600, 0.85); ext = 'jpg';
    if (blob.size > CHAT_IMG_MAX) blob = await chatShrink(f, 1200, 0.7);
  }
  if (blob.size > CHAT_IMG_MAX) throw new Error('Image is too large (max 3 MB)');
  const base = (f.name || 'image').replace(/\.\w+$/, '');
  return { blob, ext, name: base + '.' + ext };
}
async function chatUpload(convId, blob, ext) {
  const path = convId + '/' + chatUid() + '.' + ext;
  const { error } = await sb.storage.from('chat-images').upload(path, blob, { contentType: blob.type || 'image/jpeg', cacheControl: '3600', upsert: false });
  if (error) throw error;
  return path;
}
function chatClearImage() {
  if (chatImage && chatImage.url) { try { URL.revokeObjectURL(chatImage.url); } catch (e) {} }
  chatImage = null;
}
async function chatBuildCard(convId, pc) {
  const card = { name: pc.name, type: pc.type, description: String(pc.description || '').slice(0, 300), code: pc.code, css: pc.css || '', tags: pc.tags || '' };
  if (pc.imageData) {
    try {
      const src = pc.imageData.startsWith('data:') ? pc.imageData : await chatBlobToDataUrl(await (await fetch(pc.imageData)).blob());
      card.thumb = await chatUpload(convId, await chatShrink(src, 480, 0.8), 'jpg');
    } catch (e) {}
  }
  return card;
}

function chatRenderAttach() {
  const el = document.getElementById('chatAttachChip');
  if (!el) return;
  let h = '';
  if (chatCard) h += `<span class="vis-tag vis-public">Section</span><b style="font-size:13px">${esc(chatCard.name)}</b><button class="phi-btn" onclick="chatCard=null;chatRenderAttach()">Remove</button>`;
  if (chatAttach) h += `<span class="vis-tag vis-public">${esc(chatAttach.name)}</span><button class="phi-btn" onclick="chatAttach=null;chatRenderAttach()">Remove</button>`;
  if (chatImage) h += `<img class="chat-chip-thumb" src="${chatImage.url}" alt=""><span class="vis-tag vis-public">${esc(chatImage.name)}</span><button class="phi-btn" onclick="chatClearImage();chatRenderAttach()">Remove</button>`;
  el.innerHTML = h;
  el.style.display = h ? 'flex' : 'none';
}

function chatLooksLikeCode(t) {
  if (!t || t.includes('```')) return false;
  const lines = t.split('\n');
  if (lines.length < 5) return false;
  const tests = [/\{%|%\}|\{\{/, /<\/?[a-z][\w-]*[^>]*>/i, /[;{}]\s*$/m, /\b(function|const|let|var|return|class|import|export)\b/, /=>/, /^\s*[.#@]?[\w-]+[^{\n]*\{\s*$/m, /^\s{2,}\S/m];
  return tests.filter(r => r.test(t)).length >= 3;
}
function chatGuessLang(t) {
  if (/\{%|\{\{/.test(t)) return 'liquid';
  if (/<\/?[a-z][\w-]*[^>]*>/i.test(t)) return 'html';
  if (/^\s*[.#@]?[\w-]+[^{\n]*\{\s*$/m.test(t) && /:\s*[^;\n]+;/.test(t) && !/\b(function|const|let|var)\b/.test(t)) return 'css';
  return 'js';
}

function chatBind() {
  if (chatBound) return;
  chatBound = true;
  const ta = document.getElementById('chatInput');
  const main = document.getElementById('chatMain');
  ta.addEventListener('paste', e => {
    if (!chatActive || !chatIsMember(chatActive)) return;
    const cd = e.clipboardData; if (!cd) return;
    const img = [...(cd.files || [])].find(f => f.type.startsWith('image/'));
    if (img) { e.preventDefault(); chatTakeFile(img); return; }
    const txt = cd.getData('text');
    if (!chatEditing && chatLooksLikeCode(txt)) {
      e.preventDefault();
      chatInsertText('```' + chatGuessLang(txt) + '\n' + txt.replace(/\s+$/, '') + '\n```\n');
      showToast('Pasted as a code block');
    }
  });
  let dragDepth = 0;
  const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  main.addEventListener('dragenter', e => { if (!hasFiles(e) || !chatActive || !chatIsMember(chatActive)) return; e.preventDefault(); dragDepth++; main.classList.add('drag'); });
  main.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  main.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) main.classList.remove('drag'); });
  main.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); dragDepth = 0; main.classList.remove('drag');
    const f = e.dataTransfer.files[0];
    if (f) chatTakeFile(f);
  });
  document.addEventListener('click', e => {
    const m = document.getElementById('chatMenu');
    if (m && m.style.display === 'block' && !m.contains(e.target) && !(e.target.closest && e.target.closest('.chat-more'))) chatMenuClose();
  }, true);
  document.getElementById('chatMsgsEl').addEventListener('scroll', chatMenuClose, { passive: true });
  window.addEventListener('resize', chatMenuClose);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const stop = () => { e.stopImmediatePropagation(); e.preventDefault(); };
    const m = document.getElementById('chatMenu');
    if (m && m.style.display === 'block') { chatMenuClose(); stop(); return; }
    const lb = document.getElementById('chatLightbox');
    if (lb) { lb.remove(); stop(); return; }
    for (const id of ['chatThemeModal', 'chatReportModal', 'chatGroupModal']) {
      const x = document.getElementById(id);
      if (x && x.style.display === 'flex') { x.style.display = 'none'; stop(); return; }
    }
    if (chatIsOpen()) {
      const bar = document.getElementById('chatSearchBar');
      if (bar && bar.style.display === 'flex') { chatCloseSearch(); stop(); return; }
      if (chatEditing || chatReply) { chatCancelMode(); stop(); return; }
    }
  }, true);
}

// ---------- attachments and section cards ----------
function chatToggleCode(id) {
  const pre = document.getElementById('cc_' + id), m = chatMsgById(id);
  if (!pre || !m) return;
  if (pre.style.display === 'none') { pre.innerHTML = chatHL(m.attachment_code, chatExt(m.attachment_name)); pre.style.display = 'block'; }
  else pre.style.display = 'none';
}
function chatCopyCode(id) {
  const m = chatMsgById(id);
  if (m) navigator.clipboard.writeText(m.attachment_code || '').then(() => showToast('Code copied!'));
}
function chatSaveBlob(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text || ''], { type: 'text/plain' }));
  a.download = String(name || 'code.txt').replace(/[^\w.\-]/g, '_');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function chatDownload(id) {
  const m = chatMsgById(id);
  if (m) chatSaveBlob(m.attachment_code, m.attachment_name || 'code.txt');
}
function chatCardAct(id, act) {
  const m = chatMsgById(id), c = m && m.card;
  if (!c) return;
  const fileName = String(c.name || 'section').replace(/[^\w.\-]/g, '-').replace(/\.liquid$/i, '') + '.liquid';
  if (act === 'view') {
    const pre = document.getElementById('cd_' + id);
    if (!pre) return;
    if (pre.style.display === 'none') { pre.innerHTML = chatHL(c.code || '', 'liquid'); pre.style.display = 'block'; }
    else pre.style.display = 'none';
  } else if (act === 'copy') navigator.clipboard.writeText(c.code || '').then(() => showToast('Code copied!'));
  else if (act === 'css') navigator.clipboard.writeText(c.css || '').then(() => showToast('CSS copied!'));
  else if (act === 'download') chatSaveBlob(c.code, fileName);
}
function chatBlobToDataUrl(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}
async function chatSaveCard(id) {
  const m = chatMsgById(id), c = m && m.card;
  if (!c || chatSavedCards.has(id)) return;
  let fo = folders.find(x => x.id === activeFolderId) || folders[0];
  if (!fo) {
    const { data, error } = await sb.from('folders').insert({ user_id: currentUser.id, name: 'From chat' }).select().single();
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
    fo = data; folders.push(fo);
  }
  let img = null;
  if (c.thumb) {
    try {
      const { data: s } = await sb.storage.from('chat-images').createSignedUrl(c.thumb, 120);
      if (s && s.signedUrl) { const r = await fetch(s.signedUrl); img = await chatBlobToDataUrl(await r.blob()); }
    } catch (e) { img = null; }
  }
  const type = ['section', 'header', 'snippet', 'template'].includes(c.type) ? c.type : 'section';
  const { data, error } = await sb.from('sections').insert({
    user_id: currentUser.id, folder_id: fo.id, name: c.name || 'Section from chat', type,
    description: c.description || '', code: c.code || '', image_data: await lvStoreImage(img).catch(() => img), is_public: false,
    tags: c.tags || '', status: 'draft', notes: 'Received in chat from ' + chatNm(m.sender_id), css: c.css || ''
  }).select().single();
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  sections.unshift(data);
  chatSavedCards.add(id);
  renderFolders(); renderSections(); updateStats();
  chatRenderThread();
  showToast('Saved to folder "' + fo.name + '"');
}

// ---------- group chats ----------
let chatGMode = 'create', chatGSel = new Set();
function chatGroupOpen() {
  chatGMode = 'create'; chatGSel = new Set();
  chatGroupRender();
  show('chatGroupModal');
}
function chatGroupInfo() {
  if (!chatActive || chatActive._kind !== 'group') return;
  chatGMode = 'info';
  chatGroupRender();
  show('chatGroupModal');
}
function chatGroupRender() {
  const body = document.getElementById('chatGroupBody'), title = document.getElementById('chatGroupTitle');
  if (chatGMode === 'create') {
    title.textContent = 'New Group';
    body.innerHTML = `<div><label class="form-label">Group Name</label><input class="form-input" id="chatGName" maxlength="40" placeholder="e.g. Agency team" style="width:100%;margin-top:6px"></div>
      <div><label class="form-label">ADD MEMBERS (<span id="chatGCount">0</span> selected, max 49)</label>
      <input class="form-input" id="chatGFilter" placeholder="search user..." oninput="chatGroupFilter()" style="width:100%;margin:6px 0">
      <div class="chat-gusers" id="chatGUsers"></div></div>
      <button class="btn-save" id="chatGCreateBtn" onclick="chatGroupCreate()">Create Group</button>`;
    chatGroupFilter();
    return;
  }
  const g = chatActive;
  if (!g || g._kind !== 'group') { closeModal('chatGroupModal'); return; }
  title.textContent = String(g.name);
  const mem = (chatMembers[g.id] || []).slice().sort((a, b) => (a.role === 'owner' ? -1 : 0) - (b.role === 'owner' ? -1 : 0) || new Date(a.joined_at) - new Date(b.joined_at));
  const meRow = mem.find(x => x.user_id === currentUser.id);
  const owner = !!meRow && meRow.role === 'owner';
  const canDel = owner || can('delete_conversations');
  const inGroup = new Set(mem.map(x => x.user_id));
  const addable = Object.entries(chatNames).filter(([id]) => !inGroup.has(id) && !chatHideFrom(id)).sort((a, b) => a[1].localeCompare(b[1]));
  let h = '';
  if (owner) h += `<div><label class="form-label">Group Name</label><div style="display:flex;gap:8px;margin-top:6px"><input class="form-input" id="chatGRename" maxlength="40" value="${esc(g.name)}" style="flex:1;min-width:0"><button class="btn-save" onclick="chatGroupRename()">Rename</button></div></div>`;
  h += `<div><label class="form-label">MEMBERS (${mem.filter(x => !chatHideFrom(x.user_id)).length})</label><div class="chat-gusers" style="margin-top:6px;max-height:300px">` + mem.filter(x => !chatHideFrom(x.user_id)).map(x => {
    const self = x.user_id === currentUser.id;
    return `<div class="chat-gm"><span class="nm">${esc(chatNm(x.user_id))}${self ? ' (you)' : ''}</span>${x.role === 'owner' ? '<span class="vis-tag vis-public">Owner</span>' : ''}` +
      (!self && meRow ? `<button class="phi-btn" onclick="chatToggleBlock('${x.user_id}')">${chatBlocked.has(x.user_id) ? 'Unblock' : 'Block'}</button>` : '') +
      (owner && !self ? `<button class="phi-btn" style="color:var(--red)" onclick="chatGroupRemove('${x.user_id}')">Remove</button>` : '') + '</div>';
  }).join('') + '</div></div>';
  if (owner) {
    h += `<div><label class="form-label">Add a Member</label><div style="display:flex;gap:8px;margin-top:6px"><select class="form-select" id="chatGAddSel" style="flex:1;min-width:0">${addable.length ? addable.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('') : '<option value="">Everyone is already in</option>'}</select><button class="btn-save" onclick="chatGroupAdd()">Add</button></div></div>`;
  }
  if (meRow) h += '<button class="btn-save" style="background:transparent;color:var(--red);border-color:var(--red)" onclick="chatGroupLeave()">Leave Group</button>';
  if (canDel) h += '<button class="btn-save" style="background:transparent;color:var(--red);border-color:var(--red)" onclick="chatGroupDelete()">Delete Group for Everyone</button>';
  body.innerHTML = h;
}
function chatGroupFilter() {
  const q = ((document.getElementById('chatGFilter') || {}).value || '').trim().toLowerCase();
  const users = Object.entries(chatNames).filter(([id, n]) => id !== currentUser.id && !chatHideFrom(id) && (!q || n.toLowerCase().includes(q))).sort((a, b) => a[1].localeCompare(b[1]));
  const el = document.getElementById('chatGUsers');
  if (!el) return;
  el.innerHTML = users.length ? users.map(([id, n]) => `<label class="chat-guser"><input type="checkbox" ${chatGSel.has(id) ? 'checked' : ''} onchange="chatGroupToggle('${id}',this.checked)"> ${esc(n)}</label>`).join('') : '<div class="bin-empty">No users found</div>';
}
function chatGroupToggle(id, on) {
  if (on) chatGSel.add(id); else chatGSel.delete(id);
  const c = document.getElementById('chatGCount'); if (c) c.textContent = chatGSel.size;
}
async function chatGroupCreate() {
  const name = v('chatGName').trim();
  if (name.length < 2 || name.length > 40) { showToast('Group name must be 2 to 40 characters', 'error'); return; }
  if (chatGSel.size > 49) { showToast('A group can have at most 50 members', 'error'); return; }
  setBtn('chatGCreateBtn', true, 'Creating...');
  const { data, error } = await sb.rpc('chat_group_create', { p_name: name, p_members: [...chatGSel] });
  setBtn('chatGCreateBtn', false, 'Create Group');
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  closeModal('chatGroupModal');
  chatSetTab('mine');
  await chatRefresh();
  showToast('Group created');
  if (data) chatOpenConv('group', data);
}
async function chatGroupRename() {
  const name = v('chatGRename').trim();
  const { error } = await sb.rpc('chat_group_rename', { p_gid: chatActive.id, p_name: name });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await chatRefresh(); chatGroupRender(); chatRenderThread();
  showToast('Group renamed');
}
async function chatGroupAdd() {
  const uid = v('chatGAddSel');
  if (!uid) return;
  const { error } = await sb.rpc('chat_group_add', { p_gid: chatActive.id, p_user: uid });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await chatRefresh(); chatGroupRender(); chatRenderHead();
  showToast('Member added');
}
async function chatGroupRemove(uid) {
  if (!confirm('Remove ' + chatNm(uid) + ' from this group?')) return;
  const { error } = await sb.rpc('chat_group_remove', { p_gid: chatActive.id, p_user: uid });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await chatRefresh(); chatGroupRender(); chatRenderHead();
  showToast('Member removed');
}
async function chatGroupLeave() {
  if (!confirm('Leave this group? You will stop getting its messages.')) return;
  const { error } = await sb.rpc('chat_group_remove', { p_gid: chatActive.id, p_user: currentUser.id });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  chatActive = null; chatMsgs = [];
  closeModal('chatGroupModal'); chatBack();
  await chatRefresh(); chatRenderThread();
  showToast('You left the group');
}
async function chatGroupDelete() {
  if (!confirm('Delete this group and all its messages for EVERYONE? This cannot be undone.')) return;
  const g = chatActive, nm = g.name, wasMember = chatGMember(g);
  const { error } = await sb.rpc('chat_group_delete', { p_gid: g.id });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  if (!wasMember) lvAudit('conversation_deleted', null, null, 'Group: ' + nm);
  chatActive = null; chatMsgs = [];
  closeModal('chatGroupModal'); chatBack();
  await chatRefresh(); chatRenderThread();
  showToast('Group deleted', 'error');
}
