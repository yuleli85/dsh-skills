// ============================================================
// episode-video-pipeline · 通用渲染引擎
// 两期（第06/07期）验证过的工具函数集合。场景文件只写 scene 函数。
//
// 用法（在具体期的 render.mjs 里）：
//   import { engine, boot } from './engine.mjs';
//   const E = boot({ dur: 77, cuts: [...], subs: TL.subs, kw: [...], big: [...] });
//   E.drawScenes = (ctx, t) => { ... }
// ============================================================
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

export const W = 1080, H = 1920, FPS = 30;

// ---- 配色（两期共用）
export const RED = '#E2543F', RED_RGB = '226,84,63';
export const TEAL = '#38C6A8', TEAL_RGB = '56,198,168';
export const AMBER = '#E8B341', AMBER_RGB = '232,179,65';
export const VIOLET = '#9B72E8', VIOLET_RGB = '155,114,232';
export const WHITE = '#FFFFFF', INK = '#05070A';

// ---- 数学
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
export const easeIn = (t) => t * t * t;
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutBack = (t) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
export const fract = (x) => x - Math.floor(x);
export const D2R = Math.PI / 180;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 对数坐标映射：把 v 从 [lo,hi]（log10 尺度）映射到 [y1,y0]
export function logMap(v, lo, hi, y0, y1) {
  const l = Math.log10(Math.max(v, 1e-16));
  const p = (l - lo) / (hi - lo);
  return y1 - clamp(p) * (y1 - y0);
}

export function registerFonts() {
  GlobalFonts.registerFromPath('C:/Windows/Fonts/msyhbd.ttc', 'YHB');
  GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc', 'YH');
  GlobalFonts.registerFromPath('C:/Windows/Fonts/ariblk.ttf', 'AB');
  GlobalFonts.registerFromPath('C:/Windows/Fonts/consola.ttf', 'MONO');
}

export function rr(ctx, x, y, w, h, r) {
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
export function glow(ctx, x, y, r, rgb, a = 1) {
  if (a <= 0.002 || r <= 0) return;
  ctx.globalAlpha = clamp(a);
  ctx.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

export function txt(ctx, str, x, y, o = {}) {
  const size = o.size || 48;
  ctx.font = `${o.weight || 'bold'} ${size}px ${o.family || 'YHB'}`;
  ctx.textAlign = o.align || 'center';
  ctx.textBaseline = o.baseline || 'middle';
  if (o.alpha !== undefined) ctx.globalAlpha = clamp(o.alpha);
  if (o.glow) { ctx.shadowColor = o.glowColor || `rgba(${RED_RGB},0.8)`; ctx.shadowBlur = o.glow; }
  if (o.stroke) {
    ctx.lineWidth = o.stroke; ctx.strokeStyle = o.strokeColor || INK;
    ctx.lineJoin = 'round'; ctx.miterLimit = 2;
    ctx.strokeText(str, x, y); ctx.shadowBlur = 0;
  }
  ctx.fillStyle = o.fill || WHITE;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}

export function card(ctx, x, y, w, h, rgb, r = 20, a = 1) {
  ctx.save();
  ctx.globalAlpha = clamp(a);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, `rgba(${rgb},0.16)`);
  g.addColorStop(1, `rgba(${rgb},0.04)`);
  ctx.fillStyle = g;
  rr(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = `rgba(${rgb},0.6)`; ctx.lineWidth = 2.5;
  rr(ctx, x, y, w, h, r); ctx.stroke();
  ctx.restore();
}

export function slam(ctx, text, y, t, t0, o = {}) {
  const p = seg(t, t0, t0 + 0.3);
  if (p <= 0) return;
  const sc = lerp(1.45, 1, easeOutBack(p));
  const al = seg(t, t0, t0 + 0.12);
  ctx.save();
  ctx.translate(W / 2, y); ctx.scale(sc, sc); ctx.translate(-W / 2, -y);
  txt(ctx, text, W / 2, y, { size: o.size || 80, fill: o.fill || WHITE, stroke: 11, alpha: al, glow: o.glow ?? 18, glowColor: o.glowColor, family: o.family });
  ctx.restore();
  if (p < 1) {
    const rp = seg(t, t0, t0 + 0.36);
    ctx.strokeStyle = `rgba(${o.ringRGB || RED_RGB},${(1 - rp) * 0.5})`;
    ctx.lineWidth = 4 + 7 * (1 - rp);
    ctx.beginPath(); ctx.arc(W / 2, y, 90 + 360 * easeOut(rp), 0, 6.2832); ctx.stroke();
  }
}

// ============================================================ 引擎主体
export function boot(cfg) {
  const {
    dur = 77,
    cuts = [],            // 镜头切换时刻（相机冲击 + 可选闪白）
    subs = [],            // [{text,start,end}]
    kw = [],              // 字幕高亮关键词
    big = [],             // 大字幕关键词
    hudTitle = '',        // 左上角主标题
    hudSub = '',          // 左上角副标题
    hudFooter = '',       // 底部一行
    hudChips = '',        // 右上角标签（如 "77s"）
    progress = [],        // [{a,b}] 进度条分段
    seed = 20261124,
    accentRGB = VIOLET_RGB,
  } = cfg;

  const TL = JSON.parse(fs.readFileSync('build/timeline.json', 'utf8'));
  const NFF = Math.round(dur * FPS);
  registerFonts();

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const rnd = mulberry32(seed);
  const DUST = Array.from({ length: 90 }, () => ({
    x: rnd() * W, y: rnd() * H, s: 0.6 + rnd() * 1.8,
    v: 7 + rnd() * 22, a: 0.1 + rnd() * 0.4, ph: rnd() * 6.28,
  }));
  const GRID_STEP = 108;

  function drawBackground(t) {
    const g = ctx.createLinearGradient(0, 0, 300, H);
    g.addColorStop(0, '#0A0D11'); g.addColorStop(0.5, '#0D1116'); g.addColorStop(1, '#06080B');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    glow(ctx, 900 + Math.sin(t * 0.4) * 26, 220, 620, accentRGB, 0.22);
    glow(ctx, 120, 1560 + Math.cos(t * 0.35) * 36, 600, TEAL_RGB, 0.14);

    ctx.save();
    ctx.strokeStyle = 'rgba(140,160,180,0.055)'; ctx.lineWidth = 1;
    const off = (t * 10) % GRID_STEP;
    ctx.beginPath();
    for (let x = -GRID_STEP + off; x < W + GRID_STEP; x += GRID_STEP) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = -GRID_STEP + off; y < H + GRID_STEP; y += GRID_STEP) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke(); ctx.restore();

    for (const d of DUST) {
      const y = (d.y - t * d.v) % H; const yy = y < 0 ? y + H : y;
      ctx.fillStyle = `rgba(210,225,240,${(d.a * 0.35).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(d.x + Math.sin(t + d.ph) * 5, yy, d.s, 0, 6.2832); ctx.fill();
    }

    const vg = ctx.createRadialGradient(W / 2, H / 2, 400, W / 2, H / 2, 1180);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.72)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  function applyCamera(t) {
    let s = 1, dy = 0;
    for (const c of cuts) {
      const p = t - c;
      if (p >= 0 && p < 0.42) { const e = Math.exp(-p * 11); s += 0.045 * e; dy += -5 * e; }
    }
    s *= 1 + 0.008 * Math.sin(t * 0.8);
    ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2 + dy);
  }

  function drawHUD(t) {
    ctx.fillStyle = RED; ctx.globalAlpha = 0.95; ctx.fillRect(64, 96, 4, 44); ctx.globalAlpha = 1;
    if (hudTitle) txt(ctx, hudTitle, 84, 118, { size: 34, fill: '#EEF2F6', glow: 8, glowColor: `rgba(${RED_RGB},0.55)`, align: 'left' });
    if (hudSub) txt(ctx, hudSub, 84, 162, { size: 21, family: 'YH', weight: 'normal', fill: `rgba(${TEAL_RGB},0.75)`, align: 'left' });

    if (hudChips) {
      ctx.strokeStyle = `rgba(${RED_RGB},0.4)`; ctx.lineWidth = 2;
      rr(ctx, 900, 96, 116, 44, 22); ctx.stroke();
      txt(ctx, hudChips, 940, 119, { size: 25, family: 'AB', fill: '#FFD9D0' });
      ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(975, 118, 5, 0, 6.2832); ctx.fill();
    }

    if (progress.length) {
      const px0 = 64, px1 = W - 64, py = 1832;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      progress.forEach(([a, b], i) => {
        const x0 = px0 + (px1 - px0) * (a / dur) + i * 5;
        const x1 = px0 + (px1 - px0) * (b / dur) - i * 5;
        ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x1, py); ctx.stroke();
        const fillTo = clamp(t, a, b);
        if (fillTo > a) {
          const g = ctx.createLinearGradient(x0, py, x1, py);
          g.addColorStop(0, `rgba(${RED_RGB},0.9)`); g.addColorStop(1, `rgba(${TEAL_RGB},0.9)`);
          ctx.strokeStyle = g; ctx.lineWidth = 5;
          ctx.shadowColor = RED; ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x0 + (x1 - x0) * ((fillTo - a) / (b - a)), py); ctx.stroke();
          ctx.shadowBlur = 0;
        }
      });
    }
    if (hudFooter) txt(ctx, hudFooter, W / 2, 1878, { size: 24, family: 'YH', weight: 'normal', fill: 'rgba(200,215,230,0.42)' });
  }

  const SUBS = subs.map((s, i) => ({ ...s, i }));
  const BIGSET = new Set(big);

  function tokenize(text) {
    const out = []; let rest = text;
    while (rest.length) {
      let hit = null;
      for (const k of kw) if (rest.startsWith(k) && (!hit || k.length > hit.length)) hit = k;
      if (hit) { out.push({ t: hit, hl: true }); rest = rest.slice(hit.length); }
      else { out.push({ t: rest[0], hl: false }); rest = rest.slice(1); }
    }
    return out;
  }

  function drawSubtitles(t) {
    for (const s of SUBS) {
      const a = seg(t, s.start - 0.03, s.start + 0.11);
      const out = seg(t, s.end - 0.05, s.end + 0.03);
      if (a <= 0 || out >= 1) continue;
      const alpha = a * (1 - out);
      const isBig = BIGSET.has(s.text);
      const base = isBig ? 68 : 50;
      const y = isBig ? 1664 : 1688;
      const toks = tokenize(s.text);
      let total = 0;
      const ws = toks.map((k) => {
        const size = k.hl ? base * 1.08 : base;
        ctx.font = `bold ${size}px YHB`;
        const w = ctx.measureText(k.t).width + (k.hl ? 6 : 0);
        total += w; return w;
      });
      // 超宽自动缩
      const maxW = W - 120;
      const k = total > maxW ? maxW / total : 1;
      const pop = lerp(1.18, 1, easeOutBack(a));
      ctx.save();
      ctx.translate(W / 2, y); ctx.scale(pop * k, pop * k); ctx.translate(-W / 2, -y);
      let x = W / 2 - total / 2;
      toks.forEach((kk, i) => {
        const size = kk.hl ? base * 1.08 : base;
        ctx.font = `bold ${size}px YHB`;
        if (isBig && kk.hl) glow(ctx, x + ws[i] / 2, y, ws[i] * 0.8, accentRGB, 0.13 * alpha);
        txt(ctx, kk.t, x, y, {
          size, align: 'left', alpha,
          fill: kk.hl ? TEAL : WHITE,
          stroke: isBig ? 9 : 8, strokeColor: '#04060D',
          glow: kk.hl ? 10 : 0, glowColor: `rgba(${RED_RGB},0.9)`,
        });
        x += ws[i];
      });
      ctx.restore();
    }
  }

  function drawTransitions(t, flashPoints) {
    for (const [c, amp] of flashPoints) {
      const d = t - c;
      if (d >= 0 && d < 0.2) {
        ctx.fillStyle = `rgba(${RED_RGB},${((1 - d / 0.2) * amp).toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
    if (t < 0.12) { ctx.fillStyle = `rgba(0,0,0,${(1 - t / 0.12).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
    if (t > dur - 0.3) { ctx.fillStyle = `rgba(0,0,0,${clamp((t - (dur - 0.3)) / 0.25).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
  }

  // 场景回调（由调用方设置）
  let drawScenes = () => { };
  let flashPoints = [];

  function renderFrame(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#05070A'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    applyCamera(t);
    drawBackground(t);
    drawScenes(ctx, t);
    ctx.restore();
    drawTransitions(t, flashPoints);
    drawHUD(t);
    drawSubtitles(t);
  }

  return {
    canvas, ctx, TL, NF: NFF,
    setScenes(fn) { drawScenes = fn; },
    setFlashes(points) { flashPoints = points; },
    renderFrame,
    helpers: { txt, card, glow, rr, slam, logMap },
  };
}

// ---- 主循环：--png <t> <out> 或整片渲染
export async function run(E, argv, outPath = 'build/video_silent.mp4') {
  const args = argv.slice(2);
  if (args[0] === '--png') {
    const tt = Number(args[1] || 0);
    E.renderFrame(tt);
    fs.writeFileSync(args[2] || 'build/preview.png', E.canvas.toBuffer('image/png'));
    console.log('wrote preview at', tt);
    return;
  }
  const ff = spawn('ffmpeg', ['-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', outPath], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = 0; f < E.NF; f++) {
    E.renderFrame(f / FPS);
    const buf = E.canvas.data();
    if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
    if (f % 300 === 0) console.log(`frame ${f}/${E.NF} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  ff.stdin.end();
  await once(ff, 'close');
  console.log('video done in', ((Date.now() - t0) / 1000).toFixed(1), 's');
}
