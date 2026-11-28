// ⑦ QC：核验成片（规格 / 白屏黑屏 / 音频电平 / 音画对位）
// 注意：ffmpeg 的 astats/volumedetect 输出在 stderr，
//       Node 用管道接会丢数据，必须写临时文件再读 —— 这是踩过的坑。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EP } from './episode.config.mjs';

const F = `out/${EP.outName}.mp4`;
if (!fs.existsSync(F)) throw new Error('找不到成片: ' + F + '（先跑 mux）');

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', F]).toString());
const v = probe.streams.find((s) => s.codec_type === 'video');
const a = probe.streams.find((s) => s.codec_type === 'audio');
const dur = Number(probe.format.duration);

console.log('=== 成片规格 ===');
console.log(`  时长   ${dur.toFixed(3)}s  (期望 ${EP.duration})`);
console.log(`  体积   ${(Number(probe.format.size) / 1024 / 1024).toFixed(1)} MB`);
console.log(`  视频   ${v.codec_name} ${v.width}x${v.height} ${v.r_frame_rate} ${v.pix_fmt}`);
console.log(`  音频   ${a ? `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch` : '缺失!'}`);

const errs = [];
if (Math.abs(dur - EP.duration) > 0.5) errs.push(`时长偏差 ${dur.toFixed(2)}s (期望 ${EP.duration})`);
if (v.width !== EP.width || v.height !== EP.height) errs.push(`分辨率 ${v.width}x${v.height} (期望 ${EP.width}x${EP.height})`);
if (!a) errs.push('没有音轨');

// ---- 跑 ffmpeg 并拿到它的 stderr（astats/volumedetect 的输出全在 stderr）
// 用 spawnSync 直接捕获，比 shell 重定向稳：Windows 下 cmd 的引号嵌套很容易失效。
function ffOut(args) {
  const r = spawnSync('ffmpeg', [...args, '-f', 'null', os.platform() === 'win32' ? 'NUL' : '-'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return (r.stderr || '') + (r.stdout || '');
}

console.log('\n=== 抽帧亮度（查白屏/黑屏）===');
const times = [];
for (let i = 0; i < 14; i++) times.push(Math.round((EP.duration / 15) * (i + 1)));
let white = 0, black = 0;
for (const t of times) {
  const r = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', F, '-frames:v', '1',
    '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', os.platform() === 'win32' ? 'NUL' : '-']).toString();
  const m = r.match(/YAVG=([\d.]+)/);
  const y = m ? Number(m[1]) : -1;
  const flag = y > 250 ? '白屏!' : y < 8 ? '黑屏!' : 'ok';
  if (y > 250) white++;
  if (y < 8) black++;
  console.log(`  ${String(t).padStart(2)}s  YAVG=${y.toFixed(1).padStart(6)}  ${flag}`);
}
if (white > 0) errs.push(`${white} 帧疑似白屏`);
if (black > 1) errs.push(`${black} 帧疑似黑屏`);

console.log('\n=== 音频电平 ===');
const volTxt = ffOut(['-hide_banner', '-i', F, '-af', 'volumedetect']);
const meanM = volTxt.match(/mean_volume:\s*([-\d.]+)/);
const maxM = volTxt.match(/max_volume:\s*([-\d.]+)/);
console.log(`  平均 ${meanM ? meanM[1] + ' dB' : '未知'}`);
console.log(`  峰值 ${maxM ? maxM[1] + ' dB' : '未知'}`);
if (maxM && Number(maxM[1]) > -0.1) errs.push('音频可能削波');
if (meanM && Number(meanM[1]) < -40) errs.push('音频过轻，可能没声音');

// ---- 每个 cue 起点
console.log('\n=== 音画对位（每个 cue 起点应有声）===');
let tl = { subs: [] };
try { tl = JSON.parse(fs.readFileSync('build/timeline.json', 'utf8')); } catch (e) { }
const starts = [...new Set((tl.subs || []).map((s) => Math.max(0.3, s.start - 0.1)))];
if (!starts.length) {
  for (let i = 0; i < 13; i++) starts.push(0.5 + i * (EP.duration - 2) / 13);
}
let silent = 0;
starts.forEach((t, i) => {
  const txt = ffOut(['-hide_banner', '-ss', String(t.toFixed(2)), '-t', '0.7', '-i', F, '-af', 'astats=metadata=1:reset=1']);
  const m = txt.match(/RMS level dB:\s*([-\d.]+)/);
  const val = m ? Number(m[1]) : null;
  const ok = val !== null && val > -50;
  if (!ok) silent++;
  console.log(`  ${String(i + 1).padStart(2)} @${t.toFixed(1)}s  RMS=${val !== null ? val.toFixed(1) : '?'} dB  ${ok ? 'ok' : '静音?'}`);
});
if (silent > 0) errs.push(`${silent} 个 cue 起点疑似静音`);

console.log('\n=== 结论 ===');
if (errs.length === 0) console.log('  ✓ 全部通过');
else { console.log('  ✗ 问题:'); errs.forEach((e) => console.log('    - ' + e)); process.exitCode = 1; }
