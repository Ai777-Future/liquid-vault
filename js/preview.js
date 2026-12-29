// Approximate Liquid preview. The section runs in a sandboxed iframe with no access to the login session.
const LV_LIQUID = 'https://cdn.jsdelivr.net/npm/liquidjs@10.21.0/dist/liquid.browser.min.js';

// Runs inside the iframe
function lvPreviewRuntime(code, css, store){
  // Show errors on screen instead of a blank page
  const report = msg => {
    const d = document.createElement('div');
    d.className = 'pv-error';
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#7f1d1d;color:#fff;padding:8px;font:12px monospace';
    d.textContent = 'Preview error: ' + msg;
    document.body.appendChild(d);
  };
  addEventListener('error', e => e.message && report(e.message));
  // Things that theme scripts expect but a sandbox does not have
  window.Shopify = { designMode: false, shop: 'preview', routes: { root: '/' }, currency: { active: 'USD' }, locale: 'en' };
  ['localStorage', 'sessionStorage'].forEach(name => {
    const m = {};
    Object.defineProperty(window, name, { value: { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, clear(){} } });
  });
  if (!window.liquidjs) { report('The Liquid library did not load. Check your internet or ad blocker.'); return; }
  // If nothing is visible after a few seconds, reveal elements stuck at opacity 0
  const unhide = () => setTimeout(() => {
    const all = [...document.querySelectorAll('#root *')];
    const seen = all.some(el => (el.tagName === 'IMG' || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) && !['STYLE', 'SCRIPT'].includes(el.tagName) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    if (seen) return;
    all.forEach(el => {
      const c = getComputedStyle(el);
      if (c.opacity === '0') { el.style.setProperty('opacity', '1', 'important'); el.style.setProperty('transform', 'none', 'important'); }
      if (c.visibility === 'hidden') el.style.setProperty('visibility', 'visible', 'important');
    });
  }, 3000);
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
    doc.innerHTML = '<style>' + css + '</style>' + html;
    // Run scripts one by one so that libraries (GSAP, Swiper) load before the code that uses them
    const scripts = [...doc.querySelectorAll('script')].filter(o => !/json/.test(o.type));
    const run = i => {
      if (i === scripts.length) {
        document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
        window.dispatchEvent(new Event('load'));
        document.dispatchEvent(new CustomEvent('shopify:section:load', { bubbles: true, detail: { sectionId: 'preview' } }));
        return;
      }
      const old = scripts[i], el = document.createElement('script');
      [...old.attributes].forEach(a => el.setAttribute(a.name, a.value));
      el.textContent = old.textContent;
      if (el.src) el.onload = el.onerror = () => run(i + 1);
      old.replaceWith(el);
      if (!el.src) run(i + 1);
    };
    run(0);
    unhide();
  }).catch(e => { document.getElementById('root').textContent = 'Preview not possible: ' + e.message; });
}

// Finds this section inside a pasted template JSON. Returns null if it is not there.
function lvStoreSection(text, code){
  const json = JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, ''));
  let schema = {};
  try { schema = JSON.parse(code.match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema/)[1]); } catch (e) {}
  const ids = new Set((schema.settings || []).map(x => x.id).filter(Boolean));
  const types = new Set((schema.blocks || []).map(x => x.type));
  const score = x => {
    const keys = Object.keys(x.settings || {}), blocks = Object.values(x.blocks || {});
    const k = keys.filter(n => ids.has(n)).length, b = blocks.filter(n => types.has(n.type)).length;
    return (k + b) * 2 >= keys.length + blocks.length ? k + b : 0;
  };
  const best = Object.values(json.sections || { one: json }).sort((a, b) => score(b) - score(a))[0];
  return best && score(best) ? best : null;
}

// The Preview tab: optional index.json once, then paste any section code
function lvOpenPreview(){
  const open = document.getElementById('lvPreview');
  if (open) { open.style.display = 'block'; return; }
  const page = document.createElement('div');
  page.id = 'lvPreview';
  page.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#0b1020;color:#fff;overflow:auto;padding:16px;font-size:14px';
  page.innerHTML = '<div style="max-width:1400px;margin:0 auto;display:flex;flex-direction:column;gap:10px">'
    + '<div style="display:flex;justify-content:space-between;align-items:center"><h2>Section Preview</h2><button class="btn btn-ghost" data-act="close">Close</button></div>'
    + '<div>This is an <b>estimated preview</b>. Theme fonts, global CSS, store images and products are not included.</div>'
    + '<details><summary style="cursor:pointer">Want a more accurate preview? Paste your store\u2019s index.json here (optional)</summary>'
    + '<textarea class="form-input" id="pvJson" rows="6" placeholder="Shopify Admin \u2192 Themes \u2192 Edit code \u2192 templates \u2192 index.json"></textarea>'
    + '<button class="btn btn-ghost" data-act="clear">Clear JSON</button></details>'
    + '<textarea class="form-input" id="pvCode" rows="8" placeholder="Paste your section code here"></textarea>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn btn-primary" data-act="show">Show preview / Replay</button>'
    + '<button class="btn btn-ghost" data-w="100%">Desktop</button><button class="btn btn-ghost" data-w="390px">Mobile</button>'
    + '<button class="btn btn-ghost" data-act="full">Full screen</button><label><input type="checkbox" id="pvSpace"> Add scroll space (for scroll effects)</label></div>'
    + '<div id="pvNote"></div>'
    + '<iframe id="pvFrame" sandbox="allow-scripts" allow="autoplay; fullscreen" allowfullscreen style="display:none;width:100%;max-width:100%;height:85vh;border:0;background:#fff;align-self:center"></iframe></div>';
  document.body.appendChild(page);
  const $ = id => page.querySelector('#' + id);
  const key = 'lvPreviewJson:' + currentUser.id;
  try { $('pvJson').value = localStorage.getItem(key) || ''; } catch (e) {}
  $('pvJson').oninput = () => { try { localStorage.setItem(key, $('pvJson').value); } catch (e) {} };
  const show = () => {
    const code = $('pvCode').value, json = $('pvJson').value.trim();
    if (!code.trim()) { showToast('Please paste your section code first', 'warn'); return; }
    let store = null, note = '';
    if (json) {
      try { store = lvStoreSection(json, code); note = store ? 'Using settings from your index.json.' : 'This section was not found in your JSON, so default values are shown.'; }
      catch (e) { note = 'The pasted JSON is not valid, so default values are shown.'; }
    }
    $('pvNote').textContent = note;
    const arg = v => JSON.stringify(v || '').replace(/</g, '\\u003c');
    const gap = $('pvSpace').checked ? '<div style="height:90vh;display:flex;align-items:center;justify-content:center;color:#999">Scroll</div>' : '';
    $('pvFrame').srcdoc = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;font-family:sans-serif;background:#fff;color:#111">' + gap + '<div id="root"></div>' + gap
      + '<script src="' + LV_LIQUID + '"><\/script><script>(' + lvPreviewRuntime + ')(' + arg(code) + ',"",' + arg(store) + ')<\/script>';
    $('pvFrame').style.display = 'block';
  };
  page.onclick = e => {
    const { w, act } = e.target.dataset;
    if (act === 'close') { page.style.display = 'none'; $('pvFrame').srcdoc = ''; }
    if (act === 'clear') { $('pvJson').value = ''; $('pvJson').oninput(); }
    if (w) $('pvFrame').style.width = w;
    if (act === 'full') $('pvFrame').requestFullscreen?.();
    if (act === 'show') show();
  };
}

// First-visit tutorial: highlights one button at a time
const LV_TOUR = [
  ['#previewTabBtn', 'Preview', 'Paste any section code to see how it looks. Pasting your index.json there is optional.'],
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
