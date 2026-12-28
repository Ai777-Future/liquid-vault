// ============================================================
//  ADMIN VIEW
// ============================================================
async function toggleAdminView(){
  if(!can('admin_console')&&!adminViewOn)return;
  adminViewOn=!adminViewOn;
  if (adminViewOn && publicViewOn) exitPublicView();
  document.getElementById('adminViewBtn').classList.toggle('active', adminViewOn);
  document.getElementById('sectionsGrid').style.display = adminViewOn ? 'none' : 'grid';
  document.getElementById('adminPanel').style.display = adminViewOn ? 'block' : 'none';
  document.getElementById('addSectionBtn').style.display = adminViewOn ? 'none' : 'flex';

  if(adminViewOn){
    setEl('headerTitle', 'Admin Dashboard');
    setEl('headerPath', 'Overview and complete control of your Liquid.Vault instance.');
    await loadAdminData();
  } else {
    setEl('headerTitle', 'All Sections');
    setEl('headerPath', LV_SUB_ALL);
  }
}

async function setAllMineVisibility(makePublic){
  if(!can('bulk_actions'))return;
  const msg=makePublic
    ?'Make ALL of your own sections public? Everyone will see them in the Public Library.'
    :'Make ALL of your own sections private? Other users will no longer see them in the Public Library.';
  if(!confirm(msg))return;
  const{data,error}=await sb.from('sections').update({is_public:makePublic}).eq('user_id',currentUser.id).is('deleted_at',null).select('id');
  if(error){showToast('Error: '+error.message,'error');return;}
  sections.forEach(x=>{x.is_public=makePublic;});
  adminSectionsCache.forEach(x=>{if(x.user_id===currentUser.id)x.is_public=makePublic;});
  if(makePublic) await loadPublicSections();
  else publicSections=publicSections.filter(x=>x.user_id!==currentUser.id);
  lvAudit('bulk_visibility',null,null,(data||[]).length+' of your own section(s) set to '+(makePublic?'public':'private'));
  showToast((data||[]).length+' section(s) set to '+(makePublic?'public':'private'));
}

async function setAllLibraryVisibility(makePublic){
  if(!can('bulk_actions'))return;
  const msg=makePublic
    ?"Make EVERY user's sections public? All sections of all users will appear in the Public Library."
    :'Make ALL sections currently in the Public Library private? Nobody except their owners will see them.';
  if(!confirm(msg))return;
  const{data,error}=await sb.from('sections').update({is_public:makePublic}).eq('is_public',!makePublic).is('deleted_at',null).select('id');
  if(error){showToast('Error: '+error.message,'error');return;}
  const count=(data||[]).length;
  if(!count){showToast('No sections were changed','warn');return;}
  await loadSections();
  await loadPublicSections();
  await loadAdminData();
  renderFolders();updateStats();
  lvAudit('bulk_visibility',null,null,count+' section(s) of all users set to '+(makePublic?'public':'private'));
  showToast(count+' section(s) set to '+(makePublic?'public':'private'));
}

async function toggleVisibility(id){
  const s=sections.find(x=>x.id===id)||publicSections.find(x=>x.id===id)||adminSectionsCache.find(x=>x.id===id);
  if(!s)return;
  const next=!s.is_public;
  const{error}=await sb.from('sections').update({is_public:next}).eq('id',id);
  if(error){showToast('Error: '+error.message,'error');return;}
  [sections,publicSections,adminSectionsCache].forEach(list=>{const x=list.find(y=>y.id===id);if(x)x.is_public=next;});
  if(!next)publicSections=publicSections.filter(x=>x.id!==id);
  showToast('Section is now '+(next?'public':'private'));
  if(adminViewOn)await loadAdminData();else renderSections();
}

async function loadAdminData(){
  // Load all profiles
  const{data:profiles}=await sb.rpc('get_all_profiles').order('created_at');
  // Load all sections (admin RLS allows this)
  const adminQuery=cols=>sb.from('sections').select(cols).is('deleted_at',null).order('updated_at',{ascending:false});
  let{data:allSections,error:secErr}=await adminQuery(PUB_LIGHT);
  if(secErr)({data:allSections,error:secErr}=await adminQuery('*'));
  if(secErr){showToast('Could not load admin data: '+secErr.message,'error');return;}
  // Load all folders
  const{data:allFolders}=await sb.from('folders').select('*').is('deleted_at',null);

  adminSectionsCache = lvKeepHeavy(allSections||[], adminSectionsCache);
  window.lvAdminProfiles = profiles||[];
  window.lvAdminFolders = allFolders||[];

  // Attach owner names to sections
  const profileMap={};
  (profiles||[]).forEach(p=>profileMap[p.id]=p.display_name||p.email);
  adminSectionsCache.forEach(s=>s._ownerName=profileMap[s.user_id]||s.user_id);

  // Stats
  const today=new Date().toDateString();
  const todayCount=(allSections||[]).filter(s=>new Date(s.created_at).toDateString()===today).length;
  setEl('adStatUsers', (profiles||[]).length);
  setEl('adStatFolders', (allFolders||[]).length);
  setEl('adStatSections', (allSections||[]).length);
  setEl('adStatToday', todayCount);

  (profiles||[]).forEach(p=>{ if(p.last_seen) chatLastSeen[p.id]=p.last_seen; });
  lvRenderUsers();
  lvRenderAnalytics();
  lvApplyAdminBoxes();

  // Sections grid
  const grid=document.getElementById('adminSectionsGrid');
  const latest=(allSections||[]).slice(0,30);
  if(!latest.length){
    grid.innerHTML='<div style="color:var(--text3);font-size:14px;letter-spacing:.04em;padding:20px 0">No sections yet</div>';
  } else {
    const draw=()=>{grid.innerHTML=adminSectionsCache.slice(0,30).map(s=>sectionCard(s,true,s._ownerName)).join('');};
    draw();
    const need=adminSectionsCache.slice(0,30).filter(s=>s.code===undefined).map(s=>s.id);
    if(need.length)lvFetchHeavy(need).then(ok=>{if(ok)draw();});   // not awaited
  }

  // Load all prompts
  const{data:allPrompts}=await sb.from('prompts').select('*').order('created_at',{ascending:false}).limit(50);
  const tbodyPrompts=document.getElementById('adminPromptsBody');
  if(!allPrompts?.length){
    tbodyPrompts.innerHTML='<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:20px">No prompts yet</td></tr>';
  } else {
    tbodyPrompts.innerHTML=(allPrompts||[]).map(p=>{
      const owner=profileMap[p.user_id]||p.user_id;
      const dt=new Date(p.created_at).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
      return`<tr>
        <td style="color:var(--pink)">${esc(owner)}</td>
        <td class="prompt-cell">${esc(p.prompt_text)}</td>
        <td style="color:var(--cyan)">${esc(p.theme||'--')}</td>
        <td style="color:var(--purple)">${esc(p.section_type||'--')}</td>
        <td style="color:var(--text3)">${dt}</td>
      </tr>`;
    }).join('');
  }

  document.getElementById('adminCtrlBox').style.display = can('bulk_actions') ? '' : 'none';
  if (can('support_center')) loadAdminFeedback();
  if (can('view_login_logs')) loadLoginLogs();
  if (can('broadcast')) { lvAnnAdminLoad(); lvMaintFill(); }
  if (can('view_audit')) lvAuditLoad();
  if (can('manage_users')) { lvAppealsLoad(); lvReportsLoad(); }
}
