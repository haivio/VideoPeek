'use strict';

// Tạo build/icon.png (512×512) từ logo SVG.
const path = require('path');
const sharp = require(require.resolve('sharp', { paths: [__dirname, path.join(__dirname, '..', '..', 'PhotoPeek')] }));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ff7a9c"/><stop offset=".55" stop-color="#8b5cf6"/><stop offset="1" stop-color="#5b6cff"/></linearGradient></defs>
  <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#g)"/>
  <path d="M206 156c-12-7-27 2-27 16v168c0 14 15 23 27 16l146-84c12-7 12-25 0-32z" fill="#fff"/>
</svg>`;

sharp(Buffer.from(svg))
  .resize(512, 512)
  .png()
  .toFile(path.join(__dirname, '..', 'build', 'icon.png'))
  .then(() => console.log('Đã tạo build/icon.png'));
