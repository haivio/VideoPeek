'use strict';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
const ico = (name, style) => `<svg class="i"${style ? ` style="${style}"` : ''}><use href="#i-${name}"/></svg>`;

/* ---------------- Trạng thái ---------------- */

let folders = [];
let driveRoots = [];
let prefs = {};
let resume = {};
const scans = new Map();
let current = 'all';
let filter = 'all';
let query = '';
let inFolder = [];
let list = [];
let cur = null;
const picked = new Set();
let anchor = null;
const infos = new Map();
let engine = { version: '', name: '' };
let albums = [];

const VIDEO_EXT = /\.(mp4|m4v|mov|mkv|webm|avi|wmv|asf|flv|f4v|ts|mts|m2ts|m2t|mpg|mpeg|m2v|vob|3gp|3g2|ogv|divx|xvid|rm|rmvb|mxf|dv|qt)$/i;
const FORMATS = ['MP4', 'MOV', 'MKV', 'AVI', 'WMV', 'FLV', 'WebM', 'TS', 'MTS', 'M2TS', 'MPG', 'VOB', '3GP', 'M4V', 'MXF', 'RMVB'];
const fileUrl = (kind, p, extra = '') => `vp://${kind}/${encodeURIComponent(p)}${extra}`;
const thumbUrl = (f) => fileUrl('thumb', f.path, `?v=${Math.round(f.mtime)}`);
const spriteUrl = (f) => fileUrl('sprite', f.path, `?v=${Math.round(f.mtime)}`);
const folderById = (id) => folders.find((d) => d.id === id);
const sep = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/);
const infoKey = (f) => `${f.path}|${Math.round(f.mtime)}`;
const resumeOf = (f) => resume[f.path.toLowerCase()] || null;

function mb(bytes) {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB';
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}
const p2 = (n) => String(n).padStart(2, '0');
function dateStr(ms) {
  const d = new Date(ms);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
function dateTime(d) {
  return d instanceof Date && !isNaN(d) ? `${dateStr(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}` : '';
}
function fmtT(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${p2(m)}:${p2(x)}` : `${m}:${p2(x)}`;
}
function resLabel(v) {
  const s = Math.min(v.w, v.h);
  return s >= 2160 ? '4K' : s >= 1440 ? '2K' : s >= 1080 ? '1080p' : s >= 720 ? '720p' : s ? s + 'p' : '';
}

/* ---------------- Codec & cách phát ---------------- */

const VNAME = {
  h264: 'H.264', hevc: 'H.265', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', mpeg1video: 'MPEG-1',
  wmv3: 'WMV 9', wmv2: 'WMV 8', wmv1: 'WMV 7', vc1: 'VC-1', mjpeg: 'Motion JPEG', prores: 'ProRes', dvvideo: 'DV', theora: 'Theora',
  h263: 'H.263', flv1: 'Sorenson', rv40: 'RealVideo', rv30: 'RealVideo', msmpeg4v3: 'DivX 3', msmpeg4v2: 'MS-MPEG4', cinepak: 'Cinepak', dnxhd: 'DNxHD',
};
const ANAME = {
  aac: 'AAC', mp3: 'MP3', mp2: 'MP2', ac3: 'AC-3', eac3: 'E-AC-3', dts: 'DTS', truehd: 'TrueHD', opus: 'Opus', vorbis: 'Vorbis',
  flac: 'FLAC', alac: 'ALAC', wmav2: 'WMA', wmav1: 'WMA', wmapro: 'WMA Pro', amr_nb: 'AMR', amr_wb: 'AMR-WB',
};
const vname = (c) => VNAME[c] || String(c).toUpperCase();
const aname = (c) => ANAME[c] || (/^pcm/.test(c) ? 'PCM' : String(c).toUpperCase());

// Kiểm tra máy có phát được kiểu video này không.
const can = (type) => { try { return MediaSource.isTypeSupported(type); } catch { return false; } };
const VIDEO_OK = {
  h264: (v) => v.depth <= 8 && can('video/mp4; codecs="avc1.640033"'),
  hevc: (v) => can(`video/mp4; codecs="${v.depth > 8 ? 'hvc1.2.4.L153.B0' : 'hvc1.1.6.L153.B0'}"`),
  vp9: (v) => can(`video/webm; codecs="vp09.${v.depth > 8 ? '02' : '00'}.51.${v.depth > 8 ? '10' : '08'}"`),
  vp8: () => can('video/webm; codecs="vp8"'),
  av1: (v) => can(`video/mp4; codecs="av01.0.12M.${v.depth > 8 ? '10' : '08'}"`),
};
const AUDIO_OK = { aac: 'audio/mp4; codecs="mp4a.40.2"', mp3: 'audio/mpeg', opus: 'audio/webm; codecs="opus"', vorbis: 'audio/webm; codecs="vorbis"', flac: 'audio/flac' };
const COPY_V = new Set(['h264', 'hevc', 'av1', 'vp9']);
const COPY_A = new Set(['aac', 'mp3', 'opus', 'flac']);
const MP4_EXT = new Set(['mp4', 'm4v', 'mov', 'qt', '3gp', '3g2']);
const okCache = new Map();
const cached = (k, fn) => { if (!okCache.has(k)) okCache.set(k, fn()); return okCache.get(k); };

// Chọn cách phát video trên máy này: direct, remux, audio hoặc transcode.
function decide(info, ext, track = 0) {
  const v = info.video;
  if (!v) return { mode: 'none', vCopy: false, aCopy: false };
  const vOk = cached(`v|${v.codec}|${v.depth}`, () => !!(VIDEO_OK[v.codec] && VIDEO_OK[v.codec](v)));
  const a = info.audios[track];
  const aOk = !a || cached(`a|${a.codec}`, () => !!(AUDIO_OK[a.codec] && can(AUDIO_OK[a.codec])));
  const vCopy = vOk && COPY_V.has(v.codec);
  const aCopy = !a || (aOk && COPY_A.has(a.codec));
  const mp4 = MP4_EXT.has(ext) && /mov|mp4/.test(info.format) && v.codec !== 'vp8';
  const webm = ext === 'webm' && /webm/.test(info.format) && ['vp8', 'vp9', 'av1'].includes(v.codec) && (!a || ['opus', 'vorbis'].includes(a.codec));
  if (vOk && aOk && track === 0 && (mp4 || webm)) return { mode: 'direct', vCopy, aCopy };
  if (vCopy && aCopy) return { mode: 'remux', vCopy, aCopy };
  if (vCopy) return { mode: 'audio', vCopy, aCopy };
  return { mode: 'transcode', vCopy, aCopy };
}
const MODE = {
  direct: { label: 'Phát trực tiếp', icon: 'check', cls: 'm-direct' },
  remux: { label: 'Đổi vỏ', icon: 'box', cls: 'm-remux' },
  audio: { label: 'Chuyển tiếng', icon: 'music', cls: 'm-audio' },
  transcode: { label: 'Chuyển mã', icon: 'bolt', cls: 'm-transcode' },
  none: { label: 'Không có hình', icon: 'alert', cls: 'm-none' },
};
function modeDetail(f, info, mode, track = 0) {
  const v = info.video, a = info.audios[track];
  if (mode === 'remux') return `${f.ext.toUpperCase()} → MP4`;
  if (mode === 'audio') return `${aname(a.codec)} → AAC`;
  if (mode === 'transcode') return `${vname(v.codec)} → H.264`;
  return v ? vname(v.codec) : '';
}

function infoOf(f) {
  const k = infoKey(f);
  const x = infos.get(k);
  if (x) return x instanceof Promise ? x : Promise.resolve(x);
  const p = window.vp.probe(f.path).then((info) => {
    infos.set(k, info);
    f.info = info;
    paintTile(f);
    return info;
  }, (err) => {
    infos.delete(k);
    f.bad = true;
    paintTile(f);
    throw err;
  });
  infos.set(k, p);
  return p;
}

let probeRun = 0;
async function probeAll(files) {
  const run = ++probeRun;
  const todo = files.filter((f) => !f.info && !f.bad);
  let i = 0;
  const worker = async () => {
    while (run === probeRun && i < todo.length) await infoOf(todo[i++]).catch(() => {});
  };
  await Promise.all([worker(), worker(), worker()]);
  if (run !== probeRun) return;
  if (prefs.sort === 'dur' && todo.length) renderGrid();
}

/* ---------------- Khởi động ---------------- */

async function init() {
  const st = await window.vp.state();
  applyState(st);
  current = prefs.current && (['all', 'resume'].includes(prefs.current) || folderById(prefs.current) || albumById(String(prefs.current).slice(6))) ? prefs.current : 'all';
  document.documentElement.style.setProperty('--thumb', prefs.thumbSize + 'px');
  document.documentElement.style.setProperty('--left', prefs.leftWidth + 'px');
  $('size').value = prefs.thumbSize;
  $('sort').value = prefs.sort || 'name';
  setTheme(prefs.theme || 'system', false);
  setView(prefs.view, false);
  setInfo(prefs.showInfo && innerWidth > 1500, false);
  setSide(prefs.showSources !== false, false);
  setVolume(prefs.volume ?? 0.8, !!prefs.muted, false);
  window.vp.engine().then((e) => { engine = e; renderStatusEngine(); if (P) paintMode(); });
  openNow(st.openFile);
  await refresh(st.open, !!st.open);
  updateCache();
  await Promise.all(folders.filter((d) => d.available).map((d) => scanOf(d.id).catch(() => null)));
  renderSources();
}

function applyState(st) {
  folders = st.folders;
  driveRoots = st.driveRoots;
  prefs = st.prefs;
  resume = st.resume || resume;
  albums = st.albums || albums;
  for (const id of scans.keys()) if (!folderById(id)) scans.delete(id);
}

async function scanOf(id) {
  const s = scans.get(id);
  if (s) return s;
  const p = window.vp.scan(id).then((r) => {
    for (const f of r.files) {
      const x = infos.get(infoKey(f));
      if (x && !(x instanceof Promise)) f.info = x;
    }
    scans.set(id, r);
    return r;
  });
  scans.set(id, p);
  return p;
}

// Phát ngay video được mở bằng nhấp đúp trong File Explorer.
function openNow(f) {
  if (!f || !folderById(f.folder)) return;
  cur = null;
  select(f, { autoplay: true });
}

// Vẽ lại toàn bộ theo thư mục đang chọn.
async function refresh(keepPath, play = false) {
  if (isAlbumView() && !curAlbum()) current = 'all';
  renderSources();
  renderPath();
  const ids = folders.filter((d) => d.available && (['all', 'resume'].includes(current) || isAlbumView() || d.id === current)).map((d) => d.id);
  const pending = ids.some((id) => !(scans.get(id) && scans.get(id).files));
  if (pending) gridMessage('Đang quét thư mục…');
  const results = await Promise.all(ids.map(scanOf));
  renderSources();
  let all = results.flatMap((r) => r.files);
  if (current === 'resume') all = all.filter(resumeOf);
  if (isAlbumView()) all = albumFiles(curAlbum());
  inFolder = all;
  if (filter !== 'all' && !all.some((f) => f.ext === filter)) filter = 'all';
  renderChips();
  renderGrid();
  const want = keepPath || (cur && cur.path);
  const target = list.find((f) => want && f.path.toLowerCase() === want.toLowerCase()) || (cur ? null : list[0]);
  if (target) select(target, { autoplay: play });
  else if (!list.length) clearViewer();
  if (results.some((r) => r.truncated)) toast('Thư mục quá lớn, chỉ hiển thị 30.000 video đầu tiên.');
}

/* ---------------- Cột thư mục ---------------- */

function countOf(id) {
  const s = scans.get(id);
  return s && s.files ? s.files.length : '';
}
function resumeCount() {
  let n = 0;
  for (const d of folders) {
    const s = scans.get(d.id);
    if (s && s.files) n += s.files.filter(resumeOf).length;
  }
  return n;
}

function subtitle(d) {
  if (!d.available) return 'Không truy cập được';
  if (d.kind === 'drive') {
    const root = driveRoots.find((r) => d.path.toLowerCase().startsWith(r.toLowerCase()));
    const rest = sep(d.path.slice(root ? root.length : 0)).filter(Boolean).slice(0, -1);
    return rest.length ? rest.join(' › ') : 'Google Drive';
  }
  const parts = sep(d.path);
  return parts.length > 1 ? parts.slice(0, -1).join('\\') + '\\' : '';
}

function srcRow(d) {
  const id = d ? d.id : 'all';
  const avail = folders.filter((x) => x.available);
  const n = d ? countOf(id) : avail.every((x) => countOf(x.id) !== '') ? avail.reduce((s, x) => s + countOf(x.id), 0) : '';
  const icon = d ? (d.kind === 'drive' ? 'drive' : 'folder') : 'all';
  return `<div class="src ${id === current ? 'on' : ''} ${d && !d.available ? 'off' : ''}" data-f="${id}" title="${esc(d ? d.path : 'Tất cả thư mục đã mở')}">
    <span class="src-ico">${ico(icon, icon === 'drive' ? 'width:16px;height:16px' : '')}</span>
    <span class="src-name">${esc(d ? d.name : 'Tất cả thư mục')}${d ? `<span class="src-path">${esc(subtitle(d))}</span>` : ''}</span>
    <span class="src-n">${n}</span>
    ${d ? `<button class="src-x" title="Gỡ khỏi danh sách">${ico('x', 'width:14px;height:14px')}</button>` : ''}
  </div>`;
}

function renderSources() {
  const local = folders.filter((d) => d.kind === 'local');
  const drive = folders.filter((d) => d.kind === 'drive');
  const rc = resumeCount();
  const driveCard = driveRoots.length
    ? `<div class="drive-card"><div class="st ok">Đã nhận Google Drive</div>
        Ổ <b>${esc(driveRoots.map((r) => r.replace(/\\$/, '')).join(', '))}</b> của Google Drive for Desktop.
        <div class="row"><button class="btn small" data-act="drive-pick">${ico('drive', 'width:15px;height:15px')} Thêm từ Drive</button></div></div>`
    : `<div class="drive-card"><div class="st no">Chưa thấy Google Drive</div>
        Cài <b>Google Drive for Desktop</b> và đăng nhập, ổ Drive sẽ hiện như thư mục thường.
        <div class="row"><button class="btn small" data-act="drive-dl">Tải về</button><button class="btn small" data-act="drive-check">Kiểm tra lại</button></div></div>`;
  $('sources').innerHTML = `
    <div class="src-title">Thư mục đã mở <button data-act="add" title="Thêm thư mục">${ico('plus', 'width:15px;height:15px')}</button></div>
    ${folders.length ? srcRow(null) : '<div class="src-path" style="padding:4px 8px">Chưa có thư mục nào</div>'}
    ${rc || current === 'resume' ? `<div class="src ${current === 'resume' ? 'on' : ''}" data-f="resume" title="Video chưa xem hết">
      <span class="src-ico">${ico('clock')}</span><span class="src-name">Xem dở</span><span class="src-n">${rc || ''}</span></div>` : ''}
    <div class="src-title">Album <button data-act="album-new" title="Tạo album">${ico('plus', 'width:15px;height:15px')}</button></div>
    ${albums.map(albumRow).join('') || '<div class="src-hint">Gom video từ nhiều thư mục để phát liên tục toàn màn hình.</div>'}
    ${local.length ? '<div class="src-title">Trên máy</div>' : ''}
    ${local.map(srcRow).join('')}
    <div class="src-title">Google Drive</div>
    ${drive.map(srcRow).join('')}
    ${driveCard}
    <div class="fmt-card"><div class="st">Định dạng hỗ trợ</div><div class="fmts">${FORMATS.map((x) => `<span>${x}</span>`).join('')}</div></div>
    <button class="add-src" data-act="add">${ico('plus', 'width:15px;height:15px')} Thêm thư mục</button>`;
}

$('sources').addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]');
  if (act) {
    const a = act.dataset.act;
    if (a === 'add') return pickFolders();
    if (a === 'album-new') { const al = await newAlbum(); if (al) openAlbum(al.id); return; }
    if (a === 'drive-pick') return pickFolders({ drive: true });
    if (a === 'drive-dl') return window.vp.downloadDrive();
    if (a === 'drive-check') {
      applyState(await window.vp.refreshDrive());
      renderSources();
      toast(driveRoots.length ? 'Đã tìm thấy Google Drive.' : 'Vẫn chưa thấy ổ Google Drive trên máy.');
      return;
    }
  }
  const row = e.target.closest('.src');
  if (!row) return;
  const id = row.dataset.f;
  if (e.target.closest('.src-x')) return removeFolder(id);
  document.body.classList.remove('side-open');
  if (id === current) return;
  current = id;
  filter = 'all';
  window.vp.setPrefs({ current });
  refresh();
});
// Ẩn / hiện cột "Thư mục đã mở".
const narrow = () => innerWidth <= 1100;
function setSide(show, save = true) {
  document.body.classList.toggle('noside', !show);
  $('sideBtn').dataset.tip = `${show ? 'Ẩn' : 'Hiện'} cột thư mục (Ctrl+B)`;
  $('sideBtn').removeAttribute('title');
  if (save) window.vp.setPrefs({ showSources: show });
}
$('sideBtn').onclick = () => {
  if (narrow()) document.body.classList.toggle('side-open');
  else setSide(document.body.classList.contains('noside'));
};
$('sideScrim').onclick = () => document.body.classList.remove('side-open');

async function pickFolders(opts) {
  const st = await window.vp.pickFolders(opts);
  if (!st) return;
  applyState(st);
  current = st.prefs.current;
  filter = 'all';
  refresh();
}

async function addPaths(paths) {
  if (!paths.length) return;
  const st = await window.vp.addFolders(paths);
  applyState(st);
  current = st.prefs.current;
  filter = 'all';
  const video = paths.find((p) => VIDEO_EXT.test(p));
  scans.delete(current);
  refresh(video, !!video);
}

// Gỡ thư mục khỏi danh sách trong app, không xoá trên máy.
async function removeFolder(id) {
  const d = folderById(id);
  if (!d) return;
  const n = countOf(id);
  const ok = await confirmBox({
    icon: 'unlink',
    title: `Gỡ “${d.name}” khỏi danh sách?`,
    message: `${n !== '' ? `${n.toLocaleString('vi-VN')} video trong thư mục này sẽ không còn hiện trong VideoPeek. ` : ''}Thư mục và video trên máy vẫn giữ nguyên.`,
    extra: `<div class="dlg-path">${ico(d.kind === 'drive' ? 'drive' : 'folder')}<span>${esc(d.path)}</span></div>`,
    ok: 'Gỡ khỏi danh sách',
  });
  if (!ok) return;
  const { state, removed } = await window.vp.removeFolder(id);
  applyState(state);
  scans.delete(id);
  if (current === id) current = 'all';
  if (cur && cur.folder === id) clearViewer();
  refresh();
  if (removed) {
    const name = sep(removed.path).pop();
    toast(`Đã gỡ “${name}” khỏi danh sách.`, async () => {
      applyState(await window.vp.restoreFolder(removed));
      current = removed.id;
      refresh();
    });
  }
}

function renderPath() {
  const d = folderById(current);
  const al = curAlbum();
  const parts = d ? sep(d.path) : al ? ['Album', al.name] : [current === 'resume' ? 'Xem dở' : 'Tất cả thư mục'];
  $('path').innerHTML = parts.map((p) => `<span>${esc(p)}</span>`).join('<span class="sep">›</span>');
  $('path').title = d ? d.path : '';
}

/* ---------------- Bộ lọc & lưới video ---------------- */

function renderChips() {
  const count = {};
  inFolder.forEach((f) => { count[f.ext] = (count[f.ext] || 0) + 1; });
  const entries = Object.entries(count).sort((a, b) => b[1] - a[1]);
  const chips = [['all', 'Tất cả', inFolder.length], ...entries.map(([k, n]) => [k, k.toUpperCase(), n])];
  $('chips').innerHTML = inFolder.length
    ? chips.map(([k, l, n]) => `<span class="chip ${k === filter ? 'on' : ''}" data-k="${k}">${l} · ${n}</span>`).join('')
    : '';
  $('stBreak').innerHTML = entries.map(([k, n]) => `${k.toUpperCase()} <b>${n}</b>`).join(' · ');
  chipEdges();
}
$('chips').addEventListener('click', (e) => {
  const k = e.target.dataset.k;
  if (!k) return;
  filter = k;
  renderChips();
  renderGrid();
});
function chipEdges() {
  const c = $('chips');
  c.classList.toggle('more-l', c.scrollLeft > 2);
  c.classList.toggle('more-r', c.scrollLeft + c.clientWidth < c.scrollWidth - 2);
}
$('chips').addEventListener('scroll', chipEdges);
// Lăn chuột dọc trên hàng nút lọc thì cuộn ngang.
$('chips').addEventListener('wheel', (e) => {
  const c = $('chips');
  if (c.scrollWidth <= c.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  c.scrollLeft += e.deltaY;
}, { passive: false });
new ResizeObserver(chipEdges).observe($('chips'));

function gridMessage(html) {
  $('grid').innerHTML = `<div class="grid-msg">${html}</div>`;
}

const SORTS = {
  name: (a, b) => collator.compare(a.rel, b.rel) || collator.compare(a.name, b.name),
  date: (a, b) => b.mtime - a.mtime,
  size: (a, b) => b.size - a.size,
  dur: (a, b) => ((b.info && b.info.duration) || 0) - ((a.info && a.info.duration) || 0),
};

const thumbObserver = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    const img = en.target;
    thumbObserver.unobserve(img);
    img.src = img.dataset.src;
    const f = list[+img.closest('.tile').dataset.i];
    if (f) infoOf(f).catch(() => {});
  }
}, { root: $('grid'), rootMargin: '400px 0px' });

function badgesHtml(f) {
  let h = '';
  const info = f.info;
  if (info && info.video) {
    const r = resLabel(info.video);
    if (r) h += `<span class="badge res${r === '4K' ? ' k4' : ''}">${r}</span>`;
    const d = decide(info, f.ext);
    if (d.mode !== 'direct') h += `<span class="badge mode ${MODE[d.mode].cls}" title="${MODE[d.mode].label}">${ico(MODE[d.mode].icon)}</span>`;
  }
  const playingHere = P && P.f.path === f.path;
  if (info || playingHere) {
    const eq = playingHere ? `<span class="eq${video.paused ? ' paused' : ''}"><i></i><i></i><i></i></span>` : '';
    h += `<span class="badge dur">${eq}${info ? fmtT(info.duration) : ''}</span>`;
  }
  const r = resumeOf(f);
  if (r && r.d) h += `<span class="prog"><i style="width:${Math.min(100, (r.t / r.d) * 100)}%"></i></span>`;
  return h;
}

function tileHtml(f, i) {
  const v = f.info && f.info.video;
  const order = isAlbumView();
  return `<div class="tile${f === cur ? ' sel' : ''}${picked.has(f.path) ? ' pick' : ''}" data-i="${i}" title="${esc(f.rel ? f.rel + '\\' + f.name : f.name)}"${order && canReorder() ? ' draggable="true"' : ''}>
    <div class="thumb"><img class="bg" alt=""><img class="fg" data-src="${esc(thumbUrl(f))}" alt="" draggable="false"><div class="scrub"></div><i class="scrubline"></i><span class="bdg" style="display:contents">${badgesHtml(f)}</span><span class="check"></span>${order ? `<span class="ord">${i + 1}</span>` : ''}</div>
    <div class="txt"><div class="name">${esc(f.name)}</div><div class="sub2">${f.ext.toUpperCase()} · ${mb(f.size)} · ${dateStr(f.mtime)}</div></div>
    <span class="meta" data-m="dur">${f.info ? fmtT(f.info.duration) : ''}</span>
    <span class="meta" data-m="res">${v ? `${resLabel(v)} · ${vname(v.codec)}` : ''}</span>
    <span class="meta">${mb(f.size)}</span>
  </div>`;
}

function tileOf(f) {
  const i = list.indexOf(f);
  return i < 0 ? null : $('grid').querySelector(`.tile[data-i="${i}"]`);
}

function paintTile(f) {
  const t = tileOf(f);
  if (!t) return;
  t.querySelector('.bdg').innerHTML = badgesHtml(f);
  const v = f.info && f.info.video;
  t.querySelector('[data-m="dur"]').textContent = f.info ? fmtT(f.info.duration) : '';
  t.querySelector('[data-m="res"]').textContent = v ? `${resLabel(v)} · ${vname(v.codec)}` : '';
  if (f.bad) t.querySelector('.thumb').classList.add('err');
}

function renderGrid() {
  thumbObserver.disconnect();
  const q = query.toLowerCase();
  list = inFolder.filter((f) => (filter === 'all' || f.ext === filter) && (!q || f.name.toLowerCase().includes(q)));
  if (!isAlbumView()) list.sort(SORTS[prefs.sort] || SORTS.name);
  $('grid').classList.toggle('album', isAlbumView());
  renderAlbumBar();
  $('stTotal').textContent = list.length.toLocaleString('vi-VN') + ' video';
  if (picked.size) {
    const shown = new Set(list.map((f) => f.path));
    for (const p of picked) if (!shown.has(p)) picked.delete(p);
  }
  renderPickbar();
  $('grid').classList.toggle('picking', picked.size > 0);
  if (!folders.length) {
    gridMessage(`<b>Chưa mở thư mục nào</b><br>Bấm “Thêm thư mục” hoặc kéo thả thư mục vào cửa sổ.<br>
      <button class="btn primary" data-act="add">${ico('folder')} Thêm thư mục</button>`);
    return;
  }
  if (!list.length) {
    if (isAlbumView() && !inFolder.length) {
      gridMessage(`<b>Album chưa có video</b><br>Chọn video từ các thư mục đã mở, hoặc chọn video trong thư mục rồi bấm “Thêm vào album”.<br>
        <button class="btn primary" data-act="album-add">${ico('plus')} Thêm video</button>`);
      return;
    }
    gridMessage(inFolder.length ? 'Không có video nào khớp với bộ lọc.' : current === 'resume' ? 'Chưa có video nào xem dở.' : 'Thư mục này chưa có video nào.');
    return;
  }
  if (cur) {
    const same = list.find((f) => f.path === cur.path);
    if (same && same !== cur) { same.info = same.info || cur.info; cur = same; }
  }
  $('grid').innerHTML = list.map(tileHtml).join('');
  for (const img of $('grid').querySelectorAll('img.fg')) {
    img.onload = () => {
      img.classList.add('ok');
      if (img.naturalHeight > img.naturalWidth * 1.05) {
        const bg = img.previousElementSibling;
        bg.src = img.src;
        bg.classList.add('ok');
        img.parentElement.classList.add('tall');
      }
    };
    img.onerror = () => img.parentElement.classList.add('err');
    thumbObserver.observe(img);
  }
  probeAll(list);
}

// Bấm vào lưới: xem video, Ctrl / Shift + bấm để chọn nhiều.
$('grid').addEventListener('click', (e) => {
  if (e.target.closest('[data-act="add"]')) return pickFolders();
  if (e.target.closest('[data-act="album-add"]')) return curAlbum() && openPicker(curAlbum());
  const t = e.target.closest('.tile');
  if (!t) return;
  const f = list[+t.dataset.i];
  if (e.shiftKey) return pickRange(f, e.ctrlKey || picked.size > 0);
  if (e.ctrlKey || picked.size || e.target.closest('.check')) return togglePick(f);
  anchor = f;
  if (P && P.f.path === f.path) return togglePlay();
  select(f, { autoplay: true });
});
$('grid').addEventListener('dblclick', (e) => { if (e.target.closest('.tile') && !picked.size) toggleFs(); });

/* Rê chuột ngang ảnh thu nhỏ để xem nhanh */
const sprites = new Map();
function ensureSprite(f) {
  const k = infoKey(f);
  if (!sprites.has(k)) {
    sprites.set(k, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.src);
      img.onerror = () => resolve(null);
      img.src = spriteUrl(f);
    }));
  }
  return sprites.get(k);
}
const SPRITE_N = 12;
function spriteStyle(el, url, x) {
  const i = Math.min(SPRITE_N - 1, Math.floor(x * SPRITE_N));
  el.style.backgroundImage = `url("${url}")`;
  el.style.backgroundSize = `${SPRITE_N * 100}% 100%`;
  el.style.backgroundPosition = `${(i / (SPRITE_N - 1)) * 100}% 0`;
}
let scrubThumb = null, scrubTimer = 0;
$('grid').addEventListener('mousemove', (e) => {
  const th = e.target.closest('.thumb');
  if (th !== scrubThumb) endScrub();
  if (!th || $('grid').classList.contains('list') || e.target.closest('.check')) return;
  const f = list[+th.closest('.tile').dataset.i];
  if (!f || !f.info || !f.info.video || !f.info.duration) return;
  scrubThumb = th;
  const r = th.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  const line = th.querySelector('.scrubline');
  line.classList.add('show');
  line.style.width = x * 100 + '%';
  const dur = th.querySelector('.badge.dur');
  if (dur) dur.textContent = fmtT(x * f.info.duration);
  clearTimeout(scrubTimer);
  scrubTimer = setTimeout(() => ensureSprite(f).then((url) => {
    if (scrubThumb !== th || !url) return;
    const sc = th.querySelector('.scrub');
    spriteStyle(sc, url, th._x ?? x);
    sc.classList.add('show');
  }), sprites.has(infoKey(f)) ? 0 : 250);
  th._x = x;
  const sc = th.querySelector('.scrub');
  if (sc.classList.contains('show')) ensureSprite(f).then((url) => url && spriteStyle(sc, url, x));
});
$('grid').addEventListener('mouseleave', endScrub);
function endScrub() {
  clearTimeout(scrubTimer);
  if (!scrubThumb) return;
  const th = scrubThumb;
  scrubThumb = null;
  th.querySelector('.scrub').classList.remove('show');
  th.querySelector('.scrubline').classList.remove('show');
  const tile = th.closest('.tile');
  if (tile && list[+tile.dataset.i]) paintTile(list[+tile.dataset.i]);
}

/* ---------------- Chọn nhiều video ---------------- */

const targets = () => (picked.size ? list.filter((f) => picked.has(f.path)) : cur ? [cur] : []);

function paintPicks() {
  const tiles = $('grid').children;
  if (list.length && tiles.length === list.length) list.forEach((f, i) => tiles[i].classList.toggle('pick', picked.has(f.path)));
  $('grid').classList.toggle('picking', picked.size > 0);
  renderPickbar();
}

// Tick / bỏ tick đúng video được bấm.
function togglePick(f) {
  if (picked.has(f.path)) picked.delete(f.path);
  else picked.add(f.path);
  anchor = f;
  paintPicks();
}

function pickRange(f, add) {
  const a = list.indexOf(anchor && list.includes(anchor) ? anchor : cur || f);
  const b = list.indexOf(f);
  if (!add) picked.clear();
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) picked.add(list[i].path);
  paintPicks();
}

function pickAll() {
  for (const f of list) picked.add(f.path);
  paintPicks();
}

function clearPicks() {
  picked.clear();
  paintPicks();
}

function renderPickbar() {
  const bar = $('pickbar');
  bar.hidden = !picked.size;
  if (!picked.size) return;
  const files = targets();
  $('pickN').textContent = `Đã chọn ${files.length.toLocaleString('vi-VN')} video`;
  $('pickSize').textContent = mb(files.reduce((s, f) => s + f.size, 0));
  $('pickAll').hidden = files.length === list.length;
  for (const b of bar.querySelectorAll('.pick-acts [data-act]')) b.toggleAttribute('data-pro', files.length > 1 && !/album/.test(b.dataset.act));
  bar.querySelector('[data-act="merge"]').hidden = files.length < 2;
}

$('pickbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const a = b.dataset.act;
  if (a === 'all') return pickAll();
  if (a === 'none') return clearPicks();
  const files = targets();
  if (a === 'copy') copyFiles(files);
  if (a === 'copyto') copyTo(files);
  if (a === 'convert') openConvert(files);
  if (a === 'merge') openMerge(files);
  if (a === 'trash') trashFiles(files);
  if (a === 'album') openAlbumMenu(b, files);
  if (a === 'unalbum') removeFromAlbum(files);
});

/* ---------------- Trình phát ---------------- */

const video = $('video');
const stage = $('stage');
let P = null;
let wantPlay = false;
let speed = 1;
let loopOn = false;
let loadToken = 0;
let spinTimer = 0;

const dur = () => (P && P.info ? P.info.duration : 0);
// Thời điểm đang xem của video.
const now = () => (!P ? 0 : P.deferred != null ? P.deferred : P.mode === 'direct' ? video.currentTime : P.offset + video.currentTime);

function loadingText(f) {
  const d = folderById(f.folder);
  return d && d.kind === 'drive' ? 'Đang tải từ Google Drive…' : 'Đang mở video…';
}
function showSpin(text, delay = 200) {
  clearTimeout(spinTimer);
  spinTimer = setTimeout(() => { $('spin').textContent = text; $('spin').classList.add('show'); }, delay);
}
function hideSpin() {
  clearTimeout(spinTimer);
  $('spin').classList.remove('show');
}
function stageMessage(html) {
  $('stageMsg').innerHTML = html;
  $('stageMsg').classList.toggle('show', !!html);
}

function stopVideo() {
  video.pause();
  video.removeAttribute('src');
  video.removeAttribute('poster');
  video.load();
}

function clearViewer() {
  saveResume(true);
  cur = null;
  P = null;
  ++loadToken;
  stopVideo();
  hideSpin();
  closeMenu();
  stage.classList.add('empty');
  $('subLine').textContent = '';
  stageMessage(folders.length ? '<div>Chọn một video để xem</div>' : '<div><b>Chào mừng đến với VideoPeek</b>Thêm thư mục video ở cột bên trái để bắt đầu.</div>');
  $('info').innerHTML = '';
  window.vp.playing(false);
}

async function select(f, { autoplay = false } = {}) {
  if (!f) return;
  document.querySelectorAll('.tile.sel').forEach((t) => t.classList.remove('sel'));
  const tile = tileOf(f);
  if (tile) { tile.classList.add('sel'); tile.scrollIntoView({ block: 'nearest' }); }
  if (P && P.f.path === f.path && cur) {
    cur = f;
    f.info = f.info || P.info;
    P.f = f;
    if (autoplay && video.paused) togglePlay();
    return;
  }
  saveResume(true);
  const prev = P;
  cur = f;
  paintAlbumTag();
  P = null;
  if (prev) paintTile(prev.f);
  closeMenu();
  stopVideo();
  stage.classList.remove('empty');
  stageMessage('');
  $('subLine').textContent = '';
  $('ovName').textContent = f.name;
  $('ovSub').textContent = folderLine(f);
  $('ovPill').innerHTML = '';
  $('tDur').textContent = '…';
  const token = ++loadToken;
  showSpin(loadingText(f));
  renderInfo(f);
  let info;
  try {
    info = await infoOf(f);
  } catch (err) {
    if (token !== loadToken) return;
    hideSpin();
    albumSkip();
    stageMessage('<div><b>Không đọc được video này</b>File có thể bị hỏng hoặc chưa tải xong.</div>');
    return;
  }
  if (token !== loadToken) return;
  if (!info.video) {
    hideSpin();
    albumSkip();
    stageMessage('<div><b>File này không có hình</b>Chỉ có âm thanh hoặc không phải video.</div>');
    renderInfo(f);
    return;
  }
  const d = decide(info, f.ext);
  P = { f, info, d, mode: d.mode, aCopy: d.aCopy, offset: 0, audio: 0, seq: 0, subs: [], sub: -1, cues: [], deferred: null, fellBack: false };
  $('tDur').textContent = fmtT(info.duration);
  paintMode();
  renderInfo(f);
  const r = albumPlay ? null : resumeOf(f);
  const start = r && r.t < info.duration - 5 ? r.t : 0;
  if (autoplay) loadAt(start, true);
  else {
    P.deferred = start;
    hideSpin();
    video.poster = thumbUrl(f);
    syncUi();
  }
  if (r && start) toast(`Xem tiếp từ ${fmtT(start)}.`, () => seekTo(0), 'Xem từ đầu');
  loadSubs(P);
  paintTile(f);
}

function folderLine(f) {
  const d = folderById(f.folder);
  const dir = d ? (f.rel ? d.name + '\\' + f.rel : d.name) : '';
  return `${dir} · ${mb(f.size)}`;
}

function streamUrl(t) {
  return fileUrl('stream', P.f.path, `?m=${P.mode}&t=${t.toFixed(2)}&a=${P.audio}&ac=${P.aCopy ? 1 : 0}&n=${++P.seq}`);
}

function loadAt(t, play) {
  if (!P) return;
  P.deferred = null;
  wantPlay = play;
  video.removeAttribute('poster');
  showSpin(P.mode === 'transcode' ? 'Đang chuyển mã…' : 'Đang mở video…', P.mode === 'direct' ? 250 : 120);
  if (P.mode === 'direct') {
    P.offset = 0;
    const url = fileUrl('file', P.f.path, `?v=${Math.round(P.f.mtime)}`);
    if (video.getAttribute('src') !== url) {
      P.pendingSeek = t;
      video.src = url;
    } else {
      video.currentTime = t;
    }
  } else {
    P.offset = t;
    video.src = streamUrl(t);
  }
  video.defaultPlaybackRate = speed;
  video.playbackRate = speed;
  if (play) video.play().catch(() => {});
  syncUi();
}

function seekTo(t, label) {
  if (!P) return;
  t = Math.min(Math.max(0, t), Math.max(0, dur() - 0.25));
  if (label) flash(label);
  if (P.deferred != null) { P.deferred = t; syncUi(); return; }
  if (P.mode === 'direct') { video.currentTime = t; return; }
  const playing = wantPlay || !video.paused;
  loadAt(t, playing);
}

function togglePlay() {
  if (!P) { if (cur) select(cur, { autoplay: true }); return; }
  if (P.deferred != null) { loadAt(P.deferred, true); flash(ico('play')); return; }
  if (video.paused || video.ended) {
    if (video.ended || now() >= dur() - 0.3) { seekTo(0); }
    wantPlay = true;
    video.play().catch(() => {});
    flash(ico('play'));
  } else {
    wantPlay = false;
    video.pause();
    flash(ico('pause'));
  }
}

function step(d) {
  if (albumPlay) return albumNext(d);
  if (!list.length) return;
  const i = list.indexOf(cur);
  const n = list[Math.min(list.length - 1, Math.max(0, i < 0 ? 0 : i + d))];
  if (n && n !== cur) select(n, { autoplay: P ? wantPlay || !video.paused : false });
}

// Trình phát báo lỗi: thử cách phát chắc chắn hơn.
function onVideoError() {
  if (!P || !video.getAttribute('src')) return;
  const t = now();
  const next = P.mode === 'direct' ? (P.d.vCopy && P.d.aCopy ? 'remux' : 'transcode') : P.mode !== 'transcode' ? 'transcode' : null;
  if (next) {
    P.mode = next;
    P.fellBack = true;
    paintMode();
    renderInfo(P.f);
    paintTile(P.f);
    loadAt(t, wantPlay);
    return;
  }
  hideSpin();
  albumSkip();
  stageMessage('<div><b>Không phát được video này</b>File có thể bị hỏng hoặc chưa tải xong. Chi tiết trong menu VideoPeek → Mở nhật ký lỗi.</div>');
  window.vp.playing(false);
}

video.addEventListener('loadedmetadata', () => {
  if (!P) return;
  if (P.pendingSeek) { video.currentTime = P.pendingSeek; P.pendingSeek = 0; }
  if (P.mode === 'direct' && P.info.video && !video.videoWidth) onVideoError();
});
video.addEventListener('playing', () => { hideSpin(); stageMessage(''); syncUi(); window.vp.playing(true); if (P) paintTile(P.f); });
video.addEventListener('canplay', hideSpin);
video.addEventListener('seeked', hideSpin);
video.addEventListener('waiting', () => { if (P) showSpin(P.mode === 'transcode' ? 'Đang chuyển mã…' : 'Đang tải…', 400); });
video.addEventListener('pause', () => { syncUi(); saveResume(true); window.vp.playing(false); if (P) paintTile(P.f); });
video.addEventListener('ended', () => {
  if (!P) return;
  if (albumPlay) { albumNext(1); return; }
  if (loopOn) { seekTo(0); wantPlay = true; video.play().catch(() => {}); return; }
  wantPlay = false;
  window.vp.playing(false);
  saveResume(true, true);
  syncUi();
  if (P) paintTile(P.f);
});
video.addEventListener('error', onVideoError);
video.addEventListener('timeupdate', () => saveResume(false));

/* Lưu chỗ đang xem dở */
let lastSave = 0;
function saveResume(force, finished) {
  if (!P || P.deferred != null) return;
  const t = now(), d = dur();
  if (!d || d < 60) return;
  if (!force && Date.now() - lastSave < 5000) return;
  lastSave = Date.now();
  const key = P.f.path.toLowerCase();
  if (!finished && t > 10 && t < d - 15) {
    resume[key] = { t, d };
    window.vp.setResume(P.f.path, t, d);
  } else if (resume[key]) {
    delete resume[key];
    window.vp.setResume(P.f.path, 0, d);
  }
}

/* Thanh điều khiển */
let lastIcon = '';
function syncUi() {
  const t = now(), d = dur();
  const f = d ? Math.min(1, t / d) : 0;
  $('tlPlayed').style.width = f * 100 + '%';
  $('tlKnob').style.left = f * 100 + '%';
  let end = 0;
  if (P && P.deferred == null && video.buffered.length) {
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= video.currentTime + 0.5) end = video.buffered.end(i);
    }
    end += P.mode === 'direct' ? 0 : P.offset;
  }
  $('tlBuf').style.left = (P && P.mode !== 'direct' ? P.offset / (d || 1) : 0) * 100 + '%';
  $('tlBuf').style.width = Math.max(0, (end - (P && P.mode !== 'direct' ? P.offset : 0)) / (d || 1)) * 100 + '%';
  $('tCur').textContent = fmtT(t);
  const playing = P && P.deferred == null && !video.paused && !video.ended;
  const icon = playing ? 'pause' : video.ended ? 'replay' : 'play';
  if (icon !== lastIcon) {
    lastIcon = icon;
    $('playBtn').innerHTML = ico(icon);
    $('playBtn').dataset.tip = (playing ? 'Tạm dừng' : 'Phát') + ' (Space)';
  }
  $('bigplay').classList.toggle('hide', !!playing || !P || $('spin').classList.contains('show'));
  if (!playing) stage.classList.remove('idle');
}

// Phụ đề tự vẽ
let lastCue = null;
function paintSub() {
  if (!P || P.sub < 0 || !P.cues.length) {
    if (lastCue !== null) { $('subLine').textContent = ''; lastCue = null; }
    return;
  }
  const t = now();
  const c = P.cues.find((x) => x.a <= t && t < x.z) || null;
  if (c === lastCue) return;
  lastCue = c;
  $('subLine').innerHTML = c ? `<span>${esc(c.txt)}</span>` : '';
}

function frame() {
  if (P) { syncUi(); paintSub(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function paintMode() {
  if (!P) return;
  const m = MODE[P.mode];
  $('ovPill').className = 'pill ' + m.cls;
  $('ovPill').innerHTML = P.mode === 'direct' ? '' : `${ico(m.icon)}<span>${esc(modeDetail(P.f, P.info, P.mode, P.audio))}</span>`;
  $('ovSub').textContent = `${folderLine(P.f)} · ${resLabel(P.info.video)} · ${P.info.video.fps} fps`;
}

let flashT = 0;
function flash(html) {
  const f = $('flash');
  f.innerHTML = html;
  f.classList.add('show');
  clearTimeout(flashT);
  flashT = setTimeout(() => f.classList.remove('show'), 450);
}

/* Thanh thời gian: rê để xem trước, bấm/kéo để tua */
const tl = $('tl');
const tlFrac = (e) => { const r = tl.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
function tlHover(e) {
  if (!P) return;
  const x = tlFrac(e), r = tl.getBoundingClientRect();
  $('pv').style.left = Math.min(r.width - 82, Math.max(82, x * r.width)) + 'px';
  $('tlHover').style.width = x * 100 + '%';
  $('pvTime').textContent = fmtT(x * dur());
  const f = P.f;
  ensureSprite(f).then((url) => {
    if (!P || P.f !== f) return;
    $('pvImg').classList.toggle('ok', !!url);
    if (url) spriteStyle($('pvImg'), url, x);
  });
}
tl.addEventListener('pointermove', tlHover);
tl.addEventListener('pointerdown', (e) => {
  if (!P || e.button !== 0) return;
  tl.setPointerCapture(e.pointerId);
  tl.classList.add('drag');
  const show = (ev) => {
    const x = tlFrac(ev);
    $('tlPlayed').style.width = x * 100 + '%';
    $('tlKnob').style.left = x * 100 + '%';
    tlHover(ev);
  };
  show(e);
  const move = (ev) => show(ev);
  const up = (ev) => {
    tl.removeEventListener('pointermove', move);
    tl.removeEventListener('pointerup', up);
    tl.classList.remove('drag');
    seekTo(tlFrac(ev) * dur());
  };
  tl.addEventListener('pointermove', move);
  tl.addEventListener('pointerup', up);
});

/* Ẩn nút khi đang phát và không rê chuột */
let idleT = 0;
function wake() {
  stage.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (P && !video.paused && !$('menu').classList.contains('show') && !tl.matches(':hover') && !$('ctrls').matches(':hover')) stage.classList.add('idle');
  }, 2600);
}
stage.addEventListener('mousemove', wake);
stage.addEventListener('mouseleave', () => { if (P && !video.paused) stage.classList.add('idle'); });
stage.addEventListener('click', (e) => {
  if (e.target !== video && !e.target.closest('.ov-top')) return;
  if ($('menu').classList.contains('show')) return closeMenu();
  togglePlay();
});
stage.addEventListener('dblclick', (e) => { if (e.target === video) toggleFs(); });
stage.addEventListener('wheel', (e) => {
  if (!P || e.target.closest('.menu')) return;
  e.preventDefault();
  setVolume(video.volume + (e.deltaY < 0 ? 0.05 : -0.05), false);
  flash(`${ico(video.muted || !video.volume ? 'mute' : 'vol')} ${Math.round(video.volume * 100)}%`);
}, { passive: false });

$('playBtn').onclick = togglePlay;
$('bigplay').onclick = togglePlay;
$('back10').onclick = () => seekTo(now() - 10, '− 10 giây');
$('fwd10').onclick = () => seekTo(now() + 10, '+ 10 giây');
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);

let volTimer = 0;
function setVolume(v, muted, save = true) {
  video.volume = Math.min(1, Math.max(0, v));
  video.muted = !!muted || video.volume === 0;
  $('volume').value = Math.round(video.volume * 100);
  $('muteBtn').innerHTML = ico(video.muted || !video.volume ? 'mute' : video.volume < 0.5 ? 'vol1' : 'vol');
  if (save) { clearTimeout(volTimer); volTimer = setTimeout(() => window.vp.setPrefs({ volume: video.volume, muted: video.muted }), 400); }
}
$('volume').oninput = (e) => setVolume(e.target.value / 100, false);
$('muteBtn').onclick = () => { setVolume(video.volume || 0.5, !video.muted); flash(ico(video.muted ? 'mute' : 'vol') + (video.muted ? ' Tắt tiếng' : ' Bật tiếng')); };
$('loopBtn').onclick = () => { loopOn = !loopOn; $('loopBtn').classList.toggle('on', loopOn); toast(loopOn ? 'Lặp lại video này.' : 'Đã tắt lặp lại.'); };
$('snapBtn').onclick = snapshot;
$('pipBtn').onclick = async () => {
  if (!P || P.deferred != null) return;
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
  } catch { toast('Không mở được cửa sổ nổi.'); }
};
$('fsBtn').onclick = toggleFs;
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (P) stage.requestFullscreen().catch(() => {});
}

async function snapshot() {
  if (!P) return;
  try {
    const out = await window.vp.snapshot(P.f.path, now());
    flash(ico('camera') + ' Đã chụp');
    toast(`Đã lưu “${sep(out).pop()}”.`, () => window.vp.showInFolder(out), 'Mở thư mục');
  } catch (err) {
    toast('Không chụp được khung hình: ' + errText(err));
  }
}

/* Menu tốc độ / âm thanh / phụ đề */
const LANG = {
  vie: 'Tiếng Việt', vi: 'Tiếng Việt', eng: 'English', en: 'English', chi: 'Tiếng Trung', zho: 'Tiếng Trung', zh: 'Tiếng Trung',
  jpn: 'Tiếng Nhật', ja: 'Tiếng Nhật', kor: 'Tiếng Hàn', ko: 'Tiếng Hàn', fre: 'Tiếng Pháp', fra: 'Tiếng Pháp', tha: 'Tiếng Thái',
};
const langName = (l) => (l && l !== 'und' ? LANG[l.toLowerCase()] || l.toUpperCase() : '');
function trackLabel(a, i) {
  const ch = a.channels === 1 ? 'Mono' : a.channels === 2 ? 'Stereo' : a.channels === 6 ? '5.1' : a.channels === 8 ? '7.1' : a.channels ? `${a.channels} kênh` : '';
  return { main: a.title || langName(a.lang) || `Kênh ${i + 1}`, sub: [aname(a.codec), ch].filter(Boolean).join(' · ') };
}

function renderMenu() {
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
  let h = `<h4>Tốc độ</h4><div class="mchips">${speeds.map((s) => `<button data-spd="${s}" class="${speed === s ? 'on' : ''}">${s === 1 ? 'Bình thường' : String(s).replace('.', ',') + '×'}</button>`).join('')}</div>`;
  if (P.info.audios.length > 1) {
    h += '<hr><h4>Âm thanh</h4>' + P.info.audios.map((a, i) => {
      const l = trackLabel(a, i);
      return `<div class="mrow${P.audio === i ? ' on' : ''}" data-aud="${i}"><span class="rd"></span><span>${esc(l.main)}<small>${esc(l.sub)}</small></span></div>`;
    }).join('');
  }
  h += `<hr><h4>Phụ đề</h4><div class="mrow${P.sub < 0 ? ' on' : ''}" data-sub="-1"><span class="rd"></span><span>Tắt</span></div>`;
  h += P.subs.map((s, i) => `<div class="mrow${P.sub === i ? ' on' : ''}" data-sub="${i}"><span class="rd"></span><span>${esc(s.label)}<small>${esc(s.note)}</small></span></div>`).join('');
  h += `<div class="mrow" data-sub="pick"><span class="rd" style="border-style:dashed"></span><span>Chọn file phụ đề…<small>SRT, ASS, VTT</small></span></div>`;
  $('menu').innerHTML = h;
}
function closeMenu() { $('menu').classList.remove('show'); $('tuneBtn').classList.remove('on'); }
$('tuneBtn').onclick = (e) => {
  e.stopPropagation();
  if (!P) return;
  const open = !$('menu').classList.contains('show');
  if (open) renderMenu();
  $('menu').classList.toggle('show', open);
  $('tuneBtn').classList.toggle('on', open);
};
$('menu').addEventListener('click', async (e) => {
  e.stopPropagation();
  if (!P) return;
  const s = e.target.closest('[data-spd]'), a = e.target.closest('[data-aud]'), sb = e.target.closest('[data-sub]');
  if (s) {
    speed = +s.dataset.spd;
    video.defaultPlaybackRate = speed;
    video.playbackRate = speed;
    $('spdTag').hidden = speed === 1;
    $('spdTag').textContent = String(speed).replace('.', ',') + '×';
  }
  if (a && +a.dataset.aud !== P.audio) {
    P.audio = +a.dataset.aud;
    const d = decide(P.info, P.f.ext, P.audio);
    P.mode = d.mode === 'direct' ? 'remux' : d.mode === 'transcode' || P.mode === 'transcode' ? 'transcode' : d.mode;
    if (P.audio === 0 && !P.fellBack) P.mode = P.d.mode;
    P.aCopy = d.aCopy;
    paintMode();
    if (P.deferred == null) loadAt(now(), wantPlay || !video.paused);
  }
  if (sb) {
    if (sb.dataset.sub === 'pick') {
      const r = await window.vp.pickSubtitle().catch((err) => { toast('Không đọc được phụ đề: ' + errText(err)); return null; });
      if (!r || !P) return;
      P.subs.push({ label: r.name, note: 'File chọn thêm', cues: parseVtt(r.text) });
      setSub(P.subs.length - 1);
    } else setSub(+sb.dataset.sub);
  }
  renderMenu();
});
document.addEventListener('click', (e) => { if (!e.target.closest('.menu') && !e.target.closest('#tuneBtn')) closeMenu(); });

/* Phụ đề */
function toSec(s) {
  const parts = s.trim().replace(',', '.').split(':').map(Number);
  return parts.reduce((t, x) => t * 60 + x, 0);
}
function parseVtt(text) {
  const cues = [];
  for (const block of String(text).replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, z] = lines[i].split('-->').map((x) => toSec(x.trim().split(/\s+/)[0]));
    const txt = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
    if (txt && z > a) cues.push({ a, z, txt });
  }
  return cues;
}

async function loadSubs(p) {
  const embedded = p.info.subs.filter((s) => s.text).map((s) => ({
    label: s.title || langName(s.lang) || `Phụ đề ${s.i + 1}`, note: 'Trong video', which: s.i,
  }));
  const side = await window.vp.subs(p.f.path).catch(() => []);
  if (P !== p) return;
  p.subs = [...side.map((s) => ({ label: s.name, note: 'File cùng tên', which: s.path })), ...embedded];
  if (side.length) setSub(0);
}

async function setSub(i) {
  if (!P) return;
  P.sub = i;
  lastCue = undefined;
  if (i < 0) return;
  const s = P.subs[i];
  if (!s.cues) {
    const p = P;
    try {
      s.cues = parseVtt(await window.vp.subtitle(p.f.path, s.which));
    } catch (err) {
      s.cues = [];
      toast('Không đọc được phụ đề: ' + errText(err));
    }
    if (P !== p) return;
  }
  P.cues = s.cues;
  lastCue = undefined;
}

/* ---------------- Bảng thông tin ---------------- */

function created(info) {
  if (!info.created) return '';
  const s = String(info.created).replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
  return dateTime(new Date(s));
}

function renderInfo(f) {
  const info = f.info;
  const d = folderById(f.folder);
  const dir = d ? (f.rel ? d.path.replace(/\\$/, '') + '\\' + f.rel : d.path) : '';
  const v = info && info.video;
  const head = `<div class="info-head"><h2>${esc(f.name)}</h2><button class="icon-btn close" data-act="close" title="Đóng (I)">${ico('x', 'width:15px;height:15px')}</button></div>`;
  if (!info) {
    $('info').innerHTML = `${head}<div class="sub">${f.ext.toUpperCase()} · ${mb(f.size)}</div>`;
    return;
  }
  const mode = P && P.f.path === f.path ? P.mode : decide(info, f.ext).mode;
  const m = MODE[mode];
  const fps = v && v.fps ? `${String(v.fps).replace('.', ',')}` : '-';
  const bitrate = info.bitRate ? (info.bitRate / 1e6).toFixed(1).replace('.', ',') : '-';
  const shot = v
    ? `<div class="shot"><div>${esc(resLabel(v) || '-')}<small>Phân giải</small></div><div>${fps}<small>fps</small></div><div>${fmtT(info.duration)}<small>Thời lượng</small></div><div>${bitrate}<small>Mb/s</small></div></div>`
    : '';
  const audios = info.audios.map((a, i) => {
    const l = trackLabel(a, i);
    return `<dt>${info.audios.length > 1 ? esc(l.main) : 'Âm thanh'}</dt><dd>${esc(l.sub)}${a.rate ? ` · ${Math.round(a.rate / 100) / 10} kHz` : ''}</dd>`;
  }).join('');
  const taken = created(info);
  const device = [info.make, info.model].filter(Boolean).join(' ');
  $('info').innerHTML = `
    ${head}
    <div class="sub">${f.ext.toUpperCase()} · ${mb(f.size)}${v && v.hdr ? ` · <span class="tag hdr">${v.hdr}</span>` : ''}</div>
    ${shot}
    ${v ? `<div class="sec"><h3>Video</h3><dl class="kv">
      <dt>Codec</dt><dd>${esc(vname(v.codec))}${v.profile ? ` · ${esc(v.profile)}` : ''}</dd>
      <dt>Kích thước</dt><dd>${v.w} × ${v.h}${v.h > v.w ? ' (dọc)' : ''}</dd>
      ${v.depth > 8 ? `<dt>Màu</dt><dd>${v.depth}-bit${v.hdr ? ' · ' + v.hdr : ''}</dd>` : ''}
      <dt>Cách phát</dt><dd><span class="mode-row ${m.cls}">${ico(m.icon)}${m.label}</span>${mode !== 'direct' ? `<br><span style="color:var(--muted)">${esc(modeDetail(f, info, mode, P && P.f === f ? P.audio : 0))}</span>` : ''}</dd>
    </dl></div>` : ''}
    <div class="sec"><h3>Âm thanh</h3><dl class="kv">
      ${audios || '<dt>Âm thanh</dt><dd>Không có</dd>'}
      ${info.subs.length ? `<dt>Phụ đề</dt><dd>${info.subs.length} phụ đề trong video</dd>` : ''}
    </dl></div>
    <div class="sec"><h3>Tệp</h3><dl class="kv">
      <dt>Dung lượng</dt><dd>${mb(f.size)}</dd>
      ${taken ? `<dt>Ngày quay</dt><dd>${esc(taken)}</dd>` : ''}
      <dt>Ngày sửa</dt><dd>${esc(dateTime(new Date(f.mtime)))}</dd>
      <dt>Thư mục</dt><dd>${esc(dir)}</dd>
      ${d && d.kind === 'drive' ? '<dt>Nguồn</dt><dd>Google Drive</dd>' : ''}
    </dl></div>
    ${device || info.gps ? `<div class="sec"><h3>Thiết bị</h3><dl class="kv">
      ${device ? `<dt>Máy quay</dt><dd>${esc(device)}</dd>` : ''}
      ${info.gps ? `<dt>Vị trí</dt><dd><a href="https://www.google.com/maps?q=${info.gps.lat},${info.gps.lon}" target="_blank">${info.gps.lat.toFixed(5)}, ${info.gps.lon.toFixed(5)}</a></dd>` : ''}
    </dl></div>` : ''}
    <div class="actions">
      <button class="btn" data-act="show">${ico('folder')}Hiện trong thư mục</button>
      <button class="btn" data-act="copy">${ico('copy')}Sao chép video</button>
      <button class="btn" data-act="album">${ico('stack')}Thêm vào album</button>
      ${v ? `<button class="btn" data-act="snap">${ico('camera')}Chụp khung hình</button>` : ''}
      <button class="btn" data-act="convert">${ico('convert')}Chuyển đổi / Nén…</button>
      <button class="btn danger" data-act="trash">${ico('trash')}Đưa vào Thùng rác</button>
    </div>`;
}

$('info').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || !cur) return;
  const f = cur;
  const a = b.dataset.act;
  if (a === 'close') setInfo(false);
  if (a === 'show') window.vp.showInFolder(f.path);
  if (a === 'copy') copyFiles([f]);
  if (a === 'album') openAlbumMenu(b, [f]);
  if (a === 'snap') snapshot();
  if (a === 'convert') openConvert([f]);
  if (a === 'trash') trashFiles([f]);
});

/* ---------------- Sao chép, xoá ---------------- */

async function copyFiles(files) {
  if (!files.length) return;
  try {
    await window.vp.copyFiles(files.map((f) => f.path));
    toast(`Đã sao chép ${files.length === 1 ? 'video' : files.length + ' video'}, dán (Ctrl+V) vào thư mục, Zalo…`);
  } catch (err) {
    toast('Không sao chép được video' + '.');
  }
}

async function copyTo(files) {
  if (!files.length) return;
  const r = await window.vp.copyTo(files.map((f) => f.path)).catch((err) => { toast('Không sao chép được video' + '.'); return null; });
  if (!r) return;
  const msg = `Đã sao chép ${r.copied} video tới “${sep(r.dir).pop()}”` + (r.failed ? ` (${r.failed} video lỗi)` : '') + '.';
  toast(msg, r.first ? () => window.vp.showInFolder(r.first) : null, 'Mở thư mục');
}

const strip = (files) => `<div class="strip">${files.slice(0, 5).map((f) => `<img src="${esc(thumbUrl(f))}" alt="">`).join('')}${files.length > 5 ? `<span>+${(files.length - 5).toLocaleString('vi-VN')}</span>` : ''}</div>`;

async function trashFiles(files) {
  if (!files.length) return;
  const onDrive = files.some((f) => (folderById(f.folder) || {}).kind === 'drive');
  const one = files.length === 1;
  const ok = await confirmBox({
    icon: 'trash',
    danger: true,
    title: one ? `Đưa “${files[0].name}” vào Thùng rác?` : `Đưa ${files.length.toLocaleString('vi-VN')} video vào Thùng rác?`,
    message: onDrive
      ? `${one ? 'Video này nằm' : 'Có video nằm'} trên Google Drive nên cũng sẽ vào Thùng rác của Google Drive (khôi phục được trong 30 ngày).`
      : `Bạn có thể khôi phục lại ${one ? 'video' : 'các video này'} từ Thùng rác của Windows.`,
    extra: strip(files),
    ok: 'Đưa vào Thùng rác',
  });
  if (!ok) return;
  if (P && files.some((f) => f.path === P.f.path)) { P = null; stopVideo(); }
  const done = await window.vp.trash(files.map((f) => f.path)).catch((err) => { toast('Không xoá được: ' + errText(err)); return []; });
  if (!done.length) {
    toast('Không xoá được video, file có thể đang được mở ở chương trình khác.');
    return;
  }
  const gone = new Set(done);
  const old = list;
  const ci = old.indexOf(cur);
  for (const id of new Set(files.map((f) => f.folder))) {
    const s = scans.get(id);
    if (s && s.files) s.files = s.files.filter((f) => !gone.has(f.path));
  }
  inFolder = inFolder.filter((f) => !gone.has(f.path));
  for (const p of gone) picked.delete(p);
  renderSources();
  renderChips();
  renderGrid();
  if (!cur || gone.has(cur.path)) {
    const next = old.slice(ci + 1).find((f) => !gone.has(f.path)) || old.slice(0, Math.max(ci, 0)).reverse().find((f) => !gone.has(f.path));
    cur = null;
    next ? select(next) : clearViewer();
  }
  for (const al of albums.slice()) if (al.files.some((p) => gone.has(p))) albums = await window.vp.updateAlbum(al.id, { files: al.files.filter((p) => !gone.has(p)) });
  if (albums.length) { renderSources(); renderAlbumBar(); }
  const fail = files.length - done.length;
  toast((done.length === 1 ? `Đã đưa “${sep(done[0]).pop()}” vào Thùng rác.` : `Đã đưa ${done.length} video vào Thùng rác.`) + (fail ? ` ${fail} video không xoá được.` : ''));
}

/* ---------------- Album ---------------- */

const albumById = (id) => albums.find((a) => a.id === id);
const isAlbumView = () => String(current).startsWith('album:');
const curAlbum = () => (isAlbumView() ? albumById(current.slice(6)) : null);
const errText = (err) => String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
let albumPlay = null;

function albumRow(a) {
  const id = 'album:' + a.id;
  return `<div class="src ${id === current ? 'on' : ''}" data-f="${id}" title="${esc(a.name)}">
    <span class="src-ico">${ico('stack')}</span><span class="src-name">${esc(a.name)}</span><span class="src-n">${a.files.length || ''}</span></div>`;
}

// Video của album theo đúng thứ tự, chỉ lấy video còn trong thư mục đã quét.
function albumFiles(a) {
  const byPath = new Map();
  for (const s of scans.values()) if (s && s.files) for (const f of s.files) byPath.set(f.path.toLowerCase(), f);
  return a.files.map((p) => byPath.get(p.toLowerCase())).filter(Boolean);
}

function openAlbum(id) {
  current = 'album:' + id;
  filter = 'all';
  document.body.classList.remove('side-open');
  window.vp.setPrefs({ current });
  refresh();
}

function renderAlbumBar() {
  const a = curAlbum();
  $('albumBar').hidden = !a;
  document.body.classList.toggle('picking-album', !!a);
  $('sort').disabled = !!a;
  $('sort').title = a ? 'Album phát theo thứ tự riêng, kéo video để đổi' : 'Sắp xếp';
  if (!a) return;
  $('abName').textContent = a.name;
  const n = inFolder.length, miss = a.files.length - n;
  const tot = inFolder.reduce((s, f) => s + ((f.info && f.info.duration) || 0), 0);
  $('abSub').textContent = n
    ? `${n.toLocaleString('vi-VN')} video${tot ? ' · ' + fmtT(tot) : ''}${miss > 0 ? ` · thiếu ${miss} video` : ''}`
    : 'Album chưa có video';
  $('abSub').parentElement.title = n ? 'Kéo video để đổi thứ tự phát' + (miss > 0 ? `. ${miss} video không còn trong các thư mục đã mở` : '') : '';
  $('abPlay').disabled = !n;
}

function askText(title, value = '', ok = 'Lưu') {
  return new Promise((resolve) => {
    const d = $('askDlg');
    $('askTitle').textContent = title;
    $('askInput').value = value;
    $('askOk').textContent = ok;
    const finish = (v) => { d.onclose = null; if (d.open) d.close(); resolve(v); };
    $('askForm').onsubmit = (e) => {
      e.preventDefault();
      const v = $('askInput').value.trim();
      if (v) finish(v); else $('askInput').focus();
    };
    $('askNo').onclick = () => finish(null);
    d.onclose = () => finish(null);
    d.showModal();
    $('askInput').select();
  });
}

async function newAlbum(files = []) {
  const name = await askText('Tạo album mới', `Album ${albums.length + 1}`, 'Tạo album');
  if (!name) return null;
  try {
    albums = await window.vp.createAlbum(name, files.map((f) => f.path));
  } catch (err) {
    toast(errText(err));
    return null;
  }
  renderSources();
  return albums[albums.length - 1];
}

async function saveAlbum(a, patch) {
  albums = await window.vp.updateAlbum(a.id, patch);
  renderSources();
  return albumById(a.id);
}

async function addToAlbum(a, files) {
  if (!a) return;
  const have = new Set(a.files.map((p) => p.toLowerCase()));
  const add = files.map((f) => f.path).filter((p) => !have.has(p.toLowerCase()));
  if (!add.length) return toast(files.length > 1 ? 'Các video này đã có trong album.' : 'Video này đã có trong album.');
  await saveAlbum(a, { files: [...a.files, ...add] });
  if (curAlbum() && curAlbum().id === a.id) { refresh(); toast(`Đã thêm ${add.length} video vào album.`); }
  else toast(`Đã thêm ${add.length} video vào “${a.name}”.`, () => openAlbum(a.id), 'Mở album');
}

async function removeFromAlbum(files) {
  const a = curAlbum();
  if (!a || !files.length) return;
  const before = a.files.slice();
  const gone = new Set(files.map((f) => f.path.toLowerCase()));
  await saveAlbum(a, { files: a.files.filter((p) => !gone.has(p.toLowerCase())) });
  for (const f of files) picked.delete(f.path);
  if (albumPlay && cur && gone.has(cur.path.toLowerCase())) albumPlay = null;
  refresh();
  toast(files.length > 1 ? `Đã bỏ ${files.length} video khỏi album.` : `Đã bỏ “${files[0].name}” khỏi album.`, async () => {
    await saveAlbum(a, { files: before });
    if (curAlbum() && curAlbum().id === a.id) refresh();
  });
}

async function renameAlbum() {
  const a = curAlbum();
  if (!a) return;
  const name = await askText('Đổi tên album', a.name);
  if (!name || name === a.name) return;
  await saveAlbum(a, { name });
  renderPath();
  renderAlbumBar();
}

async function deleteAlbum() {
  const a = curAlbum();
  if (!a) return;
  const files = albumFiles(a);
  const ok = await confirmBox({
    icon: 'stack',
    danger: true,
    title: `Xoá album “${a.name}”?`,
    message: 'Chỉ xoá album, các video trên máy vẫn giữ nguyên.',
    extra: files.length ? strip(files) : '',
    ok: 'Xoá album',
  });
  if (!ok) return;
  albums = await window.vp.deleteAlbum(a.id);
  current = 'all';
  window.vp.setPrefs({ current });
  refresh();
  toast(`Đã xoá album “${a.name}”.`);
}

$('abAdd').onclick = () => curAlbum() && openPicker(curAlbum());
$('abRename').onclick = renameAlbum;
$('abDelete').onclick = deleteAlbum;
$('abPlay').onclick = playAlbum;

/* Menu "Thêm vào album" */
function closeAlbumMenu() { $('albMenu').classList.remove('show'); }
function openAlbumMenu(btn, files) {
  if (!files.length) return;
  const m = $('albMenu');
  const others = albums.filter((a) => !(curAlbum() && curAlbum().id === a.id));
  m.innerHTML = `<h4>Thêm ${files.length > 1 ? files.length.toLocaleString('vi-VN') + ' video' : 'video'} vào</h4>`
    + others.map((a) => `<button data-a="${a.id}">${ico('stack')}<span>${esc(a.name)}</span><small>${a.files.length}</small></button>`).join('')
    + (others.length ? '<hr>' : '') + `<button data-a="new">${ico('plus')}<span>Album mới…</span></button>`;
  m.classList.add('show');
  const r = btn.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  m.onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    closeAlbumMenu();
    if (b.dataset.a !== 'new') return addToAlbum(albumById(b.dataset.a), files);
    const a = await newAlbum(files);
    if (a) toast(`Đã tạo album “${a.name}” với ${a.files.length} video.`, () => openAlbum(a.id), 'Mở album');
  };
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#albMenu')) closeAlbumMenu(); });

/* Hộp chọn video cho album */
let ap = null;
async function openPicker(a) {
  const ids = folders.filter((d) => d.available).map((d) => d.id);
  const all = (await Promise.all(ids.map(scanOf))).flatMap((r) => r.files);
  all.sort(SORTS.name);
  ap = { album: a, all, shown: [], sel: new Set(), anchor: -1, has: new Set(a.files.map((p) => p.toLowerCase())) };
  $('apTitle').textContent = `Thêm video vào “${a.name}”`;
  $('apQ').value = '';
  paintPicker();
  $('albPick').showModal();
  $('apQ').focus();
}
const AP_MAX = 600;
function paintPicker() {
  const q = $('apQ').value.trim().toLowerCase();
  ap.shown = ap.all.filter((f) => !q || f.name.toLowerCase().includes(q));
  const items = ap.shown.slice(0, AP_MAX);
  $('apGrid').innerHTML = items.length
    ? items.map((f, i) => {
      const has = ap.has.has(f.path.toLowerCase());
      const d = folderById(f.folder);
      return `<div class="ap-item${has ? ' has' : ''}${ap.sel.has(f.path) ? ' on' : ''}" data-i="${i}">
        <div class="thumb"><img loading="lazy" src="${esc(thumbUrl(f))}" alt="" draggable="false" onerror="this.parentElement.classList.add('err')"><span class="tick"></span></div>
        <div class="name">${esc(f.name)}</div><small>${has ? 'Đã có trong album' : esc(d ? (f.rel ? d.name + '\\' + f.rel : d.name) : '')}</small></div>`;
    }).join('') + (ap.shown.length > AP_MAX ? `<div class="ap-empty">Còn ${(ap.shown.length - AP_MAX).toLocaleString('vi-VN')} video nữa, gõ tên để lọc.</div>` : '')
    : `<div class="ap-empty">${ap.all.length ? 'Không có video nào khớp.' : 'Chưa có video nào. Hãy thêm thư mục video trước.'}</div>`;
  paintPickerOk();
}
function paintPickerOk() {
  $('apOk').textContent = ap.sel.size ? `Thêm ${ap.sel.size.toLocaleString('vi-VN')} video` : 'Thêm vào album';
  $('apOk').disabled = !ap.sel.size;
}
let apQT = 0;
$('apQ').oninput = () => { clearTimeout(apQT); apQT = setTimeout(paintPicker, 120); };
$('apGrid').addEventListener('click', (e) => {
  const it = e.target.closest('.ap-item');
  if (!it || it.classList.contains('has')) return;
  const i = +it.dataset.i;
  const toggle = (j, on) => {
    const f = ap.shown[j];
    if (!f || ap.has.has(f.path.toLowerCase())) return;
    if (on) ap.sel.add(f.path); else ap.sel.delete(f.path);
    const el = $('apGrid').querySelector(`.ap-item[data-i="${j}"]`);
    if (el) el.classList.toggle('on', on);
  };
  if (e.shiftKey && ap.anchor >= 0) for (let j = Math.min(ap.anchor, i); j <= Math.max(ap.anchor, i); j++) toggle(j, true);
  else toggle(i, !ap.sel.has(ap.shown[i].path));
  ap.anchor = i;
  paintPickerOk();
});
$('apAll').onclick = () => {
  for (const f of ap.shown.slice(0, AP_MAX)) if (!ap.has.has(f.path.toLowerCase())) ap.sel.add(f.path);
  paintPicker();
};
$('apNo').onclick = () => $('albPick').close();
$('apOk').onclick = async () => {
  const files = ap.all.filter((f) => ap.sel.has(f.path));
  $('albPick').close();
  await addToAlbum(albumById(ap.album.id), files);
};

/* Kéo để đổi thứ tự trong album */
let dragI = -1, dropAt = null;
const canReorder = () => !!curAlbum() && filter === 'all' && !query;
function clearDropMarks() { $('grid').querySelectorAll('.drop-l, .drop-r, .dragging').forEach((t) => t.classList.remove('drop-l', 'drop-r', 'dragging')); }
$('grid').addEventListener('dragstart', (e) => {
  const t = e.target.closest && e.target.closest('.tile');
  if (!t || !canReorder()) return;
  dragI = +t.dataset.i;
  t.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'videopeek-album');
});
$('grid').addEventListener('dragover', (e) => {
  if (dragI < 0) return;
  e.preventDefault();
  const t = e.target.closest('.tile');
  $('grid').querySelectorAll('.drop-l, .drop-r').forEach((x) => x.classList.remove('drop-l', 'drop-r'));
  if (!t) return;
  const r = t.getBoundingClientRect();
  const after = $('grid').classList.contains('list') ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
  t.classList.add(after ? 'drop-r' : 'drop-l');
  dropAt = { i: +t.dataset.i, after };
});
$('grid').addEventListener('drop', async (e) => {
  if (dragI < 0) return;
  e.preventDefault();
  e.stopPropagation();
  const from = dragI, at = dropAt;
  dragI = -1;
  clearDropMarks();
  stopDragScroll();
  const a = curAlbum();
  if (!a || !at) return;
  let to = at.i + (at.after ? 1 : 0);
  if (from < to) to--;
  if (to === from) return;
  const order = list.slice();
  const [m] = order.splice(from, 1);
  order.splice(to, 0, m);
  const shown = new Set(order.map((f) => f.path.toLowerCase()));
  await saveAlbum(a, { files: [...order.map((f) => f.path), ...a.files.filter((p) => !shown.has(p.toLowerCase()))] });
  inFolder = order;
  renderGrid();
});
$('grid').addEventListener('dragend', () => { dragI = -1; dropAt = null; clearDropMarks(); stopDragScroll(); });

// Tự cuộn khi kéo gần mép trên / dưới danh sách
let dragSpeed = 0, dragRaf = 0;
function stopDragScroll() { dragSpeed = 0; cancelAnimationFrame(dragRaf); dragRaf = 0; }
function dragScrollStep() {
  if (!dragSpeed || dragI < 0) return stopDragScroll();
  $('grid').scrollTop += dragSpeed;
  dragRaf = requestAnimationFrame(dragScrollStep);
}
document.addEventListener('dragover', (e) => {
  if (dragI < 0) return;
  const r = $('grid').getBoundingClientRect();
  const zone = Math.min(90, r.height / 4);
  const up = r.top + zone - e.clientY, down = e.clientY - (r.bottom - zone);
  dragSpeed = up > 0 ? -Math.ceil(Math.min(1, up / zone) * 28) : down > 0 ? Math.ceil(Math.min(1, down / zone) * 28) : 0;
  if (dragSpeed && !dragRaf) dragRaf = requestAnimationFrame(dragScrollStep);
});
document.addEventListener('drop', stopDragScroll);

/* Phát album toàn màn hình, lặp liên tục cho tới khi bấm Esc */
function playAlbum() {
  const a = curAlbum();
  if (!a) return;
  if (filter !== 'all' || query) { filter = 'all'; query = ''; $('q').value = ''; renderChips(); renderGrid(); }
  if (!list.length) return toast('Album chưa có video.');
  albumPlay = a.id;
  albumFs = false;
  stage.classList.add('album-play');
  playFromStart(list[0]);
  paintAlbumTag();
  stage.requestFullscreen().catch(() => {});
}
function paintAlbumTag() {
  const a = albumPlay && albumById(albumPlay);
  if (!a) return;
  const i = list.indexOf(cur);
  $('albTag').textContent = `${a.name} · ${i + 1}/${list.length}`;
}
function albumNext(d = 1) {
  if (!list.length) return;
  const i = list.indexOf(cur);
  const n = list[(((i < 0 ? (d > 0 ? -1 : 0) : i) + d) % list.length + list.length) % list.length];
  playFromStart(n);
}
// Phát một video từ đầu.
function playFromStart(f) {
  if (!P || P.f.path !== f.path) return select(f, { autoplay: true });
  if (P.deferred != null) return loadAt(0, true);
  seekTo(0);
  wantPlay = true;
  video.play().catch(() => {});
}
// Video lỗi khi đang phát album: bỏ qua, sang video kế.
function albumSkip() {
  const id = albumPlay, f = cur;
  if (id) setTimeout(() => { if (albumPlay === id && cur === f) albumNext(1); }, 1500);
}
// Thoát toàn màn hình là dừng chế độ album.
let albumFs = false;
function albumFsCheck() {
  if (document.fullscreenElement) { if (albumPlay) albumFs = true; return; }
  if (!albumPlay || !albumFs) return;
  albumPlay = null;
  albumFs = false;
  stage.classList.remove('album-play');
}
document.addEventListener('fullscreenchange', albumFsCheck);
setInterval(albumFsCheck, 400);

/* ---------------- Hộp thoại xác nhận ---------------- */

function confirmBox({ title, message, extra = '', ok = 'Đồng ý', danger = false, icon = 'trash' }) {
  return new Promise((resolve) => {
    const d = $('modal');
    $('mIco').innerHTML = ico(icon);
    $('mIco').className = 'dlg-ico' + (danger ? ' danger' : '');
    $('mTitle').textContent = title;
    $('mMsg').textContent = message;
    $('mExtra').innerHTML = extra;
    $('mOk').textContent = ok;
    $('mOk').className = 'btn ' + (danger ? 'danger-fill' : 'primary');
    const finish = (v) => {
      d.onclose = null;
      if (d.open) d.close();
      resolve(v);
    };
    $('mOk').onclick = () => finish(true);
    $('mNo').onclick = () => finish(false);
    d.onclose = () => finish(false);
    d.showModal();
    (danger ? $('mNo') : $('mOk')).focus();
  });
}

// Bấm ra ngoài hộp thoại thì đóng (trừ khi đang chuyển đổi).
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('mousedown', (e) => {
    if (e.target === d && !(conv && conv.running) && !(mg && mg.running)) d.close();
  });
}

/* ---------------- Chuyển đổi & nén ---------------- */

const CONV_DEFAULT = { codec: 'h264', quality: 'balanced', maxH: 0, hw: true, dest: 'same' };
const FMT_HINT = {
  h264: 'Mở được ở mọi nơi.',
  hevc: 'Nhẹ hơn H.264 khoảng 40%. Máy cũ có thể không mở được.',
  copy: 'Giữ nguyên chất lượng, rất nhanh.',
};
let conv = null;

function savedText(a, b) {
  if (!a) return '';
  const pct = Math.round((1 - b / a) * 100);
  return `${mb(a)} → ${mb(b)}` + (pct > 0 ? ` · nhẹ hơn ${pct}%` : pct < 0 ? ` · nặng hơn ${-pct}%` : '');
}

const SIZES = [[2160, '4K (2160p)'], [1440, '1440p'], [1080, 'Full HD (1080p)'], [720, '720p'], [480, '480p']];

async function openConvert(files) {
  if (!files.length) return;
  conv = { files, opts: { ...CONV_DEFAULT, ...(prefs.convert || {}) }, running: false, sizes: 0 };
  const one = files.length === 1;
  $('convTitle').textContent = one ? 'Chuyển đổi & nén video' : `Chuyển đổi & nén ${files.length.toLocaleString('vi-VN')} video`;
  $('convSub').textContent = one ? `${files[0].name} · ${mb(files[0].size)}` : `Tổng dung lượng ${mb(files.reduce((s, f) => s + f.size, 0))}`;
  const c = conv;
  const vids = (await Promise.all(files.map((f) => infoOf(f).catch(() => null)))).map((i) => i && i.video).filter(Boolean);
  if (conv !== c) return;
  const top = Math.max(0, ...vids.map((v) => Math.min(v.w, v.h)));
  const sizes = SIZES.filter(([h]) => h < top);
  conv.sizes = sizes.length;
  const keep = one && vids[0] ? `Giữ nguyên (${resLabel(vids[0])})` : 'Giữ nguyên';
  $('convSize').innerHTML = `<option value="0">${keep}</option>` + sizes.map(([h, l]) => `<option value="${h}">Thu nhỏ về ${l}</option>`).join('');
  $('convSize').value = String(conv.opts.maxH);
  if ($('convSize').selectedIndex < 0) { $('convSize').value = '0'; conv.opts.maxH = 0; }
  $('convHw').checked = conv.opts.hw;
  $('conv').classList.remove('busy', 'finished');
  $('convProg').hidden = true;
  $('convGo').hidden = false;
  $('convOpen').hidden = true;
  $('convCancel').textContent = 'Huỷ';
  $('convCancel').disabled = false;
  paintConv();
  $('conv').showModal();
  $('convGo').focus();
}

function paintConv() {
  const o = conv.opts;
  for (const g of $('conv').querySelectorAll('.opts')) {
    for (const b of g.children) b.classList.toggle('on', b.dataset.v === String(o[g.dataset.name]));
  }
  const copy = o.codec === 'copy';
  $('convFmtHint').textContent = FMT_HINT[o.codec];
  $('convQField').hidden = copy;
  $('convSizeField').hidden = copy || !conv.sizes;
  const hw = engine.name && engine.name !== 'CPU' && !/Lỗi/.test(engine.name);
  $('convHwField').hidden = copy || !hw;
  $('convHwText').textContent = 'Dùng card đồ hoạ để chuyển nhanh hơn';
}

$('conv').addEventListener('click', (e) => {
  const b = e.target.closest('.opts button');
  if (!b || !conv || conv.running) return;
  conv.opts[b.parentElement.dataset.name] = b.dataset.v;
  paintConv();
});
$('convSize').onchange = (e) => { conv.opts.maxH = +e.target.value; };
$('convHw').onchange = (e) => { conv.opts.hw = e.target.checked; };
$('conv').addEventListener('cancel', (e) => { if (conv && conv.running) e.preventDefault(); });
$('convCancel').onclick = () => {
  if (!conv.running) return $('conv').close();
  window.vp.cancelConvert();
  $('convCancel').disabled = true;
  $('convProgText').textContent = 'Đang dừng…';
};

function setProgress(p) {
  if (!conv || !conv.running) return;
  $('convBar').style.width = ((p.i + p.pct) / p.total) * 100 + '%';
  $('convProgText').textContent = `${p.i + 1} / ${p.total} · ${p.name} · ${Math.round(p.pct * 100)}%`;
}
window.vp.on('convert:progress', setProgress);

$('convGo').onclick = async () => {
  const c = conv;
  prefs.convert = c.opts;
  window.vp.setPrefs({ convert: c.opts });
  c.running = true;
  $('conv').classList.add('busy');
  $('convGo').hidden = true;
  $('convProg').hidden = false;
  $('convBar').style.width = '0%';
  $('convProgText').textContent = 'Đang bắt đầu…';
  let r = null;
  try {
    r = await window.vp.convert(c.files.map((f) => f.path), c.opts);
  } catch (err) {
    toast('Lỗi khi chuyển đổi: ' + errText(err));
  }
  c.running = false;
  $('conv').classList.remove('busy');
  $('convCancel').disabled = false;
  if (!r) {
    $('convGo').hidden = false;
    $('convProg').hidden = true;
    return;
  }
  const ok = r.done - r.failed.length;
  $('conv').classList.add('finished');
  $('convBar').style.width = (r.done / r.total) * 100 + '%';
  $('convProgText').innerHTML = (r.cancelled ? `<b>Đã dừng</b> sau ${ok} / ${r.total} video` : `<b>Xong ${ok.toLocaleString('vi-VN')} video</b>`)
    + (r.inBytes ? ` · ${esc(savedText(r.inBytes, r.outBytes))}` : '')
    + (r.failed.length ? `<br><span class="err">${r.failed.length} video lỗi: ${esc(r.failed.slice(0, 3).join(', '))}${r.failed.length > 3 ? '…' : ''}</span>` : '');
  $('convCancel').textContent = 'Đóng';
  $('convOpen').hidden = !r.first;
  $('convOpen').onclick = () => window.vp.showInFolder(r.first);
  if (r.engine) { engine.name = r.engine; renderStatusEngine(); }
  if (c.opts.dest !== 'pick' && ok) {
    for (const id of new Set(c.files.map((f) => f.folder))) scans.delete(id);
    refresh();
  }
};

/* ---------------- Ghép video ---------------- */

let mg = null;
const dirOf = (p) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));
function openMerge(files) {
  if (files.length < 2) return toast('Chọn từ 2 video trở lên để ghép.');
  mg = { files: files.slice(), dir: dirOf(files[0].path), running: false };
  $('mgTitle').textContent = `Ghép ${files.length.toLocaleString('vi-VN')} video`;
  $('mgName').value = 'Ghép - ' + files[0].name.replace(/\.[^.]+$/, '');
  $('mergeDlg').classList.remove('busy', 'finished');
  $('mgProg').hidden = true;
  $('mgGo').hidden = false;
  $('mgOpen').hidden = true;
  $('mgCancel').textContent = 'Huỷ';
  $('mgCancel').disabled = false;
  paintMerge();
  $('mergeDlg').showModal();
  $('mgGo').focus();
}
function paintMerge() {
  const n = mg.files.length;
  const dur = mg.files.reduce((s, f) => s + ((f.info && f.info.duration) || 0), 0);
  $('mgSub').textContent = `Tổng ${dur ? fmtT(dur) + ' · ' : ''}${mb(mg.files.reduce((s, f) => s + f.size, 0))}`;
  $('mgList').innerHTML = mg.files.map((f, i) => `<li draggable="true" data-i="${i}">
    <span class="n">${i + 1}</span><img src="${esc(thumbUrl(f))}" alt="" draggable="false">
    <span class="t"><b title="${esc(f.name)}">${esc(f.name)}</b><span>${f.info ? fmtT(f.info.duration) + ' · ' : ''}${mb(f.size)}</span></span>
    <button class="mv" data-mv="-1" title="Lên trên"${i ? '' : ' disabled'}><svg class="i"><use href="#i-up"/></svg></button>
    <button class="mv" data-mv="1" title="Xuống dưới"${i < n - 1 ? '' : ' disabled'}><svg class="i"><use href="#i-down"/></svg></button>
  </li>`).join('');
  $('mgDir').textContent = mg.dir;
  $('mgDir').title = mg.dir;
}
function moveMerge(from, to) {
  if (to < 0 || to >= mg.files.length || to === from) return;
  const [f] = mg.files.splice(from, 1);
  mg.files.splice(to, 0, f);
  paintMerge();
}
$('mgList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mv]');
  if (!b || mg.running) return;
  const i = +b.closest('li').dataset.i;
  moveMerge(i, i + +b.dataset.mv);
});
let mgDrag = -1, mgDrop = null;
$('mgList').addEventListener('dragstart', (e) => {
  const li = e.target.closest('li');
  if (!li || mg.running) return e.preventDefault();
  mgDrag = +li.dataset.i;
  li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'videopeek-merge');
});
$('mgList').addEventListener('dragover', (e) => {
  if (mgDrag < 0) return;
  e.preventDefault();
  const box = $('mgList'), r0 = box.getBoundingClientRect();
  if (e.clientY < r0.top + 30) box.scrollTop -= 8; else if (e.clientY > r0.bottom - 30) box.scrollTop += 8;
  box.querySelectorAll('.drop-t, .drop-b').forEach((x) => x.classList.remove('drop-t', 'drop-b'));
  const li = e.target.closest('li');
  if (!li) return;
  const r = li.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  li.classList.add(after ? 'drop-b' : 'drop-t');
  mgDrop = +li.dataset.i + (after ? 1 : 0);
});
$('mgList').addEventListener('drop', (e) => {
  if (mgDrag < 0) return;
  e.preventDefault();
  e.stopPropagation();
  let to = mgDrop;
  const from = mgDrag;
  mgDrag = -1;
  if (to == null) return paintMerge();
  if (from < to) to--;
  if (to === from) return paintMerge();
  moveMerge(from, to);
});
$('mgList').addEventListener('dragend', () => { mgDrag = -1; mgDrop = null; if (mg) paintMerge(); });
$('mgPick').onclick = async () => {
  const d = await window.vp.pickDir('Lưu video ghép vào');
  if (d) { mg.dir = d; paintMerge(); }
};
$('mergeDlg').addEventListener('cancel', (e) => { if (mg && mg.running) e.preventDefault(); });
$('mgCancel').onclick = () => {
  if (!mg.running) return $('mergeDlg').close();
  window.vp.cancelConvert();
  $('mgCancel').disabled = true;
  $('mgProgText').textContent = 'Đang dừng…';
};
window.vp.on('convert:progress', (p) => {
  if (!mg || !mg.running) return;
  $('mgBar').style.width = p.pct * 100 + '%';
  $('mgProgText').textContent = `Đang ghép · ${Math.round(p.pct * 100)}%`;
});
$('mgGo').onclick = async () => {
  const m = mg;
  const name = $('mgName').value.trim();
  if (!name) { $('mgName').focus(); return toast('Nhập tên cho video ghép.'); }
  m.running = true;
  $('mergeDlg').classList.add('busy');
  $('mgGo').hidden = true;
  $('mgProg').hidden = false;
  $('mgBar').style.width = '0%';
  $('mgProgText').textContent = 'Đang bắt đầu…';
  let r = null;
  try {
    r = await window.vp.merge(m.files.map((f) => f.path), { dir: m.dir, name, hw: (prefs.convert || CONV_DEFAULT).hw !== false });
  } catch (err) {
    r = { error: errText(err) };
  }
  m.running = false;
  $('mergeDlg').classList.remove('busy');
  $('mergeDlg').classList.add('finished');
  $('mgCancel').disabled = false;
  $('mgCancel').textContent = 'Đóng';
  if (!r || r.cancelled || r.error) {
    $('mgBar').style.width = '0%';
    $('mgProgText').innerHTML = r && r.error ? `<span class="err">Không ghép được: ${esc(r.error)}</span>` : '<b>Đã dừng</b>';
    return;
  }
  $('mgBar').style.width = '100%';
  $('mgProgText').innerHTML = `<b>Đã ghép xong</b> · ${esc(r.out.split('\\').pop())} · ${fmtT(r.duration)} · ${mb(r.outSize)}`;
  $('mgOpen').hidden = false;
  $('mgOpen').onclick = () => window.vp.showInFolder(r.out);
  if (r.engine) { engine.name = r.engine; renderStatusEngine(); }
  const ids = new Set(m.files.filter((f) => dirOf(f.path).toLowerCase() === m.dir.toLowerCase()).map((f) => f.folder));
  if (ids.size) { for (const id of ids) scans.delete(id); refresh(); }
};

/* ---------------- Tooltip ---------------- */

let tipEl = null, tipTimer = 0;
function hideTip() {
  clearTimeout(tipTimer);
  tipEl = null;
  $('tip').classList.remove('show');
}
function showTip(el) {
  if (!el.isConnected || el !== tipEl) return;
  const tip = $('tip');
  const m = el.dataset.tip.match(/^(.*\S)\s*\(([^()]{1,10})\)$/);
  tip.innerHTML = m ? `${esc(m[1])}<kbd>${esc(m[2])}</kbd>` : esc(el.dataset.tip);
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let top = r.bottom + 8;
  const above = top + h > innerHeight - 8 || r.top + r.height / 2 > innerHeight * 0.6;
  if (above) top = r.top - h - 8;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  tip.classList.toggle('above', above);
  tip.classList.add('show');
}
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[title], [data-tip]');
  if (el === tipEl) return;
  hideTip();
  if (!el || el.closest('dialog')) return;
  if (el.hasAttribute('title')) {
    el.dataset.tip = el.getAttribute('title');
    el.removeAttribute('title');
  }
  if (!el.dataset.tip) return;
  tipEl = el;
  tipTimer = setTimeout(() => showTip(el), el.classList.contains('tile') || el.classList.contains('src') ? 700 : 350);
});
document.documentElement.addEventListener('mouseleave', hideTip);
addEventListener('mousedown', hideTip, true);
addEventListener('wheel', hideTip, { capture: true, passive: true });
addEventListener('keydown', hideTip, true);
addEventListener('blur', hideTip);

/* ---------------- Sáng / tối ---------------- */

const THEMES = { system: ['Theo Windows', 'monitor'], light: ['Sáng', 'sun'], dark: ['Tối', 'moon'] };
function setTheme(t, save = true) {
  if (!THEMES[t]) t = 'system';
  prefs.theme = t;
  $('themeBtn').innerHTML = ico(THEMES[t][1]);
  $('themeBtn').dataset.tip = `Giao diện: ${THEMES[t][0]}`;
  if (save) window.vp.setPrefs({ theme: t });
}
$('themeBtn').onclick = () => {
  const order = Object.keys(THEMES);
  setTheme(order[(order.indexOf(prefs.theme) + 1) % order.length]);
  toast(`Giao diện: ${THEMES[prefs.theme][0]}`);
};

/* ---------------- Giao diện khác ---------------- */

function setView(v, save = true) {
  $('grid').classList.toggle('list', v === 'list');
  $('vGrid').classList.toggle('on', v !== 'list');
  $('vList').classList.toggle('on', v === 'list');
  if (save) window.vp.setPrefs({ view: v });
}
$('vGrid').onclick = () => setView('grid');
$('vList').onclick = () => setView('list');

function setInfo(show, save = true) {
  $('viewer').classList.toggle('noinfo', !show);
  $('infoBtn').classList.toggle('on', show);
  if (save) window.vp.setPrefs({ showInfo: show });
}
$('infoBtn').onclick = () => setInfo($('viewer').classList.contains('noinfo'));

$('size').oninput = (e) => document.documentElement.style.setProperty('--thumb', e.target.value + 'px');
$('size').onchange = (e) => window.vp.setPrefs({ thumbSize: +e.target.value });
$('sort').onchange = (e) => {
  prefs.sort = e.target.value;
  window.vp.setPrefs({ sort: prefs.sort });
  renderGrid();
};

let qTimer;
$('q').oninput = (e) => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => {
    query = e.target.value.trim();
    renderGrid();
  }, 120);
};

$('openBtn').onclick = () => pickFolders();
window.vp.on('menu:add', () => pickFolders());

// Bấm đúp một video trong File Explorer khi VideoPeek đang mở.
window.vp.on('open:file', (st) => {
  applyState(st);
  current = st.prefs.current;
  filter = 'all';
  query = '';
  $('q').value = '';
  if (st.open) for (const d of folders) if (st.open.toLowerCase().startsWith(d.path.toLowerCase())) scans.delete(d.id);
  openNow(st.openFile);
  refresh(st.open, true);
});

$('splitter').onmousedown = (e) => {
  e.preventDefault();
  $('splitter').classList.add('drag');
  const left = $('sources').getBoundingClientRect().right;
  const mv = (ev) => document.documentElement.style.setProperty('--left', Math.round(Math.min(Math.max(ev.clientX - Math.max(0, left), 240), innerWidth - Math.max(0, left) - 420)) + 'px');
  const up = () => {
    removeEventListener('mousemove', mv);
    removeEventListener('mouseup', up);
    $('splitter').classList.remove('drag');
    window.vp.setPrefs({ leftWidth: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--left'), 10) });
  };
  addEventListener('mousemove', mv);
  addEventListener('mouseup', up);
};

function toast(msg, action, label = 'Hoàn tác') {
  const t = $('toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(label)}</button>` : ''}`;
  t.classList.add('show');
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('show'); action(); };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), action ? 8000 : 4000);
}

function renderStatusEngine() {
  $('stEngine').textContent = /Lỗi/.test(engine.name || '') ? engine.name : '';
}

async function updateCache() {
  $('stCache').textContent = mb(await window.vp.cacheSize());
}
$('clearCache').onclick = async () => {
  await window.vp.clearCache();
  sprites.clear();
  updateCache();
  toast('Đã xoá bộ nhớ đệm. Ảnh thu nhỏ sẽ được tạo lại khi cần.');
};
setInterval(updateCache, 30000);

// Thư mục có thay đổi bên ngoài thì quét lại.
window.vp.on('folder:changed', (id) => {
  scans.delete(id);
  if (['all', 'resume'].includes(current) || current === id) refresh();
  else renderSources();
});

// Phím tắt
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const t = e.target;
  if ((t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox') || t.tagName === 'SELECT') {
    if (e.key === 'Escape') t.blur();
    return;
  }
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('q').focus(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); $('sideBtn').click(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'c' && targets().length) { e.preventDefault(); copyFiles(targets()); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'a' && list.length) { e.preventDefault(); pickAll(); return; }
  if (e.key === 'Escape') {
    if ($('albMenu').classList.contains('show')) return closeAlbumMenu();
    if ($('menu').classList.contains('show')) return closeMenu();
    if (picked.size) return clearPicks();
    document.body.classList.remove('side-open');
    return;
  }
  if (e.ctrlKey || e.altKey) return;
  const map = {
    ' ': togglePlay, k: togglePlay,
    ArrowLeft: () => seekTo(now() - 5, '− 5 giây'), ArrowRight: () => seekTo(now() + 5, '+ 5 giây'),
    j: () => seekTo(now() - 10, '− 10 giây'), l: () => seekTo(now() + 10, '+ 10 giây'),
    ArrowUp: () => step(-1), ArrowDown: () => step(1), PageUp: () => step(-1), PageDown: () => step(1),
    Home: () => seekTo(0), End: () => seekTo(dur()),
    m: () => $('muteBtn').click(), f: toggleFs, i: () => $('infoBtn').click(), s: snapshot,
    Delete: () => (isAlbumView() ? removeFromAlbum(targets()) : trashFiles(targets())),
  };
  if (/^[0-9]$/.test(e.key) && P) { e.preventDefault(); seekTo(dur() * (+e.key / 10)); wake(); return; }
  const fn = map[e.key] || map[e.key.toLowerCase()];
  if (fn) { e.preventDefault(); fn(); wake(); }
});

// Kéo thả thư mục / video từ File Explorer
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $('dropzone').classList.add('show'); });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dropzone').classList.remove('show'); } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropzone').classList.remove('show');
  addPaths([...e.dataTransfer.files].map((f) => window.vp.pathOf(f)).filter(Boolean));
});

addEventListener('beforeunload', () => saveResume(true));

init();
