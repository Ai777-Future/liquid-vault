// Store-wise tags: private to each user and never shown in the public library
let lvStores = {};          // section id -> list of store names
let lvStoresUser = null;

async function lvLoadStores(){
  const uid = currentUser.id;
  const { data, error } = await sb.from('lv_section_stores').select('section_id,stores').eq('user_id', uid);
  if (error) { showToast('Could not load store tags', 'error'); return; }
  lvStores = Object.fromEntries((data || []).map(r => [r.section_id, r.stores || []]));
  lvStoreOptions();
  renderSections();
}

function lvStoreOptions(){
  const sel = document.getElementById('storeFilter');
  const old = sel.value;
  const names = [...new Set(Object.values(lvStores).flat())].sort((a, b) => a.localeCompare(b));
  sel.length = 1;
  names.forEach(n => sel.add(new Option(n, n)));
  sel.value = names.includes(old) ? old : '';
}

async function lvEditStores(id){
  const input = prompt('Which stores use this section? Separate names with commas.', (lvStores[id] || []).join(', '));
  if (input === null) return;
  const stores = [...new Set(input.split(',').map(x => x.trim()).filter(Boolean))];
  const { error } = await sb.from('lv_section_stores').upsert({ section_id: id, user_id: currentUser.id, stores });
  if (error) { showToast('Could not save: ' + error.message, 'error'); return; }
  lvStores[id] = stores;
  lvStoreOptions();
  renderSections();
}

// Filter dropdown next to the sort box
(function(){
  const sel = document.createElement('select');
  sel.id = 'storeFilter';
  sel.className = 'sort-select';
  sel.add(new Option('All Stores', ''));
  sel.onchange = () => renderSections();
  document.getElementById('sortSelect').after(sel);

  const baseFilter = lvFilter;
  lvFilter = list => {
    const out = baseFilter(list);
    return !publicViewOn && sel.value ? out.filter(s => (lvStores[s.id] || []).includes(sel.value)) : out;
  };

  const baseCard = sectionCard;
  sectionCard = function(s, isAdminCard, ownerName){
    const html = baseCard(s, isAdminCard, ownerName);
    if (isAdminCard || !currentUser || s.user_id !== currentUser.id) return html;
    const chips = (lvStores[s.id] || []).map(n => '<span class="pill pill-cyan">' + esc(n) + '</span>').join('');
    return html.replace('<div class="card-pills">', '<div class="card-pills">' + chips
      + '<button type="button" class="pill pill-slate" style="cursor:pointer" onclick="lvEditStores(\'' + s.id + '\')">+ Store</button>');
  };

  setInterval(() => {
    const uid = currentUser ? currentUser.id : null;
    if (uid === lvStoresUser) return;
    lvStoresUser = uid;
    lvStores = {};
    if (uid) lvLoadStores();
  }, 700);
})();
