// Event listeners and wrappers for the helpers
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    const t = document.getElementById('topSearch');
    if (t && t.offsetParent !== null) { e.preventDefault(); t.focus(); t.select(); }
  }
});
(function(){
  const wrap = (name, editing) => { const f = window[name]; if (typeof f !== 'function') return; window[name] = function(){ const r = f.apply(this, arguments); lvAddReset(editing); return r; }; };
  wrap('openAddModal', false); wrap('editSection', true); wrap('lvAdminEdit', true);
  const pd = window.openProfile;
})();
(function(){ const e = document.getElementById('authYear'); if (e) e.textContent = new Date().getFullYear(); })();
