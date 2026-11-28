// ============================================================
// 本期的唯一配置。所有脚本都从这里读，改这一份就够。
// ============================================================
export const EP = {
  episode: '第08期',                 // 期数
  topic: '多头注意力',                // 主题
  hook: '把 32 个头砍到 8 个，效果几乎不掉',  // 一句话钩子（封面/标题用）
  tagline: 'MHA / MQA / GQA',         // 副标题
  duration: 77,                       // 目标时长（秒）
  fps: 30,
  width: 1080,
  height: 1920,
  seed: 20261125,

  // 输出文件名（不含扩展名）
  get outName() {
    return `${this.episode}-${this.topic}_${this.duration}s_${this.width}x${this.height}`;
  },

  // HUD
  hudTitle: '',    // 留空则用 `${episode}`
  hudSub: '',
  hudChips: '77s',
  hudFooter: '',

  // 封面
  coverKicker: '',   // 留空则用 `${episode}`
  coverSub: '',
  coverTitle: '',
  coverHook: '',
  coverBadge: '77s 硬核拆解',
  coverFoot: '实测可复现 · fp64 固定种子',
};

// TTS 语速
export const TTS = { spd: 6 };

// 音频
export const AUDIO = {
  SR: 48000,
  targetEnd: 75.2,   // 口播最晚结束
  start0: 0.4,       // 第一句起始
  gap: 0.16,         // 句间停顿
  pitch: 0.72,       // 男声变调
  finale: 71.9,      // 定格金句起点
  bpm: 116,
};
