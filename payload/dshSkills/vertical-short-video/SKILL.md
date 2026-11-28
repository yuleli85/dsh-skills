---
name: vertical-short-video
description: 用代码从零生产 15 秒竖屏（9:16 / 1080×1920）科技知识类爆款短视频：中文口播合成与变声、逐条同步的字幕、Canvas 逐帧渲染分镜动画、程序化 BGM/音效、ffmpeg 合成与 QC。适用于把"分镜脚本 + 口播文案"落成可直接发布的 mp4。
whenToUse: 用户要给分段脚本/口播文案生成短视频、竖屏视频、抖音/视频号/Shorts/Reels 成片、字幕动画片、知识科普片，或要求"按照这个分镜做成视频"。
---

# 竖屏爆款短视频流水线（15s / 1080×1920）

把"分镜脚本 + 口播稿"变成成片。核心不是剪辑软件，而是**用一份 timeline.json 同时驱动画面与声音**，这样口播和字幕天然同步。

## ⛔ 生产前门禁（最高优先级，未过门禁不得出片）

**文案必须先过 `video-script-gate`，总分 ≥98 且无否决项，才允许跑 TTS/渲染。**

```bash
python ~/.dsh/skills/video-script-gate/scripts/score_script.py --file 口播稿.md --duration 15
```

- 退出码 1 → **立即终止**，不生成 wav、不渲染帧，改文案重评（改稿不花算力，出片才花钱）。
- 退出码 0 → 再做主观 70 分冷读，总分 ≥98 才继续本 skill 的步①。
- 结构固定为：**共鸣钩子（0–3s）→ 观点拆分（2–4 个论点）→ 总述与应用（一句可复述 + 一个今天能做的动作）**；详见 `video-script-gate/references/三段式结构框架.md`。

## 0. 交付硬指标（做完逐条打勾）

| 项 | 值 |
|---|---|
| 时长 | 15.000s（ffprobe 必须显示 15.000000） |
| 分辨率/帧率 | 1080×1920、30fps、H.264 yuv420p + faststart |
| 音频 | AAC 48kHz 立体声，口播 -12~-14 LUFS 均值，峰值 ≤ -3 dBFS |
| 节奏 | 每 ≤3s 一次画面切换；任何时刻都有运动（杜绝空镜） |
| 字幕 | 关键术语放大 1.1×、白字黑描边、高亮 `#00E5FF`，与口播实测时长对齐 |
| 结尾 | 12–15s 定格金句 |

## 1. 环境自检（30 秒内做完）

```powershell
node --version          # 需要 ≥22（用到全局 WebSocket / fetch）
ffmpeg -version | Select-Object -First 1
python --version        # 常是微软商店空壳，别依赖；全部用 Node 写
npm.cmd --version       # npm.ps1 常被执行策略拦，一律用 npm.cmd
```

装依赖（一次，拷到工作目录）：

```powershell
npm.cmd init -y --silent
npm.cmd install @napi-rs/canvas ws --no-audit --no-fund   # canvas ~10MB 预编译，渲染主力
```

Windows 字体（`GlobalFonts.registerFromPath`）：
`C:/Windows/Fonts/msyhbd.ttc`（黑体加粗，中文）、`ariblk.ttf`（西文粗体）、`consola.ttf`（等宽代码流）。

## 2. 五步流水线

```
① 文案分句 → ② TTS 实测时长 → ③ timeline.json → ④ 渲染 450 帧 + 合成音频 → ⑤ 封装 + QC
```

### 步① 文案分句（决定成败）
把口播稿切成 8–12 个**自然短语**，每段 = 一次 TTS + 一条字幕（长句再按标点拆 `subs`）。
写进 `scripts/gen_cues.mjs` 顶部的 `CUES`，格式：

```js
{ id:'c4', text:'理解目标、拆步骤、调工具、看结果、再决策，', subs:['理解目标','拆步骤','调工具','看结果','再决策'] }
```
`subs` 会按字数权重在实测时长内均分 → 五个术语各自精确卡点。

### 步② TTS
```powershell
cd <工程目录>; node scripts/gen_cues.mjs     # 输出 build/cues/*.wav + cues.json（含每段时长）
```
见 §5 选型与降级。**必须打印总时长**，据此决定语速。

### 步③ 时间轴（唯一真源）
```powershell
node scripts/audio.mjs     # 自动算语速/排期 → build/mix.wav + build/timeline.json
```
`audio.mjs` 顶部三个旋钮：`TARGET_END`（口播最晚结束，默认 14.3）、`GAP`（句间停顿 0.12）、`PITCH`（男声变调 0.72）。
输出 `timeline.json.cues[cX] = {start,end,subs:[{text,start,end}]}`。

**渲染代码里所有动画时刻都从这里抄**（或直接 `import`），不要凭感觉写 4.4 / 5.2。

### 步④ 渲染 + 音频
```powershell
node scripts/render_example.mjs --png 5.5 build/p.png   # 单帧预览，改稿靠它（每次 1s）
node scripts/render_example.mjs                          # 450 帧 → build/video_silent.mp4（约 25s）
ffmpeg -y -i build/video_silent.mp4 -i build/mix.wav -c:v copy -c:a aac -b:a 192k `
  -movflags +faststart -shortest "out/<标题>_15s_1080x1920.mp4"
```

### 步⑤ QC（必须做，别跳到交付）
```powershell
# 抽 12 帧拼图，一眼看穿空镜/撞字
ffmpeg -y -i out/final.mp4 -vf "select='eq(n\,19)+eq(n\,99)+eq(n\,160)+eq(n\,265)+eq(n\,300)+eq(n\,375)+eq(n\,440)',scale=340:-1,tile=4x2" -frames:v 1 -vsync 0 qc.png
# 定点对时：术语出现的那一帧，字幕/中央大字/高亮必须同一个词
ffmpeg -y -ss 5.9 -i out/final.mp4 -frames:v 1 qc_sync.png
# 响度
ffmpeg -hide_banner -i out/final.mp4 -af ebur128=peak=true -f null - 2>&1 | Select-String "I:|Peak:"
```
一键版：`node scripts/qc.mjs "out/<标题>_15s_1080x1920.mp4"`（规格 + 响度 + 拼图 + 对时抽帧，产物在 qc/）。

清单见 `references/qc-checklist.md`。

## 3. 分镜设计规范（照抄这套骨架）

**三幕**：0–3 强钩子 / 3–12 信息主体 / 12–15 定格金句。

- **钩子**：左右分屏对比 + 大字砸屏（scale 1.5→1.0 `easeOutBack` 0.3s）+ 冲击波环 + 重鼓。
- **主体**：一个"注意力容器"占中段（环形轨道 / 流水线 / 网格），每 1.5–2s 推进一格；底部固定"解释条 + 五格传送带"，把专业词翻译成一句人话（信息密度优先）。
- **收尾**：图标收缩定格 + 呼吸辉光 + 金句两行 + 对比药丸 + 一句公式（`Agent = 决策 + 执行`）。

**版式（1080×1920 安全区）**
| 区域 | y | 内容 |
|---|---|---|
| 顶栏 | 96–180 | 系列标签 / 时长 chip |
| 主舞台 | 240–1250 | 分屏 / 环形轨道 / 对比卡 |
| 大字区 | 1300–1500 | 砸屏标题、金句 |
| 字幕 | 1650–1700 | 单行口播字幕（重点词 74px，普通 54px） |
| 底栏 | 1830–1880 | 三段式进度条 + 一行主题词 |

**节奏硬约束**：切点密度 ≥ 每 3s 一次；每次切点配套 `whoosh` + 镜头冲击（scale +0.055 指数衰减 + 上移 6px）；配色只用深蓝夜色 + `#00E5FF` 主色 + 一个警示色（红/金），保证干净。

**细节加分**：背景永远有三层运动（神经网络节点连线、代码字符流、尘埃粒子）；大字砸屏配扩散环；关键术语配发光下划线。

## 4. 渲染技术要点（@napi-rs/canvas）

- `createCanvas(1080,1920)` → `ctx` → 逐帧 `canvas.data()`（RGBA Buffer，8.3MB/帧）直接写进 `ffmpeg -f rawvideo -pix_fmt rgba`，450 帧约 25 秒。
- **写入必须有背压处理**：`if (!ff.stdin.write(buf)) await once(ff.stdin,'drain')`。
- 发光别用 `shadowBlur` 堆——预生成 256×256 径向渐变 sprite 缓存，`drawImage` 缩放（见 `render_example.mjs` 的 `glowSprite/glow`）。
- 所有随机元素用固定种子 `mulberry32` 预生成数组，保证帧间稳定（否则会闪）。
- 单帧预览模式 `--png <t>` 是改稿主力：改一版 1 秒见结果，别每次重渲全片。
- 合成顺序：背景 → 场景 → 转场闪光 → HUD → 字幕（字幕永远最上层）。

## 5. 语音选型与降级路径（实测结论，别重复踩）

1. **edge-tts（wss://speech.platform.bing.com …）**：本机/本地区返回 **403**，换 UA/Origin/Sec-MS-GEC 版本、`ws` 包、无 GEC 全部 403 → 最多试 1 次，立刻降级。
2. **百度翻译 TTS（首选，可用）**：
   ```
   https://fanyi.baidu.com/gettts?lan=zh&source=web&spd=6&text=<urlencode>
   ```
   必须：① 先 `curl -c jar.txt https://fanyi.baidu.com/` 取 cookie；② 带 `-b/-c jar` + `-e https://fanyi.baidu.com/` + 浏览器 UA；③ `spd` 最大 6（spd=8 直接返回 0 字节的 text/html，别以为是网络问题）。
3. **中文男声**：本机 SAPI 只有女声 Huihui。做法 = 女声 TTS → `rubberband=tempo=<T>:pitch=0.72`（−5.7 半音，共振峰随之下移即"男声"）→ 男声 EQ（110Hz +3.5dB、3.6kHz −3dB）+ 压缩 + 限幅。验证据 `references/pipeline.md` 的自相关脚本（比值应≈0.72，绝对基频落到 140–160Hz）。
4. 变声后务必把语速调到"快但不糊"：总语速 ≈ 6–7 字/秒，靠 `tempo` 而非 TTS 参数。

## 6. 音频（程序化生成，零版权素材）

- **取整技巧**：128 BPM → 1 小节 = 1.875s，**8 小节正好 15.000s**，鼓/贝斯/琶音全部对齐网格。
- 编排：四踩鼓 + 2/4 拍手 + 8/16 分音符 hat + 8 分贝斯 + 16 分琶音 + 长 Pad；11.25s 起 riser，**12.0s 全鼓停**，只剩 Pad + 琶音 + 叮声（对应定格金句）。
- 音效：钩子 `boom`（正弦扫频 90→34Hz）、每次切点 `whoosh`（带通噪声上行）、收尾 `ding`（1568/2349/3136Hz 泛音，指数衰减）。
- **侧链**：用口播包络（attack 0.15 / release 0.0009 双向平滑）把 BGM 压最多 −8dB，口播段 BGM 有效电平约 0.42×0.28。
- 母带：`tanh` 软削波 + 峰值归一到 0.92，目标 −12 LUFS。

## 7. 十条最贵的坑

1. `spawnSync('ffmpeg', …f32le…)` 必须 `maxBuffer: 512MB`，否则大段音频解码静默失败（我只在 c4 炸过）。
2. 等宽字体（Consolas）**没有中文**：任何中文混排一用 MONO 就是豆腐块 `▯▯▯`。中文一律 msyhbd，英文/数字才用 AB / MONO。
3. 中文字幕的黑描边 + 青色辉光不能同时开太大，会糊成"发光团"；辉光 ≤ 12、描边 9–10。
4. 层叠检查：叠加的横幅/卡片必须淡出底层的同位置 HUD，否则"循环到任务完成"会压在"再决策"上。
5. 底部三分之一最容易空：用"解释卡 + 传送带 + pips"填，别留 300px 死区。
6. 字幕高亮词只有在 token 命中时上色——把关键词表写成最长匹配（`Agent` 优先于 `A`）。
7. 时间轴别拍脑袋：分句时长差 0.3s，字幕就会差半拍，观众立刻觉得"配音不对口型"。
8. 每个切点都要有音效，否则 1.5s 的镜头切换会显得"断"。
9. 渲染随机数必须固定种子；`Math.random()` 会让每帧噪点跳变。
10. `-shortest` 别忘，否则音视频轨长度不等会被平台二次裁切。

## 8. 交付话术

给结论在前：文件名、规格、时长、体积；再用一张分镜表说明"哪一秒讲什么"；最后**主动说明局限**（例如"男声由女声变频而来，若要真人男声替换 `build/voice/*` 重跑 `audio.mjs` 即可，画面自动重对齐"）。

## 9. 目录结构（建议）

```
<工程>/
  scripts/gen_cues.mjs      # 文案 → TTS → cues.json
  scripts/audio.mjs         # 变声/语速 + BGM + 音效 + 混音 + timeline.json
  scripts/render.mjs        # 逐帧渲染（从 render_example.mjs 复制后改 scene1/2/3）
  scripts/qc.mjs            # 交付自检：规格/响度/拼图/对时
  build/cues/  build/voice/ build/timeline.json  build/mix.wav  build/video_silent.mp4
  out/<标题>_15s_1080x1920.mp4
```

参考实现：`scripts/render_example.mjs`（"Agent 是什么"完整三幕，含全部绘制原语，可直接跑）。
