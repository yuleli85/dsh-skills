// ② 口播变声/变速 + 程序化 BGM/音效 + 侧链混音 + 时间轴
// 用法: node scripts/audio.mjs   （先跑 gen_cues.mjs）
// 产出: build/mix.wav（15.000s 立体声）+ build/timeline.json（字幕级时间轴，渲染直接读）
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';

// ============ 可调旋钮 ============
const SR = 48000, DUR = 15.0;
const TARGET_END = 14.35;   // 口播最晚结束时间（留 0.65s 收尾）
const START0 = 0.15;        // 第一句起始
const GAP = 0.12;           // 句间停顿
const PITCH = 0.72;         // 男声变调（女声库 → 男声，0.68~0.76）
const FINALE = 12.0;        // 定格金句起点：鼓组在此全停 + 叮声
const BPM = 128;            // 8 小节 = 15.000s，别改
// =================================

const N = Math.round(SR * DUR);
const cues = JSON.parse(fs.readFileSync('build/cues/cues.json', 'utf8')).cues;
const sumDur = cues.reduce((a, c) => a + c.dur, 0);
const budget = TARGET_END - START0 - GAP * (cues.length - 1);
const TEMPO = Math.min(1.6, Math.max(1.0, sumDur / budget));
console.log(`口播原始 ${sumDur.toFixed(2)}s / 预算 ${budget.toFixed(2)}s → TEMPO=${TEMPO.toFixed(3)}`);

const spawn = (cmd, args, opt = {}) => {
  const r = spawnSync(cmd, args, { maxBuffer: 512 * 1024 * 1024, ...opt });
  if (r.status !== 0) throw new Error(`${cmd} 失败: ${(r.stderr || '').toString().slice(0, 300)}`);
  return r;
};
const decode = (file) => {
  const b = spawn('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-']).stdout;
  const out = new Float32Array(b.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = b.readFloatLE(i * 4);
  return out;
};

// ---------- 1. 口播：变调 + 男声 EQ + 压缩 + 限幅 ----------
fs.mkdirSync('build/voice', { recursive: true });
const voiceL = new Float32Array(N), voiceR = new Float32Array(N);

function processVoice(c, tempo) {
  const dst = `build/voice/${c.id}.wav`;
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', c.file, '-af', [
    `rubberband=tempo=${tempo.toFixed(4)}:pitch=${PITCH}:transients=crisp:detector=compound:phase=laminar`,
    'equalizer=f=110:t=q:w=1.1:g=3.5',   // 胸腔厚度
    'equalizer=f=260:t=q:w=1.2:g=1.5',
    'equalizer=f=3600:t=q:w=1.4:g=-3',   // 去齿音
    'equalizer=f=9000:t=q:w=1.2:g=2',    // 空气感
    'acompressor=threshold=-16dB:ratio=3.2:attack=6:release=120:makeup=3',
    'alimiter=limit=0.92:level=disabled',
  ].join(','), '-ar', String(SR), '-ac', '2', dst]);
  return decode(dst);
}

const timeline = {};
let cursor = START0;
for (const c of cues) {
  const pcm = processVoice(c, TEMPO);
  const n = pcm.length / 2, start = Math.round(cursor * SR);
  for (let i = 0; i < n; i++) {
    const j = start + i;
    if (j >= 0 && j < N) { voiceL[j] += pcm[i * 2]; voiceR[j] += pcm[i * 2 + 1]; }
  }
  const d = n / SR;
  const subs = c.subs.map((s) => ({ text: s, w: s.replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, '').length }));
  const totalW = subs.reduce((a, b) => a + b.w, 0) || 1;
  let acc = cursor;
  const subTimes = subs.map((s) => {
    const len = (d * s.w) / totalW;
    const t = { text: s.text, start: +acc.toFixed(3), end: +(acc + len).toFixed(3) };
    acc += len;
    return t;
  });
  timeline[c.id] = { start: +cursor.toFixed(3), end: +(cursor + d).toFixed(3), subs: subTimes };
  console.log(`${c.id} ${timeline[c.id].start}-${timeline[c.id].end}s | ${subTimes.map((s) => `${s.text}@${s.start}`).join(' · ')}`);
  cursor += d + GAP;
}

// ---------- 2. 合成器 ----------
let seed = 1234567;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const noise = () => rnd() * 2 - 1;

class Biquad {
  constructor(type, f, q) { this.set(type, f, q); this.x1 = this.x2 = this.y1 = this.y2 = 0; }
  set(type, f, q) {
    const w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR;
    const cw = Math.cos(w), sw = Math.sin(w), alpha = sw / (2 * q);
    let b0, b1, b2;
    if (type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
    else if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
    else { b0 = alpha; b1 = 0; b2 = -alpha; }
    const a0 = 1 + alpha, a1 = -2 * cw, a2 = 1 - alpha;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  p(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

const mixL = new Float32Array(N), mixR = new Float32Array(N);
function add(buf, sec, gain = 1, pan = 0) {
  const s = Math.round(sec * SR);
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < buf.length; i++) {
    const j = s + i;
    if (j < 0 || j >= N) continue;
    mixL[j] += buf[i] * gl; mixR[j] += buf[i] * gr;
  }
}
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

function kick() {
  const len = Math.round(0.42 * SR), b = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = 118 * Math.exp(-t * 26) + 44;
    b[i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 7.5) + Math.exp(-t * 220) * noise() * 0.25;
  }
  return b;
}
function clap() {
  const len = Math.round(0.3 * SR), b = new Float32Array(len), bp = new Biquad('bp', 1900, 1.4);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    b[i] = bp.p(noise()) * Math.exp(-t * 26) * (1 + 0.6 * Math.exp(-((t - 0.012) ** 2) * 40000)) * 1.6;
  }
  return b;
}
function hat(open = false) {
  const len = Math.round((open ? 0.16 : 0.055) * SR), b = new Float32Array(len), hp = new Biquad('hp', 7500, 0.9);
  for (let i = 0; i < len; i++) b[i] = hp.p(noise()) * Math.exp(-(i / SR) * (open ? 24 : 78)) * 0.75;
  return b;
}
function whoosh(d, up = true) {
  const len = Math.round(d * SR), b = new Float32Array(len), bp = new Biquad('bp', up ? 300 : 3000, 1.1);
  for (let i = 0; i < len; i++) {
    const p = i / len;
    if (i % 64 === 0) bp.set('bp', up ? 260 + p * p * 5200 : 5200 - p * 4800, 1.1);
    b[i] = bp.p(noise()) * Math.pow(p, up ? 2.1 : 1.2) * (up ? (1 - p) * 2.4 + 0.2 : 1) * 0.9;
  }
  return b;
}
function boom() {
  const len = Math.round(0.9 * SR), b = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = 90 * Math.exp(-t * 8) + 34;
    b[i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 4.2) + Math.exp(-t * 60) * noise() * 0.15;
  }
  return b;
}
function ding() {
  const len = Math.round(2.2 * SR), b = new Float32Array(len);
  const parts = [[1568, 0.5], [2349, 0.32], [3136, 0.18], [4699, 0.1]];
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let s = 0;
    for (const [f, a] of parts) s += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t * (2.6 + f / 2600));
    b[i] = s * 0.55;
  }
  return b;
}
function bassNote(midi, d) {
  const len = Math.round(d * SR), b = new Float32Array(len), lp = new Biquad('lp', 400, 0.9);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    ph += NOTE(midi) / SR;
    if (i % 96 === 0) lp.set('lp', 260 + 700 * Math.exp(-t * 9), 1.1);
    b[i] = lp.p(2 * (ph % 1) - 1) * (Math.min(1, t * 90) * Math.exp(-t * 5.5) + 0.25 * Math.exp(-t * 2.2)) * 0.55;
  }
  return b;
}
function padChord(midis, d) {
  const len = Math.round(d * SR), b = new Float32Array(len), lp = new Biquad('lp', 1400, 0.7);
  const phs = midis.map(() => rnd());
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let s = 0;
    for (let k = 0; k < midis.length; k++) {
      const f = NOTE(midis[k]) * (1 + (k - midis.length / 2) * 0.0009);
      phs[k] += f / SR; s += (2 * (phs[k] % 1) - 1) * 0.32;
    }
    if (i % 128 === 0) lp.set('lp', 900 + 1500 * Math.sin(Math.PI * (t / d)), 0.8);
    b[i] = lp.p(s) * Math.min(1, t * 3) * Math.min(1, (d - t) * 3) * 0.3;
  }
  return b;
}
function pluck(midi, d = 0.2) {
  const len = Math.round(d * SR), b = new Float32Array(len), lp = new Biquad('lp', 3600, 1.2);
  let ph = 0;
  for (let i = 0; i < len; i++) { ph += NOTE(midi) / SR; b[i] = lp.p(((ph % 1) < 0.5 ? 1 : -1) * Math.exp(-(i / SR) * 26)) * 0.22; }
  return b;
}
function riser(d) {
  const len = Math.round(d * SR), b = new Float32Array(len), bp = new Biquad('bp', 500, 2.2);
  for (let i = 0; i < len; i++) {
    const p = i / len;
    if (i % 48 === 0) bp.set('bp', 380 * Math.pow(9, p), 2.0);
    b[i] = bp.p(noise()) * Math.pow(p, 2.2) * 1.1;
  }
  return b;
}

// ---------- 3. 编曲（8 小节 = 15.000s） ----------
const BEAT = 60 / BPM, BAR = BEAT * 4;
const K = kick(), CL = clap(), HC = hat(false), HO = hat(true);
const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
const roots = [33, 29, 24, 31];

for (let bar = 0; bar * BAR < DUR; bar++) {
  const t0 = bar * BAR, ch = chords[bar % 4], root = roots[bar % 4];
  add(padChord(ch, BAR + 0.1), t0, bar * BAR >= FINALE - 0.4 ? 1.15 : 0.85);
  if (t0 < FINALE) {
    for (let b = 0; b < 4; b++) {
      const tb = t0 + b * BEAT;
      if (tb < FINALE) add(K, tb, 1.0);
      if (b % 2 === 1 && tb < FINALE) add(CL, tb, 0.55, 0.05);
    }
    for (let s = 0; s < 16; s++) {
      const th = t0 + s * (BEAT / 4);
      if (th >= FINALE) break;
      if (s % 4 === 2) add(HO, th, 0.3, 0.2);
      else if (s % 2 === 0) add(HC, th, 0.18, -0.15);
      else add(HC, th, 0.1, 0.25);
    }
    for (let e = 0; e < 8; e++) {
      const tb = t0 + e * (BEAT / 2);
      if (tb >= FINALE) break;
      add(bassNote(root + (e % 4 === 3 ? 12 : 0), BEAT * 0.45), tb, 0.8);
    }
    const arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 24];
    for (let s = 0; s < 16; s++) {
      const ta = t0 + s * (BEAT / 4);
      if (ta >= FINALE) break;
      if (s % 2 === 1) add(pluck(arp[s % 4]), ta, 0.55, s % 4 === 0 ? -0.4 : 0.4);
    }
  } else {
    const arp = [ch[0] + 24, ch[1] + 24, ch[2] + 24, ch[2] + 36];
    for (let s = 0; s < 8; s++) add(pluck(arp[s % 4], 0.5), t0 + s * (BEAT / 2), 0.22, s % 2 ? 0.5 : -0.5);
  }
}

// ---------- 4. 音效：跟着时间轴走，不手填 ----------
add(boom(), 0.02, 1.0);
for (const c of cues) if (c.id !== 'c1') add(whoosh(0.45, true), timeline[c.id].start - 0.18, 0.42, 0.1);
add(riser(1.15), FINALE - 1.15, 0.9);
add(ding(), FINALE, 1.0);
add(boom(), FINALE, 0.55);
add(whoosh(0.6, false), FINALE - 0.1, 0.5);

// ---------- 5. 侧链 + 母带 ----------
const env = new Float32Array(N);
{
  let e = 0;
  for (let i = 0; i < N; i++) {
    const a = Math.max(Math.abs(voiceL[i]), Math.abs(voiceR[i]));
    e = a > e ? e + (a - e) * 0.15 : e + (a - e) * 0.0016;
    env[i] = e;
  }
  let e2 = 0;
  for (let i = N - 1; i >= 0; i--) { e2 += (env[i] - e2) * 0.0009; env[i] = Math.max(env[i], e2); }
}
const outL = new Float32Array(N), outR = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const duck = 1 - Math.min(0.72, (env[i] / 0.2) * 0.72);
  const fo = i > N - SR * 0.35 ? (N - i) / (SR * 0.35) : 1;
  const fi = i < SR * 0.05 ? i / (SR * 0.05) : 1;
  outL[i] = (voiceL[i] + mixL[i] * 0.42 * duck) * fo * fi;
  outR[i] = (voiceR[i] + mixR[i] * 0.42 * duck) * fo * fi;
}
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
const g = 0.92 / (peak || 1);
const raw = Buffer.alloc(N * 8);
for (let i = 0; i < N; i++) {
  raw.writeFloatLE(Math.tanh(outL[i] * g * 1.05) * 0.95, i * 8);
  raw.writeFloatLE(Math.tanh(outR[i] * g * 1.05) * 0.95, i * 8 + 4);
}
spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', '-',
  '-c:a', 'pcm_s16le', 'build/mix.wav'], { input: raw });
console.log(`peak before norm ${peak.toFixed(3)} → build/mix.wav`);

fs.writeFileSync('build/timeline.json', JSON.stringify({
  fps: 30, duration: DUR, tempo: TEMPO, pitch: PITCH, finale: FINALE,
  cues: timeline,
  subs: Object.values(timeline).flatMap((c) => c.subs),
}, null, 1));
console.log('wrote build/timeline.json（渲染必须用它对齐动画时刻）');
