'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, nativeTheme, powerSaveBlocker, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pathToFileURL } = require('url');
const { createSettings } = require('./src/settings');
const { scanFolder, findDriveRoots, isUnder, extOf, VIDEO } = require('./src/scanner');
const media = require('./src/media');

const { startUpdater } = require('./shared/main/updater.js');
const { viTriCuaSo, nhoCuaSo } = require('./shared/main/cua-so.js');
const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'build', 'icon.png');
const PRODUCT = 'videopeek';

let win = null;
let settings = null;
let driveRoots = [];
let cacheDir = '';
let pendingOpen = null;
const watchers = new Map();
const recentOut = new Set();
let convertJob = 0;
let converting = false;
let blocker = -1;
const execFile = require('util').promisify(require('child_process').execFile);
const THEMES = ['system', 'light', 'dark'];

protocol.registerSchemesAsPrivileged([
  { scheme: 'vp', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (process.env.VIDEOPEEK_DATA) app.setPath('userData', path.resolve(process.env.VIDEOPEEK_DATA));

const videoArg = (argv) => argv.slice(1).find((a) => VIDEO.has(extOf(a)) && fs.existsSync(a));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_, argv) => {
    if (!win) return createWindow();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    const f = videoArg(argv);
    if (f) openFile(f);
  });
  app.whenReady().then(start);
}

let logFile = '';
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  console.error(line.trim());
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.old');
    fs.appendFileSync(logFile, line);
  } catch { }
}
process.on('uncaughtException', (err) => log('uncaughtException: ' + (err.stack || err)));
process.on('unhandledRejection', (err) => log('unhandledRejection: ' + (err && err.stack ? err.stack : err)));

function start() {
  logFile = path.join(app.getPath('userData'), 'videopeek.log');
  log(`Khởi động VideoPeek ${app.getVersion()} — Windows ${process.getSystemVersion()}, ${require('os').cpus().length} CPU`);
  settings = createSettings(path.join(app.getPath('userData'), 'settings.json'));
  cacheDir = path.join(app.getPath('userData'), 'video-cache');
  media.init(cacheDir, log);
  startUpdater({ product: PRODUCT, name: 'VideoPeek', getWindow: () => win, log: log });
  driveRoots = findDriveRoots();
  pruneFolders();
  applyTheme();
  registerProtocol();
  registerIpc();
  const f = videoArg(process.argv);
  if (f) openFile(f);

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'VideoPeek',
        submenu: [
          { label: 'Thêm thư mục…', accelerator: 'CmdOrCtrl+O', click: () => send('menu:add') },
          { type: 'separator' },
          { label: 'Mở thư mục bộ nhớ đệm', click: () => shell.openPath(cacheDir) },
          { label: 'Mở nhật ký lỗi', click: () => shell.openPath(logFile) },
          ...(app.isPackaged ? [] : [{ role: 'reload', label: 'Tải lại' }, { role: 'toggleDevTools', label: 'Công cụ nhà phát triển' }]),
          { type: 'separator' },
          { role: 'quit', label: 'Thoát' },
        ],
      },
    ])
  );

  createWindow();
}

// Tạo cửa sổ chính, nhớ cỡ / vị trí lần trước.
function createWindow() {
  win = new BrowserWindow({
    ...viTriCuaSo(),
    title: 'VideoPeek',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0b0f' : '#f3f4f7',
    icon: fs.existsSync(ICON) ? ICON : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  nhoCuaSo(win);
  win.on('close', (e) => {
    if (!converting) return;
    const pick = dialog.showMessageBoxSync(win, {
      type: 'question', title: 'VideoPeek', message: 'Đang chuyển đổi video',
      detail: 'Đóng VideoPeek sẽ dừng việc chuyển đổi. Các video đã xong vẫn được giữ.',
      buttons: ['Tiếp tục chuyển đổi', 'Dừng và đóng'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (pick !== 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; stopWork(); });
}

// Dừng mọi việc đang chạy nền.
function stopWork() {
  convertJob++;
  media.stopAll();
}

// Đặt giao diện sáng / tối theo cài đặt.
function applyTheme() {
  const t = settings.get().theme;
  nativeTheme.themeSource = THEMES.includes(t) ? t : 'system';
  if (win && !win.isDestroyed()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0a0b0f' : '#f3f4f7');
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

/* ---------------- Thư mục ---------------- */

const idOf = (p) => crypto.createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 12);

// Thư mục quá rộng để quét hết: gốc ổ đĩa và thư mục người dùng.
function tooWide(dir) {
  const d = path.resolve(dir).toLowerCase();
  return d === path.parse(d).root.toLowerCase() || d === path.resolve(require('os').homedir()).toLowerCase();
}

function folderInfo(f) {
  const resolved = path.resolve(f.path);
  const base = path.basename(resolved) || resolved;
  const root = driveRoots.find((r) => isUnder(resolved, r));
  let available = true;
  try { available = fs.statSync(resolved).isDirectory(); } catch { available = false; }
  return { id: f.id, path: resolved, name: base, kind: root ? 'drive' : 'local', available, shallow: !!f.shallow };
}

// Bỏ khỏi danh sách các thư mục đã bị xoá / đổi tên bên ngoài.
function pruneFolders() {
  const keep = settings.get().folders.filter((f) => {
    if (fs.existsSync(f.path)) return true;
    const root = path.parse(path.resolve(f.path)).root;
    return !fs.existsSync(root);
  });
  if (keep.length !== settings.get().folders.length) settings.set({ folders: keep });
}

const PREF_KEYS = ['current', 'thumbSize', 'view', 'sort', 'leftWidth', 'showInfo', 'showSources', 'theme', 'volume', 'muted', 'convert'];

function state() {
  const s = settings.get();
  const folders = s.folders.map(folderInfo);
  for (const f of folders) watchFolder(f);
  return {
    folders,
    driveRoots,
    prefs: Object.fromEntries(PREF_KEYS.map((k) => [k, s[k]])),
    resume: s.resume,
    albums: s.albums,
    open: pendingOpen,
    openFile: pendingOpen ? fileEntry(pendingOpen) : null,
  };
}

// Thông tin một file video, cùng dạng với kết quả quét.
function fileEntry(file) {
  try {
    const full = path.resolve(file);
    const st = fs.statSync(full);
    const dir = path.dirname(full);
    const f = settings.get().folders.find((x) => (x.shallow ? x.id === idOf(dir) : isUnder(dir, x.path)));
    if (!f || !st.isFile()) return null;
    const name = path.basename(full);
    return { path: full, name, ext: extOf(name), size: st.size, mtime: st.mtimeMs, folder: f.id, rel: path.relative(path.resolve(f.path), dir) };
  } catch {
    return null;
  }
}

function addFolders(paths) {
  const list = settings.get().folders.slice();
  let last = null;
  for (const p of paths) {
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    const dir = path.resolve(st.isDirectory() ? p : path.dirname(p));
    const id = idOf(dir);
    const same = list.findIndex((f) => f.id === id);
    if (same >= 0 && list[same].shallow && st.isDirectory()) {
      list[same] = { id, path: list[same].path };
      unwatch(id);
      last = id;
      continue;
    }
    const parent = list.find((f) => (f.shallow ? f.id === id : isUnder(dir, f.path)));
    if (parent) { last = parent.id; continue; }
    const shallow = !st.isDirectory() && tooWide(dir);
    list.push(shallow ? { id, path: dir, shallow: true } : { id, path: dir });
    last = id;
  }
  settings.set({ folders: list, ...(last ? { current: last } : {}) });
  return last;
}

// Mở video được bấm đúp trong File Explorer.
function openFile(file) {
  addFolders([file]);
  pendingOpen = file;
  send('open:file', state());
}

function watchFolder(f) {
  if (watchers.has(f.id) || !f.available) return;
  try {
    let timer = null;
    const w = fs.watch(f.path, { recursive: !f.shallow }, (_, name) => {
      if (name && /\.(tmp|part|jpg|srt|vtt|ass)$/i.test(name)) return;
      clearTimeout(timer);
      timer = setTimeout(() => send('folder:changed', f.id), 800);
    });
    w.on('error', () => { w.close(); watchers.delete(f.id); });
    watchers.set(f.id, w);
  } catch { }
}

function unwatch(id) {
  const w = watchers.get(id);
  if (w) { w.close(); watchers.delete(id); }
}

// Kiểm tra file có nằm trong các thư mục đã mở.
function allowed(file) {
  return typeof file === 'string' && settings.get().folders.some((f) => isUnder(file, f.path));
}
const allowedList = (files) => (Array.isArray(files) ? files : []).filter(allowed);

/* ---------------- Giao thức vp:// ---------------- */

const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', qt: 'video/mp4', '3gp': 'video/mp4', '3g2': 'video/mp4', webm: 'video/webm' };
const reading = new Map();

async function serveFile(file, req) {
  const st = await fs.promises.stat(file);
  const size = st.size;
  if (!size) return new Response(null, { status: 404 });
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let start = 0, end = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), size - 1); }
    else start = Math.max(0, size - Number(m[2]));
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const rs = fs.createReadStream(file, { start, end, highWaterMark: 1 << 20 });
  const key = file.toLowerCase();
  if (!reading.has(key)) reading.set(key, new Set());
  reading.get(key).add(rs);
  rs.on('close', () => { const s = reading.get(key); if (s) { s.delete(rs); if (!s.size) reading.delete(key); } });
  const headers = { 'Content-Type': MIME[extOf(file)] || 'application/octet-stream', 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' };
  if (m && (m[1] || m[2])) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  return new Response(Readable.toWeb(rs), { status: m && (m[1] || m[2]) ? 206 : 200, headers });
}

// Đóng mọi thứ đang mở file để Windows cho xoá.
async function releaseFiles(files) {
  for (const f of files) for (const rs of reading.get(f.toLowerCase()) || []) rs.destroy();
  await media.release(files);
}

function registerProtocol() {
  protocol.handle('vp', async (req) => {
    const u = new URL(req.url);
    const file = decodeURIComponent(u.pathname.slice(1));
    if (!allowed(file)) return new Response('Không có quyền đọc file này', { status: 403 });
    try {
      if (u.host === 'stream') {
        const info = await media.probe(file);
        const q = u.searchParams;
        const body = media.stream(file, info, {
          mode: ['remux', 'audio', 'transcode'].includes(q.get('m')) ? q.get('m') : 'transcode',
          t: Math.max(0, Number(q.get('t')) || 0),
          audio: Math.max(0, Number(q.get('a')) || 0),
          audioCopy: q.get('ac') === '1',
        });
        return new Response(body, { headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' } });
      }
      let out;
      if (u.host === 'thumb') out = await media.getThumb(file);
      else if (u.host === 'sprite') out = await media.getSprite(file);
      else if (u.host === 'file') return await serveFile(file, req);
      else return new Response('Không tìm thấy', { status: 404 });
      return net.fetch(pathToFileURL(out).toString(), { headers: req.headers });
    } catch (err) {
      log(`Lỗi ${u.host} ${file}: ${err && err.detail ? err.detail + ' | ' : ''}${err && err.stack ? err.stack : err}`);
      return new Response(String(err && err.message ? err.message : err), { status: 500 });
    }
  });
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  ipcMain.handle('clipboard:write', (_, text) => clipboard.writeText(String(text)));
  ipcMain.handle('state', () => {
    const st = state();
    pendingOpen = null;
    return st;
  });

  ipcMain.handle('engine', async () => {
    const e = await media.engine.ready;
    return { version: e.version, name: e.broken ? 'CPU' : e.name };
  });

  ipcMain.handle('folders:pick', async (_, opts = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Chọn thư mục video',
      defaultPath: opts.drive ? driveRoots[0] : undefined,
      properties: ['openDirectory', 'multiSelections'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    addFolders(r.filePaths);
    return state();
  });

  ipcMain.handle('folders:add', (_, paths) => {
    addFolders(Array.isArray(paths) ? paths : []);
    return state();
  });

  ipcMain.handle('folders:remove', (_, id) => {
    const list = settings.get().folders;
    const index = list.findIndex((f) => f.id === id);
    if (index < 0) return { state: state(), removed: null };
    const removed = list[index];
    unwatch(id);
    const s = settings.get();
    settings.set({ folders: list.filter((f) => f.id !== id), current: s.current === id ? 'all' : s.current });
    return { state: state(), removed: { ...removed, index } };
  });

  ipcMain.handle('folders:restore', (_, f) => {
    if (!f || !f.id || !f.path) return state();
    const list = settings.get().folders.slice();
    if (!list.some((x) => x.id === f.id)) list.splice(Math.min(f.index ?? list.length, list.length), 0, { id: f.id, path: f.path });
    settings.set({ folders: list, current: f.id });
    return state();
  });

  ipcMain.handle('folders:refreshDrive', () => {
    driveRoots = findDriveRoots();
    return state();
  });

  ipcMain.handle('folder:scan', async (_, id) => {
    const f = settings.get().folders.find((x) => x.id === id);
    if (!f) return { files: [], truncated: false };
    const r = await scanFolder(f.path, { deep: !f.shallow });
    for (const file of r.files) file.folder = id;
    return r;
  });

  const albumName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  ipcMain.handle('albums:create', (_, name, files) => {
    const n = albumName(name);
    if (!n) throw new Error('Tên album không được để trống');
    const albums = settings.get().albums.slice();
    const a = { id: crypto.randomBytes(5).toString('hex'), name: n, files: [...new Set(allowedList(files))] };
    albums.push(a);
    settings.set({ albums });
    return albums;
  });
  ipcMain.handle('albums:update', (_, id, patch = {}) => {
    const albums = settings.get().albums.map((a) => {
      if (a.id !== id) return a;
      const b = { ...a };
      if (patch.name !== undefined) { const n = albumName(patch.name); if (n) b.name = n; }
      if (Array.isArray(patch.files)) {
        const had = new Set(a.files.map((f) => f.toLowerCase()));
        const seen = new Set();
        b.files = patch.files.filter((f) => typeof f === 'string' && (had.has(f.toLowerCase()) || allowed(f)) && !seen.has(f.toLowerCase()) && seen.add(f.toLowerCase()));
      }
      return b;
    });
    settings.set({ albums });
    return albums;
  });
  ipcMain.handle('albums:delete', (_, id) => {
    const albums = settings.get().albums.filter((a) => a.id !== id);
    settings.set({ albums });
    return albums;
  });

  ipcMain.handle('prefs:set', (_, patch) => {
    const p = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => PREF_KEYS.includes(k)));
    if ('theme' in p && !THEMES.includes(p.theme)) delete p.theme;
    settings.set(p);
    if (p.theme) applyTheme();
  });

  ipcMain.handle('resume:set', (_, file, t, d) => { if (allowed(file)) settings.setResume(file, Number(t) || 0, Number(d) || 0); });

  ipcMain.handle('video:probe', async (_, file) => {
    if (!allowed(file)) return null;
    try {
      return await media.probe(file);
    } catch (err) {
      log(`Không đọc được ${file}: ${err.detail || err.message}`);
      throw err;
    }
  });

  ipcMain.handle('video:subs', async (_, file) => (allowed(file) ? media.sidecarSubs(file) : []));
  ipcMain.handle('video:subtitle', async (_, file, which) => {
    if (!allowed(file)) return '';
    if (typeof which === 'string') {
      const side = await media.sidecarSubs(file);
      if (!side.some((s) => s.path === which)) return '';
    }
    return media.getSubtitle(file, which);
  });
  ipcMain.handle('video:pickSubtitle', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Chọn file phụ đề', filters: [{ name: 'Phụ đề', extensions: ['srt', 'ass', 'ssa', 'vtt'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return null;
    const file = r.filePaths[0];
    return { name: path.basename(file), text: await media.getSubtitle(file, file) };
  });

  ipcMain.handle('video:snapshot', async (_, file, t) => {
    if (!allowed(file)) return null;
    const out = await media.snapshot(file, Number(t) || 0, app.getPath('pictures'));
    recentOut.add(out);
    return out;
  });

  ipcMain.handle('video:show', (_, file) => { if (allowed(file) || recentOut.has(file)) shell.showItemInFolder(file); });

  ipcMain.handle('power:playing', (_, on) => {
    if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-display-sleep');
    if (!on && blocker >= 0) { powerSaveBlocker.stop(blocker); blocker = -1; }
  });

  ipcMain.handle('files:trash', async (_, files) => {
    const list = allowedList(files);
    await releaseFiles(list);
    const done = [];
    for (const file of list) {
      try {
        await shell.trashItem(file);
        done.push(file);
      } catch (err) {
        await releaseFiles([file]);
        await new Promise((r) => setTimeout(r, 800));
        try {
          await shell.trashItem(file);
          done.push(file);
        } catch (err2) {
          log(`Không xoá được ${file}: ${err2.message}`);
        }
      }
    }
    return done;
  });

  ipcMain.handle('files:copy', async (_, files) => {
    const list = allowedList(files);
    if (!list.length) return false;
    const tmp = path.join(app.getPath('temp'), `videopeek-clip-${process.pid}.txt`);
    await fs.promises.writeFile(tmp, list.join('\r\n'), 'utf8');
    const script = `Set-Clipboard -LiteralPath (Get-Content -LiteralPath '${tmp.replace(/'/g, "''")}' -Encoding UTF8 | Where-Object { $_ })`;
    try {
      await execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 20000 });
    } finally {
      fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
    return true;
  });

  ipcMain.handle('files:copyTo', async (_, files) => {
    const list = allowedList(files);
    if (!list.length) return null;
    const r = await dialog.showOpenDialog(win, { title: `Sao chép ${list.length} video tới thư mục`, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return null;
    const dir = r.filePaths[0];
    const taken = new Set();
    let copied = 0, first = null;
    for (const file of list) {
      const out = media.uniquePath(dir, path.parse(file).name, path.extname(file), taken);
      try {
        await fs.promises.copyFile(file, out, fs.constants.COPYFILE_EXCL);
        copied++;
        first = first || out;
        recentOut.add(out);
      } catch (err) {
        log(`Không sao chép được ${file}: ${err.message}`);
      }
    }
    return { dir, copied, first, failed: list.length - copied };
  });

  ipcMain.handle('files:convert', async (_, files, opts = {}) => {
    const list = allowedList(files);
    if (!list.length) return null;
    const o = {
      codec: ['h264', 'hevc', 'copy'].includes(opts.codec) ? opts.codec : 'h264',
      quality: ['high', 'balanced', 'small'].includes(opts.quality) ? opts.quality : 'balanced',
      maxH: [0, 2160, 1440, 1080, 720, 480].includes(Number(opts.maxH)) ? Number(opts.maxH) : 0,
      hw: opts.hw !== false,
    };
    let outDir = null;
    if (opts.dest === 'pick') {
      const r = await dialog.showOpenDialog(win, { title: 'Lưu video đã chuyển đổi vào', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths.length) return null;
      outDir = r.filePaths[0];
    }
    await media.engine.ready;
    converting = true;
    const job = ++convertJob;
    const cancelled = () => job !== convertJob;
    const taken = new Set();
    const res = { total: list.length, done: 0, inBytes: 0, outBytes: 0, failed: [], first: null };
    for (const [i, file] of list.entries()) {
      if (cancelled()) break;
      const out = media.uniquePath(outDir || path.dirname(file), path.parse(file).name, '.mp4', taken);
      const progress = (pct) => send('convert:progress', { i, total: list.length, name: path.basename(file), pct, inBytes: res.inBytes, outBytes: res.outBytes });
      progress(0);
      try {
        const r = await media.convertOne(file, out, o, progress, cancelled);
        res.inBytes += r.inSize;
        res.outBytes += r.outSize;
        res.first = res.first || out;
        recentOut.add(out);
      } catch (err) {
        if (cancelled()) break;
        res.failed.push(path.basename(file));
        log(`Lỗi chuyển đổi ${file}: ${err && err.stack ? err.stack : err}`);
      }
      res.done++;
    }
    converting = false;
    return { ...res, cancelled: cancelled(), engine: media.engine.broken ? 'CPU' : media.engine.name };
  });

  ipcMain.handle('files:pickDir', async (_, title) => {
    const r = await dialog.showOpenDialog(win, { title: String(title || 'Chọn thư mục'), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  });
  ipcMain.handle('files:merge', async (_, files, opts = {}) => {
    const list = allowedList(files);
    if (list.length < 2) return null;
    const dir = typeof opts.dir === 'string' && path.isAbsolute(opts.dir) && fs.existsSync(opts.dir) ? opts.dir : path.dirname(list[0]);
    const name = String(opts.name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\.mp4$/i, '').trim().slice(0, 150) || 'Video ghép';
    const out = media.uniquePath(dir, name, '.mp4');
    await media.engine.ready;
    converting = true;
    const job = ++convertJob;
    const cancelled = () => job !== convertJob;
    const name0 = path.basename(out);
    try {
      const r = await media.mergeVideos(list, out, { hw: opts.hw !== false }, (pct) => send('convert:progress', { i: 0, total: 1, name: name0, pct }), cancelled);
      recentOut.add(out);
      return { out, ...r, engine: media.engine.broken ? 'CPU' : media.engine.name };
    } catch (err) {
      if (cancelled()) return { cancelled: true };
      log(`Lỗi ghép video: ${err && err.stack ? err.stack : err}`);
      return { error: err.message || String(err) };
    } finally {
      converting = false;
    }
  });

  ipcMain.handle('files:convertCancel', () => {
    convertJob++;
    if (media.conv.proc) media.conv.proc.kill('SIGKILL');
  });

  ipcMain.handle('cache:size', () => media.cacheSize());
  ipcMain.handle('cache:clear', () => media.clearCache());
  ipcMain.handle('drive:download', () => shell.openExternal('https://www.google.com/drive/download/'));
}

app.on('window-all-closed', () => {
  settings && settings.flush();
  for (const w of watchers.values()) w.close();
  stopWork();
  media.dropPart();
  app.quit();
});
app.on('before-quit', () => settings && settings.flush());
