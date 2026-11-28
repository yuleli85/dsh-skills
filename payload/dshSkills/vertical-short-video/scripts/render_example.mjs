// ===== 示例实现：15s / 1080x1920「Agent 是什么」（可直接跑，也是改片模板）=====
// 用法:
//   node render_example.mjs --png 5.5 build/p.png    单帧预览（改稿主力，约 1s）
//   node render_example.mjs                          450 帧 → build/video_silent.mp4（约 25s）
// 前置: npm.cmd i @napi-rs/canvas  +  build/timeline.json（由 audio.mjs 生成）
//
// 改片清单:
//   1) 文案与分句        → gen_cues.mjs 顶部 CUES
//   2) 场景时间点        → 文件里的 T_STEP / 4.4 / 12.0 等必须与 build/timeline.json 对齐（改文案后重算）
//   3) 画面内容          → 只改 scene1 / scene2 / scene3；保留 drawBackground / applyCamera / drawHUD / drawSubtitles
//   4) 配色与字号        → 顶部常量（CY / BLUE / RED / AMBER / WHITE）与 references/storyboard-template.md
//   5) 节奏              → CUTS 数组 = 切点（镜头冲击 + 转场闪光都读它），必须 ≥ 每 3s 一个
// =====================================================================
// Render 15s 1080x1920 @30fps frame-by-frame to H.264.
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const W = 1080, H = 1920, FPS = 30, DUR = 15, NF = DUR * FPS;
const TL = JSON.parse(fs.readFileSync('build/timeline.json', 'utf8'));

GlobalFonts.registerFromPath('C:/Windows/Fonts/msyhbd.ttc', 'YHB');
GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc', 'YH');
GlobalFonts.registerFromPath('C:/Windows/Fonts/ariblk.ttf', 'AB');
GlobalFonts.registerFromPath('C:/Windows/Fonts/consola.ttf', 'MONO');

const CY = '#00E5FF';
const CY_RGB = '0,229,255';
const BLUE = '#2D7BFF';
const VIO = '#8A5CFF';
const RED = '#FF3B6B';
const AMBER = '#FFC24D';
const WHITE = '#FFFFFF';
const INK = '#03060F';

// ---------------------------------------------------------------- helpers
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutBack = (t) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);
const fract = (x) => x - Math.floor(x);
const D2R = Math.PI / 180;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

const glowCache = new Map();
function glowSprite(rgb) {
  if (glowCache.has(rgb)) return glowCache.get(rgb);
  const s = 256, c = createCanvas(s, s), g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, `rgba(${rgb},1)`);
  grd.addColorStop(0.28, `rgba(${rgb},0.55)`);
  grd.addColorStop(0.62, `rgba(${rgb},0.14)`);
  grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  glowCache.set(rgb, c);
  return c;
}
function glow(ctx, x, y, r, rgb, a = 1) {
  if (a <= 0.002 || r <= 0) return;
  ctx.globalAlpha = clamp(a);
  ctx.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

function txt(ctx, str, x, y, o = {}) {
  const size = o.size || 48;
  ctx.font = `${o.weight || 'bold'} ${size}px ${o.family || 'YHB'}`;
  ctx.textAlign = o.align || 'center';
  ctx.textBaseline = o.baseline || 'middle';
  if (o.alpha !== undefined) ctx.globalAlpha = clamp(o.alpha);
  if (o.glow) { ctx.shadowColor = o.glowColor || `rgba(${CY_RGB},0.85)`; ctx.shadowBlur = o.glow; }
  if (o.stroke) {
    ctx.lineWidth = o.stroke; ctx.strokeStyle = o.strokeColor || INK;
    ctx.lineJoin = 'round'; ctx.miterLimit = 2;
    ctx.strokeText(str, x, y);
  }
  if (o.grad) {
    const g = ctx.createLinearGradient(x - size * 2, y - size * 0.7, x + size * 2, y + size * 0.7);
    o.grad.forEach(([p, c]) => g.addColorStop(p, c));
    ctx.fillStyle = g;
  } else ctx.fillStyle = o.fill || WHITE;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- static data
const rnd = mulberry32(20261111);
const NODES = Array.from({ length: 34 }, () => ({ x: rnd() * W, y: rnd() * H, r: 1.2 + rnd() * 2.6, ph: rnd() * 6.28, sp: 4 + rnd() * 10 }));
const DUST = Array.from({ length: 110 }, () => ({ x: rnd() * W, y: rnd() * H, s: 0.6 + rnd() * 1.8, v: 8 + rnd() * 26, a: 0.10 + rnd() * 0.5, ph: rnd() * 6.28 }));
const BANDS = [
  { y: 340, dir: -1, sp: 88, a: 0.30, size: 20 },
  { y: 1310, dir: 1, sp: 62, a: 0.20, size: 18 },
  { y: 1640, dir: 1, sp: 110, a: 0.12, size: 16 },
];
const GLYPHS = '01{}<>[]/*+=-#%$&|:.'.split('');
function glyphRow(seed) { const r = mulberry32(seed); return Array.from({ length: 140 }, () => GLYPHS[Math.floor(r() * GLYPHS.length)]); }
const ROWS = BANDS.map((_, i) => glyphRow(900 + i * 17));

// ---------------------------------------------------------------- background
function drawBackground(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 260, H);
  g.addColorStop(0, '#04091A');
  g.addColorStop(0.42, '#061229');
  g.addColorStop(0.78, '#040B1C');
  g.addColorStop(1, '#02050E');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // ambient glows
  glow(ctx, 880 + Math.sin(t * 0.5) * 30, 260, 620, '20,70,190', 0.55);
  glow(ctx, 160, 1500 + Math.cos(t * 0.4) * 40, 620, '90,60,220', 0.35);
  glow(ctx, 540, 900, 700, '0,120,200', 0.16);

  // grid
  ctx.save();
  ctx.strokeStyle = `rgba(${CY_RGB},0.055)`;
  ctx.lineWidth = 1;
  const off = (t * 16) % 120;
  ctx.beginPath();
  for (let x = -120 + off; x < W + 120; x += 120) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = -120 + off; y < H + 120; y += 120) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  ctx.restore();

  // neural net
  ctx.save();
  for (let i = 0; i < NODES.length; i++) {
    const a = NODES[i];
    const ax = a.x + Math.sin(t * 0.45 + a.ph) * 16;
    const ay = a.y + Math.cos(t * 0.38 + a.ph) * 20;
    for (let j = i + 1; j < NODES.length; j++) {
      const b = NODES[j];
      const bx = b.x + Math.sin(t * 0.45 + b.ph) * 16;
      const by = b.y + Math.cos(t * 0.38 + b.ph) * 20;
      const d = Math.hypot(ax - bx, ay - by);
      if (d < 250) {
        const al = (1 - d / 250) * 0.30 * (0.45 + 0.55 * Math.sin(t * 1.6 + i + j) ** 2);
        ctx.strokeStyle = `rgba(${CY_RGB},${al.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
    }
    const pulse = 0.45 + 0.55 * Math.sin(t * 2.1 + a.ph) ** 2;
    glow(ctx, ax, ay, a.r * 9, CY_RGB, 0.20 * pulse);
    ctx.fillStyle = `rgba(180,245,255,${0.35 + 0.4 * pulse})`;
    ctx.beginPath(); ctx.arc(ax, ay, a.r, 0, 6.2832); ctx.fill();
  }
  ctx.restore();

  // flowing code bands
  BANDS.forEach((b, bi) => {
    const row = ROWS[bi];
    const step = b.size * 1.42;
    const shift = fract((t * b.sp) / (step * row.length)) * step * row.length;
    ctx.save();
    ctx.font = `${b.size}px MONO`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let k = 0; k < row.length; k++) {
      let x = k * step + shift * b.dir;
      x = ((x % (step * row.length)) + step * row.length) % (step * row.length) - step * 4;
      const fade = Math.sin(clamp((x + 100) / W) * Math.PI);
      ctx.fillStyle = `rgba(${CY_RGB},${(b.a * fade * 0.5).toFixed(3)})`;
      ctx.fillText(row[k], x, b.y + Math.sin(k * 0.7 + t * 2) * 2);
    }
    ctx.restore();
  });

  // dust
  for (const d of DUST) {
    const y = (d.y - t * d.v) % H;
    const yy = y < 0 ? y + H : y;
    ctx.fillStyle = `rgba(150,235,255,${(d.a * 0.5).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(d.x + Math.sin(t + d.ph) * 6, yy, d.s, 0, 6.2832); ctx.fill();
  }

  // vignette
  const vg = ctx.createRadialGradient(540, 960, 380, 540, 960, 1180);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.66)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- camera
const CUTS = [0.0, 3.1, 4.4, 9.2, 10.37, 12.0, 13.35, 14.05];
function applyCamera(ctx, t) {
  let s = 1, dx = 0, dy = 0;
  for (const c of CUTS) {
    const p = t - c;
    if (p >= 0 && p < 0.42) {
      const e = Math.exp(-p * 11);
      s += 0.055 * e;
      dy += -6 * e;
    }
  }
  s *= 1 + 0.010 * Math.sin(t * 0.8);
  ctx.translate(540, 960);
  ctx.scale(s, s);
  ctx.translate(-540 + dx, -960 + dy);
}

// ---------------------------------------------------------------- robot
function drawRobot(ctx, x, y, sc, t, opts = {}) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 2.6) * 5);
  ctx.scale(sc, sc);
  const arm = Math.sin(t * 6.2) * 0.5;
  const arm2 = Math.sin(t * 6.2 + 2.2) * 0.5;

  // thrusters
  for (const sx of [-52, 52]) {
    const fl = 0.6 + 0.4 * Math.sin(t * 18 + sx);
    glow(ctx, sx, 196, 46 * fl, CY_RGB, 0.5);
    const tg = ctx.createLinearGradient(sx, 170, sx, 250);
    tg.addColorStop(0, `rgba(${CY_RGB},0.85)`);
    tg.addColorStop(1, `rgba(${CY_RGB},0)`);
    ctx.fillStyle = tg;
    ctx.beginPath(); ctx.moveTo(sx - 13, 172); ctx.lineTo(sx + 13, 172); ctx.lineTo(sx, 250 + 14 * fl); ctx.closePath(); ctx.fill();
  }

  // arms
  ctx.strokeStyle = 'rgba(120,220,255,0.85)';
  ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-76, -30); ctx.lineTo(-124 + arm * 26, 34 + arm * 24); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(76, -30); ctx.lineTo(128 + arm2 * 22, 26 + arm2 * 30); ctx.stroke();
  // wrench in right hand
  ctx.save();
  ctx.translate(128 + arm2 * 22, 26 + arm2 * 30);
  ctx.rotate(arm2 * 0.6 + Math.sin(t * 6.2) * 0.35);
  ctx.fillStyle = '#9FDBF0';
  rr(ctx, -9, -6, 74, 13, 5); ctx.fill();
  ctx.beginPath(); ctx.arc(70, 0, 19, 0.6, 5.7); ctx.lineWidth = 13; ctx.strokeStyle = '#9FDBF0'; ctx.stroke();
  ctx.restore();

  // body
  const bg = ctx.createLinearGradient(0, -70, 0, 130);
  bg.addColorStop(0, '#122c50'); bg.addColorStop(1, '#081424');
  ctx.fillStyle = bg;
  rr(ctx, -82, -72, 164, 210, 34); ctx.fill();
  ctx.strokeStyle = `rgba(${CY_RGB},0.55)`; ctx.lineWidth = 3; ctx.stroke();

  // chest panel waveform
  ctx.fillStyle = 'rgba(0,229,255,0.10)';
  rr(ctx, -50, -34, 100, 62, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(0,229,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const px = -46 + i * 3.9;
    const py = -3 + Math.sin(i * 0.9 + t * 8) * 16 * Math.sin((i / 24) * Math.PI);
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.strokeStyle = CY; ctx.lineWidth = 3; ctx.shadowColor = CY; ctx.shadowBlur = 12; ctx.stroke(); ctx.shadowBlur = 0;

  // head
  const hg = ctx.createLinearGradient(0, -210, 0, -60);
  hg.addColorStop(0, '#16375f'); hg.addColorStop(1, '#0a1a30');
  ctx.fillStyle = hg;
  rr(ctx, -74, -208, 148, 130, 34); ctx.fill();
  ctx.strokeStyle = `rgba(${CY_RGB},0.65)`; ctx.lineWidth = 3.5; ctx.stroke();

  // visor
  const vg2 = ctx.createLinearGradient(-56, -186, 56, -120);
  vg2.addColorStop(0, 'rgba(0,229,255,0.30)');
  vg2.addColorStop(1, 'rgba(20,80,160,0.22)');
  ctx.fillStyle = vg2;
  rr(ctx, -56, -184, 112, 78, 24); ctx.fill();
  ctx.strokeStyle = 'rgba(120,240,255,0.5)'; ctx.lineWidth = 2; ctx.stroke();

  // eyes
  const blink = Math.sin(t * 1.7) > 0.985 ? 0.15 : 1;
  for (const ex of [-27, 27]) {
    glow(ctx, ex, -146, 26, CY_RGB, 0.55);
    ctx.fillStyle = '#EAFEFF';
    ctx.beginPath(); ctx.ellipse(ex, -146, 8, 14 * blink, 0, 0, 6.2832); ctx.fill();
  }
  // antenna
  ctx.strokeStyle = 'rgba(140,225,255,0.8)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(0, -208); ctx.lineTo(0, -252); ctx.stroke();
  const ap = 0.55 + 0.45 * Math.sin(t * 5);
  glow(ctx, 0, -260, 30 * ap + 12, CY_RGB, 0.75);
  ctx.fillStyle = '#CFFAFF';
  ctx.beginPath(); ctx.arc(0, -260, 8, 0, 6.2832); ctx.fill();

  // ear pods
  for (const sx of [-84, 84]) {
    ctx.fillStyle = '#0d2138';
    rr(ctx, sx - 10, -166, 20, 46, 8); ctx.fill();
    ctx.strokeStyle = `rgba(${CY_RGB},0.5)`; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}

function sparks(ctx, x, y, t, n = 10, spread = 120, color = CY_RGB) {
  for (let i = 0; i < n; i++) {
    const ph = i * 1.37;
    const life = fract(t * 1.6 + i * 0.31);
    const ang = (i * 2.399 + t * 0.6) % 6.2832;
    const dist = 20 + life * spread;
    const px = x + Math.cos(ang) * dist;
    const py = y + Math.sin(ang) * dist * 0.75;
    const a = (1 - life) * 0.9;
    glow(ctx, px, py, 8 + 8 * (1 - life), color, a * 0.8);
    ctx.fillStyle = `rgba(220,250,255,${a.toFixed(3)})`;
    ctx.beginPath(); ctx.arc(px, py, 2.4, 0, 6.2832); ctx.fill();
  }
}

// ---------------------------------------------------------------- HUD
function drawHUD(ctx, t) {
  // top tag
  const barW = 6 + 220 * easeOut(seg(t, 0.1, 0.7));
  ctx.fillStyle = CY;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(64, 96, 4, 44);
  ctx.globalAlpha = 1;
  txt(ctx, 'AGENT 是什么', 84, 118, { size: 34, family: 'YHB', fill: '#EAF6FF', glow: 10, align: 'left' });
  txt(ctx, '科技知识 · 01', 84, 162, { size: 22, family: 'YH', weight: 'normal', fill: `rgba(${CY_RGB},0.72)`, align: 'left' });

  // top-right chip
  ctx.strokeStyle = 'rgba(0,229,255,0.35)'; ctx.lineWidth = 2;
  rr(ctx, 900, 96, 116, 44, 22); ctx.stroke();
  txt(ctx, '15s', 940, 119, { size: 26, family: 'AB', fill: '#BFEFFF' });
  ctx.fillStyle = CY; ctx.beginPath(); ctx.arc(975, 118, 5, 0, 6.2832); ctx.fill();

  // progress
  const px0 = 64, px1 = W - 64, py = 1832;
  const parts = [[0, 3.1], [3.1, 12.0], [12.0, 15.0]];
  ctx.strokeStyle = 'rgba(255,255,255,0.065)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  parts.forEach(([a, b], i) => {
    const x0 = px0 + (px1 - px0) * (a / DUR) + i * 6;
    const x1 = px0 + (px1 - px0) * (b / DUR) - i * 6;
    ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x1, py); ctx.stroke();
    const fillTo = clamp(t, a, b);
    if (fillTo > a) {
      const g = ctx.createLinearGradient(x0, py, x1, py);
      g.addColorStop(0, `rgba(${CY_RGB},0.9)`); g.addColorStop(1, 'rgba(45,123,255,0.9)');
      ctx.strokeStyle = g; ctx.lineWidth = 5;
      ctx.shadowColor = CY; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x0 + (x1 - x0) * ((fillTo - a) / (b - a)), py); ctx.stroke();
      ctx.shadowBlur = 0;
    }
  });
  txt(ctx, '决策 · 执行 · 自主循环', W / 2, 1878, { size: 24, family: 'YH', weight: 'normal', fill: 'rgba(180,220,255,0.42)' });
}

// ---------------------------------------------------------------- subtitles
const SUBS = TL.subs.map((s, i) => ({ ...s, i }));
const KW = ['Agent', 'Chat', '理解目标', '拆步骤', '调工具', '看结果', '再决策', '闭环', '循环', '自主', '用错工具', '一次问答'];
const BIG = new Set(['理解目标', '拆步骤', '调工具', '看结果', '再决策', '闭环干活才叫 Agent']);

function tokenize(text) {
  const out = [];
  let rest = text;
  while (rest.length) {
    let hit = null;
    for (const k of KW) if (rest.startsWith(k) && (!hit || k.length > hit.length)) hit = k;
    if (hit) { out.push({ t: hit, hl: true }); rest = rest.slice(hit.length); }
    else { out.push({ t: rest[0], hl: false }); rest = rest.slice(1); }
  }
  return out;
}

function drawSubtitles(ctx, t) {
  for (const s of SUBS) {
    const a = seg(t, s.start - 0.03, s.start + 0.11);
    const out = seg(t, s.end - 0.05, s.end + 0.03);
    if (a <= 0 || out >= 1) continue;
    const alpha = a * (1 - out);
    const big = BIG.has(s.text);
    const base = big ? 74 : 54;
    const y = big ? 1662 : 1688;
    const toks = tokenize(s.text);
    let total = 0;
    const ws = toks.map((k) => {
      const size = k.hl ? base * 1.1 : base;
      ctx.font = `bold ${size}px YHB`;
      const w = ctx.measureText(k.t).width + (k.hl ? 6 : 0);
      total += w;
      return w;
    });
    const pop = lerp(1.22, 1, easeOutBack(a));
    ctx.save();
    ctx.translate(540, y);
    ctx.scale(pop, pop);
    ctx.translate(-540, -y);
    let x = 540 - total / 2;
    toks.forEach((k, i) => {
      const size = k.hl ? base * 1.1 : base;
      ctx.font = `bold ${size}px YHB`;
      if (big && k.hl) {
        glow(ctx, x + ws[i] / 2, y, ws[i] * 0.85, CY_RGB, 0.14 * alpha);
      }
      txt(ctx, k.t, x, y, {
        size, align: 'left', alpha,
        fill: k.hl ? CY : WHITE,
        stroke: big ? 10 : 9,
        strokeColor: '#04060D',
        glow: k.hl ? 11 : 0,
        glowColor: `rgba(${CY_RGB},0.95)`,
      });
      x += ws[i];
    });
    ctx.restore();

    // underline for big terms
    if (big) {
      ctx.globalAlpha = alpha * 0.85;
      const lw = total * 0.62;
      const g = ctx.createLinearGradient(540 - lw / 2, 0, 540 + lw / 2, 0);
      g.addColorStop(0, `rgba(${CY_RGB},0)`); g.addColorStop(0.5, CY); g.addColorStop(1, `rgba(${CY_RGB},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(540 - lw / 2, y + base * 0.62, lw, 3);
      ctx.globalAlpha = 1;
    }
  }
}

// ================================================================ SCENE 1
function scene1(ctx, t) {
  const inL = easeOutQuint(seg(t, 0.02, 0.34));
  const inR = easeOutQuint(seg(t, 0.06, 0.38));
  const lx = lerp(-540, 0, inL);
  const rx = lerp(540, 0, inR);
  const focusL = t > 1.95 ? 1 + 0.05 * Math.sin(clamp((t - 1.95) / 0.2, 0, 1) * Math.PI) : 1;
  const focusR = 1 + 0.03 * Math.sin(t * 3);

  // panel frames
  const panels = [
    { x: 36 + lx, y: 292, w: 484, h: 890, color: '255,59,107', sc: focusL, tag: 'CHAT · 大模型' },
    { x: 560 + rx, y: 292, w: 484, h: 890, color: CY_RGB, sc: focusR, tag: 'AGENT · 智能体' },
  ];
  for (const p of panels) {
    if (p.x > W || p.x + p.w < 0) continue;
    ctx.save();
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    ctx.translate(cx, cy); ctx.scale(p.sc, p.sc); ctx.translate(-cx, -cy);
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, `rgba(${p.color},0.13)`);
    g.addColorStop(0.5, `rgba(${p.color},0.05)`);
    g.addColorStop(1, `rgba(${p.color},0.02)`);
    ctx.fillStyle = g;
    rr(ctx, p.x, p.y, p.w, p.h, 28); ctx.fill();
    ctx.strokeStyle = `rgba(${p.color},0.55)`; ctx.lineWidth = 2.5;
    rr(ctx, p.x, p.y, p.w, p.h, 28); ctx.stroke();
    // corner brackets
    const bl = 46;
    ctx.strokeStyle = `rgba(${p.color},0.95)`; ctx.lineWidth = 5;
    for (const [ox, oy, sx, sy] of [[0, 0, 1, 1], [1, 0, -1, 1], [0, 1, 1, -1], [1, 1, -1, -1]]) {
      const x0 = p.x + ox * p.w, y0 = p.y + oy * p.h;
      ctx.beginPath(); ctx.moveTo(x0, y0 + sy * bl); ctx.lineTo(x0, y0); ctx.lineTo(x0 + sx * bl, y0); ctx.stroke();
    }
    txt(ctx, p.tag, p.x + 28, p.y + 46, { size: 26, family: 'YHB', align: 'left', fill: `rgba(${p.color},0.95)` });
    ctx.restore();
  }

  // divider
  const dh = 940 * easeOut(seg(t, 0.12, 0.5));
  const dg = ctx.createLinearGradient(0, 960 - dh / 2, 0, 960 + dh / 2);
  dg.addColorStop(0, `rgba(${CY_RGB},0)`);
  dg.addColorStop(0.5, `rgba(${CY_RGB},0.95)`);
  dg.addColorStop(1, `rgba(${CY_RGB},0)`);
  ctx.fillStyle = dg; ctx.fillRect(538, 960 - dh / 2, 4, dh);
  if (dh > 400) {
    glow(ctx, 540, 700, 90, CY_RGB, 0.45);
    ctx.fillStyle = '#061021';
    ctx.beginPath(); ctx.arc(540, 700, 46, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = CY; ctx.lineWidth = 3; ctx.stroke();
    txt(ctx, 'VS', 540, 702, { size: 30, family: 'AB', fill: CY, glow: 14 });
  }

  // left: talking bubble
  {
    const bx = 278 + lx, by = 620;
    const mouth = 9 + 26 * Math.abs(Math.sin(t * 8.5)) * (0.55 + 0.45 * Math.sin(t * 3.2));
    ctx.save();
    glow(ctx, bx, by + 20, 240, '255,59,107', 0.20);
    const g = ctx.createLinearGradient(bx - 180, by - 140, bx + 180, by + 140);
    g.addColorStop(0, 'rgba(255,255,255,0.13)');
    g.addColorStop(1, 'rgba(255,255,255,0.04)');
    ctx.fillStyle = g;
    rr(ctx, bx - 190, by - 150, 380, 300, 42); ctx.fill();
    ctx.strokeStyle = 'rgba(255,120,150,0.7)'; ctx.lineWidth = 3;
    rr(ctx, bx - 190, by - 150, 380, 300, 42); ctx.stroke();
    // tail
    ctx.beginPath(); ctx.moveTo(bx - 120, by + 148); ctx.lineTo(bx - 150, by + 215); ctx.lineTo(bx - 56, by + 150); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
    // face
    for (const ex of [-52, 52]) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(bx + ex, by - 62, 13, 0, 6.2832); ctx.fill();
    }
    // mouth (the "only talks" gag)
    ctx.fillStyle = 'rgba(28,6,14,0.92)';
    ctx.beginPath(); ctx.ellipse(bx, by + 30, 58, mouth, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(255,59,107,0.95)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.ellipse(bx, by + 30, 58, mouth, 0, 0, 6.2832); ctx.clip();
    ctx.fillStyle = 'rgba(255,90,130,0.9)';
    ctx.beginPath(); ctx.ellipse(bx, by + 30 + mouth * 0.62, 44, mouth * 0.55, 0, 0, 6.2832); ctx.fill();
    ctx.restore();
    ctx.restore();

    // typing dots
    for (let i = 0; i < 3; i++) {
      const p = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 5 - i * 0.9));
      ctx.globalAlpha = p;
      ctx.fillStyle = 'rgba(255,150,175,0.95)';
      ctx.beginPath(); ctx.arc(bx - 40 + i * 40, 880, 10, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 1;
    }
    txt(ctx, '只会回答', 278 + lx, 968, { size: 40, fill: 'rgba(255,190,205,0.95)', glow: 12, glowColor: 'rgba(255,59,107,0.6)' });
    txt(ctx, '不会动手', 278 + lx, 1024, { size: 30, family: 'YH', weight: 'normal', fill: 'rgba(255,255,255,0.45)' });
  }

  // right: working robot
  {
    const rx2 = 782 + rx;
    glow(ctx, rx2, 700, 300, CY_RGB, 0.24);
    drawRobot(ctx, rx2, 640, 0.92, t);
    sparks(ctx, rx2 + 150, 690, t, 12, 130, CY_RGB);
    // checklist
    const items = ['读需求', '拆任务', '调工具'];
    items.forEach((it, i) => {
      const appear = seg(t, 0.7 + i * 0.35, 1.0 + i * 0.35);
      if (appear <= 0) return;
      const yy = 900 + i * 62;
      ctx.globalAlpha = appear;
      ctx.strokeStyle = `rgba(${CY_RGB},0.75)`; ctx.lineWidth = 2;
      rr(ctx, rx2 - 170, yy - 22, 340, 46, 12); ctx.stroke();
      txt(ctx, it, rx2 - 150, yy, { size: 24, family: 'YH', weight: 'normal', align: 'left', fill: 'rgba(210,245,255,0.9)' });
      const tick = seg(t, 1.05 + i * 0.35, 1.2 + i * 0.35);
      if (tick > 0) {
        ctx.strokeStyle = CY; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(rx2 + 118, yy - 2); ctx.lineTo(rx2 + 128, yy + 9); ctx.lineTo(rx2 + 150, yy - 14);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
    txt(ctx, '自己动手干', 782 + rx, 1120, { size: 40, fill: CY, glow: 16 });
  }

  // headline slam
  const hs = seg(t, 0.62, 0.92);
  if (hs > 0) {
    const sc = lerp(1.55, 1, easeOutBack(hs));
    const al = seg(t, 0.6, 0.72);
    ctx.save();
    ctx.translate(540, 1400); ctx.scale(sc, sc); ctx.translate(-540, -1400);
    // backdrop bar
    ctx.globalAlpha = al * 0.55;
    const bg2 = ctx.createLinearGradient(80, 0, 1000, 0);
    bg2.addColorStop(0, 'rgba(0,229,255,0)');
    bg2.addColorStop(0.5, 'rgba(0,229,255,0.20)');
    bg2.addColorStop(1, 'rgba(0,229,255,0)');
    ctx.fillStyle = bg2; ctx.fillRect(70, 1310, 940, 168);
    ctx.globalAlpha = 1;

    // line 1
    ctx.globalAlpha = al;
    const t1 = '大模型和', t2 = 'Agent';
    ctx.font = 'bold 92px YHB';
    const w1 = ctx.measureText(t1).width;
    ctx.font = 'bold 96px AB';
    const w2 = ctx.measureText(t2).width;
    const tot = w1 + w2 + 10;
    let x = 540 - tot / 2;
    txt(ctx, t1, x, 1345, { size: 92, align: 'left', fill: WHITE, stroke: 12, alpha: al, glow: 18, glowColor: 'rgba(0,0,0,0.6)' });
    x += w1 + 10;
    glow(ctx, x + w2 / 2, 1345, 150, CY_RGB, 0.5 * al);
    txt(ctx, t2, x, 1342, { size: 100, family: 'AB', align: 'left', fill: CY, stroke: 12, alpha: al, glow: 26 });
    // line 2
    txt(ctx, '差的不只是一个名字。', 540, 1470, { size: 74, fill: WHITE, stroke: 11, alpha: al, glow: 16, glowColor: 'rgba(0,229,255,0.4)' });
    ctx.globalAlpha = 1;
    ctx.restore();

    // impact ring
    if (hs < 1) {
      const p = seg(t, 0.62, 1.0);
      ctx.strokeStyle = `rgba(${CY_RGB},${(1 - p) * 0.6})`;
      ctx.lineWidth = 4 + 8 * (1 - p);
      ctx.beginPath(); ctx.arc(540, 1400, 120 + 420 * easeOut(p), 0, 6.2832); ctx.stroke();
    }
  }
}

// ================================================================ SCENE 2 (loop)
const NODE_ANG = [-90, -18, 54, 126, 198];
const TERMS = ['理解目标', '拆步骤', '调工具', '看结果', '再决策'];
const T_STEP = [4.4, 5.236, 5.864, 6.491, 7.118];
const EXPLAIN = [
  '把「要什么」翻译成明确目标',
  '大任务切成能执行的小步',
  '搜索、代码、接口，该用就用',
  '检查输出，错了立刻纠正',
  '带着新信息，继续下一轮',
];

function ringGeom(t) {
  let cx = 540, cy = 790, r = 335;
  if (t >= 9.2) {
    const p = easeInOut(seg(t, 9.2, 9.46));
    cy = lerp(790, 520, p);
    r = lerp(335, 195, p);
  }
  if (t >= 10.37) {
    const p = easeInOut(seg(t, 10.37, 10.98));
    cy = lerp(520, 660, p);
    r = lerp(195, 120, p);
  }
  return { cx, cy, r };
}

function drawArrowHead(ctx, x, y, ang, size, alpha, color = CY) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.shadowColor = color; ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.moveTo(size, 0); ctx.lineTo(-size * 0.7, size * 0.8); ctx.lineTo(-size * 0.35, 0); ctx.lineTo(-size * 0.7, -size * 0.8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawStepper(ctx, t, cx, y, active, alphaAll) {
  const n = 5, w = 186, gap = 9;
  const x0 = cx - (n * w + (n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (w + gap);
    const tNode = i === 0 ? 4.4 : T_STEP[i];
    const isActive = i === active;
    const passed = t > tNode + 0.15 && i < active;
    const appear = easeOut(seg(t, 3.95 + i * 0.05, 4.2 + i * 0.05));
    if (appear <= 0) continue;
    ctx.save();
    ctx.globalAlpha = appear * alphaAll;
    ctx.translate(0, (1 - appear) * 18);
    if (isActive) {
      glow(ctx, x + w / 2, y + 28, 130, CY_RGB, 0.45);
      const g = ctx.createLinearGradient(x, y, x + w, y + 56);
      g.addColorStop(0, 'rgba(0,229,255,0.30)');
      g.addColorStop(1, 'rgba(0,229,255,0.10)');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = passed ? 'rgba(0,229,255,0.06)' : 'rgba(4,14,28,0.75)';
    }
    rr(ctx, x, y, w, 56, 14); ctx.fill();
    ctx.strokeStyle = isActive ? CY : passed ? 'rgba(0,229,255,0.55)' : 'rgba(0,229,255,0.20)';
    ctx.lineWidth = isActive ? 2.6 : 1.6;
    rr(ctx, x, y, w, 56, 14); ctx.stroke();
    txt(ctx, TERMS[i], x + w / 2, y + 29, {
      size: 27, fill: isActive ? '#FFFFFF' : passed ? 'rgba(205,245,255,0.85)' : 'rgba(170,205,230,0.42)',
      glow: isActive ? 14 : 0,
    });
    ctx.restore();
  }
}

function scene2(ctx, t) {
  const { cx, cy, r } = ringGeom(t);
  const assemble = easeOut(seg(t, 3.08, 3.5));
  const shrinkToIcon = seg(t, 10.37, 10.98);

  // top section label
  if (t > 3.15) {
    const a = seg(t, 3.18, 3.55) * (1 - seg(t, 10.2, 10.5));
    ctx.globalAlpha = a;
    ctx.strokeStyle = 'rgba(0,229,255,0.25)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(200, 268); ctx.lineTo(880, 268); ctx.stroke();
    txt(ctx, 'AUTONOMOUS  LOOP', 540, 236, { size: 24, family: 'MONO', fill: 'rgba(0,229,255,0.55)' });
    ctx.globalAlpha = 1;
  }

  // "?" morph at the very start
  if (t < 3.9) {
    const q = 1 - seg(t, 3.06, 3.42);
    if (q > 0) {
      ctx.globalAlpha = q;
      txt(ctx, '?', cx, cy, { size: 240 * (0.8 + 0.4 * (1 - q)), family: 'AB', fill: 'rgba(255,255,255,0.10)', stroke: 6, strokeColor: 'rgba(0,229,255,0.35)' });
      ctx.globalAlpha = 1;
    }
  }

  // opening beat: "not a Q&A"
  if (t > 3.06 && t < 4.05) {
    const a = seg(t, 3.06, 3.26) * (1 - seg(t, 3.78, 3.98));
    const sc = lerp(1.3, 1, easeOutBack(seg(t, 3.06, 3.36)));
    ctx.globalAlpha = a;
    ctx.save();
    ctx.translate(540, 1180); ctx.scale(sc, sc); ctx.translate(-540, -1180);
    txt(ctx, '不是一次问答', 540, 1170, { size: 68, fill: WHITE, stroke: 11, glow: 22 });
    txt(ctx, '而是一个自主循环', 540, 1250, { size: 34, family: 'YH', weight: 'normal', fill: `rgba(${CY_RGB},0.85)` });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // rotating dashed outer ring
  ctx.save();
  ctx.strokeStyle = `rgba(${CY_RGB},0.15)`;
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 22]);
  ctx.lineDashOffset = -t * 40;
  ctx.beginPath(); ctx.arc(cx, cy, r + 56 + Math.sin(t * 2) * 4, 0, 6.2832); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // base track
  ctx.strokeStyle = `rgba(0,110,170,${0.45 + 0.25 * assemble})`;
  ctx.lineWidth = 18;
  ctx.beginPath(); ctx.arc(cx, cy, r, D2R * -90, D2R * (-90 + 360 * assemble), false); ctx.stroke();
  ctx.strokeStyle = `rgba(${CY_RGB},0.18)`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r - 13, D2R * -90, D2R * (-90 + 360 * assemble), false); ctx.stroke();

  // robot angle
  let ang, active = -1;
  if (t < 4.4) {
    const p = easeOut(seg(t, 3.3, 4.4));
    ang = lerp(-90 - 66, -90, p);
    active = t > 3.9 ? 0 : -1;
  } else if (t < 7.118) {
    let i = 0;
    for (let k = 0; k < T_STEP.length - 1; k++) if (t >= T_STEP[k]) i = k;
    const p = easeInOut(seg(t, T_STEP[i], T_STEP[i + 1]));
    ang = -90 + 72 * (i + p);
    active = t >= T_STEP[i + 1] ? i + 1 : i;
  } else {
    const p = easeInOut(seg(t, 7.118, 9.15));
    ang = -90 + 72 * 4 + 360 * p;
    active = 4;
  }
  const travelled = ang + 90;

  // progress arc
  if (t > 3.2) {
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, `rgba(${CY_RGB},0.95)`);
    g.addColorStop(0.6, 'rgba(45,160,255,0.9)');
    g.addColorStop(1, `rgba(${CY_RGB},0.5)`);
    ctx.strokeStyle = g; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.shadowColor = CY; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.arc(cx, cy, r, D2R * -90, D2R * (-90 + travelled), false); ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // segment arrows
  for (let i = 0; i < 5; i++) {
    const aMid = NODE_ANG[i] + 36;
    const ax = cx + Math.cos(D2R * aMid) * r;
    const ay = cy + Math.sin(D2R * aMid) * r;
    const lit = travelled > 72 * i + 36;
    drawArrowHead(ctx, ax, ay, D2R * (aMid + 90), lit ? 13 : 9, lit ? 0.85 : 0.22);
  }

  // nodes
  for (let i = 0; i < 5; i++) {
    const a = D2R * NODE_ANG[i];
    const nx = cx + Math.cos(a) * r;
    const ny = cy + Math.sin(a) * r;
    const tNode = i === 0 ? 4.4 : T_STEP[i];
    const lit = t >= tNode;
    const appear = easeOutBack(seg(t, 3.1 + i * 0.05, 3.4 + i * 0.05));
    if (appear <= 0) continue;
    const R = lit ? 36 : 27;
    glow(ctx, nx, ny, R * 4, CY_RGB, lit ? 0.5 : 0.14);
    ctx.fillStyle = lit ? 'rgba(0,50,80,0.95)' : 'rgba(5,16,32,0.95)';
    ctx.beginPath(); ctx.arc(nx, ny, R, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = lit ? CY : `rgba(${CY_RGB},0.40)`;
    ctx.lineWidth = lit ? 3.5 : 2;
    ctx.shadowColor = CY; ctx.shadowBlur = lit ? 20 : 0;
    ctx.stroke(); ctx.shadowBlur = 0;
    txt(ctx, String(i + 1).padStart(2, '0'), nx, ny + 1, { size: lit ? 25 : 20, family: 'AB', fill: lit ? '#EAFDFF' : `rgba(${CY_RGB},0.55)` });
  }

  // robot on ring
  if (t > 3.25) {
    const ra = D2R * ang;
    const px = cx + Math.cos(ra) * r;
    const py = cy + Math.sin(ra) * r;
    if (t > 4.4) {
      for (let k = 1; k <= 10; k++) {
        const ta = D2R * (ang - k * 4.5);
        glow(ctx, cx + Math.cos(ta) * r, cy + Math.sin(ta) * r, 22 + 3 * (10 - k), CY_RGB, 0.13 * (1 - k / 11));
      }
    }
    glow(ctx, px, py, 100, CY_RGB, 0.7);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ra + Math.PI / 2);
    const g2 = ctx.createLinearGradient(0, -26, 0, 26);
    g2.addColorStop(0, '#EAFEFF'); g2.addColorStop(1, CY);
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.moveTo(0, -27); ctx.lineTo(18, 20); ctx.lineTo(0, 11); ctx.lineTo(-18, 20); ctx.closePath(); ctx.fill();
    ctx.restore();
    sparks(ctx, px, py, t, 5, 55, CY_RGB);
  }

  // center HUD
  const hudFade = (1 - seg(t, 9.2, 9.36)) * (t > 3.55 ? 1 : 0);
  if (hudFade > 0 && t < 10.4) {
    ctx.globalAlpha = hudFade;
    if (active >= 0) {
      const p = seg(t, T_STEP[active] - (active === 0 ? 0.5 : 0), T_STEP[active] - (active === 0 ? 0.5 : 0) + 0.32);
      const sc = lerp(1.25, 1, easeOutBack(clamp(p)));
      txt(ctx, String(active + 1).padStart(2, '0'), cx, cy - 66, { size: 132, family: 'AB', fill: 'rgba(0,229,255,0.09)' });
      ctx.save();
      ctx.translate(cx, cy + 34); ctx.scale(sc, sc);
      glow(ctx, 0, 0, 190, CY_RGB, 0.20 * hudFade);
      txt(ctx, TERMS[active], 0, 0, { size: 58, fill: '#FFFFFF', stroke: 10, glow: 22 });
      ctx.restore();
      txt(ctx, `STEP ${active + 1} / 5`, cx, cy + 104, { size: 21, family: 'MONO', fill: `rgba(${CY_RGB},0.7)` });
    } else {
      txt(ctx, 'AGENT LOOP', cx, cy - 12, { size: 42, family: 'AB', fill: `rgba(${CY_RGB},0.8)`, glow: 16 });
      txt(ctx, '自主循环', cx, cy + 44, { size: 26, family: 'YH', weight: 'normal', fill: 'rgba(220,245,255,0.6)' });
    }
    ctx.globalAlpha = 1;
  }

  // bottom info: stepper + explanation (3.7 - 9.2)
  const infoA = seg(t, 3.92, 4.2) * (1 - seg(t, 9.15, 9.35));
  if (infoA > 0) {
    drawStepper(ctx, t, 540, 1176, active, infoA);
    // explanation card
    const stepT = active >= 0 ? T_STEP[active] : 4.4;
    const ea = seg(t, stepT - 0.02, stepT + 0.22);
    ctx.save();
    ctx.globalAlpha = clamp(ea) * infoA * (1 - seg(t, 7.76, 7.94));
    ctx.translate(0, (1 - clamp(ea)) * 22);
    const bx = 96, bw = 888, by = 1268, bh = 132;
    ctx.fillStyle = 'rgba(4,18,34,0.88)';
    rr(ctx, bx, by, bw, bh, 20); ctx.fill();
    ctx.strokeStyle = 'rgba(0,229,255,0.28)'; ctx.lineWidth = 1.6;
    rr(ctx, bx, by, bw, bh, 20); ctx.stroke();
    ctx.fillStyle = CY;
    ctx.fillRect(bx + 1, by + 22, 5, bh - 44);
    txt(ctx, '这一步', bx + 42, by + 40, { size: 22, family: 'YH', weight: 'normal', align: 'left', fill: `rgba(${CY_RGB},0.65)` });
    txt(ctx, active >= 0 ? EXPLAIN[active] : '机器人在环上，不断重复同一套动作', bx + 42, by + 86, { size: 33, family: 'YH', weight: 'normal', align: 'left', fill: '#DBF4FF' });
    ctx.restore();

    // step pips
    ctx.globalAlpha = infoA;
    for (let i = 0; i < 5; i++) {
      const on = active >= i;
      ctx.fillStyle = on ? CY : 'rgba(0,229,255,0.18)';
      const wP = on ? 74 : 26;
      const xP = 540 - 150 + i * 78 - (on ? 20 : 0);
      ctx.globalAlpha = infoA * (on ? 0.9 : 0.6);
      rr(ctx, xP, 1436, wP, 7, 3.5); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // loop complete banner (7.85 - 9.2)
  if (t > 7.85 && t < 9.25) {
    const p = seg(t, 7.85, 9.2);
    const a = seg(t, 7.85, 8.05) * (1 - seg(t, 9.05, 9.25));
    ctx.globalAlpha = a;
    const by = 1268;
    ctx.fillStyle = 'rgba(0,40,60,0.85)';
    rr(ctx, 96, by, 888, 132, 20); ctx.fill();
    ctx.strokeStyle = CY; ctx.lineWidth = 2.4; ctx.shadowColor = CY; ctx.shadowBlur = 22;
    rr(ctx, 96, by, 888, 132, 20); ctx.stroke(); ctx.shadowBlur = 0;
    txt(ctx, '闭环成立 · 任务完成', 540, by + 66, { size: 52, fill: '#FFFFFF', stroke: 9, glow: 20 });
    // orbiting highlight sweep
    const sx = 96 + 888 * fract(p * 1.6);
    const g3 = ctx.createLinearGradient(sx - 90, 0, sx + 90, 0);
    g3.addColorStop(0, 'rgba(0,229,255,0)'); g3.addColorStop(0.5, 'rgba(0,229,255,0.35)'); g3.addColorStop(1, 'rgba(0,229,255,0)');
    ctx.globalAlpha = a * 0.8;
    ctx.fillStyle = g3; ctx.fillRect(96, by, 888, 132);
    ctx.globalAlpha = 1;
  }

  // compare cards (9.2 - 10.6)
  if (t > 9.2 && t < 10.6) {
    const a1 = easeOutBack(seg(t, 9.24, 9.5));
    const a2 = easeOutBack(seg(t, 9.32, 9.58));
    const out = seg(t, 10.37, 10.6);
    const cards = [
      { x: 54, w: 470, label: 'CHAT', sub: '一问一答 · 答完就停', color: '255,59,107', ok: false, p: a1 },
      { x: 556, w: 470, label: 'AGENT', sub: '循环推进 · 直到完成', color: CY_RGB, ok: true, p: a2 },
    ];
    for (const c of cards) {
      if (c.p <= 0) continue;
      ctx.save();
      ctx.globalAlpha = clamp(c.p) * (1 - out);
      const off = (1 - c.p) * (c.ok ? 180 : -180);
      ctx.translate(off, 0);
      const y = 892, h = 214;
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, `rgba(${c.color},0.20)`);
      g.addColorStop(1, `rgba(${c.color},0.04)`);
      ctx.fillStyle = g;
      rr(ctx, c.x, y, c.w, h, 24); ctx.fill();
      ctx.strokeStyle = `rgba(${c.color},0.7)`; ctx.lineWidth = 2.5;
      rr(ctx, c.x, y, c.w, h, 24); ctx.stroke();
      txt(ctx, c.label, c.x + 34, y + 64, { size: 44, family: 'AB', align: 'left', fill: `rgba(${c.color},1)` });
      txt(ctx, c.sub, c.x + 34, y + 130, { size: 27, family: 'YH', weight: 'normal', align: 'left', fill: 'rgba(230,248,255,0.85)' });
      if (c.ok) {
        ctx.strokeStyle = CY; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(c.x + c.w - 56, y + 66, 25, 0, 6.2832); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(c.x + c.w - 68, y + 66); ctx.lineTo(c.x + c.w - 58, y + 78); ctx.lineTo(c.x + c.w - 42, y + 52); ctx.stroke();
      } else {
        ctx.strokeStyle = RED; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(c.x + c.w - 56, y + 66, 25, 0, 6.2832); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(c.x + c.w - 68, y + 54); ctx.lineTo(c.x + c.w - 44, y + 78);
        ctx.moveTo(c.x + c.w - 44, y + 54); ctx.lineTo(c.x + c.w - 68, y + 78);
        ctx.stroke();
      }
      ctx.restore();
    }
    const la = seg(t, 9.5, 9.8) * (1 - out);
    if (la > 0) {
      txt(ctx, '差的是有没有「闭环」', 540, 1200, { size: 44, fill: WHITE, stroke: 10, alpha: la, glow: 18 });
      ctx.globalAlpha = la * 0.9;
      txt(ctx, '一次回答 ≠ 循环干活', 540, 1270, { size: 28, family: 'YH', weight: 'normal', fill: `rgba(${CY_RGB},0.8)` });
      ctx.globalAlpha = 1;
    }
    // mini loop glyph
    const ga = seg(t, 9.9, 10.2) * (1 - out);
    if (ga > 0) {
      ctx.globalAlpha = ga;
      txt(ctx, '↻', 540, 1400, { size: 96, family: 'YH', fill: `rgba(${CY_RGB},0.55)` });
      txt(ctx, 'LOOP', 540, 1480, { size: 22, family: 'MONO', fill: 'rgba(180,230,255,0.55)' });
      ctx.globalAlpha = 1;
    }
  }

  // five steps merge into one loop
  if (t > 10.4 && t < 12.05) {
    const cx2 = 540, cy2 = 660;
    for (let i = 0; i < 5; i++) {
      const p = easeIn(seg(t, 10.45 + i * 0.05, 11.35 + i * 0.05));
      if (p >= 1) continue;
      const a2 = D2R * (-90 + 72 * i);
      const rad = lerp(300, 30, p);
      const px = cx2 + Math.cos(a2) * rad;
      const py = cy2 + Math.sin(a2) * rad * 0.9;
      ctx.globalAlpha = (1 - p) * 0.9 * seg(t, 10.4, 10.55);
      txt(ctx, TERMS[i], px, py, { size: 26 - 8 * p, fill: 'rgba(215,248,255,0.95)', stroke: 6, glow: 10 });
      ctx.globalAlpha = 1;
    }
    const ca = seg(t, 10.75, 11.15) * (1 - seg(t, 11.85, 12.0));
    if (ca > 0) {
      ctx.globalAlpha = ca;
      txt(ctx, '五步合一', 540, 1090, { size: 62, fill: WHITE, stroke: 11, glow: 24 });
      txt(ctx, '才叫「闭环」', 540, 1170, { size: 38, family: 'YH', weight: 'normal', fill: `rgba(${CY_RGB},0.9)` });
      ctx.globalAlpha = 1;
    }
    const p2 = seg(t, 11.45, 12.0);
    if (p2 > 0) glow(ctx, 540, 660, 520, CY_RGB, 0.26 * p2);
  }

  // contracting to icon
  if (shrinkToIcon > 0) {
    glow(ctx, cx, cy, 300, CY_RGB, 0.24 * shrinkToIcon + 0.04 * Math.sin(t * 12));
    ctx.strokeStyle = `rgba(${CY_RGB},${0.92 * shrinkToIcon})`;
    ctx.lineWidth = 9 + 8 * shrinkToIcon;
    ctx.shadowColor = CY; ctx.shadowBlur = 36;
    ctx.beginPath(); ctx.arc(cx, cy, r, D2R * -90, D2R * 270, false); ctx.stroke();
    ctx.shadowBlur = 0;
    drawArrowHead(ctx, cx + Math.cos(D2R * -92) * r, cy + Math.sin(D2R * -92) * r, D2R * -90 + Math.PI / 2, 22, shrinkToIcon);
  }
}


// ================================================================ SCENE 3
function scene3(ctx, t) {
  const cx = 540, cy = 596;
  const p = seg(t, 12.0, 12.5);
  const breathe = 0.5 + 0.5 * Math.sin(t * 2.2);
  const r = 134 * (0.84 + 0.16 * easeOutBack(p));

  // impact flash
  if (t < 12.18) {
    ctx.globalAlpha = (1 - seg(t, 12.0, 12.18)) * 0.34;
    ctx.fillStyle = `rgba(${CY_RGB},1)`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  // halo
  glow(ctx, cx, cy, 540, CY_RGB, 0.26 + 0.12 * breathe);
  glow(ctx, cx, cy, 230, '180,255,255', 0.32 + 0.18 * breathe);

  // orbiting particles
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * 6.2832 + t * (0.4 + (i % 5) * 0.06);
    const rr2 = r + 74 + 44 * Math.sin(i * 1.7 + t * 1.3);
    const px = cx + Math.cos(a) * rr2, py = cy + Math.sin(a) * rr2 * 0.92;
    glow(ctx, px, py, 16, CY_RGB, 0.5);
    ctx.fillStyle = 'rgba(225,252,255,0.9)';
    ctx.beginPath(); ctx.arc(px, py, 2.6, 0, 6.2832); ctx.fill();
  }

  // loop icon
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.5);
  ctx.lineCap = 'round';
  for (let k = 0; k < 2; k++) {
    const a0 = k * Math.PI + 0.28;
    const a1 = a0 + Math.PI - 0.56;
    ctx.strokeStyle = CY;
    ctx.lineWidth = 20;
    ctx.shadowColor = CY; ctx.shadowBlur = 34;
    ctx.beginPath(); ctx.arc(0, 0, r, a0, a1, false); ctx.stroke();
    ctx.shadowBlur = 0;
    const ex = Math.cos(a1) * r, ey = Math.sin(a1) * r;
    ctx.save();
    ctx.translate(ex, ey); ctx.rotate(a1 + Math.PI / 2);
    ctx.fillStyle = '#DFFBFF';
    ctx.shadowColor = CY; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.moveTo(0, -30); ctx.lineTo(24, 18); ctx.lineTo(-24, 18); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // core
  glow(ctx, cx, cy, 92, '220,255,255', 0.45 + 0.3 * breathe);
  ctx.fillStyle = '#EFFEFF';
  ctx.beginPath(); ctx.arc(cx, cy, 11 + 3 * breathe, 0, 6.2832); ctx.fill();

  // caps label under icon
  const cap = seg(t, 12.3, 12.7);
  if (cap > 0) {
    ctx.globalAlpha = cap * 0.8;
    txt(ctx, 'AUTONOMOUS  LOOP', cx, 790, { size: 22, family: 'MONO', fill: `rgba(${CY_RGB},0.65)` });
    ctx.globalAlpha = 1;
  }

  // quote
  const qs = easeOutBack(seg(t, 12.06, 12.42));
  if (qs > 0) {
    const sc = lerp(1.32, 1, qs);
    ctx.save();
    ctx.translate(540, 1064); ctx.scale(sc, sc); ctx.translate(-540, -1064);

    // frame brackets
    const bh = 118 * seg(t, 12.22, 12.6);
    ctx.strokeStyle = `rgba(${CY_RGB},0.9)`; ctx.lineWidth = 4;
    for (const bx of [86, 994]) {
      const dir = bx < 540 ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(bx, 1180 - bh); ctx.lineTo(bx, 1180); ctx.lineTo(bx + dir * 34, 1180); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, 952 + bh); ctx.lineTo(bx, 952); ctx.lineTo(bx + dir * 34, 952); ctx.stroke();
    }

    txt(ctx, '闭环干活', 540, 1024, { size: 116, fill: WHITE, stroke: 12, glow: 26, glowColor: 'rgba(0,229,255,0.55)' });
    ctx.font = 'bold 118px YHB';
    const wq = ctx.measureText('才叫').width;
    ctx.font = 'bold 126px AB';
    const wa = ctx.measureText('Agent').width;
    const tot = wq + wa + 14;
    let x = 540 - tot / 2;
    txt(ctx, '才叫', x, 1160, { size: 118, align: 'left', fill: WHITE, stroke: 12, glow: 22, glowColor: 'rgba(0,229,255,0.5)' });
    x += wq + 14;
    glow(ctx, x + wa / 2, 1160, 200, CY_RGB, 0.5);
    txt(ctx, 'Agent', x, 1156, { size: 130, family: 'AB', align: 'left', fill: CY, stroke: 12, glow: 30 });
    ctx.restore();
  }

  // support row
  const sp = seg(t, 12.95, 13.3);
  if (sp > 0) {
    ctx.globalAlpha = sp;
    const g = ctx.createLinearGradient(300, 0, 780, 0);
    g.addColorStop(0, 'rgba(0,229,255,0)'); g.addColorStop(0.5, 'rgba(0,229,255,0.8)'); g.addColorStop(1, 'rgba(0,229,255,0)');
    ctx.fillStyle = g; ctx.fillRect(300, 1248, 480, 3);
    const pills = [
      { x: 180, w: 330, label: '一次问答', en: 'CHAT', color: '255,59,107', ok: false },
      { x: 570, w: 330, label: '闭环干活', en: 'AGENT', color: CY_RGB, ok: true },
    ];
    for (let i = 0; i < pills.length; i++) {
      const c = pills[i];
      const pp = easeOutBack(seg(t, 13.0 + i * 0.12, 13.3 + i * 0.12));
      if (pp <= 0) continue;
      ctx.save();
      ctx.globalAlpha = clamp(pp) * sp;
      ctx.translate(0, (1 - pp) * 26);
      ctx.fillStyle = `rgba(${c.color},0.10)`;
      rr(ctx, c.x, 1284, c.w, 116, 22); ctx.fill();
      ctx.strokeStyle = `rgba(${c.color},0.65)`; ctx.lineWidth = 2;
      rr(ctx, c.x, 1284, c.w, 116, 22); ctx.stroke();
      txt(ctx, c.en, c.x + c.w / 2, 1313, { size: 21, family: 'MONO', fill: `rgba(${c.color},0.95)` });
      const ix = c.x + 46, iy = 1352, ir = 19;
      ctx.strokeStyle = c.ok ? CY : RED; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(ix, iy, ir, 0, 6.2832); ctx.stroke();
      if (c.ok) {
        ctx.beginPath(); ctx.moveTo(ix - 8, iy + 1); ctx.lineTo(ix - 2, iy + 8); ctx.lineTo(ix + 9, iy - 8); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(ix - 7, iy - 7); ctx.lineTo(ix + 7, iy + 7);
        ctx.moveTo(ix + 7, iy - 7); ctx.lineTo(ix - 7, iy + 7); ctx.stroke();
      }
      const lx2 = c.x + c.w / 2 + 14;
      txt(ctx, c.label, lx2, 1368, { size: 38, fill: 'rgba(235,250,255,0.95)' });
      if (!c.ok) {
        ctx.strokeStyle = RED; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(lx2 - 78, 1366); ctx.lineTo(lx2 + 78, 1366); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // thesis chip
  const tp = seg(t, 13.7, 14.05);
  if (tp > 0) {
    ctx.globalAlpha = tp * 0.95;
    const g2 = ctx.createLinearGradient(160, 0, 920, 0);
    g2.addColorStop(0, 'rgba(0,229,255,0)');
    g2.addColorStop(0.5, 'rgba(0,229,255,0.18)');
    g2.addColorStop(1, 'rgba(0,229,255,0)');
    ctx.fillStyle = g2; ctx.fillRect(160, 1452, 760, 64);
    txt(ctx, 'Agent ＝ 决策 ＋ 执行 的自主循环', 540, 1485, { size: 33, family: 'YH', weight: 'normal', fill: '#CFF6FF' });
    ctx.globalAlpha = 1;
  }

  // light sweep
  const sw = fract(t * 0.42);
  ctx.globalAlpha = 0.10;
  const sg = ctx.createLinearGradient(0, sw * 2200 - 400, 0, sw * 2200 - 120);
  sg.addColorStop(0, 'rgba(0,229,255,0)');
  sg.addColorStop(0.5, 'rgba(120,240,255,1)');
  sg.addColorStop(1, 'rgba(0,229,255,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, sw * 2200 - 400, W, 280);
  ctx.globalAlpha = 1;
}


// ================================================================ transitions
function transitions(ctx, t) {
  // cut flash at 3.1 and 12.0
  for (const c of [3.1, 12.0]) {
    const d = t - c;
    if (d >= 0 && d < 0.22) {
      const a = (1 - d / 0.22) * (c === 12.0 ? 0.5 : 0.28);
      ctx.fillStyle = `rgba(${CY_RGB},${a.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
  // diagonal wipe into scene 2
  if (t > 2.82 && t < 3.16) {
    const p = seg(t, 2.82, 3.16);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const off = p * 1900 - 500 - i * 120;
      const g = ctx.createLinearGradient(off, 0, off + 320, 0);
      g.addColorStop(0, 'rgba(0,229,255,0)');
      g.addColorStop(0.5, `rgba(120,240,255,${0.5 - i * 0.12})`);
      g.addColorStop(1, 'rgba(0,229,255,0)');
      ctx.fillStyle = g;
      ctx.save(); ctx.rotate(-18 * D2R);
      ctx.fillRect(off, -300, 320, 2600);
      ctx.restore();
    }
    ctx.restore();
  }
  // wake-out of scene 1
  if (t < 0.12) {
    ctx.fillStyle = `rgba(0,0,0,${(1 - t / 0.12).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (t > 14.82) {
    ctx.fillStyle = `rgba(0,0,0,${((t - 14.82) / 0.18).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ================================================================ frame
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

function renderFrame(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#02040B';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  applyCamera(ctx, t);
  drawBackground(ctx, t);
  if (t < 3.1) scene1(ctx, t);
  else if (t < 12.0) scene2(ctx, t);
  else scene3(ctx, t);
  ctx.restore();
  transitions(ctx, t);
  drawHUD(ctx, t);
  drawSubtitles(ctx, t);
}

// ---------------------------------------------------------------- main
const args = process.argv.slice(2);
if (args[0] === '--png') {
  const tt = Number(args[1] || 0);
  renderFrame(tt);
  fs.writeFileSync(args[2] || 'build/preview.png', canvas.toBuffer('image/png'));
  console.log('wrote preview at', tt);
} else {
  const ff = spawn('ffmpeg', ['-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', 'build/video_silent.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = 0; f < NF; f++) {
    renderFrame(f / FPS);
    const buf = canvas.data();
    if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
    if (f % 60 === 0) console.log(`frame ${f}/${NF} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  ff.stdin.end();
  await once(ff, 'close');
  console.log('video done in', ((Date.now() - t0) / 1000).toFixed(1), 's');
}
