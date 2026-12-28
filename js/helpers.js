// Shared UI helpers (cards, folders, charts, modals)
/*__HELPERS__*/
const LV_AV = ['av-a','av-b','av-c','av-d','av-e','av-f'];
function lvAvClass(id){ let h = 0; String(id || '').split('').forEach(c => { h = (h * 31 + c.charCodeAt(0)) >>> 0; }); return LV_AV[h % LV_AV.length]; }
function lvInit(name){
  const p = String(name || '?').trim().split(/\s+/).filter(Boolean);
  return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : (p[0] || '')[1] || '')).toUpperCase();
}
function lvAgo(ts){
  if (!ts) return 'never';
  const d = (Date.now() - new Date(ts).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + ' min ago';
  if (d < 86400) { const h = Math.floor(d / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
  const dd = Math.floor(d / 86400);
  if (dd < 30) return dd + (dd === 1 ? ' day ago' : ' days ago');
  return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}
function lvSetHeader(title, sub){ setEl('headerTitle', title); setEl('headerPath', sub); }
const LV_SUB_ALL = 'Manage and organize your Shopify sections.';

/* ---------- tooltip helpers for charts ---------- */
function lvTip(ev, el){
  const box = el.closest('.chart-box'); if (!box) return;
  const tip = box.querySelector('.chart-tip'); if (!tip) return;
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  tip.innerHTML = el.getAttribute('data-tip');
  tip.style.left = (r.left + r.width / 2 - b.left) + 'px';
  tip.style.top = (r.top - b.top + (el.getAttribute('data-ty') ? +el.getAttribute('data-ty') : 0)) + 'px';
  tip.style.opacity = 1;
}
function lvTipOff(el){ const box = el.closest('.chart-box'); const t = box && box.querySelector('.chart-tip'); if (t) t.style.opacity = 0; }

let lvChartUid = 0;
function lvNice(max){ const m = Math.max(4, max); const step = Math.ceil(m / 4); return step * 4; }
function lvDayTip(x){ return '<small>' + x.d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + '</small>' + x.n; }

function lvBase(list, days){
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (days - 1));
  const t = d.getTime();
  return (list || []).filter(x => new Date(x.created_at).getTime() < t).length;
}
function lvSpark(id, vals, cum, base){
  const el = document.getElementById(id); if (!el) return;
  let v = vals.slice();
  if (cum) { let t = base || 0; v = v.map(x => (t += x)); }
  if (v.length < 2 || Math.max(...v) === 0) { el.innerHTML = ''; el.dataset.sig = ''; return; }
  const sig = v.join(',');
  if (el.dataset.sig === sig && el.firstChild) return;
  el.dataset.sig = sig;
  const W = 110, H = 40, mn = Math.min(...v), mx = Math.max(...v), rg = (mx - mn) || 1, flat = mx === mn;
  const pts = v.map((x, i) => [i * W / (v.length - 1), flat ? H * 0.42 : H - 4 - (x - mn) / rg * (H - 10)]);
  let d = 'M' + pts[0][0] + ',' + pts[0][1];
  for (let i = 1; i < pts.length; i++) { const cx = (pts[i - 1][0] + pts[i][0]) / 2; d += ' C' + cx + ',' + pts[i - 1][1] + ' ' + cx + ',' + pts[i][1] + ' ' + pts[i][0] + ',' + pts[i][1]; }
  const gid = 'sg' + (++lvChartUid);
  el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--green)" stop-opacity=".35"/><stop offset="1" stop-color="var(--green)" stop-opacity="0"/></linearGradient></defs><g class="anim-reveal"><path d="' + d + ' L' + W + ',' + H + ' L0,' + H + 'Z" fill="url(#' + gid + ')"/><path d="' + d + '" fill="none" style="stroke:var(--green)" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/></g></svg>';
}

function lvAreaChart(series){
  const n = series.length, W = 540, H = 220, pl = 30, pr = 12, pt = 14, pb = 28;
  const top = lvNice(Math.max(1, ...series.map(x => x.n)));
  const X = i => pl + i * (W - pl - pr) / (n - 1), Y = v => pt + (H - pt - pb) * (1 - v / top);
  let grid = '';
  for (let k = 0; k <= 4; k++) { const v = top / 4 * k, y = Y(v); grid += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--chart-grid)" stroke-dasharray="' + (k ? '3 4' : '0') + '"/><text x="' + (pl - 8) + '" y="' + (y + 3.5) + '" text-anchor="end">' + v + '</text>'; }
  let d = 'M' + X(0) + ',' + Y(series[0].n);
  for (let i = 1; i < n; i++) { const cx = (X(i - 1) + X(i)) / 2; d += ' C' + cx + ',' + Y(series[i - 1].n) + ' ' + cx + ',' + Y(series[i].n) + ' ' + X(i) + ',' + Y(series[i].n); }
  const gid = 'ag' + (++lvChartUid);
  let labels = '', hits = '';
  series.forEach((x, i) => {
    if (i % 2 === 0) labels += '<text x="' + X(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + x.d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + '</text>';
    hits += '<g><circle class="anim-dots" cx="' + X(i) + '" cy="' + Y(x.n) + '" r="3.4" style="fill:var(--card);stroke:var(--green)" stroke-width="2"/><rect x="' + (X(i) - (W - pl - pr) / (n - 1) / 2) + '" y="' + pt + '" width="' + ((W - pl - pr) / (n - 1)) + '" height="' + (H - pt - pb) + '" fill="transparent" data-tip="' + esc(lvDayTip(x)) + '" data-ty="' + (Y(x.n) * 0) + '" onmousemove="lvTip(event,this)" onmouseleave="lvTipOff(this)"/></g>';
  });
  return '<div class="chart-box"><svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--green)" stop-opacity=".38"/><stop offset="1" stop-color="var(--green)" stop-opacity="0"/></linearGradient></defs>' + grid +
    '<g class="anim-reveal"><path d="' + d + ' L' + X(n - 1) + ',' + Y(0) + ' L' + X(0) + ',' + Y(0) + 'Z" fill="url(#' + gid + ')"/><path d="' + d + '" fill="none" style="stroke:var(--green)" stroke-width="2.4" stroke-linecap="round"/></g>' + labels + hits + '</svg><div class="chart-tip"></div></div>';
}

function lvBarChart(series){
  const n = series.length, W = 540, H = 220, pl = 30, pr = 8, pt = 14, pb = 28;
  const top = lvNice(Math.max(1, ...series.map(x => x.n)));
  const Y = v => pt + (H - pt - pb) * (1 - v / top), slot = (W - pl - pr) / n, bw = Math.min(22, slot * .62);
  let grid = '';
  for (let k = 0; k <= 4; k++) { const v = top / 4 * k, y = Y(v); grid += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--chart-grid)" stroke-dasharray="' + (k ? '3 4' : '0') + '"/><text x="' + (pl - 8) + '" y="' + (y + 3.5) + '" text-anchor="end">' + v + '</text>'; }
  const gid = 'bg' + (++lvChartUid);
  let bars = '';
  series.forEach((x, i) => {
    const cx = pl + slot * i + slot / 2, h = x.n ? Math.max(3, (H - pt - pb) * x.n / top) : 0;
    bars += (h ? '<rect class="anim-bar" style="animation-delay:' + (i * 45) + 'ms" x="' + (cx - bw / 2) + '" y="' + (Y(0) - h) + '" width="' + bw + '" height="' + h + '" rx="4" fill="url(#' + gid + ')"/>' : '');
    if (i % 2 === 0) bars += '<text x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle">' + x.d.getDate() + ' ' + x.d.toLocaleDateString('en-IN', { month: 'short' }) + '</text>';
    bars += '<rect x="' + (cx - slot / 2) + '" y="' + pt + '" width="' + slot + '" height="' + (H - pt - pb) + '" fill="transparent" data-tip="' + esc(lvDayTip(x)) + '" onmousemove="lvTip(event,this)" onmouseleave="lvTipOff(this)"/>';
  });
  return '<div class="chart-box"><svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--cyan)"/><stop offset="1" stop-color="var(--btn)"/></linearGradient></defs>' + grid + bars + '</svg><div class="chart-tip"></div></div>';
}

function lvDonut(items){
  const total = items.reduce((t, x) => t + x.n, 0);
  if (!total) return '<div class="chart-empty">No sections yet</div>';
  const R = 48, C = 2 * Math.PI * R; let off = 0, segs = '';
  items.forEach(x => { if (!x.n) return; const len = x.n / total * C; const dl = Math.max(0, len - 2); segs += '<circle class="anim-ring" cx="66" cy="66" r="' + R + '" fill="none" style="stroke:' + x.c + ';--d:' + dl + ';--c:' + (C - dl) + ';animation-duration:' + (len / C * 1.4).toFixed(2) + 's;animation-delay:' + (0.15 + off / C * 1.4).toFixed(2) + 's;animation-timing-function:linear" stroke-width="14" stroke-dasharray="' + dl + ' ' + (C - dl) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 66 66)"/>';  off += len; });
  return '<div class="donut-wrap"><svg viewBox="0 0 132 132"><circle cx="66" cy="66" r="' + R + '" fill="none" style="stroke:var(--bg4)" stroke-width="14"/>' + segs + '<text class="donut-center" x="66" y="68" text-anchor="middle">' + total + '</text><text class="donut-center-sub" x="66" y="82" text-anchor="middle">sections</text></svg><div class="donut-legend">' +
    items.map(x => '<div><i style="background:' + x.c + '"></i>' + x.l + '<b>' + x.n + '</b></div>').join('') + '</div></div>';
}

/* ---------- FOLDERS ---------- */
function renderFolders() {
  const list = document.getElementById('folderList');
  const allActive = !activeFolderId && !publicViewOn && !adminViewOn;
  let html = `<div class="folder-item${allActive ? ' active' : ''}" onclick="lvAllSections()"><i class="ti ti-stack-2"></i><span class="folder-name">All Sections</span><span class="folder-count">${sections.length}</span></div>`;
  if (!folders.length) {
    list.innerHTML = html + '<div class="folder-empty">No folders yet.<br>Create one with New Folder.</div>';
    return;
  }
  html += folders.map(f => {
    const count = sections.filter(s => s.folder_id === f.id).length;
    const active = activeFolderId === f.id;
    return `<div class="folder-item${active ? ' active' : ''}" onclick="selectFolder('${f.id}')">
      <i class="ti ti-${active ? 'folder-open' : 'folder'}"></i>
      <span class="folder-name">${esc(f.name)}</span>
      <span class="folder-count">${count}</span>
      <button class="folder-del" title="Delete folder" onclick="deleteFolder('${f.id}',event)"><i class="ti ti-trash"></i></button>
    </div>`;
  }).join('');
  list.innerHTML = html;
}

function selectFolder(id) {
  if (adminViewOn) return;
  if (publicViewOn) exitPublicView();
  activeFolderId = activeFolderId === id ? null : id;
  const f = folders.find(x => x.id === id);
  if (activeFolderId && f) {
    const n = sections.filter(s => s.folder_id === f.id).length;
    lvSetHeader(f.name, n + (n === 1 ? ' section' : ' sections') + ' in this folder.');
  } else {
    lvSetHeader('All Sections', LV_SUB_ALL);
  }
  renderFolders(); renderSections();
}

function lvAllSections() {
  if (adminViewOn) return;
  if (publicViewOn) exitPublicView();
  activeFolderId = null;
  lvSetHeader('All Sections', LV_SUB_ALL);
  renderFolders(); renderSections();
}

/* ---------- SECTION CARD ---------- */
function sectionCard(s, isAdminCard, ownerName='') {
  const tagClass = {section:'tag-section',header:'tag-header',snippet:'tag-snippet',template:'tag-template'}[s.type]||'tag-section';
  const dt = new Date(s.updated_at||s.created_at).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'2-digit'});
  const lines = s.code === undefined ? '...' : s.code.split('\n').length;
  const safeImg = lvSafeImg(s.image_data);
  const imgHtml = safeImg
    ? `<img class="card-image" src="${safeImg}" alt="${esc(s.name)}" loading="lazy" />`
    : `<div class="card-image-placeholder"><i class="ti ti-photo-off"></i><span>No preview</span></div>`;
  const canEdit = !isAdminCard || can('edit_all_sections');
  const isOwn = !!currentUser && s.user_id === currentUser.id;
  const st = s.status || 'draft';
  const stCls = st === 'live' ? 'pill-cyan' : (st === 'tested' ? 'pill-amber' : 'pill-slate');
  const tags = (s.tags || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 3).map(t => `<span class="card-owner-tag" style="color:var(--text2);background:var(--bg3);border-color:var(--border)">#${esc(t)}</span>`).join('');
  const floatBtns = isOwn
    ? `${lvFavBtn(s)}<button class="card-btn vis" onclick="toggleVisibility('${s.id}')" title="${s.is_public?'Public: click to make private':'Private: click to make public'}"><i class="ti ti-${s.is_public?'world':'lock'}"></i></button>`
    : '';
  return `<div class="section-card">
    <div class="card-media">${imgHtml}${floatBtns ? `<div class="card-float">${floatBtns}</div>` : ''}</div>
    <div class="card-header">
      <div class="card-title">${esc(s.name)}</div>
      <div class="card-tag ${tagClass}">${esc(s.type)}</div>
    </div>
    <div class="card-body">
      <div class="card-desc">${s.description?esc(s.description):'<span class="none">No description</span>'}</div>
      <div class="card-meta">
        <span><i class="ti ti-calendar"></i>${dt}</span>
        <span><i class="ti ti-file-code"></i>${lines} lines</span>
        ${s.copy_count ? `<span><i class="ti ti-copy"></i>${s.copy_count}</span>` : ''}
        ${ownerName?`<span class="card-owner-tag"><i class="ti ti-user"></i> ${esc(ownerName)}</span>`:''}
        ${s.notes ? `<span title="${esc(s.notes)}"><i class="ti ti-notes"></i>Note</span>` : ''}
      </div>
      <div class="card-pills">
        ${isOwn ? `<span class="pill ${s.is_public?'pill-green':'pill-slate'}">${s.is_public?'Public':'Private'}</span>` : ''}
        <span class="pill ${stCls}">${esc(st)}</span>${tags}
      </div>
    </div>
    <div class="card-actions">
      <button class="card-btn" onclick="viewSectionById('${s.id}',${isAdminCard})" title="View"><i class="ti ti-eye"></i></button>
      <button class="card-btn" onclick="copyCodeById('${s.id}',${isAdminCard})" title="Copy code"><i class="ti ti-copy"></i></button>
      <button class="card-btn" onclick="lvDownload('${s.id}')" title="Download .liquid file"><i class="ti ti-code"></i></button>
      ${s.css?'<button class="card-btn txt" onclick="lvCopyCss(\''+s.id+'\')" title="Copy CSS">CSS</button>':''}
      <button class="card-btn" onclick="lvSendChat('${s.id}')" title="Send in chat"><i class="ti ti-send"></i></button>
      ${canEdit&&!isAdminCard?`<button class="card-btn" onclick="editSection('${s.id}')" title="Edit"><i class="ti ti-pencil"></i></button>`:''}${can('edit_all_sections')&&isAdminCard?`<button class="card-btn" onclick="lvAdminEdit('${s.id}')" title="Edit"><i class="ti ti-pencil"></i></button>`:''}
      ${canEdit&&!isAdminCard?`<button class="card-btn del" onclick="deleteSection('${s.id}')" title="Delete"><i class="ti ti-trash"></i></button>`:''}
    </div>
  </div>`;
}

function lvChips(s){
  const st = s.status || 'draft';
  const cls = st === 'live' ? 'pill-cyan' : (st === 'tested' ? 'pill-amber' : 'pill-slate');
  return `<span class="pill ${cls}">${esc(st)}</span>`;
}
function lvFavBtn(s){
  return currentUser && s.user_id === currentUser.id
    ? `<button class="card-btn fav${s.is_fav ? ' on' : ''}" onclick="lvFav('${s.id}')" title="Favorite"><i class="ti ti-star${s.is_fav ? '-filled' : ''}"></i></button>` : '';
}

/* ---------- STATS ---------- */
function updateStats(){
  setEl('statTotal', sections.length);
  setEl('statFolders', folders.length);
  setEl('statUsers', isSuper ? 'Main Admin' : (isAdmin ? 'Admin' : 'User'));
  lvSpark('sparkSections', lvDaily(sections, 14).map(x => x.n), true, lvBase(sections, 14));
  lvSpark('sparkFolders', lvDaily(folders, 14).map(x => x.n), true, lvBase(folders, 14));
}

/* ---------- PUBLIC LIBRARY ---------- */
let libTab = 'all', libView = 'grid', libPage = 1;
const LIB_QUOTA = 2 * 1024 * 1024 * 1024;   // 2 GB

function libSetTab(t){
  libTab = t; libPage = 1;
  document.querySelectorAll('#libTabs .lib-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  renderSections();
}
function libSetView(m){
  libView = m; libPage = 1;
  document.getElementById('libViewGrid').classList.toggle('on', m === 'grid');
  document.getElementById('libViewList').classList.toggle('on', m === 'list');
  renderSections();
}
function libQuery(){ libPage = 1; renderSections(); }
function libGo(p){ libPage = p; renderSections(); const m = document.querySelector('.main'); if (m) m.scrollTo({ top: 0, behavior: 'smooth' }); }

function libBytes(s){ return (s.image_data || '').length + (s.code || '').length + (s.css || '').length + (s.description || '').length + (s.notes || '').length; }
function libFmt(b){
  if (b >= 1024 * 1024 * 1024) return (b / 1073741824).toFixed(2).replace(/\.?0+$/, '') + ' GB';
  if (b >= 1024 * 1024) return Math.round(b / 1048576) + ' MB';
  if (b >= 1024) return Math.round(b / 1024) + ' KB';
  return b + ' B';
}
function libDelta(id, list){
  const el = document.getElementById(id); if (!el) return;
  const cut = Date.now() - 7 * 864e5;
  const recent = list.filter(x => new Date(x.created_at).getTime() >= cut).length;
  const before = list.length - recent;
  if (!recent) { el.className = 'lib-delta flat'; el.innerHTML = '<i class="ti ti-minus"></i> No change'; return; }
  const pct = before > 0 ? Math.round(recent / before * 100) : 100;
  el.className = 'lib-delta';
  el.innerHTML = '<i class="ti ti-arrow-up"></i> +' + pct + '%';
}
function libSparkC(id, vals, color, base){
  lvSpark(id, vals, true, base);
  const el = document.getElementById(id); if (!el || !color) return;
  el.querySelectorAll('stop').forEach(s => s.setAttribute('stop-color', color));
  el.querySelectorAll('path[style]').forEach(p => p.style.stroke = color);
}
function libStats(owners){
  const folderIds = new Set(publicSections.map(s => s.folder_id).filter(Boolean));
  setEl('libSecN', publicSections.length);
  setEl('libFolN', folderIds.size);
  setEl('libUsrN', owners.length);
  libDelta('libSecD', publicSections);
  // folders: one entry per folder, dated by its oldest public section
  const fd = {}; publicSections.forEach(s => { if (!s.folder_id) return; const t = new Date(s.created_at).getTime(); if (!fd[s.folder_id] || t < fd[s.folder_id]) fd[s.folder_id] = t; });
  const folderList = Object.values(fd).map(t => ({ created_at: new Date(t).toISOString() }));
  libDelta('libFolD', folderList);
  // contributors: one entry per user, dated by their first public section
  const ud = {}; publicSections.forEach(s => { const t = new Date(s.created_at).getTime(); if (!ud[s.user_id] || t < ud[s.user_id]) ud[s.user_id] = t; });
  const userList = Object.values(ud).map(t => ({ created_at: new Date(t).toISOString() }));
  libSparkC('libSecSp', lvDaily(publicSections, 14).map(x => x.n), 'var(--cyan)', lvBase(publicSections, 14));
  libSparkC('libFolSp', lvDaily(folderList, 14).map(x => x.n), 'var(--purple)', lvBase(folderList, 14));
  libSparkC('libUsrSp', lvDaily(userList, 14).map(x => x.n), 'var(--green)', lvBase(userList, 14));
  // storage ring
  const used = publicSections.reduce((t, x) => t + libBytes(x), 0);
  const pct = Math.min(100, used / LIB_QUOTA * 100);
  setEl('libStoN', libFmt(used));
  document.getElementById('libStoOf').innerHTML = 'of 2 GB<span class="lib-pct-m"> \u00b7 ' + (pct < 1 && used ? '<1' : Math.round(pct)) + '%</span>';
  const R = 27, C = 2 * Math.PI * R, dash = Math.max(pct > 0 ? 3 : 0, pct / 100 * C);
  const ring = document.getElementById('libStoRing'), rsig = dash.toFixed(2);
  if (ring.dataset.sig !== rsig || !ring.firstChild) {
    ring.dataset.sig = rsig;
    ring.innerHTML =
      '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="' + R + '" fill="none" style="stroke:var(--border-strong)" stroke-width="5" opacity=".55"/>' +
      '<circle class="anim-ring" cx="32" cy="32" r="' + R + '" fill="none" style="stroke:var(--cyan);--d:' + dash + ';--c:' + C + '" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + C + '"/></svg>' +
      '<div class="rt">' + (pct < 1 && used ? '<1' : Math.round(pct)) + '%</div>';
  }
}
function libStack(imgs){
  const ph = '<div class="ls-ph"><i></i><i></i><i></i><b></b></div>';
  const cells = [0, 1, 2].map(i => {
    const im = imgs[i];
    const inner = im ? '<img src="' + im + '" alt="" loading="lazy" />' : ph;
    return '<div class="ls l' + (i + 1) + '">' + inner + '</div>';
  });
  return '<div class="lib-stack">' + cells.reverse().join('') + '</div>';
}

function renderPublicFolders(grid) {
  // ---- group by contributor ----
  const map = {};
  publicSections.forEach(s => {
    const o = map[s.user_id] || (map[s.user_id] = { id: s.user_id, name: s._ownerName || 'user', secs: [] });
    o.secs.push(s);
  });
  const allOwners = Object.values(map);
  libStats(allOwners);

  // ---- folder dropdown (keeps current choice) ----
  const fsel = document.getElementById('libFolderSel');
  const curF = fsel.value;
  const fids = [...new Set(publicSections.map(s => s.folder_id).filter(Boolean))];
  const fopts = fids.map(id => ({ id, name: publicFolderMap[id] || 'Folder' })).sort((x, y) => x.name.localeCompare(y.name));
  const sig = fopts.map(f => f.id + f.name).join('|');
  if (fsel.dataset.sig !== sig) {
    fsel.innerHTML = '<option value="">All Folders</option>' + fopts.map(f => '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>').join('');
    fsel.dataset.sig = sig;
    fsel.value = fopts.some(f => f.id === curF) ? curF : '';
  }

  // ---- filters ----
  const q = (document.getElementById('libSearch').value || v('searchInput') || '').trim().toLowerCase();
  const fF = fsel.value, fT = document.getElementById('libTypeSel').value, fS = document.getElementById('libStatusSel').value;
  let owners = allOwners.map(o => {
    let secs = o.secs;
    if (fF) secs = secs.filter(s => s.folder_id === fF);
    if (fT) secs = secs.filter(s => s.type === fT);
    if (fS) secs = secs.filter(s => (s.status || 'draft') === fS);
    if (q && !o.name.toLowerCase().includes(q)) {
      secs = secs.filter(s =>
        (s.name || '').toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q) ||
        (s.tags || '').toLowerCase().includes(q) || (publicFolderMap[s.folder_id] || '').toLowerCase().includes(q));
    }
    const last = secs.reduce((m, s) => Math.max(m, new Date(s.updated_at || s.created_at).getTime()), 0);
    const withImg = secs.filter(s => lvSafeImg(s.image_data))
      .sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
    return {
      id: o.id, name: o.name, count: secs.length, last,
      folders: new Set(secs.map(s => s.folder_id).filter(Boolean)).size || (secs.length ? 1 : 0),
      imgs: withImg.slice(0, 3).map(s => s.image_data)
    };
  }).filter(o => o.count > 0);

  const isMe = o => !!currentUser && o.id === currentUser.id;
  owners.sort((a, b) => {
    if (isMe(a) !== isMe(b)) return isMe(a) ? -1 : 1;
    if (libTab === 'most') return b.count - a.count || a.name.localeCompare(b.name);
    if (libTab === 'recent') return b.last - a.last;
    if (libTab === 'az') return a.name.localeCompare(b.name);
    return b.last - a.last;
  });
  setEl('libTabN', allOwners.length);

  const pager = document.getElementById('libPager');
  if (!owners.length) {
    grid.classList.remove('lib-grid', 'lib-list');
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
      <div class="empty-icon"><i class="ti ti-code-off"></i></div>
      <div class="empty-title">No Public Sections</div>
      <div class="empty-sub">Nothing found in the public library</div>
    </div>`;
    pager.classList.remove('has');
    return;
  }

  // ---- paging ----
  const per = libView === 'list' ? 8 : 6;
  const pages = Math.max(1, Math.ceil(owners.length / per));
  if (libPage > pages) libPage = pages;
  const from = (libPage - 1) * per, slice = owners.slice(from, from + per);

  grid.classList.add(libView === 'list' ? 'lib-list' : 'lib-grid');
  grid.classList.remove(libView === 'list' ? 'lib-grid' : 'lib-list');
  grid.innerHTML = slice.map(o => {
    const mine = isMe(o);
    const crown = mine && isAdmin ? '<div class="lib-crown"><i class="ti ti-crown"></i></div>' : '';
    return `<div class="pub-folder lib-card${mine ? ' mine' : ''}" onclick="openPublicOwner('${o.id}')">
      ${crown}
      <div class="lib-card-main">
        <div class="pub-folder-icon ${lvAvClass(o.id)}">${esc(lvInit(o.name))}</div>
        <div class="pub-folder-info">
          <div class="pub-folder-name">${esc(o.name)}${mine ? '<span class="pub-folder-you">(You)</span>' : ''}</div>
          <div class="pub-folder-meta"><i class="ti ti-stack-2"></i> ${o.count} Section${o.count === 1 ? '' : 's'}</div>
          <span class="lib-folder-pill"><i class="ti ti-folder"></i> ${o.folders} Folder${o.folders === 1 ? '' : 's'}</span>
        </div>
        ${libStack(o.imgs)}
      </div>
      <div class="pub-folder-foot"><span><i class="ti ti-calendar"></i> Updated ${lvAgo(o.last)}</span><i class="ti ti-chevron-right"></i></div>
    </div>`;
  }).join('');

  // ---- pager ----
  const to = Math.min(owners.length, from + per);
  let btns = `<button onclick="libGo(1)" ${libPage === 1 ? 'disabled' : ''} title="First"><i class="ti ti-chevrons-left"></i></button>` +
             `<button onclick="libGo(${libPage - 1})" ${libPage === 1 ? 'disabled' : ''} title="Previous"><i class="ti ti-chevron-left"></i></button>`;
  const s0 = Math.max(1, Math.min(libPage - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  for (let p = s0; p <= e0; p++) btns += `<button class="${p === libPage ? 'on' : ''}" onclick="libGo(${p})">${p}</button>`;
  btns += `<button onclick="libGo(${libPage + 1})" ${libPage === pages ? 'disabled' : ''} title="Next"><i class="ti ti-chevron-right"></i></button>` +
          `<button onclick="libGo(${pages})" ${libPage === pages ? 'disabled' : ''} title="Last"><i class="ti ti-chevrons-right"></i></button>`;
  pager.innerHTML = `<div class="lp-info">Showing ${from + 1} \u2013 ${to} of ${owners.length} contributor${owners.length === 1 ? '' : 's'}</div><div class="lp-btns">${btns}</div>`;
  pager.classList.add('has');
}

/* ---------- ADMIN ANALYTICS ---------- */
function lvRenderAnalytics(){
  if (!document.getElementById('adAnalytics')) return;
  const profiles = window.lvAdminProfiles || [], secs = adminSectionsCache || [], fols = window.lvAdminFolders || [];
  const u = lvDaily(profiles, 14), sd = lvDaily(secs, 14), fd = lvDaily(fols, 14);
  const last7 = a => a.slice(-7).reduce((t, x) => t + x.n, 0);
  setEl('anUsers7', last7(u));
  setEl('anSections7', last7(sd));
  setEl('anCopies', secs.reduce((t, x) => t + (x.copy_count || 0), 0));
  const delta = (id, n) => { const el = document.getElementById(id); if (!el) return; el.className = 'kpi-delta' + (n ? '' : ' flat'); el.innerHTML = '<i class="ti ti-' + (n ? 'trending-up' : 'minus') + '"></i> ' + (n ? '+' + n : 'No change') + ' this week'; };
  delta('dUsers', last7(u)); delta('dSections', last7(sd)); delta('dFolders', last7(fd));
  lvSpark('spUsers', u.map(x => x.n), true, lvBase(profiles, 14)); lvSpark('spSections', sd.map(x => x.n), true, lvBase(secs, 14)); lvSpark('spFolders', fd.map(x => x.n), true, lvBase(fols, 14));
  document.getElementById('anUsersChart').innerHTML = lvAreaChart(u);
  document.getElementById('anSectionsChart').innerHTML = lvBarChart(sd);
  const top = secs.filter(x => (x.copy_count || 0) > 0).sort((a, b) => (b.copy_count || 0) - (a.copy_count || 0)).slice(0, 5);
  const mx = top.length ? top[0].copy_count : 1;
  document.getElementById('anTop').innerHTML = top.length ? top.map(x => `<div class="lv-top-row" onclick="viewSectionById('${x.id}',true)" title="Open section">
      <div class="lv-top-name">${esc(x.name)}<span class="p-sub"> ${esc(x._ownerName || '')}</span></div>
      <div class="lv-top-bar"><div style="width:${Math.max(6, Math.round(x.copy_count / mx * 100))}%"></div></div>
      <div class="lv-top-n">${x.copy_count}</div>
    </div>`).join('') : '<div class="chart-empty">No copies recorded yet</div>';
  const cnt = t => secs.filter(x => (x.type || 'section') === t).length;
  document.getElementById('anBreakdown').innerHTML = lvDonut([
    { l: 'Section', n: cnt('section'), c: 'var(--btn)' }, { l: 'Header', n: cnt('header'), c: 'var(--cyan)' },
    { l: 'Snippet', n: cnt('snippet'), c: 'var(--warning)' }, { l: 'Template', n: cnt('template'), c: 'var(--purple)' }]);
  lvOnlineStat();
}

function lvAdminTab(t){
  const p = document.getElementById('adminPanel'); if (!p) return;
  p.setAttribute('data-tab', t);
  document.querySelectorAll('.adm-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  if (t === 'traffic') lvTrStart(); else lvTrStop();
}
function lvAdminTabsSync(){
  const hide = (tab, off) => { const b = document.querySelector('.adm-tab[data-tab="' + tab + '"]'); if (b) b.style.display = off ? 'none' : ''; };
  hide('broadcast', !can('broadcast'));
  hide('reports', !can('manage_users'));
  hide('activity', !can('view_login_logs') && !can('view_audit'));
  hide('traffic', !can('view_login_logs') && !can('view_audit'));
  hide('prompts', !can('view_prompts') && !isAdmin);
  const cur = document.getElementById('adminPanel').getAttribute('data-tab');
  const b = document.querySelector('.adm-tab[data-tab="' + cur + '"]');
  if (b && b.style.display === 'none') lvAdminTab('overview');
}

/* ---------- PERMISSIONS ---------- */
const PERM_ICONS = { full_admin: 'crown', admin_console: 'layout-dashboard', view_all_sections: 'eye', edit_all_sections: 'pencil', bulk_actions: 'stack-2', view_all_chats: 'headset', delete_conversations: 'trash', view_unsent: 'mail', support_center: 'lifebuoy', view_login_logs: 'device-desktop-analytics', view_prompts: 'sparkles', edit_user_names: 'user-edit', manage_users: 'users', view_audit: 'clipboard-list', broadcast: 'speakerphone', hide_users: 'eye-off' };

function permRenderList() {
  const q = v('permSearch').toLowerCase();
  const list = permProfiles.filter(p => !q || (p.display_name || '').toLowerCase().includes(q) || (p.email || '').toLowerCase().includes(q));
  document.getElementById('permList').innerHTML = list.length ? list.map(p => {
    const lbl = permLabel(p);
    const hot = lbl !== 'USER';
    const nm = p.display_name || p.email || 'user';
    return `<div class="chat-row${permSel === p.id ? ' active' : ''}" onclick="permSelect('${p.id}')">
      <div class="cr-av"><span class="avatar ${lvAvClass(p.id)}">${esc(lvInit(nm))}</span></div>
      <div class="chat-row-top"><span class="chat-row-name">${esc(nm)}</span><span class="pill ${p.email === ADMIN_EMAIL ? 'pill-green' : (hot ? 'pill-blue' : 'pill-slate')}">${esc(lbl.charAt(0) + lbl.slice(1).toLowerCase())}</span></div>
      <div class="chat-row-prev">${esc(p.email || '')}</div>
    </div>`;
  }).join('') : '<div class="bin-empty">No users found</div>';
}

function permRenderBody() {
  const p = permProfiles.find(x => x.id === permSel);
  const body = document.getElementById('permBody'), foot = document.getElementById('permFoot');
  if (!p) {
    setEl('permHeadTitle', 'Select a user');
    foot.style.display = 'none';
    body.innerHTML = '<div class="bin-empty">Select a user on the left to manage their permissions</div>';
    return;
  }
  const nm = p.display_name || p.email || 'user';
  setEl('permHeadTitle', nm);
  const head = `<div class="perm-user"><span class="avatar ${lvAvClass(p.id)}">${esc(lvInit(nm))}</span><div><div class="pu-name">${esc(nm)}</div><div class="pu-mail">${esc(p.email || '')}</div></div><span class="pill ${p.email === ADMIN_EMAIL ? 'pill-green' : 'pill-slate'}">${esc(permLabel(p).charAt(0) + permLabel(p).slice(1).toLowerCase())}</span></div>`;
  if (p.email === ADMIN_EMAIL) {
    foot.style.display = 'none';
    body.innerHTML = head + '<div class="bin-empty">The main admin always has every permission.</div>';
    return;
  }
  foot.style.display = 'block';
  const full = !!permDraft.full_admin;
  const total = PERM_LIST.length + 1;
  const sel = full ? total : PERM_LIST.filter(x => permDraft[x.k]).length;
  const card = (k, title, desc, checked, disabled, extra) => `<label class="perm-card${checked ? ' on' : ''}${disabled ? ' dis' : ''}${extra || ''}">
    <span class="pc-ic"><i class="ti ti-${PERM_ICONS[k] || 'shield-check'}"></i></span>
    <span class="pc-tx"><b>${esc(title)}</b><span>${esc(desc)}</span></span>
    <input type="checkbox" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} onchange="permToggle('${k}',this.checked)"></label>`;
  body.innerHTML = head +
    `<div class="perm-box"><div class="perm-box-head"><h4><i class="ti ti-layers-subtract"></i><span>Role Presets<p>Quickly assign a predefined role with recommended permissions</p></span></h4></div>
      <div class="perm-presets">
        <button class="phi-btn" onclick="permPreset('full')"><i class="ti ti-crown"></i> Full Admin</button>
        <button class="phi-btn" onclick="permPreset('moderator')"><i class="ti ti-shield-check"></i> Moderator</button>
        <button class="phi-btn" onclick="permPreset('editor')"><i class="ti ti-pencil"></i> Section Editor</button>
        <button class="phi-btn" onclick="permPreset('support')"><i class="ti ti-headset"></i> Support Agent</button>
        <button class="phi-btn danger" onclick="permPreset('none')"><i class="ti ti-trash"></i> Remove All</button>
      </div></div>
    <div class="perm-box"><div class="perm-box-head"><h4><i class="ti ti-key"></i><span>Permissions<p>Select the permissions for this user</p></span></h4><span class="perm-count">${sel} of ${total} selected</span></div>
      <div class="perm-grid">` +
    card('full_admin', 'Full admin', 'Every permission below, including any added in future', full, false, ' gold perm-wide') +
    PERM_LIST.map(x => card(x.k, x.t, x.d, full || !!permDraft[x.k], full)).join('') + '</div></div>';
}

/* ---------- top search + keyboard ---------- */
function lvTopSearch(el){ const i = document.getElementById('searchInput'); if (i) i.value = el.value; if (!adminViewOn) renderSections(); }

/* ---------- add / edit modal helpers ---------- */
let lvAddTouched = {};
function lvAddTouch(k){ lvAddTouched[k] = true; lvAddCheck(); }
function lvDescCount(){ const d = document.getElementById('secDesc'); setEl('secDescCount', d.value.length + ' / 250'); }
function lvAddCheck(){
  const done = {
    name: !!document.getElementById('secName').value.trim(),
    type: !!lvAddTouched.type,
    folder: !!document.getElementById('secFolder').value,
    status: !!lvAddTouched.status,
    code: !!document.getElementById('secCode').value.trim()
  };
  document.querySelectorAll('#addChecklist li').forEach(li => li.classList.toggle('done', !!done[li.dataset.k]));
}
function lvAddReset(editing){
  lvAddTouched = editing ? { type: true, status: true } : {};
  lvDescCount(); lvAddCheck();
  ['secCode', 'secCss'].forEach(id => { const t = document.getElementById(id); if (t) t.style.minHeight = id === 'secCss' ? '140px' : ''; });
}
function lvCodeCopy(id){ const t = document.getElementById(id); if (!t || !t.value) { showToast('Nothing to copy', 'warn'); return; } navigator.clipboard.writeText(t.value).then(() => showToast('Code copied'), () => showToast('Copy failed', 'error')); }
function lvCodeExpand(id){ const t = document.getElementById(id); if (!t) return; const big = t.style.minHeight === '520px'; t.style.minHeight = big ? (id === 'secCss' ? '140px' : '') : '520px'; }

/* ---------- auth screen helpers ---------- */
function lvEye(btn){
  const inp = btn.parentElement.querySelector('input'); if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  btn.innerHTML = '<i class="ti ti-eye' + (show ? '-off' : '') + '"></i>';
}

/* ---------- profile tabs ---------- */
function lvProfTab(t){
  const pass = t === 'pass';
  document.getElementById('profPaneDet').style.display = pass ? 'none' : 'flex';
  document.getElementById('profPanepass').style.display = pass ? 'flex' : 'none';
  document.getElementById('profTabDet').classList.toggle('on', !pass);
  document.getElementById('profTabPass').classList.toggle('on', pass);
  document.getElementById('profileModal').classList.toggle('prof-on-pass', pass);
  const sb2 = document.getElementById('profSaveBtn');
  if (sb2) sb2.style.visibility = pass ? 'hidden' : '';
}
