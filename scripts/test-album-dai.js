'use strict';

// Chạy thử phát album liên tục trong thời gian dài.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

const args = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.endsWith('.js'));
const samples = path.resolve(args[0]);
const outDir = path.resolve(args[1]);
const phut = Number(args[2] || 30);
const data = path.join(os.tmpdir(), 'videopeek-album-dai-data');
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });
const id = crypto.createHash('sha1').update(samples.toLowerCase()).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ folders: [{ id, path: samples }], current: id, showInfo: true }));
process.env.VIDEOPEEK_DATA = data;

require('../dist/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const ghi = (o) => { log.push(o); console.log(JSON.stringify(o)); fs.writeFileSync(path.join(outDir, 'nhat-ky.json'), JSON.stringify(log, null, 1)); };

app.on('browser-window-created', (_, win) => {
  if (app.__t) return;
  app.__t = true;
  win.webContents.once('did-finish-load', () => run(win).catch((e) => { ghi({ loi: String(e.stack || e) }); app.exit(1); }));
});

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const shot = async (n) => fs.writeFileSync(path.join(outDir, n + '.png'), (await win.webContents.capturePage()).toPNG());
  const loi = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) loi.push(msg); });
  win.webContents.on('render-process-gone', (_e, d) => loi.push('render-process-gone ' + JSON.stringify(d)));
  win.webContents.setBackgroundThrottling(false);
  const suKien = (ten, them = {}) => ghi({ suKien: ten, luc: new Date().toISOString(), ...them });
  for (const ev of ['blur', 'focus', 'leave-html-full-screen', 'leave-full-screen', 'minimize', 'restore', 'hide', 'show', 'unresponsive', 'responsive']) win.on(ev, () => suKien(ev));
  const { BrowserWindow, powerMonitor } = require('electron');
  app.on('browser-window-focus', (_e, w) => { if (w !== win) suKien('cửa sổ khác của app được focus'); });
  for (const ev of ['suspend', 'resume', 'lock-screen', 'unlock-screen', 'user-did-become-active', 'user-did-resign-active']) powerMonitor.on(ev, () => suKien('power:' + ev));
  win.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown') suKien('phím', { key: i.key, code: i.code }); });
  win.webContents.on('console-message', (_e, level, msg) => { if (msg.startsWith('[fs]')) suKien(msg); });
  await wait(6000);
  await js(`document.addEventListener('fullscreenchange', () => console.log('[fs] fullscreenchange ' + !!document.fullscreenElement + ' focus=' + document.hasFocus() + ' vis=' + document.visibilityState)); document.addEventListener('visibilitychange', () => console.log('[fs] visibility ' + document.visibilityState)); document.addEventListener('fullscreenerror', () => console.log('[fs] fullscreenerror')); 1`);
  const files = await js('list.map(f => f.path)');
  await js(`window.vp.createAlbum('Sảnh chờ', ${JSON.stringify(files)}).then(a => { albums = a; renderSources(); })`);
  await wait(1000);
  const aid = await js('albums[0].id');
  await js(`(async () => { clearViewer(); openAlbum(${JSON.stringify(aid)}); })()`);
  await wait(1500);
  await js('select(list[0])');
  await wait(1200);
  win.show(); win.focus(); win.moveTop();
  await wait(500);
  const p = await js(`(() => { const r = document.getElementById('abPlay').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await wait(3000);
  const t0 = Date.now(), het = t0 + phut * 60000;
  let truoc = null, chuyen = 0, vong = 0, dung = [], memMax = 0, dem = 0;
  ghi({ batDau: new Date().toISOString(), soVideo: files.length, phut });
  await shot('00-bat-dau');
  while (Date.now() < het) {
    await wait(5000);
    const s = await js(`({ i: list.indexOf(cur), ten: cur && cur.name, t: +now().toFixed(1), chay: !video.paused || !!(P && P.mode !== 'direct' && !P.paused), fs: !!document.fullscreenElement, album: !!albumPlay, tag: document.getElementById('albTag').textContent, msg: document.getElementById('stageMsg').textContent.trim() })`).catch((e) => ({ loi: e.message }));
    const m = app.getAppMetrics().reduce((a, x) => a + (x.memory ? x.memory.workingSetSize : 0), 0) / 1024;
    memMax = Math.max(memMax, m);
    if (truoc && s.i !== truoc.i) { chuyen++; if (s.i < truoc.i) vong++; }
    if (truoc && s.i === truoc.i && s.t === truoc.t) { const k = dung[dung.length - 1]; if (k && k.den === dem - 1) { k.den = dem; k.giay += 5; } else dung.push({ tu: dem, den: dem, giay: 5, ten: s.ten, t: s.t }); }
    truoc = s;
    if (dem % 6 === 0) ghi({ phut: +((Date.now() - t0) / 60000).toFixed(1), ...s, memMB: Math.round(m) });
    if (dem === 360) await shot('01-giua');
    dem++;
  }
  await shot('02-cuoi');
  const dungLau = dung.filter((d) => d.giay >= 15);
  ghi({ ketThuc: new Date().toISOString(), chuyenVideo: chuyen, vongLap: vong, dungHinh15s: dungLau, memMaxMB: Math.round(memMax), loiConsole: loi.slice(0, 10), soLoi: loi.length,
    cuoi: truoc });
  app.exit(0);
}
