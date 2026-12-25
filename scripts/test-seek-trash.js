'use strict';

// Kiểm thử tua video phát trực tiếp và xoá video đang phát.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const src = path.resolve(process.env.VP_TEST_SRC || '');
const dir = path.join(os.tmpdir(), 'videopeek-trash-test');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const copy = path.join(dir, 'ban-sao ' + path.basename(src));
fs.copyFileSync(src, copy);
const data = path.join(os.tmpdir(), 'videopeek-trash-data');
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
const id = crypto.createHash('sha1').update(dir.toLowerCase()).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ folders: [{ id, path: dir }], current: id }));
process.env.VIDEOPEEK_DATA = data;

require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = (c) => win.webContents.executeJavaScript(c);
    try {
      await wait(4000);
      await js('select(list[0], { autoplay: true })');
      await wait(3000);
      console.log('dang phat:', JSON.stringify(await js('({ mode: P.mode, t: +now().toFixed(1), dur: +dur().toFixed(1), seekable: video.seekable.length ? video.seekable.end(0) : 0 })')));
      await js(`(() => { const tl = document.getElementById('tl'); const r = tl.getBoundingClientRect(); const y = r.top + r.height / 2;
        const ev = (type, x) => tl.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true }));
        ev('pointerdown', r.left + r.width * 0.2); ev('pointermove', r.left + r.width * 0.4); ev('pointerup', r.left + r.width * 0.6); })()`);
      await wait(2500);
      console.log('sau khi keo toi 60%:', JSON.stringify(await js('({ t: +now().toFixed(1), want: +(dur() * 0.6).toFixed(1), paused: video.paused })')));
      await js('seekTo(dur() * 0.3)');
      await wait(2000);
      console.log('sau khi seekTo 30%:', JSON.stringify(await js('({ t: +now().toFixed(1), want: +(dur() * 0.3).toFixed(1) })')));
      const target = await js('cur.path');
      if (path.resolve(target).toLowerCase() !== copy.toLowerCase()) throw new Error('Video đang chọn không phải bản sao, dừng: ' + target);
      await js('confirmBox = async () => true; 0');
      await js('trashFiles([cur]); 0');
      await wait(3000);
      console.log('xoa:', fs.existsSync(copy) ? 'VAN CON FILE (loi)' : 'da xoa');
      console.log('thong bao:', await js('document.getElementById("toast").textContent'));
    } catch (e) { console.error(e); }
    app.exit(0);
  });
});
