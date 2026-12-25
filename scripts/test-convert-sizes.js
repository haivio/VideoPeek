'use strict';

// Kiểm tra mục "Thu nhỏ" trong hộp Chuyển đổi chỉ hiện các mức nhỏ hơn video.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const samples = path.join(__dirname, '..', 'samples');
const data = path.join(os.tmpdir(), 'videopeek-size-data');
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
const id = crypto.createHash('sha1').update(path.resolve(samples).toLowerCase()).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ folders: [{ id, path: path.resolve(samples) }], current: id, convert: { maxH: 2160 } }));
process.env.VIDEOPEEK_DATA = data;
require('../dist/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = (c) => win.webContents.executeJavaScript(c);
    await wait(4000);
    const cases = { '1080p': ['01 H264'], '720p': ['06 ProRes'], '360p': ['05 MJPEG'], '1080p + 360p': ['01 H264', '05 MJPEG'] };
    for (const [label, names] of Object.entries(cases)) {
      const r = await js(`(async () => {
        await openConvert(list.filter(f => ${JSON.stringify(names)}.some(n => f.name.startsWith(n))));
        if (!document.getElementById('conv').open) { const d = document.querySelector('dialog[open]'); const t = d ? d.textContent.match(/[^.]*cần Gói VIP/) : null; if (d) d.close(); return { blocked: t ? t[0].trim() : 'không mở hộp' }; }
        const o = { hidden: document.getElementById('convSizeField').hidden, options: [...document.getElementById('convSize').options].map(x => x.text), maxH: conv.opts.maxH };
        document.getElementById('conv').close();
        return o;
      })()`);
      console.log(label.padEnd(14), JSON.stringify(r));
    }
    app.exit(0);
  });
});
