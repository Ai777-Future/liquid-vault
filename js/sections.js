// ============================================================
//  DATA LOADING
// ============================================================
let lvLoadFailed = { folders: false, sections: false };
let mineRun = 0;

async function loadFolders() {
  const { data, error } = await sb.from('folders').select('*').eq('user_id', currentUser.id).is('deleted_at', null).order('created_at');
  lvLoadFailed.folders = !!error;
  if (error) { showToast('Could not load folders: ' + error.message, 'error'); return; }   // keep the old list
  folders = data || [];
}

async function loadSections() {
  const run = ++mineRun;
  const query = cols => sb.from('sections').select(cols).eq('user_id', currentUser.id).is('deleted_at', null).order('updated_at', { ascending: false });
  let { data, error } = await query(PUB_LIGHT);
  if (error) ({ data, error } = await query('*'));
  if (run !== mineRun) return;
  lvLoadFailed.sections = !!error;
  if (error) { showToast('Could not load sections: ' + error.message, 'error'); return; }   // keep the old list
  sections = lvKeepHeavy(data || [], sections);
  lvLoadMineExtras(run);   // not awaited
}

// Reuses code, css and image for rows that have not changed
function lvKeepHeavy(rows, previous) {
  const old = new Map(previous.map(s => [s.id, s]));
  return rows.map(s => {
    const o = old.get(s.id);
    return o && o.updated_at === s.updated_at && o.code !== undefined ? { ...s, code: o.code, css: o.css } : s;
  });
}

async function lvLoadMineExtras(run) {
  const missing = sections.filter(s => s.code === undefined).map(s => s.id);
  for (let i = 0; i < missing.length && run === mineRun; i += PUB_BATCH) {
    if (!(await lvFetchHeavy(missing.slice(i, i + PUB_BATCH)))) return;
    if (run === mineRun && !publicViewOn && !adminViewOn) { renderSections(); updateStats(); }
  }
}

async function lvRetryLoad() {
  await loadFolders();
  await loadSections();
  renderFolders(); renderSections(); updateStats();
}

// ============================================================
//  FOLDERS
// ============================================================


function toggleFolderInput() {
  if (adminViewOn) return;
  const w = document.getElementById('folderInputWrap');
  const f = document.getElementById('folderInputField');
  w.classList.toggle('visible');
  if (w.classList.contains('visible')) f.focus();
  else f.value = '';
}

function handleFolderKey(e) {
  if (e.key === 'Enter') {
    const val = v('folderInputField');
    if (val) createFolder(val);
  }
  if (e.key === 'Escape') toggleFolderInput();
}

async function createFolder(name) {
  const { data, error } = await sb.from('folders').insert({ user_id: currentUser.id, name }).select().single();
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  folders.push(data);
  document.getElementById('folderInputField').value = '';
  document.getElementById('folderInputWrap').classList.remove('visible');
  renderFolders(); renderSections(); updateStats();
  showToast('Folder created: ' + name);
}

async function deleteFolder(id, e) {
  e.stopPropagation();
  const f = folders.find(x => x.id === id);
  if (!f) return;
  const count = sections.filter(s => s.folder_id === id).length;
  if (!confirm(`Move folder "${f.name}" and its ${count} section(s) to the Recycle Bin?`)) return;
  const ts = new Date().toISOString();
  if (count > 0) {
    const { error: e1 } = await sb.from('sections')
      .update({ deleted_at: ts, deleted_with_folder: true })
      .eq('folder_id', id).is('deleted_at', null);
    if (e1) { showToast('Error: ' + e1.message, 'error'); return; }
  }
  const { error } = await sb.from('folders').update({ deleted_at: ts }).eq('id', id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  folders = folders.filter(x => x.id !== id);
  sections = sections.filter(s => s.folder_id !== id);
  if (activeFolderId === id) activeFolderId = null;
  await loadTrash();
  renderFolders(); renderSections(); updateStats();
  showToast('Folder moved to Recycle Bin', 'warn');
}

// ============================================================
//  SECTIONS RENDER
// ============================================================
function renderSections() {
  if (!publicViewOn && !sections.length && (lvLoadFailed.sections || lvLoadFailed.folders)) {
    document.getElementById('sectionsGrid').innerHTML = '<div class="empty-state" style="grid-column:1/-1">Could not load your data.<br><button class="btn btn-ghost" onclick="lvRetryLoad()">Retry</button></div>';
    return;
  }
  if (adminViewOn) return;
  const grid = document.getElementById('sectionsGrid');
  const search = v('searchInput').toLowerCase();
  const sort = document.getElementById('sortSelect').value;
  const pg = document.getElementById('libPager'); if (pg) pg.classList.remove('has');
  grid.classList.remove('lib-grid','lib-list');
  if (publicViewOn && !publicOwnerId) { renderPublicFolders(grid); return; }
  let secs = publicViewOn
    ? publicSections.filter(s => !publicOwnerId || s.user_id === publicOwnerId)
    : sections.filter(s => !activeFolderId || s.folder_id === activeFolderId);
  if (search) secs = secs.filter(s =>
    s.name.toLowerCase().includes(search) ||
    (s.description||'').toLowerCase().includes(search) ||
    (s.tags||'').toLowerCase().includes(search) ||
    (s.code||'').toLowerCase().includes(search) ||
    (s.css||'').toLowerCase().includes(search)
  );
  secs = lvFilter(secs);
  if (sort==='newest') secs.sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
  else if (sort==='oldest') secs.sort((a,b)=>new Date(a.updated_at)-new Date(b.updated_at));
  else if (sort==='name') secs.sort((a,b)=>a.name.localeCompare(b.name));
  else if (sort==='type') secs.sort((a,b)=>a.type.localeCompare(b.type));
  else if (sort==='popular') secs.sort((a,b)=>(b.copy_count||0)-(a.copy_count||0));

  const backBar = (publicViewOn && publicOwnerId)
    ? '<div style="grid-column:1/-1"><button class="btn btn-ghost" onclick="closePublicOwner()"><i class="ti ti-arrow-left"></i> All Users</button></div>'
    : '';
  if (!secs.length) {
    const title = publicViewOn ? 'No Public Sections' : (!activeFolderId?'No Folder Selected':'No Sections');
    const sub = publicViewOn ? 'Nothing found in the public library' : (!activeFolderId?'Select a folder from the sidebar<br>or create a new one':'Add your first section using Add Section');
    grid.innerHTML = backBar + `<div class="empty-state">
      <div class="empty-icon"><i class="ti ti-code-off"></i></div>
      <div class="empty-title">${title}</div>
      <div class="empty-sub">${sub}</div>
    </div>`;
    return;
  }
  grid.innerHTML = backBar + secs.map(s => publicViewOn ? sectionCard(s, true, s._ownerName) : sectionCard(s, false)).join('');
}

const ICON_LOCK='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const ICON_GLOBE='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/></svg>';

// Accept only a complete base64 image data URL or a file from our own storage bucket
const IMG_BUCKET = 'section-images';
function lvSafeImg(v){
  const val = v || '';
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(val)) return val;
  const base = SUPABASE_URL + '/storage/v1/object/public/' + IMG_BUCKET + '/';
  return val.startsWith(base) && /^[A-Za-z0-9\-\/]+\.jpg$/.test(val.slice(base.length)) ? val : '';
}

// Uploads a new preview image and returns its public URL; existing URLs are returned unchanged
async function lvStoreImage(v){
  if (!v || !v.startsWith('data:')) return v || null;
  const blob = await (await fetch(v)).blob();
  const path = currentUser.id + '/' + crypto.randomUUID() + '.jpg';
  const { error } = await sb.storage.from(IMG_BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw error;
  return sb.storage.from(IMG_BUCKET).getPublicUrl(path).data.publicUrl;
}

function esc(str){
  return String(str??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}


// ============================================================
//  IMAGE HANDLING
// ============================================================
function handleImageChange(e){const f=e.target.files[0];if(f)readImageFile(f);}
function handleDragOver(e){e.preventDefault();document.getElementById('imgUploadZone').classList.add('drag');}
function handleDragLeave(){document.getElementById('imgUploadZone').classList.remove('drag');}
function handleDrop(e){e.preventDefault();document.getElementById('imgUploadZone').classList.remove('drag');const f=e.dataTransfer.files[0];if(f&&f.type.startsWith('image/'))readImageFile(f);}
// Limits the longer side to 800px and returns a JPEG data URL
function lvShrinkImg(img){
  const scale = Math.min(1, 800 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';   // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function readImageFile(file){
  const reader=new FileReader();
  reader.onload=function(ev){
    const img=new Image();
    img.onload=function(){
      const canvas=document.createElement('canvas');
      currentImageData=lvShrinkImg(img);
      showImagePreview(currentImageData);
    };img.src=ev.target.result;
  };reader.readAsDataURL(file);
}
function showImagePreview(src){
  document.getElementById('imgUploadEmpty').style.display='none';
  document.getElementById('imgPreviewWrap').style.display='block';
  document.getElementById('imgPreviewEl').src=src;
}
function removeImage(e){
  e.stopPropagation();e.preventDefault();
  currentImageData=null;
  document.getElementById('imgPreviewEl').src='';
  document.getElementById('imgPreviewWrap').style.display='none';
  document.getElementById('imgUploadEmpty').style.display='flex';
  document.getElementById('imgFileInput').value='';
}
function resetImageUpload(){
  currentImageData=null;
  document.getElementById('imgPreviewEl').src='';
  document.getElementById('imgPreviewWrap').style.display='none';
  document.getElementById('imgUploadEmpty').style.display='flex';
  document.getElementById('imgFileInput').value='';
}

// ============================================================
//  SECTION CRUD
// ============================================================
function openAddModal(){
  if(adminViewOn){showToast('Switch to your workspace first','warn');return;}
  if(!activeFolderId&&folders.length===0){showToast('Create a folder first!','error');return;}
  editingId=null;
  setEl('modalTitle','Add New Section'); setEl('modalSub','Create a new Shopify section and add it to your library.');
  document.getElementById('secName').value='';
  document.getElementById('secType').value='section';
  document.getElementById('secDesc').value='';
  document.getElementById('secVisibility').value='private';
  document.getElementById('secCode').value='';
  resetImageUpload();
  show('addModal');
}

async function editSection(id){
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
  const s=sections.find(x=>x.id===id);
  if(!s)return;
  editingId=id;
  setEl('modalTitle','Edit Section'); setEl('modalSub','Update the details and code of this section.');
  document.getElementById('secName').value=s.name;
  document.getElementById('secType').value=s.type;
  document.getElementById('secDesc').value=s.description||'';
  document.getElementById('secVisibility').value=s.is_public?'public':'private';
  document.getElementById('secCode').value=s.code||'';
  resetImageUpload();
  if(s.image_data){currentImageData=s.image_data;showImagePreview(s.image_data);}
  show('addModal');
}

async function saveSection(){
  const name=v('secName').trim();
  const type=document.getElementById('secType').value;
  const description=v('secDesc').trim();
  const code=document.getElementById('secCode').value;
  if(!name){showToast('Section name required!','error');return;}
  if(!(await lvCheckSchema(code,type)))return;
  const folder_id=lvAdminTarget?lvAdminTarget.folder_id:(document.getElementById('secFolder').value||activeFolderId||(folders[0]?folders[0].id:null));
  if(!folder_id){showToast('Select or create a folder first!','error');return;}

  const payload={user_id:lvAdminTarget?lvAdminTarget.user_id:currentUser.id,folder_id,name,type,description,code,image_data:currentImageData||null,is_public:document.getElementById('secVisibility').value==='public',tags:v('secTags').trim(),status:v('secStatus'),notes:v('secNotes'),css:document.getElementById('secCss').value,updated_at:new Date().toISOString()};

  try { payload.image_data = await lvStoreImage(payload.image_data); }
  catch (e) { showToast('Image upload failed: ' + e.message, 'error'); return; }

  if(editingId){await lvSnapshot(editingId,code);
    const{error}=await sb.from('sections').update(payload).eq('id',editingId);
    if(error){showToast(lvErrMsg(error),'error');return;}
    const idx=sections.findIndex(x=>x.id===editingId);
    if(idx>-1)sections[idx]={...sections[idx],...payload};
    showToast('Section updated!');
  } else {
    const{data,error}=await sb.from('sections').insert(payload).select().single();
    if(error){showToast(lvErrMsg(error),'error');return;}
    sections.unshift(data);
    showToast('Section saved!');
    // If admin email has account, notify admin (sections auto-visible via RLS)
  }
  renderFolders();renderSections();updateStats();
  closeModal('addModal');
}

async function deleteSection(id) {
  const s = sections.find(x => x.id === id);
  if (!s) return;
  if (!confirm(`Move "${s.name}" to the Recycle Bin?`)) return;
  const { error } = await sb.from('sections')
    .update({ deleted_at: new Date().toISOString(), deleted_with_folder: false })
    .eq('id', id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  sections = sections.filter(x => x.id !== id);
  await loadTrash();
  renderFolders(); renderSections(); updateStats();
  showToast('Section moved to Recycle Bin', 'warn');
}

// ============================================================
//  VIEW
// ============================================================
let adminSectionsCache = [];

async function viewSectionById(id, isAdminCard=false) {
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
  let s;
  if (isAdminCard) {
    s = adminSectionsCache.find(x => x.id === id) || publicSections.find(x => x.id === id);
  } else {
    s = sections.find(x => x.id === id);
  }
  if (!s) return;
  viewingId = id;
  viewingSection = s;

  setEl('viewTitle', s.name);
  document.getElementById('viewName').value = s.name;
  document.getElementById('viewType').value = s.type.toUpperCase();
  document.getElementById('viewDesc').value = s.description||'--';
  document.getElementById('viewCode').textContent = s.code||'(no code)';
  document.getElementById('viewCss').textContent = s.css||'';
  document.getElementById('viewCssGroup').style.display = s.css ? 'flex' : 'none';
  document.getElementById('viewOwner').value = isAdminCard ? (s._ownerName||s.user_id) : (currentProfile?.display_name||currentUser.email);

  const imgG = document.getElementById('viewImageGroup');
  const imgE = document.getElementById('viewImageEl');
  if(s.image_data){imgG.style.display='block';imgE.src=s.image_data;}
  else{imgG.style.display='none';imgE.src='';}

  // Only allow edit button for own sections
  document.getElementById('editFromViewBtn').style.display = (isAdminCard && !can('edit_all_sections')) ? 'none' : 'flex';
  show('viewModal');
}

function editFromView(){closeModal('viewModal');if(viewingId)lvAdminEdit(viewingId);}
function copyCss(){navigator.clipboard.writeText(document.getElementById('viewCss').textContent).then(()=>showToast('CSS copied!'));}
async function lvCopyCss(id){
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
 const s=lvFind(id);if(s&&s.css)navigator.clipboard.writeText(s.css).then(()=>showToast('CSS copied!'));}
function copyCode(){navigator.clipboard.writeText(document.getElementById('viewCode').textContent).then(()=>{showToast('Code copied!');if(viewingSection)lvCount(viewingSection);});}

async function copyCodeById(id, isAdminCard=false){
  if (!(await lvNeedCode(id))) { showToast('Could not load the code. Please try again.', 'error'); return; }
  const list = isAdminCard ? [...adminSectionsCache, ...publicSections] : sections;
  const s=list.find(x=>x.id===id);
  if(s)navigator.clipboard.writeText(s.code||'').then(()=>{showToast('Code copied!');lvCount(s);});
}
