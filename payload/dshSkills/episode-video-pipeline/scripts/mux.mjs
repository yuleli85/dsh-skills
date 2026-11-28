// ⑤ 合成：无声视频 + 混音 → 成片
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { EP } from './episode.config.mjs';

const V = 'build/video_silent.mp4';
const A = 'build/mix.wav';
const OUT = `out/${EP.outName}.mp4`;

if (!fs.existsSync(V)) throw new Error('缺少 ' + V + '（先跑 render）');
if (!fs.existsSync(A)) throw new Error('缺少 ' + A + '（先跑 audio）');
fs.mkdirSync('out', { recursive: true });

execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-i', V, '-i', A,
  '-c:v', 'copy',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
  '-shortest',
  '-movflags', '+faststart',
  OUT,
], { stdio: 'inherit' });

const st = fs.statSync(OUT);
console.log(`成片: ${OUT}  ${(st.size / 1024 / 1024).toFixed(1)} MB`);
