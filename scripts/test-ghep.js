'use strict';

// Thử ghép video và tự cuộn khi kéo sắp xếp album dài.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { app } = require('electron');

const args = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.endsWith('main.js') && !a.endsWith('test-ghep.js'));
const [mau, dai, outDir] = args.map((a) => path.resolve(a));
const data = path.join(os.tmpdir(), 'videopeek-ghep-data');
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });
const idOf = (p) => crypto.createHash('sha1').update(p.toLowerCase()).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ folders: [{ id: idOf(mau), path: mau }, { id: idOf(dai), path: dai }], current: idOf(mau) }));
process.env.VIDEOPEEK_DATA = data;

require('../dist/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ffprobe = require('ffprobe-static').path;
const probe = (f) => JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', f]).toString());
const kq = [];
const ok = (ten, dung, chiTiet = '') => { kq.push(dung); console.log(`${dung ? 'OK ' : 'LỖI'} ${ten}${chiTiet ? ' · ' + chiTiet : ''}`); };

app.on('browser-window-created', (_, win) => {
  if (app.__t) return;
  app.__t = true;
  win.webContents.once('did-finish-load', () => run(win).catch((e) => { console.log('LỖI', e.stack || e); app.exit(1); }));
});

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript('(async () => {' + code + '\n})()', true);
  const shot = async (n) => fs.writeFileSync(path.join(outDir, n + '.png'), (await win.webContents.capturePage()).toPNG());
  const loi = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) loi.push(msg); });
  await wait(5000);

  const names = await js('return list.map(f => f.name)');
  await js(`picked.add(list[0].path); paintPicks(); return 1`);
  ok('1 video: không có nút Ghép', await js(`return $('pickbar').querySelector('[data-act="merge"]').hidden`));
  await js(`picked.add(list[1].path); paintPicks(); return 1`);
  ok('2 video: có nút Ghép', !(await js(`return $('pickbar').querySelector('[data-act="merge"]').hidden`)));

  async function ghep(ten, chon, tenRa) {
    await js(`clearPicks(); for (const n of ${JSON.stringify(chon)}) picked.add(list.find(f => f.name === n).path); paintPicks(); return 1`);
    await js(`$('pickbar').querySelector('[data-act="merge"]').click(); return 1`);
    await wait(500);
    const truoc = await js(`return mg.files.map(f => f.name)`);
    for (let i = truoc.length - 1; i > 0; i--) await js(`$('mgList').children[${i}].querySelector('[data-mv="-1"]').click(); return 1`);
    const sau = await js(`return mg.files.map(f => f.name)`);
    ok(ten + ': mũi tên đổi thứ tự', sau[0] === truoc[truoc.length - 1] && sau.length === truoc.length, sau.join(' | '));
    await js(`mg.dir = ${JSON.stringify(outDir)}; $('mgName').value = ${JSON.stringify(tenRa)}; paintMerge(); return 1`);
    await shot(tenRa + '-hop');
    const t0 = Date.now();
    await js(`$('mgGo').click(); return 1`);
    for (let i = 0; i < 600; i++) { await wait(500); if (await js(`return $('mergeDlg').classList.contains('finished')`)) break; }
    const giay = ((Date.now() - t0) / 1000).toFixed(1);
    const text = await js(`return $('mgProgText').innerText`);
    await shot(tenRa + '-xong');
    const out = path.join(outDir, tenRa + '.mp4');
    if (!fs.existsSync(out)) return ok(ten + ': có file ra', false, text);
    const p = probe(out);
    const v = p.streams.find((s) => s.codec_type === 'video');
    const a = p.streams.find((s) => s.codec_type === 'audio');
    const tong = (await js(`return mg.files.map(f => f.info ? f.info.duration : 0)`)).reduce((s, d) => s + d, 0);
    const dur = Number(p.format.duration);
    ok(ten + ': file ra đúng', Math.abs(dur - tong) < 1.5, `${giay}s · ${v.codec_name} ${v.width}x${v.height} · ${a ? a.codec_name : 'không tiếng'} · dài ${dur.toFixed(1)}s / tổng ${tong.toFixed(1)}s · ${text}`);
    await js(`$('mgCancel').click(); return 1`);
    return { v, sau };
  }

  await ghep('Cùng kiểu (nối thẳng)', names.filter((n) => /^01/.test(n)), 'ghep-cung-kieu');
  const r = await ghep('Khác kiểu', names.filter((n) => /^(01 |02|05|08|09)/.test(n)), 'ghep-khac-kieu');
  if (r) {
    const dau = await js(`const f = list.find(f => f.name === ${JSON.stringify(r.sau[0])}); return f.info && f.info.video`);
    ok('Khác kiểu: khung hình theo video đầu', dau && Math.abs(r.v.width - dau.w) <= 2 && Math.abs(r.v.height - dau.h) <= 2, `${dau && dau.w}x${dau && dau.h}`);
  }

  const ds = await js(`clearPicks(); const r = await scanOf(${JSON.stringify(idOf(dai))}); return r.files.map(f => f.path)`);
  await js(`albums = await window.vp.createAlbum('Dài', ${JSON.stringify(ds)}); renderSources(); return 1`);
  await js(`openAlbum(albums[albums.length - 1].id); return 1`);
  await wait(2000);
  const n = await js('return list.length');
  await js(`$('grid').scrollTop = $('grid').scrollHeight; return 1`);
  await wait(300);
  const t = await js(`const g = $('grid'); const tiles = g.querySelectorAll('.tile'); const tl = tiles[tiles.length - 1];
    tl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }));
    const r = g.getBoundingClientRect(); const s0 = g.scrollTop;
    for (let i = 0; i < 40; i++) { document.dispatchEvent(new DragEvent('dragover', { bubbles: true, clientX: r.left + 50, clientY: r.top + 4 })); await new Promise(x => setTimeout(x, 50)); }
    const s1 = g.scrollTop; return { s0, s1, dragI }`);
  ok(`Album ${n} video: kéo lên mép trên tự cuộn lên`, t.s0 > 200 && t.s1 < t.s0 - 200, JSON.stringify(t));
  const tile0 = await js(`const g = $('grid'); g.scrollTop = 0; await new Promise(x => setTimeout(x, 200)); const a = g.querySelector('.tile'); const r = a.getBoundingClientRect();
    a.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
    a.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
    await new Promise(x => setTimeout(x, 800)); return { dau: list[0].name, cuoi: list[list.length - 1].name, keo: dragI }`);
  ok('Thả lên đầu: video cuối thành video đầu', tile0.dau === 'clip 40.mp4', JSON.stringify(tile0));
  await shot('album-dai');

  ok('Không có lỗi console', !loi.length, loi.slice(0, 3).join(' | '));
  console.log(`\n${kq.filter(Boolean).length}/${kq.length} OK`);
  app.exit(0);
}
