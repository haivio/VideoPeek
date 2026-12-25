'use strict';

// Xử lý video bằng ffprobe/ffmpeg đóng gói sẵn, chạy ở tiến trình riêng.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const unpacked = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
const FFMPEG = unpacked(require('ffmpeg-static'));
const FFPROBE = unpacked(require('ffprobe-static').path);

const SUBDIRS = ['probe', 'thumbs', 'sprites', 'subs'];
let cacheDir = '';
let log = () => {};
const inflight = new Map();

/* ---------------- Tiện ích ---------------- */

function init(dir, logger) {
  cacheDir = dir;
  if (logger) log = logger;
  for (const s of SUBDIRS) fs.mkdirSync(path.join(cacheDir, s), { recursive: true });
  cleanPart();
  engine.ready = detect();
}

function once(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function cacheKey(file, extra) {
  const st = await fs.promises.stat(file);
  return crypto.createHash('sha1').update(`${file.toLowerCase()}|${st.size}|${st.mtimeMs}|${extra}`).digest('hex');
}

async function exists(p) {
  try { await fs.promises.access(p); return true; } catch { return false; }
}

// Giới hạn số việc chạy cùng lúc, việc mới nhất làm trước.
function limiter(max) {
  let running = 0;
  const queue = [];
  const next = () => {
    if (running >= max || !queue.length) return;
    const job = queue.pop();
    running++;
    job.fn().then(job.resolve, job.reject).finally(() => { running--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}
const cores = os.cpus().length;
const probeQueue = limiter(4);
const thumbQueue = limiter(cores >= 8 ? 3 : 2);
const spriteQueue = limiter(1);

const lastLine = (s) => String(s).trim().split(/\r?\n/).filter(Boolean).pop() || '';

const procs = new Map();
function launch(bin, args) {
  const p = spawn(bin, args, { windowsHide: true });
  procs.set(p, args.map((a) => String(a).toLowerCase()));
  p.on('close', () => procs.delete(p));
  p.on('error', () => procs.delete(p));
  return p;
}

// Dừng mọi tiến trình đang mở các file này.
function release(files) {
  const keys = new Set(files.map((f) => f.toLowerCase()));
  const waits = [];
  for (const [p, args] of procs) {
    if (!args.some((a) => keys.has(a))) continue;
    waits.push(new Promise((resolve) => { p.once('close', resolve); setTimeout(resolve, 2000); }));
    p.kill('SIGKILL');
  }
  return Promise.all(waits);
}

// Chạy ffmpeg/ffprobe, trả về stdout. Quá thời gian thì dừng hẳn.
function run(bin, args, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = launch(bin, args);
    const out = [];
    let err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Quá thời gian chờ')); }, timeout);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { if (err.length < 8000) err += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve(Buffer.concat(out));
      const e = new Error('File có thể bị hỏng hoặc định dạng chưa hỗ trợ');
      e.detail = lastLine(err) || `Xử lý video bị dừng (mã ${code})`;
      reject(e);
    });
  });
}
const why = (err) => (err && (err.detail || err.message)) || String(err);

// Tạo tên file chưa có trong thư mục.
function uniquePath(dir, name, ext, taken = new Set()) {
  for (let i = 0; ; i++) {
    const p = path.join(dir, i ? `${name} (${i})${ext}` : name + ext);
    if (!taken.has(p.toLowerCase()) && !fs.existsSync(p)) {
      taken.add(p.toLowerCase());
      return p;
    }
  }
}

/* ---------------- Dò ffmpeg và card đồ hoạ ---------------- */

const engine = { version: '', encoder: 'libx264', name: 'CPU', zscale: false, broken: false, ready: null };
const HW = [['h264_nvenc', 'NVIDIA NVENC'], ['h264_qsv', 'Intel Quick Sync'], ['h264_amf', 'AMD AMF']];

// Dò loại card đồ hoạ mã hoá được, không có thì dùng CPU.
async function detect() {
  try {
    const v = (await run(FFMPEG, ['-hide_banner', '-version'], { timeout: 20000 })).toString();
    engine.version = ((/ffmpeg version (\S+)/.exec(v) || [])[1] || '').split('-')[0];
    const filters = (await run(FFMPEG, ['-hide_banner', '-filters'], { timeout: 20000 })).toString();
    engine.zscale = /\szscale\s/.test(filters);
  } catch (err) {
    log(`Không chạy được ffmpeg (${FFMPEG}): ${why(err)}`);
    engine.name = 'Lỗi bộ xử lý video';
    return engine;
  }
  for (const [enc, name] of HW) {
    try {
      await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=0.5',
        '-vf', enc === 'h264_qsv' ? 'format=nv12' : 'format=yuv420p', '-c:v', enc, '-f', 'null', '-'], { timeout: 20000 });
      engine.encoder = enc;
      engine.name = name;
      break;
    } catch (err) {
      log(`Không dùng được ${name}: ${why(err)}`);
    }
  }
  log(`ffmpeg ${engine.version} · mã hoá bằng ${engine.name}${engine.zscale ? ' · có zscale (HDR → SDR)' : ''}`);
  return engine;
}

const vendorOf = (useHw) => (useHw && !engine.broken && engine.encoder !== 'libx264' ? engine.encoder.split('_')[1] : null);

/* ---------------- Thông tin video (ffprobe) ---------------- */

const TEXT_SUBS = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);

function rate(r) {
  if (!r) return 0;
  const [a, b] = String(r).split(/[/:]/).map(Number);
  return b ? a / b : a || 0;
}
function lowerKeys(o) {
  const r = {};
  for (const [k, v] of Object.entries(o || {})) r[k.toLowerCase()] = v;
  return r;
}
function rotationOf(s) {
  let r = 0;
  const tags = lowerKeys(s.tags);
  if (tags.rotate) r = Number(tags.rotate) || 0;
  for (const sd of s.side_data_list || []) if (sd.rotation != null) r = Number(sd.rotation) || 0;
  return ((Math.round(r) % 360) + 360) % 360;
}
function iso6709(s) {
  const m = /([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(s || '');
  return m ? { lat: +m[1], lon: +m[2] } : null;
}

function summarize(j) {
  const fmt = j.format || {};
  const tags = lowerKeys(fmt.tags);
  const streams = j.streams || [];
  const vs = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  let video = null;
  if (vs) {
    const rot = rotationOf(vs);
    const sar = rate(vs.sample_aspect_ratio);
    let w = vs.width || 0, h = vs.height || 0;
    if (sar && Math.abs(sar - 1) > 0.01) w = Math.round(w * sar);
    if (rot % 180 === 90) [w, h] = [h, w];
    const pix = vs.pix_fmt || '';
    const trc = vs.color_transfer || '';
    video = {
      codec: vs.codec_name || '',
      profile: vs.profile || '',
      w, h,
      fps: Math.round((rate(vs.avg_frame_rate) || rate(vs.r_frame_rate)) * 100) / 100,
      pix,
      depth: Number((/p(\d+)/.exec(pix) || [])[1]) || 8,
      hdr: trc === 'smpte2084' ? 'HDR10' : trc === 'arib-std-b67' ? 'HLG' : '',
      bitRate: Number(vs.bit_rate) || 0,
      rotation: rot,
      interlaced: !!vs.field_order && !/progressive|unknown/.test(vs.field_order),
    };
  }
  const tag = (s, k) => (lowerKeys(s.tags)[k] || '');
  const audios = streams.filter((s) => s.codec_type === 'audio').map((s, i) => ({
    i, codec: s.codec_name || '', profile: s.profile || '', channels: s.channels || 0,
    layout: s.channel_layout || '', rate: Number(s.sample_rate) || 0, lang: tag(s, 'language'), title: tag(s, 'title'),
  }));
  const subs = streams.filter((s) => s.codec_type === 'subtitle').map((s, i) => ({
    i, codec: s.codec_name || '', lang: tag(s, 'language'), title: tag(s, 'title'), text: TEXT_SUBS.has(s.codec_name),
  }));
  return {
    duration: Number(fmt.duration) || Number(vs && vs.duration) || 0,
    bitRate: Number(fmt.bit_rate) || 0,
    format: fmt.format_name || '',
    video,
    audios,
    subs,
    created: tags['com.apple.quicktime.creationdate'] || tags.creation_time || '',
    make: tags['com.apple.quicktime.make'] || tags.make || '',
    model: tags['com.apple.quicktime.model'] || tags.model || '',
    gps: iso6709(tags['com.apple.quicktime.location.iso6709'] || tags.location || tags['location-eng']),
  };
}

async function probe(file) {
  const key = await cacheKey(file, 'probe1');
  const out = path.join(cacheDir, 'probe', key + '.json');
  try { return JSON.parse(await fs.promises.readFile(out, 'utf8')); } catch { }
  return once('probe:' + key, () => probeQueue(async () => {
    const buf = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 60000 });
    const info = summarize(JSON.parse(buf.toString('utf8')));
    await fs.promises.writeFile(out, JSON.stringify(info)).catch(() => {});
    return info;
  }));
}

/* ---------------- Bộ lọc & bộ mã hoá ---------------- */

const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv';
const even = (x) => Math.max(2, Math.round(x / 2) * 2);

function videoFilter(info, maxShort, useHw) {
  const v = info.video;
  const parts = [];
  if (v.interlaced) parts.push('bwdif=mode=send_frame:deint=interlaced');
  if (v.hdr && engine.zscale) parts.push(TONEMAP);
  let w = v.w, h = v.h;
  const short = Math.min(w, h);
  if (maxShort && short > maxShort) { w = (w * maxShort) / short; h = (h * maxShort) / short; }
  parts.push(`scale=${even(w)}:${even(h)}`, 'setsar=1');
  parts.push(vendorOf(useHw) === 'qsv' ? 'format=nv12' : 'format=yuv420p');
  return parts.join(',');
}

// Tham số bộ mã hoá hình theo codec và mức chất lượng.
function videoEnc(codec, q, useHw) {
  const vendor = vendorOf(useHw);
  const hevc = codec === 'hevc';
  const crf = { stream: 22, high: 19, balanced: 23, small: 27 }[q] || 23;
  const fast = q === 'stream';
  const tag = hevc ? ['-tag:v', 'hvc1'] : [];
  if (!vendor) {
    return hevc
      ? ['-c:v', 'libx265', '-preset', fast ? 'ultrafast' : 'fast', '-crf', String(crf + 4), '-x265-params', 'log-level=error', ...tag]
      : ['-c:v', 'libx264', '-preset', fast ? 'veryfast' : 'medium', '-crf', String(crf), '-profile:v', 'high'];
  }
  const enc = `${hevc ? 'hevc' : 'h264'}_${vendor}`;
  const c = hevc ? crf + 2 : crf;
  if (vendor === 'nvenc') return ['-c:v', enc, '-preset', fast ? 'p2' : 'p5', '-rc', 'vbr', '-cq', String(c), '-b:v', '0', ...tag];
  if (vendor === 'qsv') return ['-c:v', enc, '-preset', fast ? 'veryfast' : 'medium', '-global_quality', String(c + 1), ...tag];
  return ['-c:v', enc, '-quality', fast ? 'speed' : 'balanced', '-rc', 'cqp', '-qp_i', String(c), '-qp_p', String(c + 2), ...tag];
}

const HEAVY = 1920 * 1088;

/* ---------------- Ảnh thu nhỏ & dải khung hình ---------------- */

async function frameTo(file, t, out, vf) {
  const tmp = `${out}.${process.pid}.tmp.jpg`;
  try {
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...(t > 0 ? ['-ss', t.toFixed(3)] : []), '-i', file,
      '-map', '0:v:0', '-an', '-sn', '-frames:v', '1', ...(vf ? ['-vf', vf] : []), '-q:v', '4', '-update', '1', '-y', tmp], { timeout: 90000 });
    if (!(await exists(tmp))) throw new Error('Không lấy được khung hình');
    await fs.promises.rename(tmp, out);
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  return out;
}

async function getThumb(file) {
  const key = await cacheKey(file, 'thumb1');
  const out = path.join(cacheDir, 'thumbs', key + '.jpg');
  if (await exists(out)) return out;
  return once('thumb:' + key, () => thumbQueue(async () => {
    const info = await probe(file).catch(() => null);
    if (info && !info.video) throw new Error('File không có hình');
    const d = info ? info.duration : 0;
    const tm = info && info.video && info.video.hdr && engine.zscale ? TONEMAP + ',' : '';
    const vf = `${tm}scale=w=480:h=480:force_original_aspect_ratio=decrease:force_divisible_by=2`;
    const at = d > 6 ? Math.min(d * 0.15, 90) : 0;
    try {
      return await frameTo(file, at, out, vf);
    } catch (err) {
      if (!at) throw err;
      return frameTo(file, 0, out, vf);
    }
  }));
}

const SPRITE = { n: 12, w: 240, h: 136 };
async function getSprite(file) {
  const key = await cacheKey(file, 'sprite1');
  const out = path.join(cacheDir, 'sprites', key + '.jpg');
  if (await exists(out)) return out;
  return once('sprite:' + key, () => spriteQueue(async () => {
    const info = await probe(file);
    if (!info.video || !info.duration) throw new Error('Không có hình');
    const { n, w, h } = SPRITE;
    const tm = info.video.hdr && engine.zscale ? TONEMAP + ',' : '';
    const fit = `scale=w=${w}:h=${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    const parts = [];
    for (let i = 0; i < n; i++) {
      args.push('-ss', ((info.duration * (i + 0.5)) / n).toFixed(3), '-i', file);
      parts.push(`[${i}:v:0]trim=end_frame=1,${tm}${fit}[v${i}]`);
    }
    const stack = Array.from({ length: n }, (_, i) => `[v${i}]`).join('') + `hstack=inputs=${n}[out]`;
    const tmp = `${out}.${process.pid}.tmp.jpg`;
    try {
      await run(FFMPEG, [...args, '-filter_complex', parts.join(';') + ';' + stack, '-map', '[out]', '-frames:v', '1', '-q:v', '5', '-update', '1', '-y', tmp], { timeout: 120000 });
      await fs.promises.rename(tmp, out);
    } catch (err) {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    return out;
  }));
}

/* ---------------- Phát qua ffmpeg ---------------- */

const active = new Set();

function streamArgs(file, info, o, useHw) {
  const v = info.video;
  const tx = o.mode === 'transcode' && v;
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  if (tx && v.w * v.h > HEAVY) args.push('-hwaccel', 'auto');
  if (o.t > 0) args.push('-ss', o.t.toFixed(3));
  args.push('-i', file, '-map', '0:v:0?');
  if (info.audios.length) args.push('-map', `0:a:${info.audios[o.audio] ? o.audio : 0}`);
  args.push('-sn', '-dn');
  if (tx) {
    args.push('-vf', videoFilter(info, 1080, useHw), ...videoEnc('h264', 'stream', useHw), '-g', String(Math.max(12, Math.round(v.fps || 25))));
  } else if (v) {
    args.push('-c:v', 'copy');
    if (v.codec === 'hevc') args.push('-tag:v', 'hvc1');
  }
  if (info.audios.length) {
    if (o.audioCopy) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2');
  }
  args.push('-f', 'mp4', '-movflags', 'empty_moov+default_base_moof+frag_keyframe', '-frag_duration', '1000000',
    '-avoid_negative_ts', 'make_zero', '-max_muxing_queue_size', '4096', 'pipe:1');
  return args;
}

function stream(file, info, o) {
  let proc = null, bytes = 0, cancelled = false, hwFailed = false;
  const start = (controller, useHw) => {
    const p = launch(FFMPEG, streamArgs(file, info, o, useHw));
    proc = p;
    active.add(p);
    let err = '';
    p.stderr.on('data', (d) => { if (err.length < 8000) err += d; });
    p.stdout.on('data', (chunk) => {
      if (hwFailed && !bytes && !engine.broken) { engine.broken = true; log(`Mã hoá bằng ${engine.name} lỗi, từ giờ dùng CPU`); }
      bytes += chunk.length;
      try { controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)); } catch { }
      if (controller.desiredSize <= 0) p.stdout.pause();
    });
    p.on('error', (e) => { active.delete(p); if (!cancelled) controller.error(e); });
    p.on('close', (code) => {
      active.delete(p);
      if (cancelled) return;
      if (code === 0) { try { controller.close(); } catch { } return; }
      const msg = lastLine(err) || `Xử lý video bị dừng (mã ${code})`;
      if (!bytes && o.mode === 'transcode' && vendorOf(useHw)) {
        log(`Mã hoá bằng ${engine.name} lỗi, thử lại bằng CPU: ${msg}`);
        hwFailed = true;
        return start(controller, false);
      }
      log(`Lỗi phát ${file} (${o.mode}, ${o.t}s): ${msg}`);
      try { controller.error(new Error(msg)); } catch { }
    });
  };
  return new ReadableStream({
    start(controller) { start(controller, true); },
    pull() { if (proc) proc.stdout.resume(); },
    cancel() { cancelled = true; if (proc) proc.kill('SIGKILL'); },
  }, { highWaterMark: 8 << 20, size: (chunk) => chunk.byteLength });
}

function stopAll() {
  for (const p of procs.keys()) p.kill('SIGKILL');
  active.clear();
}

/* ---------------- Phụ đề ---------------- */

const SUB_EXT = new Set(['.srt', '.ass', '.ssa', '.vtt']);

// Tìm phụ đề rời cùng tên với video.
async function sidecarSubs(file) {
  const dir = path.dirname(file);
  const stem = path.parse(file).name.toLowerCase();
  const names = await fs.promises.readdir(dir).catch(() => []);
  return names
    .filter((n) => SUB_EXT.has(path.extname(n).toLowerCase()) && (n.toLowerCase().startsWith(stem + '.')))
    .map((n) => ({ path: path.join(dir, n), name: n }));
}

// Đổi phụ đề sang WebVTT để giao diện hiển thị.
async function getSubtitle(file, which) {
  const external = typeof which === 'string';
  const src = external ? which : file;
  const key = await cacheKey(src, external ? 'subx' : 'sub' + which);
  const out = path.join(cacheDir, 'subs', key + '.vtt');
  if (await exists(out)) return fs.promises.readFile(out, 'utf8');
  return once('sub:' + key, async () => {
    const base = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    const tail = [...(external ? [] : ['-map', `0:s:${which}`]), '-f', 'webvtt', '-y', out];
    try {
      await run(FFMPEG, [...base, '-i', src, ...tail], { timeout: 120000 });
    } catch (err) {
      if (!external) throw err;
      await run(FFMPEG, [...base, '-sub_charenc', 'CP1258', '-i', src, ...tail], { timeout: 60000 });
    }
    return fs.promises.readFile(out, 'utf8');
  });
}

/* ---------------- Chụp khung hình ---------------- */

const hms = (t) => {
  const s = Math.floor(t), p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}-${p(Math.floor((s % 3600) / 60))}-${p(s % 60)}`;
};

async function snapshot(file, t, fallbackDir) {
  const info = await probe(file);
  const name = `${path.parse(file).name}_${hms(t)}`;
  const vf = info.video && info.video.hdr && engine.zscale ? TONEMAP + ',format=yuvj420p' : '';
  for (const dir of [path.dirname(file), fallbackDir]) {
    const out = uniquePath(dir, name, '.jpg');
    try {
      await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', Math.max(0, t).toFixed(3), '-i', file,
        '-map', '0:v:0', '-frames:v', '1', ...(vf ? ['-vf', vf] : []), '-q:v', '2', '-update', '1', out], { timeout: 60000 });
      if (await exists(out)) return out;
    } catch (err) {
      log(`Không lưu được khung hình vào ${dir}: ${why(err)}`);
    }
  }
  throw new Error('Không lưu được khung hình');
}

/* ---------------- Chuyển đổi ---------------- */

const MP4_VIDEO = new Set(['h264', 'hevc', 'av1', 'vp9', 'mpeg4']);
const MP4_AUDIO = new Set(['aac', 'mp3', 'ac3', 'eac3', 'opus', 'flac', 'alac']);
const conv = { proc: null, job: 0, tmp: '' };

// Đường dẫn file dấu ghi lại file đang ghi dở.
const partNote = () => path.join(path.dirname(cacheDir), 'dang-ghi.txt');
function notePart(tmp) {
  try { if (tmp) fs.writeFileSync(partNote(), tmp); else fs.rmSync(partNote(), { force: true }); } catch { }
}
function cleanPart() {
  let p = '';
  try { p = fs.readFileSync(partNote(), 'utf8').trim(); } catch { return; }
  try {
    if (/\.part$/i.test(p) && path.isAbsolute(p) && fs.statSync(p).isFile()) {
      fs.rmSync(p, { force: true });
      log(`Đã dọn file chuyển đổi dở của lần chạy trước: ${p}`);
    }
  } catch { }
  notePart('');
}

// Xoá file đang ghi dở khi thoát giữa lúc chuyển đổi.
function dropPart() {
  if (!conv.tmp) return;
  try { fs.rmSync(conv.tmp, { force: true, maxRetries: 8, retryDelay: 100 }); notePart(''); } catch { }
  conv.tmp = '';
}

// Chuyển một video sang MP4, ghi ra out (không ghi đè video gốc).
async function convertOne(file, out, o, onProgress, cancelled) {
  const st = await fs.promises.stat(file);
  const info = await probe(file);
  const v = info.video;
  let copy = o.codec === 'copy' && (!v || MP4_VIDEO.has(v.codec));
  const codec = o.codec === 'hevc' ? 'hevc' : 'h264';
  const tmp = out + '.part';
  conv.tmp = tmp;
  notePart(tmp);

  const attempt = (useHw) => new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
    if (!copy && v && v.w * v.h > HEAVY && useHw) args.push('-hwaccel', 'auto');
    args.push('-i', file, '-map', '0:v:0?', '-map', '0:a?', '-map_metadata', '0', '-sn', '-dn');
    if (v) {
      if (copy) {
        args.push('-c:v', 'copy');
        if (v.codec === 'hevc') args.push('-tag:v', 'hvc1');
      } else {
        args.push('-vf', videoFilter(info, o.maxH || 0, useHw), ...videoEnc(codec, o.quality, useHw));
      }
    }
    if (info.audios.length) {
      if (copy && info.audios.every((a) => MP4_AUDIO.has(a.codec))) args.push('-c:a', 'copy');
      else args.push('-c:a', 'aac', '-b:a', o.quality === 'small' ? '128k' : '192k');
    }
    args.push('-movflags', '+faststart+use_metadata_tags', '-progress', 'pipe:1', '-nostats', '-f', 'mp4', tmp);
    const p = launch(FFMPEG, args);
    conv.proc = p;
    let err = '', buf = '';
    p.stderr.on('data', (d) => { if (err.length < 8000) err += d; });
    p.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && info.duration) onProgress(Math.min(1, Number(m[1]) / 1e6 / info.duration));
      }
    });
    p.on('error', reject);
    p.on('close', (code) => {
      conv.proc = null;
      if (code === 0) resolve();
      else reject(new Error(cancelled() ? 'Đã dừng' : lastLine(err) || `Xử lý video bị dừng (mã ${code})`));
    });
  });

  try {
    try {
      await attempt(o.hw);
    } catch (err) {
      if (cancelled() || copy || !vendorOf(o.hw)) throw err;
      log(`Chuyển đổi bằng ${engine.name} lỗi, thử lại bằng CPU: ${err.message}`);
      await attempt(false);
      engine.broken = true;
    }
    await fs.promises.rename(tmp, out);
    conv.tmp = '';
    notePart('');
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).then(() => notePart(''), () => {});
    conv.tmp = '';
    throw err;
  }
  await fs.promises.utimes(out, st.atime, st.mtime).catch(() => {});
  return { inSize: st.size, outSize: (await fs.promises.stat(out)).size };
}

/* ---------------- Ghép video ---------------- */

// Kiểm tra các video cùng kiểu để nối thẳng, không mã hoá lại.
function sameKind(infos) {
  const a = infos[0];
  const key = (i) => {
    const v = i.video, au = i.audios[0];
    return v && JSON.stringify([v.codec, v.w, v.h, v.fps, v.pix, v.rotation, au ? [au.codec, au.rate, au.channels] : null]);
  };
  return !!a.video && MP4_VIDEO.has(a.video.codec) && (!a.audios[0] || MP4_AUDIO.has(a.audios[0].codec))
    && infos.every((i) => key(i) === key(a));
}

// Ghép nhiều video thành một file MP4 theo đúng thứ tự.
async function mergeVideos(files, out, o, onProgress, cancelled) {
  const infos = [];
  for (const f of files) infos.push(await probe(f));
  if (infos.some((i) => !i.video)) throw new Error('Có file không có hình, không ghép được');
  const total = infos.reduce((s, i) => s + (i.duration || 0), 0);
  const copy = sameKind(infos);
  const tmp = out + '.part';
  conv.tmp = tmp;
  notePart(tmp);
  const listFile = path.join(os.tmpdir(), `videopeek-ghep-${process.pid}-${Date.now()}.txt`);

  const attempt = (useHw) => new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
    if (copy) {
      fs.writeFileSync(listFile, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      args.push('-f', 'concat', '-safe', '0', '-i', listFile, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy');
      if (infos[0].video.codec === 'hevc') args.push('-tag:v', 'hvc1');
    } else {
      const v0 = infos[0].video;
      let W = v0.w, H = v0.h;
      const short = Math.min(W, H);
      if (short > 2160) { W = (W * 2160) / short; H = (H * 2160) / short; }
      W = even(W); H = even(H);
      const fps = Math.min(60, v0.fps > 0 ? v0.fps : 30);
      const audio = infos.some((i) => i.audios.length);
      const fmt = vendorOf(useHw) === 'qsv' ? 'nv12' : 'yuv420p';
      const parts = [], ins = [];
      files.forEach((f, i) => {
        args.push('-i', f);
        const v = infos[i].video;
        const pre = [v.interlaced && 'bwdif=mode=send_frame:deint=interlaced', v.hdr && engine.zscale && TONEMAP].filter(Boolean);
        parts.push(`[${i}:v:0]${[...pre, `scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`, 'setsar=1', `fps=${fps}`, 'format=yuv420p'].join(',')}[v${i}]`);
        if (audio) {
          parts.push(infos[i].audios.length
            ? `[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`
            : `anullsrc=r=48000:cl=stereo,atrim=duration=${(infos[i].duration || 0).toFixed(3)},aformat=sample_fmts=fltp[a${i}]`);
        }
        ins.push(`[v${i}]` + (audio ? `[a${i}]` : ''));
      });
      parts.push(`${ins.join('')}concat=n=${files.length}:v=1:a=${audio ? 1 : 0}[vc]${audio ? '[ac]' : ''}`, `[vc]format=${fmt}[vo]`);
      args.push('-filter_complex', parts.join(';'), '-map', '[vo]');
      if (audio) args.push('-map', '[ac]', '-c:a', 'aac', '-b:a', '192k');
      args.push(...videoEnc('h264', 'high', useHw));
    }
    args.push('-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', '-f', 'mp4', tmp);
    const p = launch(FFMPEG, args);
    conv.proc = p;
    let err = '', buf = '';
    p.stderr.on('data', (d) => { if (err.length < 8000) err += d; });
    p.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && total) onProgress(Math.min(1, Number(m[1]) / 1e6 / total));
      }
    });
    p.on('error', reject);
    p.on('close', (code) => {
      conv.proc = null;
      if (code === 0) resolve();
      else reject(new Error(cancelled() ? 'Đã dừng' : lastLine(err) || `Xử lý video bị dừng (mã ${code})`));
    });
  });

  try {
    try {
      await attempt(o.hw);
    } catch (err) {
      if (cancelled() || copy || !vendorOf(o.hw)) throw err;
      log(`Ghép video bằng ${engine.name} lỗi, thử lại bằng CPU: ${err.message}`);
      await attempt(false);
      engine.broken = true;
    }
    await fs.promises.rename(tmp, out);
    conv.tmp = '';
    notePart('');
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).then(() => notePart(''), () => {});
    conv.tmp = '';
    throw err;
  } finally {
    fs.rmSync(listFile, { force: true });
  }
  const outSize = (await fs.promises.stat(out)).size;
  return { copy, duration: total, outSize };
}

/* ---------------- Bộ nhớ đệm ---------------- */

async function cacheSize() {
  let total = 0;
  for (const sub of SUBDIRS) {
    const dir = path.join(cacheDir, sub);
    for (const name of await fs.promises.readdir(dir).catch(() => [])) {
      const st = await fs.promises.stat(path.join(dir, name)).catch(() => null);
      if (st) total += st.size;
    }
  }
  return total;
}

async function clearCache() {
  for (const sub of SUBDIRS) {
    const dir = path.join(cacheDir, sub);
    await fs.promises.rm(dir, { recursive: true, force: true });
    await fs.promises.mkdir(dir, { recursive: true });
  }
}

module.exports = {
  init, engine, probe, getThumb, getSprite, SPRITE, stream, stopAll, release, sidecarSubs, getSubtitle, snapshot,
  convertOne, mergeVideos, conv, dropPart, uniquePath, cacheSize, clearCache,
};
