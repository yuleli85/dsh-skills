---
name: wechat-article-showcase
description: "一键把微信公众号文章变成内容展示网页：批量下载文章内全部图片（正文/封面/头像、原图、含 JS 转义正文的兜底解析），OCR 提取每张图的信息，再生成一个自包含、精美的画廊+分类内容网页。当用户给出 mp.weixin.qq.com 链接，要求「提取所有图片和文字」「做成网页」「生成展示页」「做成技能」时使用。"
description_zh: "微信文章全图提取 + 信息提取 + 精美内容网页生成（可复用技能）"
description_en: "Extract all WeChat article images & text, then build a polished showcase webpage"
version: 1.0.0
allowed-tools:
  - Read
  - Bash
  - Write
  - Glob
  - WebFetch
trigger: ["微信文章做成网页", "公众号图片提取网页", "提取文章所有图片和文字", "文章展示页", "wechat article showcase", "做成技能"]
---

# wechat-article-showcase：微信文章 → 全图提取 → 精美展示网页

把一篇微信公众号文章完整转成可离线打开的展示网页：下载全部原图、提取图中文字信息、生成带画廊/分类/搜索体验的自包含 HTML 页面。

## 何时使用

- 用户给出 `https://mp.weixin.qq.com/s/...` 链接，要求提取所有图片 + 图中文字，并做成网页。
- 用户要求把「图片提取 + 网页生成」这个流程做成一个可复用技能。
- 只需要图片、不需要网页时，可只用第 1 步（或退回到 `wechat-article-images` 技能）。

## 分步流程

### 第 1 步：下载全部图片

```bash
python "C:\Users\56389\.agents\skills\wechat-article-showcase\scripts\wx_pipeline.py" extract "<文章URL>" "<输出目录>"
```

- 输出目录内：`01.jpg / 02.png ...`（按出现顺序），`manifest.json`、`manifest.txt`（文件名、字节数、源 URL）。
- **关键**：本脚本同时处理两类页面：
  1. 常规页面：`#js_content` 里的 `data-src` / `src` + `og:image` 封面 + 头像；
  2. **JS 转义正文**：有些文章的正文以 `\x26`、`\"`、JS 字符串拼接形式嵌入 HTML，根本没有 `id="js_content"` 和普通 `<img>` 标签（例如只有几张图、但 HTML 有 2MB+）。本脚本会先反转义整个文档，再按正则抓取所有完整 qpic URL，因此不会漏图。
- 下载头必须带 `Referer: https://mp.weixin.qq.com/`，否则 mmbiz.qpic.cn 会拒绝。
- 抓取 HTML 用 Python urllib + `CERT_NONE`（本机 curl.exe / Invoke-WebRequest 会报 `SEC_E_NO_CREDENTIALS`）。**不要换回 curl / IWR**。
- 若 `Unique images: 0`：页面可能需登录或用了非 qpic 图床，改用浏览器（autoglm-browser-agent / wincu）查看，不要盲改正则。

### 第 2 步：提取图片中的信息

对每张下载好的图片调用 `modlens_read_image`（本会话模型可能看不了图，必须用这个桥）：

```
modlens_read_image(path="<输出目录>/03.png", prompt="Extract ALL text verbatim (OCR every word, number, label). Describe the layout and all information completely.")
```

- 多张可并行调用，一次 3–4 张。
- 按图片顺序记录每张的标题、副标题、条目名称、描述、适用人群、水印等。
- 图片为信息图/卡片列表时，整理成「类别 → {技能名, 说明}」结构，方便第 3 步生成网页。

### 第 3 步：整理成 content.json

结构如下（字段均可省略，页面会自动跳过）：

```json
{
  "title": "页面大标题",
  "subtitle": "副标题",
  "meta": ["链接", "标签", "日期"],
  "stats": [{"value": "28", "label": "张图片"}, {"value": "89", "label": "个技能"}],
  "gallery": [{"file": "01.jpg", "caption": "封面图"}, {"file": "03.png", "caption": "总览图"}],
  "sections": [
    {
      "title": "技能清单",
      "type": "categories",
      "categories": [
        {
          "title": "文档/PPT常用Skill",
          "desc": "办公资料整理与演示输出",
          "groups": [
            {"name": "文档处理", "rows": [{"name": "word-docx", "desc": "Word 文档创建、检查与编辑"}]},
            {"name": "PPT 制作", "rows": [{"name": "ppt-workflow", "desc": "内容搜索→框架设计→输出"}]}
          ],
          "audience": "行政 / 教师 / 运营"
        }
      ]
    },
    {"title": "安装步骤", "type": "steps", "steps": [{"title": "打开对话窗口", "desc": "进入 WorkBuddy"}]},
    {"title": "其他信息", "type": "table", "rows": [{"name": "项", "desc": "说明"}]}
  ],
  "footer": "页脚文字"
}
```

`gallery[].file` 必须与图片目录中的文件名一致；`build` 会自动把这些图复制到网页旁的 `images/` 子目录，页面可独立打开。

### 第 4 步：生成网页

```bash
python "C:\Users\56389\.agents\skills\wechat-article-showcase\scripts\wx_pipeline.py" build "<content.json>" "<图片目录>" "<输出.html>"
```

- 页面为**单文件自包含 HTML**（样式与脚本内嵌），唯一外部依赖是同目录 `images/` 里的图片。
- 包含：渐变 Hero、统计卡片、可点开大图的画廊、分类技能表、安装步骤、回到顶部、移动端适配。
- 生成后用浏览器打开验证（可选）：`open_application` 打开 HTML 文件，或检查 HTML 有无 `__DATA_JSON__` 残留。

## 目录结构

```
wechat-article-showcase/
├── SKILL.md
├── scripts/wx_pipeline.py      # extract + build 两个命令
└── assets/page_template.html   # 网页模板（换样式改这里）
```

## 改动提示

- 要换网页视觉风格：改 `assets/page_template.html` 里的 CSS，脚本只注入数据与图片路径。
- 图片解析正则在 `scripts/wx_pipeline.py` 的 `collect_urls()`：若遇到新的图床/转义形式，在这里加规则，不要在调用侧改。
- 输出乱码：控制台 GBK 时脚本已用 `sys.stdout.reconfigure(encoding='utf-8')`；文件均为 utf-8。

## 已知案例

- `https://mp.weixin.qq.com/s/4kBo2S5W46baj4INsS05gg`（《终于整理全了！WorkBuddy的120个神级Skill》）：
  正文为 JS 转义、无 `id="js_content"`，常规脚本只得 2 张；本技能抓到 **28 张**，生成工作区 `wechat_images_all/` 与展示网页。
