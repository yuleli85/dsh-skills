// ① 文案 → 中文 TTS → 每段实测时长（build/cues/cues.json）
// ① 文案 → 中文 TTS → 每段实测时长（build/cues/cues.json）
// CUES 里填本期的文案；text 是念出来的，subs 是要逐条卡点的字幕
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { EP, TTS, AUDIO } from './episode.config.mjs';

const OUT_DIR = 'build/cues';
const SPD = Number(process.env.SPD || TTS.spd);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// 每个 cue = 一次 TTS；subs = 该句里要逐条卡点的字幕
// ============ 填这里：每个 cue = 一次 TTS ============
// text: 念出来的完整句子（数字要写成中文读法，TTS 才念得对）
// subs: 这句里要逐条卡点的字幕，按出现顺序
const CUES = [
  // { id: 'c01', text: '一句话的钩子，三秒说完。', subs: ['关键词', '关键数字'] },
];
// =====================================================

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync('build', { recursive: true });

const dur = (f) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f])
    .toString().trim());

let cookie = '';
for (let i = 0; i < 3 && !cookie; i++) {
  const r = await fetch('https://fanyi.baidu.com/', { headers: { 'User-Agent': UA } });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')].filter(Boolean);
  cookie = sc.map((s) => s.split(';')[0]).join('; ');
  if (!cookie) await new Promise((res) => setTimeout(res, 500));
}
if (!cookie) throw new Error('拿不到百度 cookie');
console.log('cookie OK');

const results = [];
for (const c of CUES) {
  const mp3 = `${OUT_DIR}/${c.id}.mp3`;
  const wav = `${OUT_DIR}/${c.id}.wav`;
  const url =
    'https://fanyi.baidu.com/gettts?lan=zh&source=web&spd=' + SPD + '&text=' + encodeURIComponent(c.text);

  let ok = false;
  for (let attempt = 1; attempt <= 5 && !ok; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://fanyi.baidu.com/', Cookie: cookie } });
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 2000) {
        const r2 = await fetch('https://fanyi.baidu.com/', { headers: { 'User-Agent': UA } });
        const sc2 = r2.headers.getSetCookie ? r2.headers.getSetCookie() : [r2.headers.get('set-cookie')].filter(Boolean);
        cookie = sc2.map((s) => s.split(';')[0]).join('; ');
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      fs.writeFileSync(mp3, buf);
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', mp3, '-ar', '48000', '-ac', '1', wav]);
      const d = dur(wav);
      results.push({ ...c, file: wav, dur: d });
      console.log(`  ${c.id}  ${d.toFixed(2)}s  ${c.text.slice(0, 22)}...`);
      ok = true;
    } catch (e) {
      console.log(`  ${c.id} 第${attempt}次失败: ${e.message.slice(0, 80)}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!ok) throw new Error(`${c.id} TTS 失败`);
}

fs.writeFileSync(`${OUT_DIR}/cues.json`, JSON.stringify({ cues: results }, null, 2));
const sum = results.reduce((a, c) => a + c.dur, 0);
const budget = AUDIO.targetEnd - AUDIO.start0 - AUDIO.gap * (results.length - 1);
console.log(`\n共 ${results.length} 段，原始总时长 ${sum.toFixed(2)}s`);
console.log(`目标 ${EP.duration}s，需加速 ${(sum / budget).toFixed(3)}x`);


