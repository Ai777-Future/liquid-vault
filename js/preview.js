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

function lvPreview(){
  const s = viewingSection;
  if (!s || !s.code) { showToast('No code to preview', 'warn'); return; }
  const arg = v => JSON.stringify(v || '').replace(/</g, '\\u003c');
  const build = store => '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;font-family:sans-serif;background:#fff;color:#111"><div id="root"></div>'
    + '<script src="' + LV_LIQUID + '"><\/script><script>(' + lvPreviewRuntime + ')(' + arg(s.code) + ',' + arg(s.css) + ',' + JSON.stringify(store || null).replace(/</g, '\\u003c') + ')<\/script>';
  const wrap = document.createElement('div');
  wrap.id = 'lvPreview';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#0b1020;display:flex;flex-direction:column;align-items:center';
  wrap.innerHTML = '<div style="display:flex;gap:8px;padding:10px;align-items:center;flex-wrap:wrap;justify-content:center;color:#fff;font-size:13px">'
    + '<button class="btn btn-ghost" data-w="100%">Desktop</button><button class="btn btn-ghost" data-w="390px">Mobile</button>'
    + '<button class="btn btn-ghost" data-act="settings">Store settings</button><button class="btn btn-ghost" data-w="">Close</button><span>Approximate preview with sample data</span></div>';
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.cssText = 'flex:1;width:100%;max-width:100%;border:0;background:#fff';
  frame.srcdoc = build();
  const panel = document.createElement('div');
  panel.style.cssText = 'display:none;width:min(720px,94%);padding-bottom:10px;gap:8px;flex-direction:column';
  panel.innerHTML = '<textarea class="form-input" rows="7" placeholder="Paste this section from your theme: templates/index.json"></textarea><button class="btn btn-ghost" data-act="apply">Apply</button>';
  wrap.append(panel, frame);
  wrap.addEventListener('click', e => {
    const { w, act } = e.target.dataset;
    if (act === 'settings') panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
    if (act === 'apply') {
      try { frame.srcdoc = build(lvStoreSection(panel.querySelector('textarea').value, s.code)); panel.style.display = 'none'; }
      catch (err) { showToast('This is not valid JSON', 'error'); }
    }
    if (w === undefined) return;
    if (w) frame.style.width = w; else wrap.remove();
  });
  document.body.appendChild(wrap);
}
