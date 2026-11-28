// 交付 QC：规格 + 响度 + 拼图 + 转场帧 + 字幕对时抽帧
// 用法: node scripts/qc.mjs "out/xxx.mp4"
// 依赖: ffmpeg / ffprobe（与 gen_cues/render 相同）
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';

const video = process.argv[2];
if (!video || !fs.existsSync(video)) {
  console.error('用法: node scripts/qc.mjs "out/xxx.mp4"');
  process.exit(1);
}
const OUT = 'qc';
fs.mkdirSync(OUT, { recursive: true });
const run = (args, opts = {}) => execFileSync('ffmpeg', args, { maxBuffer: 64 * 1024 * 1024, ...opts });
const probe = (args) => execFileSync('ffprobe', args).toString();

console.log('=== 规格 ===');
const info = probe(['-v', 'error', '-show_entries', 'format=duration,size',
  '-show_entries', 'stream=codec_name,width,height,r_frame_rate,channels,sample_rate', '-of', 'default=nw=1', video]);
process.stdout.write(info);
const dur = Number(probe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', video]).trim());
const size = Number(probe(['-v', 'error', '-show_entries', 'format=size', '-of', 'default=nw=1:nk=1', video]).trim());
console.log(Math.abs(dur - 15) <= 0.02 ? `OK 时长 ${dur.toFixed(3)}s` : `!! 时长 ${dur.toFixed(3)}s 不是 15.000`);
console.log(`体积 ${(size / 1048576).toFixed(2)} MB（5~12MB 正常）`);

console.log('\n=== 响度 (目标 I≈-12~-14 LUFS, Peak<=-3dB) ===');
const r = spawnSync('ffmpeg', ['-hide_banner', '-i', video, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
for (const line of (r.stderr || '').split('\n')) if (/^\s+(I|LRA|Peak):/.test(line)) console.log(line.trim());

console.log('\n=== 12 帧拼图（查空镜/撞字）===');
const sel = Array.from({ length: 12 }, (_, i) => `eq(n\\,${i * 37 + 15})`).join('+');
run(['-y', '-v', 'error', '-i', video, '-vf', `select='${sel}',scale=340:-1,tile=4x3`,
  '-frames:v', '1', '-vsync', '0', `${OUT}/montage.png`]);
console.log(`→ ${OUT}/montage.png`);

console.log('\n=== 三幕交界抽帧（查转场空镜）===');
for (const t of [2.9, 3.15, 9.2, 12.05]) {
  run(['-y', '-v', 'error', '-ss', String(t), '-i', video, '-frames:v', '1', `${OUT}/f_${String(t).replace('.', '_')}.png`]);
}
console.log(`→ ${OUT}/f_*.png`);

console.log('\n=== 字幕对时抽查（术语起点+0.12s）===');
if (fs.existsSync('build/timeline.json')) {
  const tl = JSON.parse(fs.readFileSync('build/timeline.json', 'utf8'));
  for (const sub of tl.subs.slice(0, 6)) {
    const t = +(sub.start + 0.12).toFixed(2);
    run(['-y', '-v', 'error', '-ss', String(t), '-i', video, '-frames:v', '1', `${OUT}/sync_${String(t).replace('.', '_')}.png`]);
    console.log(`  ${sub.text} @ ${t}s`);
  }
  console.log('逐张确认：字幕词 == 画面中央大字 == 高亮节点 == 传送带当前格');
} else console.log('缺少 build/timeline.json，跳过');

console.log('\n人工确认：①无空镜 ②每3秒有切换 ③术语与字幕同帧 ④结尾金句定格 ⑤0.15s 内进人声');
