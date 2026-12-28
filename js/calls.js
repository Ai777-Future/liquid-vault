// ============================================================
//  CALLS v1 - 1-to-1 voice + video (WebRTC). Signaling goes through Supabase Realtime broadcast.
//  Works while the site / installed app is open (foreground or short background).
//  For rock-solid connectivity on every network, replace the TURN entry below with your own TURN server.
// ============================================================
const CALL_ICE = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }
];
const CALL_RING_MS = 45000;
let callChan = null, callChanReady = false, callS = null, callTickT = null, callToneT = null, callWake = null;

const CALL_SVG = (p, w) => '<svg width="' + (w || 15) + '" height="' + (w || 15) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px">' + p + '</svg>';
const CALL_P = {
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>',
  videoOff: '<path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"/><line x1="1" y1="1" x2="23" y2="23"/>',
  mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
  micOff: '<line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>'
};

// ---------- header buttons (called from chatRenderHead) ----------
function chatCallBtns() {
  if (!chatActive || chatActive._kind !== 'dm' || !chatIsMember(chatActive)) return '';
  const o = presOther(chatActive);
  if (!o || chatBlocked.has(o)) return '';
  return '<button class="phi-btn" title="Voice call" onclick="callBegin(false)">' + CALL_SVG(CALL_P.phone) + '</button>' +
         '<button class="phi-btn" title="Video call" onclick="callBegin(true)">' + CALL_SVG(CALL_P.video) + '</button>';
}

// ---------- signaling channel ----------
function callStart() {
  if (!currentUser) return;
  if (callChan) sb.removeChannel(callChan);
  callChanReady = false;
  callChan = sb.channel('lv-call-room', { config: { broadcast: { self: false } } });
  callChan.on('broadcast', { event: 'sig' }, ({ payload }) => { try { callOnSig(payload); } catch (e) { console.log('call sig error', e); } })
    .subscribe(st => { callChanReady = (st === 'SUBSCRIBED'); });
}
function callStop() {
  if (callS) callEnd('local');
  if (callChan) { sb.removeChannel(callChan); callChan = null; }
  callChanReady = false;
}
function callSend(to, type, id, extra) {
  if (!callChan || !callChanReady || !currentUser) return false;
  callChan.send({ type: 'broadcast', event: 'sig', payload: Object.assign({ type, from: currentUser.id, to, id }, extra || {}) });
  return true;
}

// ---------- helpers ----------
const callEl = id => document.getElementById(id);
const callFmt = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60), r = s % 60; return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r; };
function callNew(dir, peer, video, convId, id) {
  return callS = { id: id || ('c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)), dir, peer, video: !!video, convId: convId || null,
    state: dir === 'out' ? 'calling' : 'ringing', pc: null, local: null, remote: null, pend: [], startedAt: 0, muted: false, camOff: false, peerCamOff: false, rang: false, reconn: false };
}
async function callGetMedia(video) {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: video ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false
  });
}
function callMediaErr(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Allow microphone' + (callS && callS.video ? ' and camera' : '') + ' permission in your browser to call';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No microphone' + (callS && callS.video ? ' / camera' : '') + ' found on this device';
  return 'Could not start the call: ' + ((e && e.message) || e);
}
function callFail(e) {
  const msg = callMediaErr(e);
  const s = callS; callS = null;
  if (s) callCleanup(s);
  callUI();
  showToast(msg, 'error');
}
function callCleanup(s) {
  clearTimeout(s.ringT); clearTimeout(s.discT);
  callToneStop();
  clearInterval(callTickT); callTickT = null;
  try { if (s.pc) { s.pc.onicecandidate = s.pc.ontrack = s.pc.onconnectionstatechange = null; s.pc.close(); } } catch (e) {}
  try { if (s.local) s.local.getTracks().forEach(t => t.stop()); } catch (e) {}
  try { if (callWake) { callWake.release(); callWake = null; } } catch (e) {}
}

// ---------- ring tones (WebAudio, no files needed) ----------
function callToneStart(kind) {
  callToneStop();
  try { if (!lvAudio) lvAudio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const play = () => {
    try {
      if (lvAudio.state === 'suspended') lvAudio.resume();
      const t = lvAudio.currentTime;
      const beeps = kind === 'in' ? [[440, 0], [480, 0], [440, 0.5], [480, 0.5]] : [[425, 0]];
      const len = kind === 'in' ? 0.4 : 1.0;
      beeps.forEach(([f, d]) => {
        const o = lvAudio.createOscillator(), g = lvAudio.createGain();
        o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(lvAudio.destination);
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(kind === 'in' ? 0.12 : 0.08, t + d + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + len);
        o.start(t + d); o.stop(t + d + len + 0.05);
      });
      if (kind === 'in' && navigator.vibrate) navigator.vibrate([400, 200, 400]);
    } catch (e) {}
  };
  play();
  callToneT = setInterval(play, kind === 'in' ? 2400 : 3200);
}
function callToneStop() { clearInterval(callToneT); callToneT = null; try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {} }

// ---------- outgoing ----------
async function callBegin(video) {
  if (!chatActive || chatActive._kind !== 'dm' || !chatIsMember(chatActive)) return;
  const peer = presOther(chatActive);
  if (callS) { showToast('You are already in a call', 'warn'); return; }
  if (chatBlocked.has(peer)) { showToast('Unblock this user to call', 'warn'); return; }
  if (!window.RTCPeerConnection || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Calling needs a modern browser on HTTPS', 'error'); return;
  }
  if (!callChanReady) { showToast('Connecting to call service, try again in a moment', 'warn'); return; }
  if (typeof isOnline === 'function' && !isOnline(peer)) showToast(chatNm(peer) + ' looks offline, the call may not ring', 'warn');
  const s = callNew('out', peer, video, chatActive.id);
  callUI();
  try { s.local = await callGetMedia(video); } catch (e) { if (callS === s) callFail(e); return; }
  if (callS !== s) { s.local.getTracks().forEach(t => t.stop()); return; }
  s.rang = callSend(peer, 'ring', s.id, { video: s.video, name: chatNm(currentUser.id) });
  if (!s.rang) { callEnd('failed'); return; }
  callToneStart('out');
  callUI();
  s.ringT = setTimeout(() => { if (callS === s && s.state === 'calling') callEnd('noanswer'); }, CALL_RING_MS);
}

// ---------- incoming ----------
function callOnSig(p) {
  if (!p || !currentUser || p.to !== currentUser.id) return;
  const s = callS;
  switch (p.type) {
    case 'ring': {
      if (chatBlocked.has(p.from) || chatHideFrom(p.from)) return;
      if (s) { if (s.id !== p.id) callSend(p.from, 'busy', p.id); return; }
      const n = callNew('in', p.from, !!p.video, null, p.id);
      callToneStart('in'); callUI();
      try { lvNotify('Incoming ' + (n.video ? 'video' : 'voice') + ' call', chatNm(p.from)); } catch (e) {}
      n.ringT = setTimeout(() => { if (callS === n && n.state === 'ringing') callEnd('missed'); }, CALL_RING_MS + 5000);
      return;
    }
    case 'cancel': if (s && s.id === p.id && s.dir === 'in' && s.state === 'ringing') callEnd('missed'); return;
    case 'taken': if (s && s.id === p.id && s.dir === 'in' && s.state === 'ringing' && p.from === currentUser.id) callEnd('silent'); return;
  }
  if (!s || s.id !== p.id || p.from !== s.peer) return;
  switch (p.type) {
    case 'busy': if (s.dir === 'out') callEnd('busy'); break;
    case 'decline': if (s.dir === 'out') callEnd('declined'); break;
    case 'accept': if (s.dir === 'out' && s.state === 'calling') callOnAccepted(s); break;
    case 'offer': callOnOffer(s, p); break;
    case 'answer': callOnAnswer(s, p); break;
    case 'ice': callOnIce(s, p); break;
    case 'media': s.peerCamOff = !p.cam; callUI(); break;
    case 'end': callEnd('remote'); break;
  }
}

async function callAccept() {
  const s = callS;
  if (!s || s.dir !== 'in' || s.state !== 'ringing') return;
  callToneStop(); clearTimeout(s.ringT);
  s.state = 'connecting'; callUI();
  try { s.local = await callGetMedia(s.video); } catch (e) { callSend(s.peer, 'decline', s.id); if (callS === s) callFail(e); return; }
  if (callS !== s) { s.local.getTracks().forEach(t => t.stop()); return; }
  callMakePc(s);
  callSend(s.peer, 'accept', s.id);
  callSend(currentUser.id, 'taken', s.id);   // other devices of this same account stop ringing
  callUI();
}
function callDecline() { if (callS && callS.dir === 'in' && callS.state === 'ringing') callEnd('local'); }
function callHangup() { if (callS) callEnd('local'); }

// ---------- WebRTC ----------
function callMakePc(s) {
  const pc = new RTCPeerConnection({ iceServers: CALL_ICE });
  s.pc = pc;
  s.local.getTracks().forEach(t => pc.addTrack(t, s.local));
  pc.onicecandidate = e => { if (e.candidate) callSend(s.peer, 'ice', s.id, { cand: e.candidate.toJSON() }); };
  pc.ontrack = e => {
    if (e.streams && e.streams[0]) s.remote = e.streams[0];
    else { if (!s.remote) s.remote = new MediaStream(); s.remote.addTrack(e.track); }
    callAttachRemote();
  };
  pc.onconnectionstatechange = () => {
    if (callS !== s) return;
    const st = pc.connectionState;
    if (st === 'connected') { clearTimeout(s.discT); s.reconn = false; callActive(s); }
    else if (st === 'failed') callEnd('failed');
    else if (st === 'disconnected') {
      s.reconn = true; callUI();
      clearTimeout(s.discT);
      s.discT = setTimeout(() => { if (callS === s && pc.connectionState !== 'connected') callEnd('failed'); }, 10000);
    }
  };
  return pc;
}
async function callOnAccepted(s) {
  try {
    s.state = 'connecting'; callToneStop(); clearTimeout(s.ringT); callUI();
    const pc = callMakePc(s);
    const off = await pc.createOffer();
    await pc.setLocalDescription(off);
    callSend(s.peer, 'offer', s.id, { sdp: { type: off.type, sdp: off.sdp } });
  } catch (e) { console.log('offer error', e); if (callS === s) callEnd('failed'); }
}
async function callOnOffer(s, p) {
  if (s.dir !== 'in' || !s.pc) return;
  try {
    await s.pc.setRemoteDescription(p.sdp);
    await callFlushIce(s);
    const ans = await s.pc.createAnswer();
    await s.pc.setLocalDescription(ans);
    callSend(s.peer, 'answer', s.id, { sdp: { type: ans.type, sdp: ans.sdp } });
  } catch (e) { console.log('answer error', e); if (callS === s) callEnd('failed'); }
}
async function callOnAnswer(s, p) {
  if (s.dir !== 'out' || !s.pc) return;
  try { await s.pc.setRemoteDescription(p.sdp); await callFlushIce(s); }
  catch (e) { console.log('answer apply error', e); if (callS === s) callEnd('failed'); }
}
async function callOnIce(s, p) {
  if (!p.cand) return;
  if (!s.pc || !s.pc.remoteDescription) { s.pend.push(p.cand); return; }
  try { await s.pc.addIceCandidate(p.cand); } catch (e) {}
}
async function callFlushIce(s) {
  const q = s.pend; s.pend = [];
  for (const c of q) { try { await s.pc.addIceCandidate(c); } catch (e) {} }
}

function callActive(s) {
  if (s.state === 'active') { callUI(); return; }
  s.state = 'active'; s.startedAt = Date.now();
  callToneStop(); clearTimeout(s.ringT);
  clearInterval(callTickT); callTickT = setInterval(callUI, 1000);
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { callWake = w; }).catch(() => {}); } catch (e) {}
  callUI();
}

function callAttachRemote() {
  const v = callEl('callRemote');
  if (!callS || !callS.remote) return;
  if (v.srcObject !== callS.remote) v.srcObject = callS.remote;
  const pr = v.play();
  if (pr && pr.catch) pr.catch(() => {
    const kick = () => { v.play().catch(() => {}); callEl('callOverlay').removeEventListener('click', kick); };
    callEl('callOverlay').addEventListener('click', kick);
    showToast('Tap the screen to enable call audio', 'warn');
  });
}

// ---------- in-call controls ----------
function callToggleMute() {
  const s = callS; if (!s || !s.local) return;
  s.muted = !s.muted;
  s.local.getAudioTracks().forEach(t => t.enabled = !s.muted);
  callUI();
}
function callToggleCam() {
  const s = callS; if (!s || !s.local || !s.video) return;
  s.camOff = !s.camOff;
  s.local.getVideoTracks().forEach(t => t.enabled = !s.camOff);
  callSend(s.peer, 'media', s.id, { cam: !s.camOff });
  callUI();
}

// ---------- end + chat log ----------
function callEnd(reason) {
  const s = callS; if (!s) return;
  callS = null;
  // tell the other side
  if (reason === 'local') {
    if (s.state === 'ringing') callSend(s.peer, 'decline', s.id);
    else if (s.state === 'calling') callSend(s.peer, 'cancel', s.id);
    else callSend(s.peer, 'end', s.id);
  } else if (reason === 'noanswer') callSend(s.peer, 'cancel', s.id);
  else if (reason === 'failed' && s.state !== 'calling') callSend(s.peer, 'end', s.id);
  const dur = s.startedAt ? (Date.now() - s.startedAt) / 1000 : 0;
  callCleanup(s);
  callUI();
  const nm = chatNm(s.peer);
  const msg = {
    noanswer: nm + ' did not answer', declined: nm + ' declined the call', busy: nm + ' is on another call',
    failed: 'Call disconnected', remote: 'Call ended' + (dur ? ' · ' + callFmt(dur) : ''),
    local: dur ? 'Call ended · ' + callFmt(dur) : '', missed: 'Missed ' + (s.video ? 'video' : 'voice') + ' call from ' + nm
  }[reason];
  if (msg) showToast(msg, reason === 'local' || reason === 'remote' ? 'success' : 'warn');
  if (reason === 'missed') { try { lvNotify('Missed call', nm); } catch (e) {} }
  if (s.dir === 'out' && s.rang && s.convId) callLog(s, reason, dur);
}
async function callLog(s, reason, dur) {
  try {
    const icon = '', kind = s.video ? 'Video' : 'Voice';
    let body;
    if (dur > 0) body = kind + ' call · ' + callFmt(dur);
    else if (reason === 'declined') body = kind + ' call declined';
    else if (reason === 'busy') body = kind + ' call: user was busy';
    else body = 'Missed ' + kind.toLowerCase() + ' call';
    await sb.from('chat_messages').insert({ conversation_id: s.convId, sender_id: currentUser.id, body });
  } catch (e) { console.log('call log error', e); }
}

// ---------- overlay rendering ----------
function callUI() {
  const ov = callEl('callOverlay'), s = callS;
  const rv = callEl('callRemote'), lv = callEl('callLocal');
  if (!s) {
    ov.style.display = 'none'; ov.className = 'call-ov';
    rv.srcObject = null; lv.srcObject = null;
    return;
  }
  ov.style.display = 'flex';
  const nm = chatNm(s.peer);
  callEl('callName').textContent = nm; callEl('callTopName').textContent = nm;
  callEl('callAvatar').textContent = (nm || '?').trim().charAt(0).toUpperCase() || '?';
  const kind = s.video ? 'video' : 'voice';
  let st = '';
  if (s.state === 'calling') st = 'Calling…';
  else if (s.state === 'ringing') st = 'Incoming ' + kind + ' call';
  else if (s.state === 'connecting') st = 'Connecting…';
  else if (s.state === 'active') st = s.reconn ? 'Reconnecting…' : callFmt((Date.now() - s.startedAt) / 1000);
  callEl('callStatus').textContent = st; callEl('callTopStatus').textContent = st;
  const showRemote = s.video && s.state === 'active' && !s.peerCamOff && !!s.remote;
  const showLocal = s.video && !!s.local && !s.camOff && s.state !== 'ringing';
  ov.className = 'call-ov' + (showRemote ? ' vid' : '') + (showLocal ? ' lv' : '') + (s.state === 'ringing' || s.state === 'calling' ? ' ring' : '');
  if (s.local && lv.srcObject !== s.local) lv.srcObject = s.local;
  const btn = (cls, fn, svg, label) => '<div class="call-bw"><button class="call-b ' + cls + '" onclick="' + fn + '" aria-label="' + label + '">' + CALL_SVG(svg, 26) + '</button><small>' + label + '</small></div>';
  let h = '';
  if (s.state === 'ringing') h = btn('red end', 'callDecline()', CALL_P.phone, 'Decline') + btn('green', 'callAccept()', s.video ? CALL_P.video : CALL_P.phone, 'Accept');
  else {
    h = btn(s.muted ? 'on' : '', 'callToggleMute()', s.muted ? CALL_P.micOff : CALL_P.mic, s.muted ? 'Unmute' : 'Mute');
    if (s.video) h += btn(s.camOff ? 'on' : '', 'callToggleCam()', s.camOff ? CALL_P.videoOff : CALL_P.video, s.camOff ? 'Camera on' : 'Camera off');
    h += btn('red end', 'callHangup()', CALL_P.phone, 'End');
  }
  const b = callEl('callBtns');
  if (b.dataset.k !== h) { b.innerHTML = h; b.dataset.k = h; }
}
window.addEventListener('pagehide', () => { if (callS) callEnd('local'); });
