// ① 文案 → 中文 TTS → 每段实测时长（buid/cues/cues.json）
// 用法: node scripts/gen_cues.mjs
// 依赖: node >=22, curl.exe, ffmpeg, ffprobe
// 说明: 百度翻译 TTS 必须先取 cookie，且 spd 最大 6；返回 0 字节 = 被风控，重试即可。
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const OUT_DIR = 'build/cues';
const SPD = Number(process.env.SPD || 6);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ------- 只改这里：每个 cue = 一次 TTS；subs = 该句里要逐条卡点的字幕 -------
const CUES = [
  { id: 'c1', text: '大模型和Agent，差在哪？', subs: ['大模型和Agent，差在哪？'] },
  { id: 'c2', text: '模型只会回答，', subs: ['模型只会回答'] },
  { id: 'c3', text: 'Agent会自己干：', subs: ['Agent 会自己干'] },
  {
    id: 'c4',
    text: '理解目标、拆步骤、调工具、看结果、再决策，',
    subs: ['理解目标', '拆步骤', '调工具', '看结果', '再决策'],
  },
  { id: 'c5', text: '循环到任务完成。', subs: ['循环到任务完成'] },
  { id: 'c6', text: '一次问答是Chat，', subs: ['一次问答是 Chat'] },
  { id: 'c7', text: '闭环干活才叫Agent。', subs: ['闭环干活才叫 Agent'] },
  { id: 'c8', text: '这个区别，决定了你会不会用错工具。', subs: ['这个区别', '决定了你会不会用错工具'] },
];
// ------------------------------------------------------------------------

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync('build', { recursive: true });

const jar = 'build/jar.txt';
const dur = (f) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f])
    .toString().trim());

// 1) 取 cookie（没有这一步 TTS 一律返回 0 字节）
execFileSync('curl.exe', ['-s', '-c', jar, '-o', 'NUL', '-A', UA, 'https://fanyi.baidu.com/']);

const results = [];
for (const c of CUES) {
  const mp3 = `${OUT_DIR}/${c.id}.mp3`;
  const wav = `${OUT_DIR}/${c.id}.wav`;
  const url =
    'https://fanyi.baidu.com/gettts?lan=zh&source=web&spd=' + SPD + '&text=' + encodeURIComponent(c.text);

  let ok = false;
  for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
    execFileSync('curl.exe', ['-s', '-b', jar, '-c', jar, '-o', mp3,
      '-A', UA, '-e', 'https://fanyi.baidu.com/', '--max-time', '25', url]);
    const size = fs.existsSync(mp3) ? fs.statSync(mp3).size : 0;
    if (size > 2000) ok = true;
    else if (attempt < 4) {
      execFileSync('curl.exe', ['-s', '-c', jar, '-o', 'NUL', '-A', UA, 'https://fanyi.baidu.com/']);
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  if (!ok) throw new Error(`cue ${c.id} 合成失败（0 字节）：检查 spd<=6、cookie、网络`);

  // 统一成 48k 立体声，并切掉首尾静音（保证时长=真实语流）
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', mp3, '-af',
    'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse,' +
    'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse',
    '-ar', '48000', '-ac', '2', wav]);

  const d = dur(wav);
  results.push({ ...c, file: wav, dur: d });
  console.log(`${c.id} ${d.toFixed(3)}s  ${c.text}`);
}

fs.writeFileSync(`${OUT_DIR}/cues.json`, JSON.stringify({ spd: SPD, cues: results }, null, 1));
const total = results.reduce((a, b) => a + b.dur, 0);
const chars = results.reduce((a, c) => a + c.text.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').length, 0);
console.log(`\nTOTAL speech ${total.toFixed(3)}s / ${results.length} cues / ${chars} 字`);
console.log(`语速 ${(chars / total).toFixed(2)} 字/秒（spd=6 时通常 4.5~5.5；成片靠 audio.mjs 的 tempo 再加速到 6~7）`);
