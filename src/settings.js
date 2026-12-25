'use strict';

const fs = require('fs');
const path = require('path');

// Cài đặt của app, lưu trong %APPDATA%\VideoPeek\settings.json.
const DEFAULTS = {
  folders: [],
  current: 'all',
  thumbSize: 180,
  view: 'grid',
  sort: 'name',
  leftWidth: 430,
  showInfo: true,
  showSources: true,
  theme: 'system',
  volume: 0.8,
  muted: false,
  convert: { codec: 'h264', quality: 'balanced', maxH: 0, hw: true, dest: 'same' },
  albums: [],
  resume: {},
};
const MAX_RESUME = 400;

function createSettings(file) {
  let data = { ...DEFAULTS };
  try {
    data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch { }

  let timer = null;
  function saveNow() {
    clearTimeout(timer);
    timer = null;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(file + '.tmp', file);
    } catch (err) {
      console.error('Không lưu được cài đặt:', err);
    }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(saveNow, 400); };

  return {
    get: () => data,
    set(patch) {
      Object.assign(data, patch);
      later();
    },
    // Lưu vị trí xem dở; t = 0 thì xoá.
    setResume(file, t, d) {
      const key = file.toLowerCase();
      const r = { ...data.resume };
      if (!t) delete r[key];
      else r[key] = { t: Math.round(t * 10) / 10, d: Math.round(d), at: Date.now() };
      const keys = Object.keys(r);
      if (keys.length > MAX_RESUME) {
        keys.sort((a, b) => r[a].at - r[b].at).slice(0, keys.length - MAX_RESUME).forEach((k) => delete r[k]);
      }
      data.resume = r;
      later();
    },
    flush: () => { if (timer) saveNow(); },
  };
}

module.exports = { createSettings };
