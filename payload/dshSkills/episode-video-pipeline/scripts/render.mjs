// ============================================================
// render.mjs —— 本期场景。只写场景，其余交给 engine.mjs。
// 结构：boot() 拿引擎 → setScenes() 挂场景 → setFlashes() 挂闪白 → run()
// ============================================================
import { boot, run, seg, lerp, clamp, easeOut, easeOutBack, txt, card, glow,
         rr, logMap, TEAL, TEAL_RGB, RED, RED_RGB, AMBER, AMBER_RGB, WHITE,
         VIOLET_RGB, W, H } from './engine.mjs';
import fs from 'node:fs';
import { EP } from './episode.config.mjs';

const TL = JSON.parse(fs.readFileSync('build/timeline.json', 'utf8'));

// ---- 本期时间锚点（必须与 timeline.json 对齐；先跑 audio 拿到真实时刻）
const T = {
  c01: [0.4, 0], c02: [0, 0], c03: [0, 0], c04: [0, 0], c05: [0, 0],
  c06: [0, 0], c07: [0, 0], c08: [0, 0], c09: [0, 0], c10: [0, 0],
  c11: [0, 0], c12: [0, 0], c13: [0, 0],
};
// ---- 场景分段（5 段左右最稳）
const SC = { hook: 0, part2: 0, part3: 0, part4: 0, part5: 0 };

// ---- 字幕高亮词（按台词顺序抄一遍，长词在前）
const KW = [];
const BIG = [];

const E = boot({
  dur: EP.duration,
  cuts: [],                       // 镜头切换时刻
  subs: TL.subs,
  kw: KW,
  big: BIG,
  hudTitle: EP.hudTitle || `大模型算法 · ${EP.episode}`,
  hudSub: EP.hudSub || `${EP.topic} · ${EP.hook}`,
  hudChips: EP.hudChips,
  hudFooter: EP.hudFooter || '',
  progress: [[0, SC.part2], [SC.part2, SC.part3], [SC.part3, SC.part4], [SC.part4, EP.duration]],
  seed: EP.seed,
  accentRGB: VIOLET_RGB,
});

// ============================================================ 场景
// 每个 scene 只负责画，时间判断用 seg()/if 控制；务必给每段写上界，
// 否则后面的内容会叠在前面的残留上（两期都踩过这个坑）。
function sceneHook(ctx, t) {
  const a = seg(t, T.c01[0], T.c01[0] + 0.8);
  if (a <= 0) return;
  const sc = lerp(1.6, 1, easeOutBack(a));
  ctx.save();
  ctx.translate(W / 2, 900); ctx.scale(sc, sc); ctx.translate(-W / 2, -900);
  txt(ctx, EP.hook, W / 2, 900, { size: 84, fill: WHITE, stroke: 14, alpha: a, glow: 30, glowColor: `rgba(${RED_RGB},0.9)` });
  ctx.restore();
}

E.setScenes((ctx, t) => {
  if (t < SC.part2) sceneHook(ctx, t);
  // else if (t < SC.part3) scene2(ctx, t);
  // ...
});

E.setFlashes([[SC.part2, 0.22], [SC.part3, 0.22], [SC.part4, 0.24]]);

await run(E, process.argv);
