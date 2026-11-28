#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Download every image from a WeChat Official Account article (mp.weixin.qq.com).

Usage:
    python download_images.py <article_url> [output_dir]

Defaults:
    output_dir = ./wechat_images  (relative to current working directory)

What it does:
  1. Fetch the article HTML with Python urllib (TLS verification disabled — on
     some Windows hosts curl/Invoke-WebRequest fail with schannel credential
     errors, but urllib with CERT_NONE works).
  2. Extract article-body images from data-src / src attributes inside the
     #js_content region, plus the cover from og:image, plus the author avatar.
  3. Upgrade thumbnail URLs (/640?...) to original size (/0?...).
  4. De-duplicate by underlying image id, preferring the original-size copy.
  5. Download every unique image with browser-like headers (Referer required
     by mmbiz.qpic.cn), name them 01..NN by document order, and report sizes.

No third-party dependencies — standard library only.
"""
import os
import re
import sys
import html
import ssl
import urllib.request


HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    ),
    "Referer": "https://mp.weixin.qq.com/",
}


def make_ctx():
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def fetch(url, ctx, timeout=30):
    req = urllib.request.Request(url, headers=HEADERS)
    return urllib.request.urlopen(req, context=ctx, timeout=timeout).read()


def clean_url(u):
    """Normalize an mmbiz URL: unescape, fix protocol, drop trailing junk."""
    u = html.unescape(u)
    u = u.replace("\\x26", "&").replace("\\u0026", "&")
    u = u.replace("\\/", "/").replace('\\"', "")
    u = u.rstrip("\\").strip()
    if u.startswith("//"):
        u = "https:" + u
    if u.startswith("http://"):
        u = "https://" + u[7:]
    # query junk sometimes captured from JS string concat
    u = re.split(r"['\"\\]", u)[0]
    return u


def image_id(u):
    """The stable part of a qpic URL is the long id after qpic.cn/<type>/.

    URL shape: https://mmbiz.qpic.cn/mmbiz_png/<LONG_ID>/640?wx_fmt=png
    NOTE: must anchor on qpic.cn/ — a naive /mmbiz.../ match would capture the
    hostname 'mmbiz.qpic.cn' itself and collapse every image into one key.
    """
    m = re.search(r"qpic\.cn/([^/]+)/([^/?]+)", u)
    return (m.group(1), m.group(2)) if m else (u, "")


def original_size(u):
    """Upgrade the 640px thumbnail to the full-resolution /0 endpoint."""
    return re.sub(r"/640\?", "/0?", u)


def extract_image_urls(doc):
    urls = []

    # 1) Article body: data-src / src of every img inside #js_content
    start = doc.find('id="js_content"')
    region = doc[start:] if start >= 0 else doc
    # limit to the content section to avoid unrelated page chrome
    end = region.find("id=\"js_to_author_area\"")
    if end > 0:
        region = region[:end]

    for attr in ("data-src", "src"):
        for m in re.finditer(attr + r'="([^"]+qpic\.cn[^"]*)"', region, re.I):
            u = clean_url(m.group(1))
            if "qpic.cn" in u:
                urls.append(u)

    # 2) Cover image from og:image meta tag
    for pat in (
        r'<meta[^>]*property="og:image"[^>]*content="([^"]+)"',
        r'<meta[^>]*content="([^"]+)"[^>]*property="og:image"',
    ):
        m = re.search(pat, doc, re.I)
        if m:
            u = clean_url(m.group(1))
            if "qpic.cn" in u:
                urls.append(u)

    # 3) Author avatar (jump_author_avatar / headimg) anywhere in the doc
    for m in re.finditer(
        r'(?:src|data-cover)="([^"]*qpic\.cn[^"]*)"', doc, re.I
    ):
        u = clean_url(m.group(1))
        if "qpic.cn" in u:
            urls.append(u)

    # De-duplicate: original-size copies win over /640 thumbnails.
    best = {}
    order = []
    for u in urls:
        u = original_size(u)  # /640 -> /0 for full resolution
        key = image_id(u)
        score = 2 if re.search(r"/0(\?|$)", u) else 1
        if key not in best:
            best[key] = (score, u)
            order.append(key)
        elif score > best[key][0]:
            best[key] = (score, u)

    return [best[k][1] for k in order]


def extension_for(u):
    u = u.lower()
    if "jpeg" in u or "jpg" in u:
        return ".jpg"
    if "gif" in u:
        return ".gif"
    if "webp" in u:
        return ".webp"
    return ".png"


def main():
    if len(sys.argv) < 2:
        print("Usage: python download_images.py <article_url> [output_dir]")
        sys.exit(1)

    article_url = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "wechat_images"
    out_dir = os.path.abspath(out_dir)
    os.makedirs(out_dir, exist_ok=True)

    ctx = make_ctx()
    print("Fetching article HTML ...")
    doc = fetch(article_url, ctx).decode("utf-8", "ignore")
    print("HTML length:", len(doc))

    urls = extract_image_urls(doc)
    if not urls:
        print("WARNING: no images found. The article may require login or use a different image host.")
        sys.exit(2)

    print("Found", len(urls), "unique images")

    results = []
    for i, u in enumerate(urls, 1):
        ext = extension_for(u)
        name = "%02d%s" % (i, ext)
        path = os.path.join(out_dir, name)
        try:
            data = fetch(u, ctx)
            with open(path, "wb") as f:
                f.write(data)
            results.append((name, len(data), "OK", u))
            print("  [%02d] %s  %d bytes" % (i, name, len(data)))
        except Exception as e:
            results.append((name, 0, "ERR %s" % e, u))
            print("  [%02d] ERROR: %s" % (i, e))

    ok = sum(1 for r in results if r[2] == "OK")
    print("\nDone: %d/%d saved to %s" % (ok, len(urls), out_dir))
    # write manifest next to images for reference
    manifest = os.path.join(out_dir, "manifest.txt")
    with open(manifest, "w", encoding="utf-8") as f:
        for name, size, status, u in results:
            f.write("%s\t%d\t%s\t%s\n" % (name, size, status, u))
    print("Manifest:", manifest)


if __name__ == "__main__":
    main()
