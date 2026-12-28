// ============================================================
//  PUBLIC LIBRARY (read + copy only)
// ============================================================
let publicFolderMap = {};
// Two-phase load: card metadata first, heavy fields (code, css, image) in the background
const PUB_LIGHT = 'id,user_id,folder_id,name,type,description,tags,status,is_public,copy_count,notes,is_fav,created_at,updated_at,image_data';
const PUB_BATCH = 30;
let publicRun = 0;

async function loadPublicSections() {
  const run = ++publicRun;
  const query = cols => sb.from('sections').select(cols).eq('is_public', true).is('deleted_at', null).order('updated_at', { ascending: false }).limit(300);
  let [{ data: secs, error }, { data: profs }] = await Promise.all([
    query(PUB_LIGHT),
    sb.from('profiles').select('id, display_name'),
    lvLoadHidden()
  ]).then(r => [r[0], r[1]]);
  if (error) ({ data: secs, error } = await query('*'));   // fallback if a listed column does not exist
  if (run !== publicRun) return;
  if (error) { showToast('Library error: ' + error.message, 'error'); publicSections = []; return; }

  const nameMap = {};
  (profs || []).forEach(p => nameMap[p.id] = p.display_name);
  const old = new Map(publicSections.map(s => [s.id, s]));
  publicSections = (secs || []).filter(s => !chatHideFrom(s.user_id)).map(s => {
    const o = old.get(s.id);
    // Reuse already downloaded heavy fields when the row has not changed
    const heavy = o && o.updated_at === s.updated_at && o.code !== undefined ? { code: o.code, css: o.css } : {};
    return { ...s, ...heavy, _ownerName: nameMap[s.user_id] || 'user' };
  });
  (folders || []).forEach(f => publicFolderMap[f.id] = f.name);
  libPage = 1;
  lvLoadPublicExtras(run);   // not awaited, so the library opens immediately
}

async function lvLoadPublicExtras(run) {
  const redraw = () => { if (run === publicRun && publicViewOn && !adminViewOn) renderSections(); };
  const fids = [...new Set(publicSections.map(s => s.folder_id).filter(Boolean))];
  if (fids.length) {
    const { data } = await sb.from('folders').select('id, name').in('id', fids);
    (data || []).forEach(f => publicFolderMap[f.id] = f.name);
    redraw();
  }
  const missing = publicSections.filter(s => s.code === undefined).map(s => s.id);
  for (let i = 0; i < missing.length && run === publicRun; i += PUB_BATCH) {
    await lvFetchHeavy(missing.slice(i, i + PUB_BATCH));
    redraw();
  }
}

async function lvFetchHeavy(ids) {
  const { data, error } = await sb.from('sections').select('id,code,css').in('id', ids);
  if (error) return false;
  const rows = new Map((data || []).map(r => [r.id, r]));
  [sections, publicSections, adminSectionsCache].forEach(list => list.forEach(x => { if (rows.has(x.id)) Object.assign(x, rows.get(x.id)); }));
  return true;
}

// Makes sure a section has its code before it is viewed, edited, copied or sent
async function lvNeedCode(id) {
  const copies = () => [...sections, ...publicSections, ...adminSectionsCache].filter(x => x.id === id);
  if (copies().some(x => x.code === undefined)) await lvFetchHeavy([id]);
  return copies().every(x => x.code !== undefined);
}


function openPublicOwner(id) {
  publicOwnerId = id;
  const first = publicSections.find(s => s.user_id === id);
  const name = (first && first._ownerName) || 'user';
  setEl('headerTitle', name);
  setEl('headerPath', `Public sections shared by ${name}.`);
  renderSections();
}

function closePublicOwner() {
  publicOwnerId = null;
  setEl('headerTitle', 'Public Library');
  setEl('headerPath', 'Browse sections and folders shared by all users in the Liquid.Vault community.');
  renderSections();
}

function exitPublicView() {
  publicViewOn = false;
  publicOwnerId = null;
  document.getElementById('publicLibBtn').classList.remove('active');
  document.getElementById('addSectionBtn').style.display = 'flex';
  const hi = document.getElementById('headerIcon'); if (hi) hi.className = 'ti ti-folder-open';
  const ht = document.getElementById('headerTitle');
  if (ht && ht.textContent === 'Public Library') { const ff = folders.find(x => x.id === activeFolderId); setEl('headerTitle', ff ? ff.name : 'All Sections'); setEl('headerPath', ff ? 'Sections in this folder.' : LV_SUB_ALL); }
  const gg = document.getElementById('sectionsGrid'); if (gg) gg.classList.remove('lib-grid','lib-list');
}

async function togglePublicLibrary() {
  if (adminViewOn) await toggleAdminView();
  if (publicViewOn) {
    exitPublicView();
    const f = folders.find(x => x.id === activeFolderId);
    setEl('headerTitle', f ? f.name : 'All Sections');
    setEl('headerPath', f ? 'Sections in this folder.' : LV_SUB_ALL);
    renderSections();
    return;
  }
  publicViewOn = true;
  publicOwnerId = null;
  document.getElementById('publicLibBtn').classList.add('active');
  document.getElementById('addSectionBtn').style.display = 'none';
  const hi = document.getElementById('headerIcon'); if (hi) hi.className = 'ti ti-stack-2';
  setEl('headerTitle', 'Public Library');
  setEl('headerPath', 'Browse sections and folders shared by all users in the Liquid.Vault community.');
  if (publicSections.length) renderSections();   // show cached data instantly
  else document.getElementById('sectionsGrid').innerHTML = '<div class="bin-empty" style="grid-column:1/-1">Loading library...</div>';
  await loadPublicSections();
  if (publicViewOn) renderSections();
}

// ============================================================
//  RECYCLE BIN
// ============================================================
const TRASH_DAYS = 30;           // items are removed automatically after this many days
let trashFolders = [], trashSections = [];

async function loadTrash() {
  const [{ data: f }, { data: s }] = await Promise.all([
    sb.from('folders').select('*').eq('user_id', currentUser.id).not('deleted_at', 'is', null).order('deleted_at', { ascending: false }),
    sb.from('sections').select('*').eq('user_id', currentUser.id).not('deleted_at', 'is', null).order('deleted_at', { ascending: false })
  ]);
  trashFolders = f || [];
  trashSections = s || [];
  updateBinBadge();
}

async function purgeExpiredTrash() {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 864e5).toISOString();
  await sb.from('sections').delete().eq('user_id', currentUser.id).lt('deleted_at', cutoff);
  const { data: oldFolders } = await sb.from('folders').select('id').eq('user_id', currentUser.id).lt('deleted_at', cutoff);
  for (const f of (oldFolders || [])) {
    const { count } = await sb.from('sections').select('id', { count: 'exact', head: true }).eq('folder_id', f.id);
    if (!count) await sb.from('folders').delete().eq('id', f.id);
  }
}

function binVisibleSections() {
  return trashSections.filter(s => !(s.deleted_with_folder && trashFolders.some(f => f.id === s.folder_id)));
}

function updateBinBadge() {
  const n = trashFolders.length + binVisibleSections().length;
  const el = document.getElementById('binCount');
  if (!el) return;
  el.textContent = n;
  el.style.display = n ? 'flex' : 'none';
}

async function openBin() {
  show('binModal');
  renderBin();
  await loadTrash();
  renderBin();
}

function binDaysLeft(ts) {
  const used = Math.floor((Date.now() - new Date(ts).getTime()) / 864e5);
  return Math.max(0, TRASH_DAYS - used);
}

function renderBin() {
  const body = document.getElementById('binBody');
  const secs = binVisibleSections();
  document.getElementById('binNote').textContent =
    `Deleted items stay here for ${TRASH_DAYS} days. Restore them any time, or delete them forever.`;
  document.getElementById('binEmptyBtn').disabled = !(trashFolders.length || secs.length);

  if (!trashFolders.length && !secs.length) {
    body.innerHTML = '<div class="bin-empty"><i class="ti ti-trash" style="font-size:40px;opacity:.4;display:block;margin-bottom:10px"></i>Recycle Bin is empty</div>';
    return;
  }

  const fmt = ts => new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  const folderRows = trashFolders.map(f => {
    const n = trashSections.filter(s => s.folder_id === f.id && s.deleted_with_folder).length;
    return `<div class="bin-item">
      <div class="bin-info">
        <div class="bin-name"><i class="ti ti-folder"></i> ${esc(f.name)}</div>
        <div class="bin-meta"><span class="card-tag tag-template">Folder</span><span>${n} section(s) inside</span><span>Deleted ${fmt(f.deleted_at)}</span><span>${binDaysLeft(f.deleted_at)} days left</span></div>
      </div>
      <div class="bin-actions">
        <button class="phi-btn" onclick="restoreFolder('${f.id}')">Restore</button>
        <button class="phi-btn" style="color:var(--red)" onclick="deleteForever('folder','${f.id}')">Delete Forever</button>
      </div>
    </div>`;
  }).join('');

  const sectionRows = secs.map(s => {
    const tagClass = { section: 'tag-section', header: 'tag-header', snippet: 'tag-snippet', template: 'tag-template' }[s.type] || 'tag-section';
    const parent = [...folders, ...trashFolders].find(f => f.id === s.folder_id);
    return `<div class="bin-item">
      <div class="bin-info">
        <div class="bin-name">${esc(s.name)}</div>
        <div class="bin-meta"><span class="card-tag ${tagClass}">${esc(s.type).toUpperCase()}</span>${parent ? `<span>Folder: ${esc(parent.name)}</span>` : ''}<span>Deleted ${fmt(s.deleted_at)}</span><span>${binDaysLeft(s.deleted_at)} days left</span></div>
        ${s.description ? `<div class="bin-meta">${esc(s.description)}</div>` : ''}
      </div>
      <div class="bin-actions">
        <button class="phi-btn" onclick="restoreSection('${s.id}')">Restore</button>
        <button class="phi-btn" style="color:var(--red)" onclick="deleteForever('section','${s.id}')">Delete Forever</button>
      </div>
    </div>`;
  }).join('');

  body.innerHTML = `<div class="bin-list">${folderRows}${sectionRows}</div>`;
}

async function refreshAfterBinChange() {
  await Promise.all([loadFolders(), loadSections(), loadTrash()]);
  renderFolders(); renderSections(); updateStats(); renderBin();
}

async function restoreSection(id) {
  const s = trashSections.find(x => x.id === id);
  if (!s) return;
  const patch = { deleted_at: null, deleted_with_folder: false };
  const parentInBin = trashFolders.find(f => f.id === s.folder_id);
  const parentLive = folders.find(f => f.id === s.folder_id);
  if (parentInBin) {
    const { error: fe } = await sb.from('folders').update({ deleted_at: null }).eq('id', parentInBin.id);
    if (fe) { showToast('Error: ' + fe.message, 'error'); return; }
  } else if (!parentLive) {
    if (!folders.length) { showToast('Create a folder first, then restore', 'error'); return; }
    patch.folder_id = folders[0].id;
  }
  const { error } = await sb.from('sections').update(patch).eq('id', id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await refreshAfterBinChange();
  showToast('Section restored');
}

async function restoreFolder(id) {
  const { error } = await sb.from('folders').update({ deleted_at: null }).eq('id', id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  const { error: e2 } = await sb.from('sections')
    .update({ deleted_at: null, deleted_with_folder: false })
    .eq('folder_id', id).eq('deleted_with_folder', true);
  if (e2) { showToast('Error: ' + e2.message, 'error'); return; }
  await refreshAfterBinChange();
  showToast('Folder restored with its sections');
}

async function deleteForever(kind, id) {
  const label = kind === 'folder' ? 'this folder and all its sections' : 'this section';
  if (!confirm(`Permanently delete ${label}? This cannot be undone.`)) return;
  if (kind === 'folder') {
    await sb.from('sections').delete().eq('folder_id', id).not('deleted_at', 'is', null);
    const { error } = await sb.from('folders').delete().eq('id', id);
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
  } else {
    const { error } = await sb.from('sections').delete().eq('id', id);
    if (error) { showToast('Error: ' + error.message, 'error'); return; }
  }
  await loadTrash(); renderBin();
  showToast('Deleted permanently', 'error');
}

async function emptyBin() {
  const total = trashFolders.length + trashSections.length;
  if (!total) return;
  if (!confirm(`Permanently delete everything in the Recycle Bin (${total} item(s))? This cannot be undone.`)) return;
  const { error: e1 } = await sb.from('sections').delete().eq('user_id', currentUser.id).not('deleted_at', 'is', null);
  if (e1) { showToast('Error: ' + e1.message, 'error'); return; }
  const { error: e2 } = await sb.from('folders').delete().eq('user_id', currentUser.id).not('deleted_at', 'is', null);
  if (e2) { showToast('Error: ' + e2.message, 'error'); return; }
  await loadTrash(); renderBin();
  showToast('Recycle Bin emptied', 'error');
}

// ============================================================
//  STATS + UTILS
// ============================================================

async function exportData(){
  const missing = sections.filter(s => s.code === undefined).map(s => s.id);
  for (let i = 0; i < missing.length; i += PUB_BATCH) await lvFetchHeavy(missing.slice(i, i + PUB_BATCH));
  if (lvLoadFailed.sections || lvLoadFailed.folders || sections.some(s => s.code === undefined)) { showToast('Export stopped: not all data is loaded. Please try again.', 'error'); return; }
  const blob=new Blob([JSON.stringify({folders,sections},null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='liquid-vault-backup.json';a.click();
  showToast('Data exported!');
}

function closeModal(id){document.getElementById(id).style.display='none';}
function show(id){
  const el=document.getElementById(id);
  // auth screen and modal overlays are flex containers (centered); everything else stays block
  el.style.display=(id==='authScreen'||el.classList.contains('modal-overlay'))?'flex':(el.classList.contains('tb-btn')?'inline-flex':(el.classList.contains('admin-view-btn')?'flex':'block'));
}
function hide(id){document.getElementById(id).style.display='none';}
function v(id){return document.getElementById(id).value;}
function setEl(id,txt){document.getElementById(id).textContent=txt;}
function setBtn(id,disabled,text){const b=document.getElementById(id);b.disabled=disabled;b.textContent=text;}
function showAuthErr(id,msg){const el=document.getElementById(id);el.textContent=msg;el.style.display='block';}

let toastTimer;
function showToast(msg,type='success'){
  const t=document.getElementById('toast');
  t.className='toast'+(type==='error'?' error':type==='warn'?' warn':'');
  document.getElementById('toastIcon').className='ti ti-'+(type==='error'?'alert-triangle':type==='warn'?'alert-circle':'check');
  document.getElementById('toastMsg').textContent=msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>t.classList.remove('show'),2800);
}

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closeModal('addModal');closeModal('viewModal');closeModal('binModal');closeModal('chatModal');closeModal('supportModal');closeModal('permModal');}
});
document.querySelectorAll('.modal-overlay').forEach(m=>{
  m.addEventListener('click',e=>{if(e.target===m)m.style.display='none';});
});

// ============================================================
//  PROMPT GENERATOR
// ============================================================
async function sendPromptToClaude() {
  const promptText = v('promptInput').trim();
  if (!promptText) { showToast('Write a prompt first!', 'error'); return; }

  const theme    = document.getElementById('promptTheme').value;
  const secType  = document.getElementById('promptSecType').value;

  // Build full prompt for Claude
  const fullPrompt = `I need a Shopify Liquid ${secType} for the ${theme} theme.

Description: ${promptText}

Requirements:
- Provide the full Liquid code with schema settings
- Expose all colors, fonts and spacing in the theme customizer
- Must be mobile responsive
- Use clean CSS custom properties
- No font-family declarations

Provide complete, ready-to-use code.`;

  // Save to Supabase
  try {
    await sb.from('prompts').insert({
      user_id: currentUser.id,
      prompt_text: promptText,
      section_type: secType,
      theme: theme
    });
  } catch(e) { console.log('Prompt save error:', e); }

  // Copy to clipboard
  try {
    await navigator.clipboard.writeText(fullPrompt);
    showToast('Prompt copied! Paste it into Claude (Ctrl+V)', 'warn');
  } catch(e) {
    showToast('Prompt is ready — copy it manually', 'warn');
  }

  // Open Claude in new tab
  setTimeout(() => {
    window.open('https://claude.ai/new', '_blank');
  }, 600);

  document.getElementById('promptInput').value = '';
}

async function openPromptHistory() {
  show('promptHistoryModal');
  const body = document.getElementById('promptHistoryBody');
  body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);font-size:14px;letter-spacing:.04em">Loading...</div>';

  const { data, error } = await sb.from('prompts')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error || !data?.length) {
    body.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);font-size:14px;letter-spacing:.04em">No Prompts Found</div>';
    return;
  }

  body.innerHTML = '<div class="prompt-history-list">' + data.map(p => {
    const dt = new Date(p.created_at).toLocaleString('en-IN', {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
    return `<div class="prompt-history-item">
      <div class="phi-text">${esc(p.prompt_text)}</div>
      <div class="phi-meta">
        <span class="phi-type">${esc(p.section_type.toUpperCase())}</span>
        <span style="color:var(--cyan)">${esc(p.theme)}</span>
        <span>${dt}</span>
      </div>
      <div class="phi-actions">
        <button class="phi-btn" onclick="reUsePrompt('${p.id}','${encodeURIComponent(p.prompt_text)}','${encodeURIComponent(p.theme)}','${encodeURIComponent(p.section_type)}')"><i class="ti ti-refresh"></i> RE-USE</button>
        <button class="phi-btn" onclick="deletePrompt('${p.id}',this)" style="color:var(--red)"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 17v-6"/></svg> DELETE</button>
      </div>
    </div>`;
  }).join('') + '</div>';
}

function reUsePrompt(id, encodedText, theme, secType) {
  document.getElementById('promptInput').value = decodeURIComponent(encodedText);
  document.getElementById('promptTheme').value = decodeURIComponent(theme);
  document.getElementById('promptSecType').value = decodeURIComponent(secType);
  closeModal('promptHistoryModal');
  showToast('Prompt loaded — press GENERATE!');
}

async function deletePrompt(id, btn) {
  await sb.from('prompts').delete().eq('id', id);
  btn.closest('.prompt-history-item').remove();
  showToast('Prompt deleted', 'error');
}

// ============================================================
//  THEME (light / dark)
// ============================================================
function toggleTheme(){
  const next=document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark';
  document.documentElement.setAttribute('data-theme',next);
  try{localStorage.setItem('lv-theme',next);}catch(e){}
}

// ============================================================
//  FEEDBACK / SUPPORT CHAT
// ============================================================
let myFeedback=[], adminOpenCount=0, fbTimer=null, fbCurTab='new';
const FB_CATS={feedback:'FEEDBACK',feature:'FEATURE REQUEST',problem:'PROBLEM'};

function fbStart(){
  document.getElementById('fbFab').style.display='flex';
  fbRefresh();
  clearInterval(fbTimer);
  fbTimer=setInterval(fbRefresh,30000);
}
function fbStop(){
  clearInterval(fbTimer);
  document.getElementById('fbFab').style.display='none';
  document.getElementById('fbPanel').style.display='none';
  myFeedback=[];adminOpenCount=0;
  fbBadges();
}
async function fbRefresh(){
  if(!currentUser)return;
  const prevUnread=fbUnread();
  const{data}=await sb.from('feedback').select('*').eq('user_id',currentUser.id).order('created_at',{ascending:false});
  myFeedback=data||[];
  if(!can('support_center')&&myFeedback.length){
    const{data:sm}=await sb.from('support_messages').select('id,sender_id').in('ticket_id',myFeedback.map(f=>f.id));
    const cnt=(sm||[]).filter(x=>x.sender_id!==currentUser.id).length;
    if(lvSupCnt!==null&&cnt>lvSupCnt){showToast('Support replied to your ticket!','warn');lvNotify('Support replied','Admin replied to your ticket');}
    lvSupCnt=cnt;
  }
  if(can('support_center')){
    const{count}=await sb.from('feedback').select('id',{count:'exact',head:true}).eq('status','open');
    adminOpenCount=count||0;
  }
  if(fbUnread()>prevUnread){showToast('Admin replied to your message!','warn');lvNotify('Support replied','Admin replied to your message');}
  fbBadges();
  if(document.getElementById('fbPanel').style.display==='flex'&&fbCurTab==='mine')fbRenderMine(false);
}
function fbUnread(){return myFeedback.filter(f=>f.admin_reply&&!f.reply_seen).length;}
function fbBadges(){
  const u=fbUnread(), total=u+(can('support_center')?adminOpenCount:0);
  const fab=document.getElementById('fbFabBadge'), bell=document.getElementById('fbBellBadge');
  fab.textContent=total;fab.style.display=total?'flex':'none';
  bell.textContent=u;bell.style.display=u?'flex':'none';
}
function fbToggle(){
  const p=document.getElementById('fbPanel');
  if(p.style.display==='flex'){p.style.display='none';return;}
  fbOpen(fbUnread()?'mine':'new');
}
function fbOpen(tab){document.getElementById('fbPanel').style.display='flex';fbTab(tab);}
function fbTab(tab){
  fbCurTab=tab;
  document.getElementById('fbTabNew').classList.toggle('active',tab==='new');
  document.getElementById('fbTabMine').classList.toggle('active',tab==='mine');
  if(tab==='new')fbRenderNew();else fbRenderMine(true);
}
const FB_HINTS={
  problem:'Sorry you are running into trouble. Please describe what happened and what you expected, and we will raise a ticket for you.',
  feature:'Great, we love ideas! Tell us what you would like to see added and how it would help you.',
  feedback:'We would love to hear your thoughts. Tell us what you like and what we can improve.'
};
function fbTicketId(id){return '#'+String(id).slice(0,6).toUpperCase();}
function fbBotText(cat,id){
  const t=fbTicketId(id);
  if(cat==='problem')return 'Your ticket '+t+' has been raised. Our admin will look into the problem and contact you here as soon as it is resolved.';
  if(cat==='feature')return 'Thanks for the idea! Your request '+t+' has been logged. We will review it and update you here.';
  return 'Thank you for your feedback ('+t+')! It helps us make LIQUID.VAULT better.';
}
function fbHint(){
  const el=document.getElementById('fbHint'),sel=document.getElementById('fbCat');
  if(el&&sel)el.innerHTML='<span class="fb-bot-tag">Auto Reply</span><br>'+esc(FB_HINTS[sel.value]||'');
}
function fbRenderNew(){
  const name=(currentProfile&&currentProfile.display_name)||'there';
  document.getElementById('fbBody').innerHTML=`
    <div class="fb-bot"><span class="fb-bot-tag">Support Bot</span><br><b>Hi ${esc(name)}!</b> Welcome to LIQUID.VAULT support. Choose a topic below to report a problem, request a feature or share feedback.</div>
    <select class="form-select" id="fbCat" onchange="fbHint()">
      <option value="problem">Problem / Bug</option>
      <option value="feature">New Feature Request</option>
      <option value="feedback">General Feedback</option>
    </select>
    <div class="fb-bot" id="fbHint"></div>
    <textarea class="form-input" id="fbMsg" rows="5" maxlength="2000" placeholder="Write your message..." style="resize:vertical"></textarea>
    <button class="btn-save" id="fbSendBtn" onclick="fbSubmit()">Send to Admin</button>`;
  fbHint();
}
async function fbSubmit(){
  const message=document.getElementById('fbMsg').value.trim();
  const category=document.getElementById('fbCat').value;
  if(!message){showToast('Please write a message first!','error');return;}
  const b=document.getElementById('fbSendBtn');b.disabled=true;
  const{data,error}=await sb.from('feedback').insert({user_id:currentUser.id,category,message}).select().single();
  b.disabled=false;
  if(error){showToast('Error: '+error.message,'error');return;}
  showToast('Message sent to admin!');
  await fbRefresh();
  document.getElementById('fbBody').innerHTML=`
    <div class="fb-bot"><span class="fb-bot-tag">Auto Reply</span><br>${esc(fbBotText(category,data.id))}</div>
    <button class="btn-save" onclick="fbTab('mine')">View My Messages</button>
    <button class="btn-cancel" onclick="fbTab('new')">Send Another</button>`;
}
async function fbRenderMine(markSeen){
  const body=document.getElementById('fbBody');
  if(!markSeen&&[...body.querySelectorAll('.fb-rep-in')].some(x=>x.value))return;
  if(!myFeedback.length){body.innerHTML='<div style="text-align:center;color:var(--text3);padding:24px 0">No messages yet</div>';return;}
  const{data:tm}=await sb.from('support_messages').select('*').in('ticket_id',myFeedback.map(f=>f.id)).order('created_at');
  const th={};(tm||[]).forEach(m=>(th[m.ticket_id]=th[m.ticket_id]||[]).push(m));
  body.innerHTML=myFeedback.map(f=>{
    const isNew=f.admin_reply&&!f.reply_seen;
    return `<div class="fb-item${isNew?' new':''}">
      <div class="fb-meta"><span class="vis-tag vis-private">${FB_CATS[f.category]||'FEEDBACK'}</span>
      <span class="vis-tag ${f.status==='resolved'?'vis-public':'vis-private'}">${f.status==='resolved'?'Resolved':'Open'}</span><span>${esc(fbTicketId(f.id))}</span>${isNew?'<span style="color:var(--green);font-weight:600">New Reply</span>':''}</div>
      ${supThread(f,th[f.id]||[],false)}
      <div class="fb-rep-row"><textarea class="form-input fb-rep-in" id="fbrep_${f.id}" rows="2" maxlength="3000" placeholder="${f.status==='resolved'?'Reply to reopen this ticket...':'Write a reply...'}"></textarea><button class="btn-save" onclick="fbUserReply('${f.id}')">Send</button></div>
    </div>`;
  }).join('');
  if(markSeen&&fbUnread()){
    await sb.rpc('mark_replies_seen');
    myFeedback.forEach(f=>{if(f.admin_reply)f.reply_seen=true;});
    fbBadges();
  }
}

// ---- ADMIN SIDE ----
async function loadAdminFeedback(){
  const box=document.getElementById('adminFeedbackList');
  await supportLoad();
  box.innerHTML='<div class="fb-item" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><div><b>Support tickets:</b> '+adminOpenCount+' open &middot; '+supTickets.length+' total</div><button class="btn-save" onclick="openSupport()">Open Support Center</button></div>';
}
async function fbAdminReply(id){
  const text=document.getElementById('fbr_'+id).value.trim();
  if(!text){showToast('Please write a reply first!','error');return;}
  const{error}=await sb.from('feedback').update({admin_reply:text,replied_at:new Date().toISOString(),status:'resolved',reply_seen:false}).eq('id',id);
  if(error){showToast('Error: '+error.message,'error');return;}
  showToast('Reply sent!');
  loadAdminFeedback();
}
async function fbAdminDelete(id){
  if(!confirm('Delete this feedback?'))return;
  const{error}=await sb.from('feedback').delete().eq('id',id);
  if(error){showToast('Error: '+error.message,'error');return;}
  lvAudit('ticket_deleted',null,null,'Feedback item '+fbTicketId(id));
  loadAdminFeedback();
}
