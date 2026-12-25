'use strict';

// Tạo bộ video mẫu nhiều định dạng để thử VideoPeek.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FFMPEG = require('ffmpeg-static');

const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'samples'));
fs.mkdirSync(out, { recursive: true });

const src = (size, d, rate = 30) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}:duration=${d}`];
const tone = (d, ch = 'stereo') => ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${d}:sample_rate=48000,aformat=channel_layouts=${ch}`];

const SAMPLES = [
  ['01 H264 AAC.mp4', [...src('1920x1080', 90), ...tone(90), '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart']],
  ['02 H264 AC3 5.1 + phụ đề.mkv', [...src('1280x720', 120, 25), ...tone(120, '5.1'), '-i', '{srt}', '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'ac3', '-c:s', 'srt', '-metadata:s:s:0', 'language=vie']],
  ['03 MPEG2 MP2.ts', [...src('1280x720', 60, 25), ...tone(60), '-c:v', 'mpeg2video', '-q:v', '4', '-c:a', 'mp2']],
  ['04 WMV.wmv', [...src('854x480', 40), ...tone(40), '-c:v', 'wmv2', '-q:v', '5', '-c:a', 'wmav2']],
  ['05 MJPEG PCM.avi', [...src('640x360', 30, 15), ...tone(30), '-c:v', 'mjpeg', '-q:v', '5', '-c:a', 'pcm_s16le']],
  ['06 ProRes PCM.mov', [...src('1280x720', 20, 25), ...tone(20), '-c:v', 'prores_ks', '-profile:v', '1', '-c:a', 'pcm_s16le']],
  ['07 H264 AAC.flv', [...src('854x480', 70), ...tone(70), '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac']],
  ['08 VP9 Opus.webm', [...src('1280x720', 30), ...tone(30), '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M', '-c:a', 'libopus']],
  ['09 Video dọc.mp4', [...src('1080x1920', 25), ...tone(25), '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart']],
  ['10 HEVC iPhone.mov', [...src('1920x1080', 30), ...tone(30), '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-x265-params', 'log-level=error', '-c:a', 'aac',
    '-movflags', '+use_metadata_tags', '-metadata', 'com.apple.quicktime.make=Apple', '-metadata', 'com.apple.quicktime.model=iPhone 15 Pro',
    '-metadata', 'com.apple.quicktime.location.ISO6709=+21.0278+105.8342+012.000/', '-metadata', 'com.apple.quicktime.creationdate=2025-11-03T17:22:10+0700']],
  ['11 MPEG4 MP3.avi', [...src('640x480', 45), ...tone(45), '-c:v', 'mpeg4', '-q:v', '5', '-c:a', 'libmp3lame']],
];

const srt = path.join(out, '01 H264 AAC.srt');
fs.writeFileSync(srt, Array.from({ length: 20 }, (_, i) => {
  const a = i * 4, z = a + 3, t = (s) => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')},000`;
  return `${i + 1}\n${t(a)} --> ${t(z)}\nDòng phụ đề số ${i + 1} — tiếng Việt có dấu\n`;
}).join('\n'), 'utf8');

for (const [name, args] of SAMPLES) {
  const file = path.join(out, name);
  if (fs.existsSync(file)) { console.log('Đã có', name); continue; }
  console.log('Tạo', name);
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args.map((a) => (a === '{srt}' ? srt : a)), '-shortest', file], { stdio: 'inherit' });
}
console.log('Xong:', out);
