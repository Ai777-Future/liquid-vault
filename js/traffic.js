// ============================================================
//  TRAFFIC + USER ACTIVITY (admin) - needs activity_traffic.sql
// ============================================================
let lvActLast = 0, lvActTimer = null, lvActBound = false;
function lvActMark() { lvActLast = Date.now(); }
function lvActTick() {
  if (!currentUser || document.hidden) return;
  if (Date.now() - lvActLast > 5 * 60 * 1000) return;
  try {
    sb.rpc('lv_ping').then(r => {
      if (r && r.error && /could not find|does not exist/i.test(r.error.message || '')) lvActStop();
    }, () => {});
  } catch (e) {}
}
function lvActStart() {
  lvActMark();
  if (!lvActBound) {
    ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach(ev => window.addEventListener(ev, lvActMark, { passive: true, capture: true }));
    lvActBound = true;
  }
  clearInterval(lvActTimer);
  lvActTimer = setInterval(lvActTick, 60000);
  lvActTick();
}
function lvActStop() { clearInterval(lvActTimer); lvActTimer = null; }

const lvTr = { range: 'today', metric: 'users', compare: true, sort: 'minutes', showAll: false, data: null, timer: null, busy: false };
const LV_TR_RANGES = {
  today:     { days: 1,  shift: 0,  bucket: 'hour', prev: 1,  cmp: 'yesterday',        sub: 'Today, hour by hour' },
  yesterday: { days: 1,  shift: 1,  bucket: 'hour', prev: 1,  cmp: 'the day before',   sub: 'Yesterday, hour by hour' },
  '7d':      { days: 7,  shift: 0,  bucket: 'day',  prev: 7,  cmp: 'previous 7 days',  sub: 'Last 7 days' },
  '30d':     { days: 30, shift: 0,  bucket: 'day',  prev: 30, cmp: 'previous 30 days', sub: 'Last 30 days' }
};
const lvPad = n => String(n).padStart(2, '0');
function lvTrKey(d, hour) { return d.getFullYear() + '-' + lvPad(d.getMonth() + 1) + '-' + lvPad(d.getDate()) + 'T' + lvPad(hour ? d.getHours() : 0) + ':00:00'; }
function lvDur(min) { min = Math.round(min || 0); if (min < 60) return min + 'm'; const h = Math.floor(min / 60), m = min % 60; return h + 'h' + (m ? ' ' + m + 'm' : ''); }
function lvHour12(h) { return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); }

function lvTrWindow(cfg, back) {
  // returns { from, to } as local-midnight based dates; back = extra days to move into the past
  const s = new Date(); s.setHours(0, 0, 0, 0);
  const to = new Date(s); to.setDate(to.getDate() + 1 - cfg.shift - back);
  const from = new Date(to); from.setDate(from.getDate() - cfg.days);
  return { from, to };
}
function lvTrSeriesFrom(rows, from, cfg) {
  const map = {};
  (rows || []).forEach(r => { map[String(r.bucket).replace(' ', 'T').slice(0, 19)] = r; });
  const hourly = cfg.bucket === 'hour', n = hourly ? 24 : cfg.days, out = [];
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    const d = hourly ? new Date(from.getFullYear(), from.getMonth(), from.getDate(), i) : new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const r = map[lvTrKey(d, hourly)];
    out.push({ d, users: r ? r.users : 0, minutes: r ? r.minutes : 0, future: d.getTime() > now });
  }
  return out;
}

function lvTrSet(k, v) {
  lvTr[k] = v;
  if (k === 'range') { lvTr.showAll = false; lvTrLoad(); return; }
  lvTrRender();
}

function lvTrErr(e) {
  const msg = (e && e.message) || 'Unknown error';
  const missing = /could not find|does not exist|schema cache/i.test(msg);
  document.getElementById('trMsg').innerHTML = '<div class="lv-tr-err"><i class="ti ti-alert-triangle"></i><div><b>' +
    (missing ? 'Traffic functions are not installed yet' : 'Could not load traffic data') + '</b><span>' +
    (missing ? 'Run activity_traffic.sql once in Supabase, SQL Editor, then press Refresh.' : esc(msg)) + '</span></div></div>';
}

async function lvTrLoad() {
  if (lvTr.busy) return;
  if (!(can('view_login_logs') || can('view_audit'))) return;
  lvTr.busy = true;
  document.querySelectorAll('#trRange button').forEach(b => b.classList.toggle('on', b.dataset.r === lvTr.range));
  const cfg = LV_TR_RANGES[lvTr.range];
  const w = lvTrWindow(cfg, 0), pw = lvTrWindow(cfg, cfg.prev);
  const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || 'UTC';
  const iso = d => d.toISOString();
  try {
    const [cur, prev, hrs, act] = await Promise.all([
      sb.rpc('lv_traffic_series', { p_from: iso(w.from), p_to: iso(w.to), p_bucket: cfg.bucket, p_tz: tz }),
      sb.rpc('lv_traffic_series', { p_from: iso(pw.from), p_to: iso(pw.to), p_bucket: cfg.bucket, p_tz: tz }),
      sb.rpc('lv_traffic_hours', { p_from: iso(w.from), p_to: iso(w.to), p_tz: tz }),
      sb.rpc('lv_user_activity', { p_from: iso(w.from), p_to: iso(w.to), p_tz: tz })
    ]);
    const err = cur.error || prev.error || hrs.error || act.error;
    if (err) { lvTrErr(err); lvTr.busy = false; return; }
    document.getElementById('trMsg').innerHTML = '';
    lvTr.data = {
      cur: lvTrSeriesFrom(cur.data, w.from, cfg),
      prev: lvTrSeriesFrom(prev.data, pw.from, cfg),
      hours: hrs.data || [],
      users: act.data || []
    };
    lvTrRender();
  } catch (e) { lvTrErr(e); }
  lvTr.busy = false;
}

function lvTrVal(x, metric) { return metric === 'minutes' ? x.minutes : x.users; }
function lvTrFmt(v, metric) { return metric === 'minutes' ? lvDur(v) : v + (v === 1 ? ' user' : ' users'); }

function lvTrChart(cur, prev, metric, hourly, showPrev) {
  const n = cur.length, W = 720, H = 240, pl = 38, pr = 14, pt = 16, pb = 30;
  const live = cur.filter(x => !x.future);
  const mx = Math.max(1, ...cur.map(x => lvTrVal(x, metric)), ...(showPrev ? prev.map(x => lvTrVal(x, metric)) : [0]));
  if (!live.some(x => lvTrVal(x, metric) > 0) && !(showPrev && prev.some(x => lvTrVal(x, metric) > 0))) return '<div class="chart-empty">No activity recorded in this period yet</div>';
  const top = metric === 'minutes' ? lvNice(mx) : lvNice(mx);
  const X = i => pl + i * (W - pl - pr) / (n - 1), Y = v => pt + (H - pt - pb) * (1 - v / top);
  let grid = '';
  for (let k = 0; k <= 4; k++) {
    const v = top / 4 * k, y = Y(v);
    grid += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--chart-grid)" stroke-dasharray="' + (k ? '3 4' : '0') + '"/><text x="' + (pl - 8) + '" y="' + (y + 3) + '" text-anchor="end">' + (metric === 'minutes' ? lvDur(v) : Math.round(v)) + '</text>';
  }
  const path = (arr, upto) => {
    let d = '';
    for (let i = 0; i < upto; i++) { const v = lvTrVal(arr[i], metric); d += (i ? ' L' : 'M') + X(i) + ',' + Y(v); }
    return d;
  };
  const liveN = live.length;
  const gid = 'tg' + (++lvChartUid);
  let labels = '', hits = '';
  const every = hourly ? 3 : (n > 14 ? 5 : 1);
  cur.forEach((x, i) => {
    if (i % every === 0) labels += '<text x="' + X(i) + '" y="' + (H - 9) + '" text-anchor="middle">' + (hourly ? lvHour12(x.d.getHours()) : x.d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })) + '</text>';
    const lbl = hourly ? lvHour12(x.d.getHours()) + ' - ' + lvHour12((x.d.getHours() + 1) % 24) : x.d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
    let tip = '<small>' + esc(lbl) + '</small>' + (x.future ? 'Not yet' : lvTrFmt(lvTrVal(x, metric), metric));
    if (showPrev && prev[i]) tip += '<small>Before: ' + lvTrFmt(lvTrVal(prev[i], metric), metric) + '</small>';
    const sw = (W - pl - pr) / (n - 1);
    hits += '<g>' + (x.future ? '' : '<circle cx="' + X(i) + '" cy="' + Y(lvTrVal(x, metric)) + '" r="3" style="fill:var(--card);stroke:var(--green)" stroke-width="2"/>') +
      '<rect x="' + (X(i) - sw / 2) + '" y="' + pt + '" width="' + sw + '" height="' + (H - pt - pb) + '" fill="transparent" data-tip="' + esc(tip) + '" onmousemove="lvTip(event,this)" onmouseleave="lvTipOff(this)"/></g>';
  });
  const curLine = path(cur, liveN);
  const area = liveN > 1 ? curLine + ' L' + X(liveN - 1) + ',' + Y(0) + ' L' + X(0) + ',' + Y(0) + 'Z' : '';
  return '<div class="chart-box"><svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--green)" stop-opacity=".32"/><stop offset="1" stop-color="var(--green)" stop-opacity="0"/></linearGradient></defs>' +
    grid + labels +
    (showPrev ? '<path d="' + path(prev, n) + '" fill="none" style="stroke:var(--text3)" stroke-width="1.8" stroke-dasharray="5 4" stroke-linejoin="round"/>' : '') +
    (area ? '<path d="' + area + '" fill="url(#' + gid + ')"/>' : '') +
    '<path d="' + curLine + '" fill="none" style="stroke:var(--green)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
    hits + '</svg><div class="chart-tip"></div></div>';
}

function lvTrHoursChart(hours, metric) {
  const arr = [];
  for (let h = 0; h < 24; h++) arr.push({ hr: h, users: 0, minutes: 0 });
  (hours || []).forEach(r => { if (arr[r.hr]) { arr[r.hr].users = r.users; arr[r.hr].minutes = r.minutes; } });
  const mx = Math.max(0, ...arr.map(x => lvTrVal(x, metric)));
  if (!mx) return '<div class="chart-empty">No activity recorded in this period yet</div>';
  const W = 540, H = 220, pl = 38, pr = 8, pt = 14, pb = 28;
  const top = lvNice(mx);
  const Y = v => pt + (H - pt - pb) * (1 - v / top), slot = (W - pl - pr) / 24, bw = Math.min(16, slot * .66);
  const peak = arr.reduce((b, x) => lvTrVal(x, metric) > lvTrVal(b, metric) ? x : b, arr[0]).hr;
  let grid = '', bars = '';
  for (let k = 0; k <= 4; k++) {
    const v = top / 4 * k, y = Y(v);
    grid += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--chart-grid)" stroke-dasharray="' + (k ? '3 4' : '0') + '"/><text x="' + (pl - 8) + '" y="' + (y + 3) + '" text-anchor="end">' + (metric === 'minutes' ? lvDur(v) : Math.round(v)) + '</text>';
  }
  arr.forEach((x, i) => {
    const v = lvTrVal(x, metric), cx = pl + slot * i + slot / 2, h = v ? Math.max(3, (H - pt - pb) * v / top) : 0;
    if (h) bars += '<rect x="' + (cx - bw / 2) + '" y="' + (Y(0) - h) + '" width="' + bw + '" height="' + h + '" rx="3" style="fill:' + (x.hr === peak ? 'var(--cyan)' : 'var(--green)') + '"' + (x.hr === peak ? '' : ' fill-opacity=".72"') + '/>';
    if (i % 3 === 0) bars += '<text x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle">' + lvHour12(x.hr).replace(' ', '') + '</text>';
    const tip = '<small>' + lvHour12(x.hr) + ' - ' + lvHour12((x.hr + 1) % 24) + '</small>' + lvTrFmt(v, metric);
    bars += '<rect x="' + (cx - slot / 2) + '" y="' + pt + '" width="' + slot + '" height="' + (H - pt - pb) + '" fill="transparent" data-tip="' + esc(tip) + '" onmousemove="lvTip(event,this)" onmouseleave="lvTipOff(this)"/>';
  });
  return '<div class="chart-box"><svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '">' + grid + bars + '</svg><div class="chart-tip"></div></div>';
}

function lvTrProfile(id) {
  const p = (window.lvAdminProfiles || []).find(x => x.id === id);
  return { name: (p && (p.display_name || p.email)) || chatNames[id] || 'Unknown user', email: (p && p.email) || '' };
}

function lvTrLive() {
  const box = document.getElementById('trLive');
  if (!box) return;
  const ids = Object.keys(presState);
  setEl('trLiveN', ids.length + (ids.length === 1 ? ' user' : ' users'));
  setEl('trKLive', ids.length);
  box.innerHTML = ids.length ? ids.map(id => ({ id, p: lvTrProfile(id) })).sort((a, b) => a.p.name.localeCompare(b.p.name)).map(x =>
    '<div class="tr-live-row"><span class="avatar sm ' + lvAvClass(x.id) + '">' + esc(lvInit(x.p.name)) + '</span>' +
    '<div class="tr-live-nm"><b>' + esc(x.p.name) + '</b><span>' + esc(x.p.email) + '</span></div><span class="tr-dot" title="Online now"></span></div>').join('')
    : '<div class="chart-empty">Nobody is online right now</div>';
}

function lvTrRender() {
  const d = lvTr.data;
  if (!d) return;
  const cfg = LV_TR_RANGES[lvTr.range], hourly = cfg.bucket === 'hour', m = lvTr.metric;
  document.querySelectorAll('#trMetric button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  setEl('trCmpLbl', cfg.cmp);
  setEl('trSub', cfg.sub);
  const cmpBox = document.getElementById('trCompare'); if (cmpBox) cmpBox.checked = lvTr.compare;

  // KPIs
  const totMin = d.cur.reduce((t, x) => t + x.minutes, 0), prevMin = d.prev.reduce((t, x) => t + x.minutes, 0);
  const activeUsers = d.users.filter(u => u.minutes > 0).length;
  let bh = null;
  (d.hours || []).forEach(r => { if (!bh || r.minutes > bh.minutes) bh = r; });
  setEl('trKUsers', activeUsers);
  setEl('trKTime', lvDur(totMin));
  setEl('trKPeak', bh && bh.minutes ? lvHour12(bh.hr) + ' - ' + lvHour12((bh.hr + 1) % 24) : 'No data');
  const dl = document.getElementById('trKTimeD');
  if (dl) {
    if (!prevMin && !totMin) dl.innerHTML = '';
    else if (!prevMin) dl.innerHTML = '<span class="tr-up"><i class="ti ti-trending-up"></i> New activity</span>';
    else {
      const pc = Math.round((totMin - prevMin) / prevMin * 100);
      dl.innerHTML = '<span class="' + (pc >= 0 ? 'tr-up' : 'tr-down') + '"><i class="ti ti-trending-' + (pc >= 0 ? 'up' : 'down') + '"></i> ' + (pc >= 0 ? '+' : '') + pc + '% vs ' + esc(cfg.cmp) + '</span>';
    }
  }

  document.getElementById('trChart').innerHTML = lvTrChart(d.cur, d.prev, m, hourly, lvTr.compare) +
    '<div class="tr-legend"><span><i style="background:var(--green)"></i>' + (lvTr.range === 'yesterday' ? 'Yesterday' : (hourly ? 'Today' : 'This period')) + '</span>' +
    (lvTr.compare ? '<span><i class="dash"></i>' + esc(cfg.cmp.charAt(0).toUpperCase() + cfg.cmp.slice(1)) + '</span>' : '') + '</div>';
  document.getElementById('trHours').innerHTML = lvTrHoursChart(d.hours, m);
  setEl('trHoursSub', cfg.sub.replace(', hour by hour', ''));
  lvTrLive();
  lvTrUsers();
}

function lvTrUsers() {
  const d = lvTr.data, body = document.getElementById('trUsersBody');
  if (!d || !body) return;
  const key = lvTr.sort;
  const rows = d.users.slice().sort((a, b) => (b[key] - a[key]) || (b.minutes - a.minutes));
  const mx = Math.max(1, ...rows.map(r => r.minutes));
  const list = lvTr.showAll ? rows : rows.slice(0, 15);
  setEl('trUsersN', rows.length ? rows.length + (rows.length === 1 ? ' user' : ' users') : '');
  body.innerHTML = list.length ? list.map((r, i) => {
    const p = lvTrProfile(r.user_id), on = !!presState[r.user_id];
    return '<tr><td class="tr-rank">' + (i + 1) + '</td>' +
      '<td><div class="tr-user"><span class="avatar sm ' + lvAvClass(r.user_id) + '">' + esc(lvInit(p.name)) + '</span><div class="tr-live-nm"><b>' + esc(p.name) + (on ? ' <span class="tr-dot sm" title="Online now"></span>' : '') + '</b><span>' + esc(p.email) + '</span></div></div></td>' +
      '<td><div class="tr-time"><b>' + lvDur(r.minutes) + '</b><div class="tr-bar"><div style="width:' + Math.max(r.minutes ? 4 : 0, Math.round(r.minutes / mx * 100)) + '%"></div></div></div></td>' +
      '<td>' + r.active_days + '</td><td>' + (r.last_ping ? lvAgo(r.last_ping) : '-') + '</td><td>' + r.sections + '</td><td>' + r.messages + '</td><td>' + r.logins + '</td></tr>';
  }).join('') : '<tr><td colspan="8" style="text-align:center;color:var(--text3);padding:24px">No activity recorded in this period yet</td></tr>';
  const more = document.getElementById('trMore');
  if (more) { more.style.display = rows.length > 15 ? '' : 'none'; more.textContent = lvTr.showAll ? 'Show top 15' : 'Show all (' + rows.length + ')'; }
}

function lvTrStart() {
  lvTrLoad();
  clearInterval(lvTr.timer);
  lvTr.timer = setInterval(() => {
    const p = document.getElementById('adminPanel');
    if (!p || p.getAttribute('data-tab') !== 'traffic' || document.hidden || !adminViewOn) return;
    lvTrLoad();
  }, 60000);
}
function lvTrStop() { clearInterval(lvTr.timer); lvTr.timer = null; }
