---
name: episode-video-pipeline
description: 把一期「大模型算法」HTML 文稿变成竖屏短视频的完整流水线。两阶段：① 从 HTML 提取指定章节（保留原样式、可重编号、同步改交叉引用）；② TTS 配音 → Canvas 逐帧渲染 → 合成 → 封面 → QC。当用户给出期数 HTML 说「做一期视频」「按这个文档出视频」「只保留第 X/Y 章再做视频」，或要复用/修改已有的第 06/07 期视频工程时使用。Use when turning an episode HTML document into a vertical short video (extract chapters, verify numbers, TTS, render, mux, cover, QC).
---

# 期数视频流水线（提取章节 → 出片）

把一份期数 HTML 变成 77 秒竖屏视频。两段之间有个**不可省的关卡：数字核验**。

## ⛔ 生产前门禁（在提取章节之前）

**本期口播稿必须先过 `video-script-gate`（≥98 分、无否决项），否则不出片。**

```bash
python ~/.dsh/skills/video-script-gate/scripts/score_script.py --file 口播稿.md --duration 77
```

- 结论 `FAIL / CONDITIONAL` → **立即终止**，不跑 extract/TTS/渲染；改稿重评，最多 3 轮。
- 结构固定：**共鸣钩子（0–3s）→ 观点拆分（2–4 论点，每点断言+证据）→ 总述与应用（一句可复述 + 一个今天能做的动作）**；见 `video-script-gate/references/三段式结构框架.md`。
- 期数视频也要守这条结构：讲算法/知识点不等于罗列章节，前 3 秒必须先给一个让观众认同的断言。

## 总览

```
① 提取章节          ② 数字核验          ③ 出片
   extract.py    →   verify_numbers.py  →  cues → audio → render → mux → cover → qc
```

两期的实际产出：第06期（残差连接）、第07期（位置编码），都是 77.000s / 1080x1920 / 30fps / ≈22 MB。

## 阶段①：提取章节

```bash
# 先看结构（必做，不要跳）
python scripts/extract.py --src 期数.html --check-only

# 提取 + 重编号（keep 用印刷章号，不是位置序号）
python scripts/extract.py --src 期数.html --keep 0,4,9 --out 输出.html --renumber
```

**章号是印刷编号**：`--keep 1,4,9` 指标题印着 `01`/`04`/`09` 的章，不是第 1、4、9 个 section。

**一章可能跨多个 section**：脚本按印刷章号分组，整组一起保留或删除。

**脚本已处理两种标题格式**：`04 · 算法内核` 和 `第 4 章 · 算法内核`。遇到第三种会 `Unparseable chapter heading` 硬报错 —— 那是让你去扩展 `CHAPTER_RE`，不要猜。

### 重编号会同时改正文交叉引用（这是通用版缺的一环）

第07期实测：脚本自检报 `verify OK`，但正文里还有 4 处引用指向旧章号：

| 原文 | 问题 |
|---|---|
| 「下面 **4.4** 实测：范数误差」 | 该节已变 2.4 |
| 「**4.4** 是代数」 | 同上 |
| 「和 **4.4** 表的 1.1e−16 不矛盾」 | 同上 |
| 「它真正的硬伤是 **4.2** 那条」 | 该节已变 2.2 |

读者按图索骥会找不到章节。本脚本的 `ref_rules()` 会改写这些，**且只在明确上下文里替换**，绝不碰 `14.23`、`4.180`、`3.3~4.2 倍` 这类数据值。

交付前**必须自己再验一遍**：列出保留章节、子节范围、被删章节是否真的消失、以及残留的旧章号引用。

## 阶段②-1：数字核验（最容易忽略，也最伤信任）

文档里标「实测」的数字，**先自己重跑再放进视频**。两期的实测结果：

| 期 | 结果 |
|---|---|
| 第06期 | 9 项全部吻合（1.6e12、1.8e9、4 倍、条件数 1.5e13）→ 可直接用 |
| 第07期 | 9 项中 8 项吻合，**1 项不可复现** |

第07期那个坑的具体形态：文档称「整体平移 10,000 个位置后正弦编码偏差 14.62/16.91/14.40/13.40」。我实测只有 Δ=256 的 13.40 对上，其余差很远。用 40 个随机种子扫描后确认：**该值在 0.1~15.5 之间剧烈跳动**，是作者那一次运行的偶然结果，换种子就变。

处理方式：视频里**不用那几个具体数**，改用统计稳健的表述（「偏差约 1.6 倍自身尺度」），而 RoPE 那侧恒为浮点噪声，可放心用。

用 `scripts/verify_numbers.py`：改写 `compute()` 为本期式子，`CLAIMS` 填文档值，跑完看两件事 ——
- 每个数是否吻合（5% 内）；
- **多种子 CV 是否 > 0.15**（是 → 标为不可复现，不能用作字幕/WOW 数字）。

## 阶段②-2：出片

```bash
node pipeline.mjs init                    # 建工程，复制脚本模板
# --- 编辑 scripts/episode.config.mjs（期数/主题/钩子/副标题/时长）
# --- 编辑 scripts/gen_cues.mjs 的 CUES（文案 + 字幕卡点）
# --- 编辑 scripts/render.mjs 的场景函数
node pipeline.mjs cues     # TTS，得到 build/cues/cues.json（每段真实时长）
node pipeline.mjs audio    # 变声/混音，得到 build/mix.wav + build/timeline.json
node pipeline.mjs preview 12   # 抽单帧看构图（务必先看一眼再全量渲染）
node pipeline.mjs render   # 2310 帧 → build/video_silent.mp4（约 75 秒）
node pipeline.mjs mux      # + 音轨 → out/第N期-主题_77s_1080x1920.mp4
node pipeline.mjs cover    # 竖版 + B站 双封面
node pipeline.mjs qc       # 规格/白屏/电平/音画对位
```

### 文案写法（决定 TTS 读对）

- **数字写中文读法**：`六点七乘十的负十三次方`，不是 `6.7e-13`。TTS 念不出来的写法会让整句失真。
- 每段 3～8 秒，13 段左右凑满 77 秒。
- 第一段必须是钩子：一个具体的、反直觉的数字，3 秒内说完且不需要前置知识。
- `subs` 是**字幕**（可以含 `e-13`、`√L`、`R(m)` 这类符号），和 `text` 分开写。

### 场景写法（三条硬经验）

1. **每段必须有时间上界**。只写下界会让前一段一直画到下一段里去，造成元素叠压 —— 第06期第 47 秒两张卡片互相遮挡、第07期 `RoPE` 大字压住「10,000 个位置」，都是这个原因。
   ```js
   if (t >= T.c08[0] - 0.2 && t < T.c09[0] - 0.2) { ... }   // 对
   if (t >= T.c08[0] - 0.2) { ... }                          // 错
   ```
2. **场景内多幕要各自淡出**。钩子里「大字 → 数字 → 副标题」连续出现时，前幕用 `1 - seg(t, fadeStart, fadeEnd)` 收掉。
3. **图表坐标要想清楚值域**。第07期波长图一开始把 `log10(波长)` 的 0~6 硬映射，顶部被裁成水平线；改成 `yOf(wl)` 统一映射并留到 7 才算对。
   第08期的缓存-上下文双对数图同理：x 轴一开始给到 128K，三条线全挤在左下角看不清；缩到 1K~64K，并把图例放左上空白处才清楚。
4. **封面长标题要自动缩字号**。第08期副标题 14 个字直接冲出画面。`cover.mjs` 现在用 `measureText` 量宽、超过 940px 就按比例降字号；`episode.config.mjs` 里的 `coverTitle` 尽量控制在 12 字以内、用逗号断成两行。

### 复用引擎

`scripts/engine.mjs` 是两期共用的 ~400 行：背景（网格/尘埃/光晕）、相机冲击、HUD、进度条、字幕（含高亮分词与超宽自动缩）、转场闪白、`txt/card/glow/rr/slam/logMap`。

期文件只写 `scene(ctx, t)`，其余全交给引擎：

```js
import { boot, run, seg, lerp, txt, card, TEAL, TEAL_RGB, W } from './engine.mjs';
const E = boot({ dur: 77, subs: TL.subs, kw: KW, big: BIG, hudTitle: '...', progress: [...] });
E.setScenes((ctx, t) => { if (t < S.p2) scene1(ctx, t); else scene2(ctx, t); });
E.setFlashes([[S.p2, 0.22]]);
await run(E, process.argv);
```

## QC 判据（不过不许交付）

| 项 | 合格线 |
|---|---|
| 时长 | 与目标差 < 0.5s |
| 分辨率/帧率 | 1080x1920 / 30fps / yuv420p |
| 抽帧亮度 YAVG | 不出现 >250（白屏）或 <8（黑屏） |
| 音频 RMS | −8 ~ −20 dB 之间 |
| 音频峰值 | ≤ −0.1 dB（防削波） |
| 每个 cue 起点 | RMS > −50 dB（确认不是静音段） |

**QC 脚本的坑**：`ffmpeg` 的 `astats`/`volumedetect` 输出走 **stderr**，Node 用管道接会丢数据，表现为「全部疑似静音」的假报警。必须重定向到临时文件再读 —— `qc.mjs` 里的 `ffOut()` 已封装好。

## 依赖

- `ffmpeg`（含 `rubberband` 滤镜，用于变调和变速）
- Node ≥ 22 + `@napi-rs/canvas`
- Python 3 + `lxml`（阶段①）、`numpy`（阶段②核验）
- 网络：百度翻译 TTS（免费，无需 key；返回 0 字节即被风控，重取 cookie 重试）
- 字体：`msyhbd.ttc` / `msyh.ttc` / `consola.ttf` / `ariblk.ttf`（Windows 自带）

## 文件

| 文件 | 阶段 | 作用 |
|---|---|---|
| `scripts/extract.py` | ① | 提取章节 + 重编号 + 改交叉引用 |
| `scripts/verify_numbers.py` | ②-1 | 数字核验脚手架（含多种子稳定性检测） |
| `scripts/episode.config.mjs` | ②-2 | **本期唯一配置**：期数/主题/钩子/时长 |
| `scripts/engine.mjs` | ②-2 | 通用渲染引擎（两期验证过） |
| `scripts/gen_cues.mjs` | ②-2 | 文案 → TTS → 真实时长 |
| `scripts/audio.mjs` | ②-2 | 变声/BGM/混音 → mix.wav + timeline.json |
| `scripts/render.mjs` | ②-2 | 场景模板（只写 scene） |
| `scripts/mux.mjs` | ②-2 | 合音轨出成片 |
| `scripts/cover.mjs` | ②-2 | 竖版 + B站封面 |
| `scripts/qc.mjs` | ②-2 | 成片核验 |
| `scripts/pipeline.mjs` | ②-2 | 一条命令跑各步 |

## 交付时必须说清楚的三件事

1. 哪些数字是**自己重跑过**的，哪些是文档原值。
2. 有没有**不可复现**的数字，你怎么处理的。
3. QC 的具体数值（时长/电平/亮度范围），不要只说「检查通过」。
