// Approximate Liquid preview. The section runs in a sandboxed iframe with no access to the login session.
const LV_LIQUID = 'https://cdn.jsdelivr.net/npm/liquidjs@10.21.0/dist/liquid.browser.min.js';

// Runs inside the iframe
function lvPreviewRuntime(code, css, store){
  let schema = {};
  code = code.replace(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/, (m, j) => { try { schema = JSON.parse(j); } catch (e) {} return ''; });
  const tag = (name, html) => { code = code.replace(new RegExp('{%-?\\s*' + name + '\\b[\\s\\S]*?-?%}', 'g'), () => html); };
  tag('style', '<style>'); tag('endstyle', '</style>');
  tag('stylesheet', '<style>'); tag('endstylesheet', '</style>');
  tag('javascript', '<script>'); tag('endjavascript', '<\/script>');
  tag('form', '<form onsubmit="return false">'); tag('endform', '</form>');
  ['paginate', 'endpaginate', 'render', 'include', 'section', 'sections', 'layout'].forEach(n => tag(n, ''));
  const defaults = list => Object.fromEntries((list || []).filter(s => s.id).map(s => [s.id, s.default ?? '']));
  const preset = ((schema.presets || [])[0] || {}).blocks;
  const types = (schema.blocks || []).filter(b => b.type[0] !== '@');
  const saved = store && store.blocks ? (store.block_order || Object.keys(store.blocks)).map(k => store.blocks[k]).filter(b => b && !b.disabled) : null;
  const list = saved || (preset ? Object.values(preset) : types);
  const blocks = list.map((b, i) => ({ id: 'b' + i, type: b.type, shopify_attributes: '',
    settings: { ...defaults((types.find(t => t.type === b.type) || {}).settings), ...(b.settings || {}) } }));
  const box = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#ddd"/></svg>');
  const product = { title: 'Sample product', price: 1999, url: '#', featured_image: box, images: [box], available: true };
  const products = [product, product, product, product];
  const engine = new liquidjs.Liquid();
  const url = v => typeof v === 'string' && /^(https:|data:)/.test(v) ? v : box;
  ['image_url', 'img_url', 'asset_url', 'file_url'].forEach(f => engine.registerFilter(f, url));
  engine.registerFilter('image_tag', v => '<img src="' + url(v) + '" alt="">');
  engine.registerFilter('placeholder_svg_tag', () => '<img src="' + box + '" alt="">');
  ['money', 'money_with_currency', 'money_without_trailing_zeros'].forEach(f => engine.registerFilter(f, v => '$' + (Number(v || 0) / 100).toFixed(2)));
  engine.registerFilter('t', v => String(v).split('.').pop().replace(/_/g, ' '));
  const data = {
    section: { id: 'preview', settings: { ...defaults(schema.settings), ...((store || {}).settings || {}) }, blocks },
    block: blocks[0], product, collection: { title: 'Sample collection', products, url: '#' },
    collections: {}, shop: { name: 'Sample store' }, settings: {}
  };
  engine.parseAndRender(code, data).then(html => {
    const doc = document.getElementById('root');
    doc.appendChild(document.createRange().createContextualFragment('<style>' + css + '</style>' + html));
  }).catch(e => { document.getElementById('root').textContent = 'Preview not possible: ' + e.message; });
}

// Accepts one section object or a whole template JSON file
function lvStoreSection(text, code){
  const json = JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, ''));
  if (!json.sections) return json;
  const score = x => Object.keys(x.settings || {}).filter(k => code.includes('settings.' + k)).length;
  return Object.values(json.sections).sort((a, b) => score(b) - score(a))[0];
}

// The Preview tab: upload index.json, add a section, see the estimate
function lvOpenPreview(){
  document.getElementById('lvPreview')?.remove();
  const page = document.createElement('div');
  page.id = 'lvPreview';
  page.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#0b1020;color:#fff;overflow:auto;padding:16px;font-size:14px';
  page.innerHTML = '<div style="max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:10px">'
    + '<div style="display:flex;justify-content:space-between;align-items:center"><h2>Section Preview</h2><button class="btn btn-ghost" data-act="close">Close</button></div>'
    + '<div>This is an <b>estimated preview</b>. Theme fonts, global CSS, store images and products are not included.</div>'
    + '<label id="pvStep1">1. Upload your theme\u2019s index.json (Shopify Admin \u2192 Themes \u2192 Edit code \u2192 templates)<br><input type="file" id="pvFile" accept=".json"></label>'
    + '<div id="pvStep2">2. Add a section: pick a saved one or paste its code<select class="form-input" id="pvPick"><option value="">Paste code below</option></select><textarea class="form-input" id="pvCode" rows="8" placeholder="Section Liquid code"></textarea></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" id="pvShow" data-act="show">Show preview</button><button class="btn btn-ghost" data-w="100%">Desktop</button><button class="btn btn-ghost" data-w="390px">Mobile</button></div>'
    + '<iframe id="pvFrame" sandbox="allow-scripts" style="display:none;width:100%;max-width:100%;height:75vh;border:0;background:#fff;align-self:center"></iframe></div>';
  document.body.appendChild(page);
  const $ = id => page.querySelector('#' + id);
  let json = '', css = '';
  sections.forEach(x => $('pvPick').add(new Option(x.name, x.id)));
  $('pvFile').onchange = async e => { json = e.target.files[0] ? await e.target.files[0].text() : ''; };
  $('pvCode').oninput = () => { css = ''; };
  $('pvPick').onchange = async e => {
    const id = e.target.value;
    if (!id) return;
    if (!(await lvNeedCode(id))) { showToast('Could not load the code', 'error'); return; }
    const x = sections.find(y => y.id === id);
    $('pvCode').value = x.code; css = x.css || '';
  };
  page.onclick = e => {
    const { w, act } = e.target.dataset;
    if (act === 'close') page.remove();
    if (w) $('pvFrame').style.width = w;
    if (act !== 'show') return;
    const code = $('pvCode').value;
    if (!json) { showToast('Please upload your index.json first', 'warn'); return; }
    if (!code.trim()) { showToast('Please add a section first', 'warn'); return; }
    let store;
    try { store = lvStoreSection(json, code); } catch (err) { showToast('This index.json is not valid', 'error'); return; }
    const arg = v => JSON.stringify(v || '').replace(/</g, '\\u003c');
    $('pvFrame').srcdoc = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;font-family:sans-serif;background:#fff;color:#111"><div id="root"></div>'
      + '<script src="' + LV_LIQUID + '"><\/script><script>(' + lvPreviewRuntime + ')(' + arg(code) + ',' + arg(css) + ',' + arg(store) + ')<\/script>';
    $('pvFrame').style.display = 'block';
  };
}

// First-visit tutorial: highlights one button at a time
const LV_TOUR = [
  ['#previewTabBtn', 'Preview', 'Check how a section looks. Upload index.json there first, then add the section.'],
  ['#addSectionBtn', 'Add Section', 'Click here to save a new section with its code and screenshot.'],
  ['#publicLibBtn', 'Public Library', 'Browse and copy sections shared by others.'],
  ['.tb-chat', 'Team Chat', 'Chat with your team and send them sections.']
];
function lvTour(){
  const steps = LV_TOUR.filter(t => document.querySelector(t[0])?.offsetParent);
  if (!steps.length) return;
  const spot = document.createElement('div'), card = document.createElement('div');
  spot.style.cssText = 'position:fixed;z-index:100001;border:2px solid #60a5fa;border-radius:12px;box-shadow:0 0 0 9999px rgba(0,0,0,.72);transition:all .4s';
  card.style.cssText = 'position:fixed;z-index:100002;width:270px;background:#111827;color:#fff;border-radius:12px;padding:14px;font-size:13px;line-height:1.5';
  document.body.append(spot, card);
  let n = 0;
  const end = () => { spot.remove(); card.remove(); };
  const draw = () => {
    const [sel, title, text] = steps[n];
    const el = document.querySelector(sel);
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    Object.assign(spot.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
    card.innerHTML = '<b>' + (n + 1) + '/' + steps.length + ' \u00b7 ' + title + '</b><p>' + text + '</p><button class="btn btn-ghost">Skip</button> <button class="btn btn-primary">' + (n === steps.length - 1 ? 'Done' : 'Next') + '</button>';
    card.style.left = Math.max(8, Math.min(r.left, innerWidth - 280)) + 'px';
    card.style.top = (r.bottom + 190 > innerHeight ? Math.max(8, r.top - 185) : r.bottom + 14) + 'px';
    const [skip, next] = card.querySelectorAll('button');
    skip.onclick = end;
    next.onclick = () => { if (++n < steps.length) draw(); else end(); };
  };
  draw();
}

// Starts the tutorial once, after the app is visible
let lvTourTicks = 0;
const lvTourWait = setInterval(() => {
  const app = document.getElementById('mainApp');
  // Wait until the app is open and any popup has stayed closed for a few seconds
  const popup = document.querySelector('#pkPromo.on');
  if (!app || getComputedStyle(app).display === 'none' || popup) { lvTourTicks = 0; return; }
  if (++lvTourTicks < 6) return;
  clearInterval(lvTourWait);
  lvTourStart();
}, 500);

// Shows the tutorial once per day per user, unless an admin has turned it off
async function lvTourStart(){
  if (!(await lvTourEnabled())) return;
  const key = 'lvTourDay:' + currentUser.id, today = new Date().toDateString();
  try {
    if (localStorage.getItem(key) === today) return;
    localStorage.setItem(key, today);
  } catch (e) {}
  lvTour();
}

async function lvTourEnabled(){
  const { data } = await sb.from('lv_tour_settings').select('tour_enabled').eq('id', 1).maybeSingle();
  return !data || data.tour_enabled !== false;
}

// Admin switch: applies to every user
async function lvToggleTour(){
  const next = !(await lvTourEnabled());
  if (!confirm('Turn the tutorial ' + (next ? 'ON' : 'OFF') + ' for all users?')) return;
  const { data, error } = await sb.from('lv_tour_settings').update({ tour_enabled: next }).eq('id', 1).select('id');
  if (error || !data?.length) { showToast('Could not change the tutorial setting', 'error'); return; }
  showToast('Tutorial is now ' + (next ? 'ON' : 'OFF'));
}
