---
name: wechat-article-images
description: "从微信公众号文章（mp.weixin.qq.com）中批量提取并下载全部图片：正文图片、封面图（og:image）、作者头像。自动把 /640 缩略图升级为 /0 原图、按图片 ID 去重、以浏览形请求头下载，输出到 wechat_images 文件夹并生成 manifest.txt。当用户要求保存、下载、提取某个微信文章链接里的所有图片/配图/海报时使用。"
description_zh: "微信公众号文章全部图片批量下载（正文/封面/头像，原图去重）"
description_en: "Download all images from a WeChat Official Account article (body, cover, avatar) at original size"
version: 1.0.0
allowed-tools:
  - Read
  - Bash
  - Write
  - Glob
trigger: ["公众号图片", "微信文章图片", "下载文章配图", "保存公众号海报", "mp.weixin.qq.com 图片", "提取微信图片", "wechat images"]
---

# wechat-article-images：微信公众号文章图片批量下载

一条命令把微信公众号文章里的**所有图片**（正文配图 + 封面 + 作者头像）以**原始尺寸**下载到本地。纯 Python 标准库，无第三方依赖。

## 何时使用

- 用户给出一个 `https://mp.weixin.qq.com/s/...` 链接，要求「保存所有图片」「下载配图/海报/插图」「提取文章图片」。
- 需要原图而不是网页里的 640px 缩略图时。

## 使用方法

```bash
python "<skill目录>/scripts/download_images.py" "<文章URL>" [输出目录]
```

- `<文章URL>`：`mp.weixin.qq.com/s/...` 链接。
- `[输出目录]`：可选，默认 `wechat_images`（相对当前工作目录）。脚本会解析为绝对路径并自动创建。

示例：

```bash
python "C:\Users\56389\.agents\skills\wechat-article-images\scripts\download_images.py" "https://mp.weixin.qq.com/s/ofVFeQYUPSfPO1KwN6_ocg"
```

## 输出

- 输出目录内：`01.<ext>`、`02.<ext>` …… 按文章中出现顺序编号（`.png` / `.jpg` / `.gif` / `.webp`，依 URL 中的 `wx_fmt` 判断）。
- `manifest.txt`：每张图的 文件名、字节数、状态、源 URL，便于追溯。

## 脚本做了什么 / 关键实现要点（改动前必读）

1. **抓取 HTML 用 Python urllib + `CERT_NONE`**：本机（Windows）上 `curl.exe` 与 `Invoke-WebRequest` 访问 mp.weixin.qq.com 会报 `schannel: AcquireCredentialsHandle failed: SEC_E_NO_CREDENTIALS` / 「基础连接已经关闭」，而 Python urllib 关闭证书校验后可以正常拿到 3MB+ 的完整 HTML。**不要换回 curl / IWR**。
2. **图片来源三处**：
   - 正文 `#js_content` 区域内所有 `<img>` 的 `data-src` / `src`（`data-src` 才是真实地址，`src` 常为空）；
   - `<meta property="og:image">` 的封面图；
   - 正文里 `jump_author_avatar` 等作者头像 src。
3. **原图升级**：`data-src` 里是 `/640?wx_fmt=...` 缩略图，替换成 `/0?wx_fmt=...` 即为原图（通常 750px 宽、1MB+）。
4. **去重**：HTML 里同一张图会以转义形态（ `\x26`、`&amp;`、JS 字符串拼接）出现多次；按 URL 路径中的 `mmbiz_xxx/<图片ID>` 作为唯一键，原图版本优先。
5. **下载头**：必须带 `Referer: https://mp.weixin.qq.com/`，否则 mmbiz.qpic.cn 可能拒绝。

## 常见坑

- 输出乱码：控制台是 GBK，Python 写文件时已用 `utf-8`；文件名含中文时 `print` 可能显示乱码，但磁盘上的文件名是正确的，用 `Glob`/资源管理器核对即可。
- 若某篇文章 `Found 0 images`：可能是需要登录/被风控拦截的页面，或文章用了非 qpic 图床；此时改用浏览器（autoglm-browser-agent / wincu）打开页面观察，不要盲目改脚本正则。
- 正文图片数量以脚本报数为准；封面与头像属于文章页面自带图片，如用户只要正文配图，可自行从结果中剔除 `manifest.txt` 中对应 og:image / avatar 的两张。

## 后续可选动作

下载后若需要识别/总结图片内容，用 `modlens_read_image` 逐张读取本地路径（本会话模型可能不支持直接 `read_image`）。
