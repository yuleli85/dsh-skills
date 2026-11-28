// ④ 封面：B站 16:10 + 竖版 1080x1920
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
import { EP } from './episode.config.mjs';

fs.mkdirSync('out', { recursive: true });
GlobalFonts.registerFromPath('C:/Windows/Fonts/msyhbd.ttc', 'YHB');
GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc', 'YH');
GlobalFonts.registerFromPath('C:/Windows/Fonts/consola.ttf', 'MONO');
GlobalFonts.registerFromPath('C:/Windows/Fonts/ariblk.ttf', 'AB');

const RED = '#E2543F', RED_RGB = '226,84,63';
const TEAL = '#38C6A8', TEAL_RGB = '56,198,168';
const VIOLET_RGB = '155,114,232';
const WHITE = '#FFFFFF', INK = '#05070A';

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
  ctx.moveTo(x + rad, y); ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad); ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h); ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad); ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}
function bg(ctx, W, H, seed) {
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, '#0A0D11'); g.addColorStop(0.5, '#0D1116'); g.addColorStop(1, '#05070A');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W * 0.8, H * 0.22, 0, W * 0.8, H * 0.22, W * 0.62);
  rg.addColorStop(0, `rgba(${VIOLET_RGB},0.26)`); rg.addColorStop(1, `rgba(${VIOLET_RGB},0)`);
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  const tg = ctx.createRadialGradient(W * 0.12, H * 0.86, 0, W * 0.12, H * 0.86, W * 0.55);
  tg.addColorStop(0, `rgba(${TEAL_RGB},0.16)`); tg.addColorStop(1, `rgba(${TEAL_RGB},0)`);
  ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H);
  // 旋转圆弧暗示
  ctx.strokeStyle = `rgba(${TEAL_RGB},0.10)`; ctx.lineWidth = 2;
  for (let i = 1; i <= 4; i++) {
    ctx.beginPath(); ctx.arc(W * 0.5, H * 0.32, W * 0.14 * i, 0, Math.PI * 2); ctx.stroke();
  }
  const step = Math.round(W / 10);
  ctx.strokeStyle = 'rgba(140,160,180,0.06)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 0; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  const rnd = mulberry32(seed);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(210,225,240,${(0.05 + rnd() * 0.18).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(rnd() * W, rnd() * H, 0.8 + rnd() * 2, 0, 6.2832); ctx.fill();
  }
  const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.9);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.7)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}
function txt(ctx, s, x, y, o = {}) {
  ctx.font = `${o.weight || 'bold'} ${o.size || 48}px ${o.family || 'YHB'}`;
  ctx.textAlign = o.align || 'center';
  ctx.textBaseline = o.baseline || 'middle';
  if (o.glow) { ctx.shadowColor = o.glowColor || `rgba(${RED_RGB},0.9)`; ctx.shadowBlur = o.glow; }
  if (o.stroke) { ctx.lineWidth = o.stroke; ctx.strokeStyle = o.strokeColor || INK; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); ctx.shadowBlur = 0; }
  ctx.fillStyle = o.fill || WHITE;
  ctx.fillText(s, x, y);
  ctx.shadowBlur = 0;
}
// 画一个旋转示意（向量 + 圆弧）
function spin(ctx, cx, cy, r, ang, rgb, width = 8, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = `rgba(160,180,200,0.22)`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.2832); ctx.stroke();
  ctx.strokeStyle = `rgb(${rgb})`; ctx.lineWidth = width;
  ctx.shadowColor = `rgb(${rgb})`; ctx.shadowBlur = 22;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

// ---------------- 竖版 1080x1920
function vertical() {
  const W = 1080, H = 1920;
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  bg(ctx, W, H, EP.seed);

  const kicker = EP.coverKicker || EP.episode;
  const sub = EP.coverSub || EP.tagline;
  const title = EP.coverTitle || EP.hook;
  const hook = EP.coverHook || '';

  ctx.fillStyle = RED; ctx.fillRect(80, 150, 5, 56);
  txt(ctx, `大模型算法 · ${kicker}`, 105, 178, { size: 40, fill: '#EEF2F6', align: 'left', glow: 10, glowColor: `rgba(${RED_RGB},0.6)` });
  if (sub) txt(ctx, `${EP.topic} · ${sub}`, 105, 236, { size: 25, family: 'YH', weight: 'normal', fill: `rgba(${TEAL_RGB},0.85)`, align: 'left' });

  // 视觉符号（可换成本期意象）
  spin(ctx, W / 2, 560, 170, -Math.PI / 2 + 0.9, TEAL_RGB, 10);
  spin(ctx, W / 2, 560, 170, -Math.PI / 2, `170,120,235`, 6, 0.55);

  // 主标题（按宽度自动缩字号，避免长标题溢出画面 —— 第08期踩过）
  const tl = splitTitle(title);
  tl.forEach((line, i) => {
    if (!line) return;
    let size = i === 0 ? 96 : 118;
    ctx.font = `bold ${size}px YHB`;
    const w = ctx.measureText(line).width;
    const maxW = 940;
    if (w > maxW) size = Math.floor(size * maxW / w);
    txt(ctx, line, W / 2, 930 + i * 140,
      i === 0
        ? { size, fill: WHITE, stroke: Math.max(9, size * 0.12), glow: 26, glowColor: `rgba(${RED_RGB},0.85)` }
        : { size, fill: TEAL, stroke: Math.max(9, size * 0.10), glow: 40, glowColor: `rgba(${TEAL_RGB},1)` });
  });

  // 对比数字（如有）
  if (hook) {
    txt(ctx, hook, W / 2, 1440, { size: 30, family: 'YH', weight: 'normal', fill: 'rgba(200,215,230,0.62)' });
  }

  ctx.strokeStyle = `rgba(${TEAL_RGB},0.35)`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(140, 1520); ctx.lineTo(940, 1520); ctx.stroke();

  ctx.fillStyle = `rgba(${RED_RGB},0.14)`;
  rr(ctx, W / 2 - 160, 1610, 320, 74, 37); ctx.fill();
  ctx.strokeStyle = `rgba(${RED_RGB},0.6)`; ctx.lineWidth = 2;
  rr(ctx, W / 2 - 160, 1610, 320, 74, 37); ctx.stroke();
  txt(ctx, EP.coverBadge || `${EP.duration}s 硬核拆解`, W / 2, 1649, { size: 32, fill: '#FFD9D0' });

  if (EP.coverFoot) txt(ctx, EP.coverFoot, W / 2, 1770, { size: 24, family: 'YH', weight: 'normal', fill: 'rgba(160,180,200,0.5)' });

  fs.writeFileSync('out/cover-vertical-1080x1920.png', c.toBuffer('image/png'));
  console.log('竖版封面 → out/cover-vertical-1080x1920.png');
}

// 长标题按逗号/空格拆成两行
function splitTitle(s) {
  if (!s) return ['', ''];
  const m = s.match(/^(.{2,14})[，,、]\s*(.+)$/);
  if (m) return [m[1], m[2]];
  if (s.length > 12) return [s.slice(0, Math.ceil(s.length / 2)), s.slice(Math.ceil(s.length / 2))];
  return [s, ''];
}

// ---------------- B站 1146x717
function bili() {
  const W = 1146, H = 717;
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  bg(ctx, W, H, 98765);

  const kicker = EP.coverKicker || EP.episode;
  const sub = EP.coverSub || EP.tagline;
  const title = EP.coverTitle || EP.hook;

  ctx.fillStyle = RED; ctx.fillRect(64, 96, 5, 48);
  txt(ctx, `大模型算法 · ${kicker}`, 88, 122, { size: 30, fill: '#EEF2F6', align: 'left', glow: 8, glowColor: `rgba(${RED_RGB},0.6)` });

  txt(ctx, EP.topic, 64, 250, { size: 92, fill: WHITE, stroke: 12, align: 'left', glow: 22, glowColor: `rgba(${RED_RGB},0.9)` });
  if (title) {
    const tl = splitTitle(title);
    txt(ctx, tl.join('，'), 64, 360, { size: tl.join('，').length > 16 ? 42 : 50, fill: '#FFD9D0', stroke: 9, align: 'left', glow: 20, glowColor: `rgba(${RED_RGB},1)` });
  }
  if (sub) txt(ctx, sub, 64, 470, { size: 26, family: 'YH', weight: 'normal', fill: 'rgba(200,215,230,0.65)', align: 'left' });
  if (EP.coverFoot) txt(ctx, EP.coverFoot, 64, 640, { size: 22, family: 'YH', weight: 'normal', fill: 'rgba(160,180,200,0.5)', align: 'left' });

  spin(ctx, 930, 350, 140, -Math.PI / 2 + 0.9, TEAL_RGB, 9);
  txt(ctx, EP.topic.slice(0, 6), 930, 560, { size: 40, family: 'AB', fill: WHITE, glow: 20, glowColor: `rgba(${TEAL_RGB},0.9)` });

  fs.writeFileSync('out/cover-bili-1146x717.png', c.toBuffer('image/png'));
  console.log('B站封面 → out/cover-bili-1146x717.png');
}

vertical();
bili();
