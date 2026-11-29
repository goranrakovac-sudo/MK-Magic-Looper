const $ = id => document.getElementById(id);
const NN = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const note = k => NN[k % 12] + (Math.floor(k / 12) - 1);
const pad = n => String(n).padStart(2, '0');
const AC = new AudioContext();
const cv = $('cv'), g = cv.getContext('2d');
let buf = null, mono = null, mk = [], drag = -1, node = null, startAt = 0, rng = null, dpr = devicePixelRatio || 1;
const D = () => buf ? buf.duration : 0, SR = () => buf.sampleRate;
const bounds = () => [0, ...mk, D()];
const fmtT = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

// ---------- load ----------
async function load(file) {
  stop();
  try { buf = await AC.decodeAudioData(await file.arrayBuffer()); } catch { $('msg').textContent = 'Could not read this audio file.'; return; }
  const n = buf.length, m = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) m[i] += d[i] / buf.numberOfChannels; }
  mono = m; mk = [];
  $('name').value = file.name.replace(/\.[^.]+$/, '').replace(/[^\w\- ]/g, '_');
  $('info').textContent = `${file.name} · ${D().toFixed(2)} s · ${SR()} Hz · ${buf.numberOfChannels} ch`;
  $('drop').hidden = true; detectBpm(); regen(); 
}

// ---------- tempo ----------
function detectBpm() {
  const hop = 256, n = Math.floor(mono.length / hop), e = new Float32Array(n), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < hop; j++) { const v = mono[i * hop + j]; s += v * v; } e[i] = Math.sqrt(s / hop); }
  for (let i = 1; i < n; i++) o[i] = Math.max(0, e[i] - e[i - 1]);
  const fps = SR() / hop; let best = 120, bs = -1;
  for (let beats = 1; beats <= 512; beats++) {
    const b = beats * 60 / D(); if (b < 70 || b > 180) continue;
    const lag = fps * 60 / b; let s = 0, c = 0;
    for (let i = 0; i + lag < n; i++) { s += o[i] * o[Math.round(i + lag)]; c++; }
    s = c ? s / c : 0; if (s > bs) { bs = s; best = b; }
  }
  $('bpm').value = best.toFixed(2); fromBpm();
}
function fromBpm() { $('bars').value = +(D() * $('bpm').value / 60 / $('bpb').value).toFixed(3); info(); }
function fromBars() { if (!buf) return; $('bpm').value = ($('bars').value * $('bpb').value * 60 / D()).toFixed(2); info(); regen(); }
function info() { if (buf) $('len').textContent = `Length ${D().toFixed(3)} s · ${(D() * $('bpm').value / 60).toFixed(2)} beats`; }
$('det').onclick = () => buf && detectBpm();
$('bpm').onchange = () => { fromBpm(); regen(); };
$('bars').onchange = fromBars; $('bpb').onchange = () => { fromBpm(); regen(); };
$('half').onclick = () => { $('bpm').value = ($('bpm').value / 2).toFixed(2); fromBpm(); regen(); };
$('dbl').onclick = () => { $('bpm').value = ($('bpm').value * 2).toFixed(2); fromBpm(); regen(); };

// ---------- slicing ----------
function snapZ(t) {
  if (!$('snap').checked) return t;
  const i = Math.round(t * SR()), r = Math.round(0.005 * SR());
  for (let d = 0; d <= r; d++) for (const j of [i - d, i + d])
    if (j > 0 && j < mono.length && (mono[j - 1] <= 0) !== (mono[j] <= 0)) return j / SR();
  return t;
}
function transients() {
  const hop = 128, n = Math.floor(mono.length / hop), e = new Float32Array(n), out = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < hop; j++) { const v = mono[i * hop + j]; s += v * v; } e[i] = Math.sqrt(s / hop); }
  const thr = 1.6 - $('sens').value / 100 * 1.3, gap = Math.round(0.06 * SR() / hop);
  let last = -gap;
  for (let i = 3; i < n - 1; i++) {
    const d = Math.log((e[i] + 1e-4) / (e[i - 3] + 1e-4));
    if (d > thr && e[i] >= e[i + 1] * 0.0 && e[i] > e[i - 1] && i - last >= gap) {
      let p = i; while (p > 1 && e[p - 1] < e[p] && i - p < 8) p--;
      const t = snapZ(p * hop / SR()); if (t > 0.01 && t < D() - 0.01) { out.push(t); last = i; }
    }
  }
  return out;
}
function regen() {
  if (!buf) return;
  const m = $('mode').value; $('optAuto').hidden = m !== 'auto'; $('optTr').hidden = m !== 'transient';
  if (m === 'auto') { const st = 60 / $('bpm').value * 4 / $('grid').value; mk = []; for (let t = st; t < D() - 0.01; t += st) mk.push(snapZ(t)); }
  if (m === 'transient') mk = transients();
  refresh();
}
$('mode').onchange = regen; $('grid').onchange = regen; $('sens').oninput = regen;
$('clr').onclick = () => { mk = []; refresh(); };
function refresh() { draw(); chips(); $('sinfo').textContent = `${mk.length + 1} slices` + ($('mode').value === 'manual' ? ' · click waveform to add markers' : ' · drag markers to fine-tune'); }
function chips() {
  const k0 = +$('key0').value, b = bounds(); $('chips').innerHTML = '';
  for (let i = 0; i < b.length - 1; i++) {
    const c = document.createElement('div'); c.className = 'chip';
    c.innerHTML = `<b>#${pad(i + 1)} · ${note(Math.min(127, k0 + i))}</b>${(b[i + 1] - b[i]).toFixed(3)} s ▶`;
    c.onclick = () => play(b[i], b[i + 1], false); $('chips').append(c);
  }
}

// ---------- waveform ----------
function draw() {
  const W = cv.width = cv.clientWidth * dpr, H = cv.height = cv.clientHeight * dpr;
  g.clearRect(0, 0, W, H); if (!buf) return;
  const mid = H / 2, step = mono.length / W; g.fillStyle = '#d4af37';
  for (let x = 0; x < W; x++) {
    let mn = 0, mx = 0; const a = Math.floor(x * step), b = Math.min(mono.length, Math.floor((x + 1) * step)), s = Math.max(1, Math.floor((b - a) / 24));
    for (let i = a; i < b; i += s) { const v = mono[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    g.fillRect(x, mid - mx * mid * .9, 1, Math.max(1, (mx - mn) * mid * .9));
  }
  const b = bounds(); g.font = `${12 * dpr}px sans-serif`;
  b.forEach((t, i) => {
    const x = t / D() * W;
    if (i < b.length - 1) { g.fillStyle = '#8f8465'; g.fillText(i + 1, x + 6 * dpr, H - 8 * dpr); }
    if (i > 0 && i < b.length - 1) { g.fillStyle = '#f3d77a'; g.fillRect(x - dpr, 0, 2 * dpr, H);
      g.beginPath(); g.moveTo(x - 7 * dpr, 0); g.lineTo(x + 7 * dpr, 0); g.lineTo(x, 11 * dpr); g.fill(); }
  });
  if (node) { const x = pos() / D() * W; g.fillStyle = '#fff'; g.fillRect(x, 0, dpr, H); }
}
const tAt = e => Math.max(0, Math.min(D(), (e.clientX - cv.getBoundingClientRect().left) / cv.clientWidth * D()));
const hit = e => mk.findIndex(t => Math.abs(t - tAt(e)) / D() * cv.clientWidth < 7);
let downX = 0;
cv.onmousedown = e => { if (!buf || e.button) return; downX = e.clientX; drag = hit(e); };
cv.onmousemove = e => {
  if (!buf) return;
  if (drag >= 0) { const lo = (drag ? mk[drag - 1] : 0) + 0.002, hi = (drag < mk.length - 1 ? mk[drag + 1] : D()) - 0.002;
    mk[drag] = Math.max(lo, Math.min(hi, tAt(e))); draw(); } else cv.style.cursor = hit(e) >= 0 ? 'ew-resize' : 'crosshair';
};
window.onmouseup = e => {
  if (!buf) return;
  if (drag >= 0) { const lo = (drag ? mk[drag - 1] : 0) + 0.002, hi = (drag < mk.length - 1 ? mk[drag + 1] : D()) - 0.002;
    if (Math.abs(e.clientX - downX) > 2) mk[drag] = Math.max(lo, Math.min(hi, snapZ(mk[drag]))); drag = -1; refresh(); }
  else if (e.target === cv && Math.abs(e.clientX - downX) < 3 && !e.button) { const t = snapZ(tAt(e)); if (t > 0.002 && t < D() - 0.002) { mk.push(t); mk.sort((a, b) => a - b); refresh(); } }
};
cv.oncontextmenu = e => { e.preventDefault(); const i = hit(e); if (i >= 0) { mk.splice(i, 1); refresh(); } };
onresize = draw;

// ---------- playback ----------
const pos = () => { const t = (AC.currentTime - startAt); return rng.loop ? rng.a + (t % (rng.b - rng.a)) : Math.min(rng.b, rng.a + t); };
function stop() { if (node) { try { node.stop(); } catch {} node = null; } draw(); }
function play(a = 0, b = D(), loop = $('loop').checked) {
  if (!buf) return; stop(); AC.resume();
  node = AC.createBufferSource(); node.buffer = buf; node.connect(AC.destination);
  if (loop) { node.loop = true; node.loopStart = a; node.loopEnd = b; node.start(0, a); } else node.start(0, a, b - a);
  const me = node; node.onended = () => { if (node === me) { node = null; draw(); } };
  startAt = AC.currentTime; rng = { a, b, loop }; tick();
}
function tick() { if (!node) return; draw(); $('time').textContent = `${fmtT(pos())} / ${fmtT(D())}`; requestAnimationFrame(tick); }
$('play').onclick = () => play(); $('stop').onclick = stop;
addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); node ? stop() : play(); } });

// ---------- import / drop ----------
$('imp').onclick = () => $('file').click(); $('file').onchange = e => e.target.files[0] && load(e.target.files[0]);
const wfw = $('wfw');
addEventListener('dragover', e => { e.preventDefault(); wfw.classList.add('over'); });
addEventListener('dragleave', () => wfw.classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); wfw.classList.remove('over'); e.dataTransfer.files[0] && load(e.dataTransfer.files[0]); });

// ---------- export encoders ----------
function wav(a, b) {
  const ch = buf.numberOfChannels, n = b - a, d = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); d.setUint32(4, 36 + n * ch * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, ch, true); d.setUint32(24, SR(), true); d.setUint32(28, SR() * ch * 2, true); d.setUint16(32, ch * 2, true); d.setUint16(34, 16, true);
  s(36, 'data'); d.setUint32(40, n * ch * 2, true);
  const c = [...Array(ch)].map((_, i) => buf.getChannelData(i)); let o = 44;
  for (let i = a; i < b; i++) for (let k = 0; k < ch; k++) { const v = Math.max(-1, Math.min(1, c[k][i])); d.setInt16(o, v < 0 ? v * 32768 : v * 32767, true); o += 2; }
  return new Uint8Array(d.buffer);
}
const W = () => { const a = []; return { a, u8: v => a.push(v & 255), u16: v => a.push(v & 255, (v >> 8) & 255),
  u32: v => a.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255), s: (t, n) => { for (let i = 0; i < n; i++) a.push(i < t.length && i < n - 1 ? t.charCodeAt(i) : 0); } }; };
const cat = arr => { const u = new Uint8Array(arr.reduce((s, x) => s + x.length, 0)); let o = 0; arr.forEach(x => { u.set(x, o); o += x.length; }); return u; };
const ck = (id, data) => { const p = data.length & 1, u = new Uint8Array(8 + data.length + p); u.set([...id].map(c => c.charCodeAt(0))); new DataView(u.buffer).setUint32(4, data.length, true); u.set(data, 8); return u; };
const lst = (t, ch) => ck('LIST', cat([Uint8Array.from([...t].map(c => c.charCodeAt(0))), ...ch]));
function sf2(items, name) { // mono 16-bit, one sample + one key zone per item
  const n = items.length, smp = [], starts = []; let pos = 0;
  items.forEach(it => { const s = new Int16Array(it.pcm.length + 46); for (let i = 0; i < it.pcm.length; i++) { const v = Math.max(-1, Math.min(1, it.pcm[i])); s[i] = v < 0 ? v * 32768 : v * 32767; }
    starts.push(pos); pos += s.length; smp.push(new Uint8Array(s.buffer)); });
  const str = t => { const w = W(), l = Math.ceil((t.length + 1) / 2) * 2; w.s(t, l + 1 > l ? l : l); return Uint8Array.from(w.a); };
  const ifil = W(); ifil.u16(2); ifil.u16(1);
  const info = lst('INFO', [ck('ifil', Uint8Array.from(ifil.a)), ck('isng', str('EMU8000')), ck('INAM', str(name))]);
  const sdta = lst('sdta', [ck('smpl', cat(smp))]);
  const ph = W(); ph.s(name.slice(0, 19), 20); ph.u16(0); ph.u16(0); ph.u16(0); ph.u32(0); ph.u32(0); ph.u32(0);
  ph.s('EOP', 20); ph.u16(0); ph.u16(0); ph.u16(1); ph.u32(0); ph.u32(0); ph.u32(0);
  const pb = W(); pb.u16(0); pb.u16(0); pb.u16(1); pb.u16(0);
  const pm = W(); for (let i = 0; i < 10; i++) pm.u8(0);
  const pg = W(); pg.u16(41); pg.u16(0); pg.u16(0); pg.u16(0);
  const ins = W(); ins.s(name.slice(0, 19), 20); ins.u16(0); ins.s('EOI', 20); ins.u16(n);
  const ib = W(), ig = W();
  items.forEach((it, i) => { ib.u16(i * 3); ib.u16(0); ig.u16(43); ig.u8(it.key); ig.u8(it.key); ig.u16(58); ig.u16(it.key); ig.u16(53); ig.u16(i); });
  ib.u16(n * 3); ib.u16(0); ig.u16(0); ig.u16(0);
  const im = W(); for (let i = 0; i < 10; i++) im.u8(0);
  const sh = W();
  items.forEach((it, i) => { const st = starts[i], en = st + it.pcm.length; sh.s('S' + pad(i + 1) + '_' + note(it.key), 20);
    sh.u32(st); sh.u32(en); sh.u32(st); sh.u32(en); sh.u32(SR()); sh.u8(it.key); sh.u8(0); sh.u16(0); sh.u16(1); });
  sh.s('EOS', 20); for (let i = 0; i < 26; i++) sh.u8(0);
  const u = x => Uint8Array.from(x.a);
  const pdta = lst('pdta', [ck('phdr', u(ph)), ck('pbag', u(pb)), ck('pmod', u(pm)), ck('pgen', u(pg)), ck('inst', u(ins)), ck('ibag', u(ib)), ck('imod', u(im)), ck('igen', u(ig)), ck('shdr', u(sh))]);
  return ck('RIFF', cat([Uint8Array.from([...'sfbk'].map(c => c.charCodeAt(0))), info, sdta, pdta]));
}

// ---------- export ----------
$('key0').oninput = () => { $('kn').textContent = note(+$('key0').value); chips(); };
$('exp').onclick = async () => {
  if (!buf) { $('msg').textContent = 'Import a loop first.'; return; }
  const name = ($('name').value.replace(/[^\w\- ]/g, '_').trim()) || 'loop', fmt = $('fmt').value, k0 = +$('key0').value;
  const b = bounds(), whole = $('cnt').value === 'whole', sr = SR();
  const sl = whole ? [{ a: 0, b: buf.length }] : b.slice(0, -1).map((t, i) => ({ a: Math.round(t * sr), b: Math.round(b[i + 1] * sr) }));
  const key = i => Math.min(127, k0 + i), files = [];
  const wn = i => whole ? `${name}.wav` : `${name}_${pad(i + 1)}_${note(key(i))}.wav`;
  if (fmt === 'wav') sl.forEach((s, i) => files.push({ path: wn(i), data: wav(s.a, s.b) }));
  if (fmt === 'sfz') {
    let t = '<group> loop_mode=one_shot\n'; sl.forEach((s, i) => { files.push({ path: 'samples/' + wn(i), data: wav(s.a, s.b) });
      t += `<region> sample=samples/${wn(i)} lokey=${key(i)} hikey=${key(i)} pitch_keycenter=${key(i)}\n`; });
    files.push({ path: name + '.sfz', data: new TextEncoder().encode(t) });
  }
  if (fmt === 'sf2') files.push({ path: name + '.sf2', data: sf2(sl.map((s, i) => ({ pcm: mono.subarray(s.a, s.b), key: key(i) })), name) });
  const r = await api.exportFiles({ folder: fmt === 'wav' ? name : `${name}_${fmt.toUpperCase()}`, files });
  $('msg').textContent = r.ok ? `Exported ${files.length} file(s) to ${r.dir}` : 'Export cancelled.';
};

draw();
