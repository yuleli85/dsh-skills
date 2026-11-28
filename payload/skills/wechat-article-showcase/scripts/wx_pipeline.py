#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""WeChat article -> all images -> polished showcase webpage.

Commands:
    python wx_pipeline.py extract <URL> [output_dir]
    python wx_pipeline.py build   <content.json> <images_dir> <output.html>

No third-party dependencies. Python 3.8+.
"""
import argparse
import html
import json
import os
import re
import shutil
import ssl
import sys
import urllib.request

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    ),
    "Referer": "https://mp.weixin.qq.com/",
}


def ctx():
    c = ssl.create_default_context()
    c.check_hostname = False
    c.verify_mode = ssl.CERT_NONE
    return c


def fetch(url, timeout=40):
    return urllib.request.urlopen(
        urllib.request.Request(url, headers=HEADERS), context=ctx(), timeout=timeout
    ).read()


def clean(s):
    s = html.unescape(s)
    s = s.replace("\\x26", "&").replace("\\u0026", "&")
    s = s.replace("\\/", "/").replace('\\"', '"').replace("\\'", "'")
    s = s.replace("&amp;", "&")
    return s


def image_key(u):
    m = re.search(r"qpic\.cn/([^/]+)/([^/?]+)", u)
    return m.group(2) if m else u


def original(u):
    return re.sub(r"/640\?", "/0?", u)


def extension(u):
    u = u.lower()
    if "jpeg" in u or "jpg" in u:
        return ".jpg"
    if "gif" in u:
        return ".gif"
    if "webp" in u:
        return ".webp"
    return ".png"


def collect_urls(raw):
    """Find qpic image URLs in both plain HTML and JS-escaped article bodies."""
    doc = clean(raw)
    urls = []

    # A) normal pages: data-src / src inside #js_content or anywhere
    for attr in ("data-src", "src", "data-cover"):
        for m in re.finditer(attr + r'="([^"]+qpic\.cn[^"]*)"', doc, re.I):
            urls.append(m.group(1))

    # B) og:image cover
    for pat in (
        r'<meta[^>]*property="og:image"[^>]*content="([^"]+)"',
        r'<meta[^>]*content="([^"]+)"[^>]*property="og:image"',
    ):
        m = re.search(pat, doc, re.I)
        if m:
            urls.append(m.group(1))

    # C) JS-escaped / embedded content: every full qpic URL with an image id
    pat = re.compile(
        r'https?://(?:mmbiz|mmecoa)\.qpic\.cn/[^"\'<>\s\\]+?/[^\'"<>\s\\]*?\?wx_fmt=[^"\'<>\s\\&]+',
        re.I,
    )
    urls.extend(pat.findall(doc))

    # D) fallback: any qpic URL with an id-ish path
    if not urls:
        urls.extend(re.findall(r'https?://[^"\'<>\s\\]*qpic\.cn/[^"\'<>\s\\]+', doc))

    best, order = {}, []
    for u in urls:
        u = original(u.replace("\\", "").rstrip("'\""))
        if "qpic.cn" not in u or len(u) < 40:
            continue
        k = image_key(u)
        score = 2 if re.search(r"/0(\?|$)", u) else 1
        if k not in best:
            best[k] = (score, u)
            order.append(k)
        elif score > best[k][0]:
            best[k] = (score, u)
    return [best[k][1] for k in order]


def article_title(raw):
    doc = clean(raw)
    for pat in (
        r'property="og:title"\s+content="([^"]+)"',
        r'var msg_title\s*=\s*["\'](.*?)["\']',
        r"<title>(.*?)</title>",
    ):
        m = re.search(pat, doc, re.S)
        if m and m.group(1).strip():
            return m.group(1).strip()
    return ""


def cmd_extract(args):
    out = os.path.abspath(args.output)
    os.makedirs(out, exist_ok=True)
    print("Fetching article HTML ...")
    raw = fetch(args.url).decode("utf-8", "ignore")
    print("HTML length:", len(raw))
    title = article_title(raw)
    urls = collect_urls(raw)
    print("Title:", title)
    print("Unique images:", len(urls))
    if not urls:
        print("ERROR: no images found. Try the browser fallback.")
        return 2

    rows = []
    for i, u in enumerate(urls, 1):
        name = "%02d%s" % (i, extension(u))
        path = os.path.join(out, name)
        try:
            data = fetch(u)
            with open(path, "wb") as f:
                f.write(data)
            status, size = "OK", len(data)
        except Exception as e:
            status, size = "ERR " + str(e), 0
        rows.append({"file": name, "size": size, "status": status, "url": u})
        print("  [%02d] %-9s %9d  %s" % (i, name, size, status))

    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump({"title": title, "sourceUrl": args.url, "images": rows}, f, ensure_ascii=False, indent=2)
    with open(os.path.join(out, "manifest.txt"), "w", encoding="utf-8") as f:
        for r in rows:
            f.write("%s\t%d\t%s\t%s\n" % (r["file"], r["size"], r["status"], r["url"]))
    print("Done: %d/%d -> %s" % (sum(r["status"] == "OK" for r in rows), len(rows), out))
    return 0


def cmd_build(args):
    content_path = os.path.abspath(args.content)
    images_dir = os.path.abspath(args.images)
    output = os.path.abspath(args.output)
    with open(content_path, encoding="utf-8") as f:
        data = json.load(f)

    # copy referenced images into the page folder so the page is portable
    dest_img = os.path.join(os.path.dirname(output), "images")
    os.makedirs(dest_img, exist_ok=True)
    used = []
    def collect(sec):
        if isinstance(sec, dict):
            # gallery entries are {"file": "01.jpg", "caption": ...}
            if "file" in sec and isinstance(sec["file"], str):
                used.append(sec["file"])
            for k, v in sec.items():
                if k in ("images", "image") and isinstance(v, list):
                    used.extend([x if isinstance(x, str) else x.get("file", "") for x in v])
                elif isinstance(v, (dict, list)):
                    collect(v)
        elif isinstance(sec, list):
            for v in sec:
                collect(v)
    collect(data)
    for name in sorted(set(used)):
        src = os.path.join(images_dir, name)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(dest_img, name))

    tpl_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                            "assets", "page_template.html")
    with open(tpl_path, encoding="utf-8") as f:
        tpl = f.read()

    blob = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    page = tpl.replace("__PAGE_TITLE__", html.escape(data.get("title", "图片内容展示")))
    page = page.replace("__DATA_JSON__", blob)
    with open(output, "w", encoding="utf-8") as f:
        f.write(page)
    print("Page written:", output)
    print("Images copied:", len(set(used)), "->", dest_img)
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("extract", help="download all images from a WeChat article")
    e.add_argument("url")
    e.add_argument("output", nargs="?", default="wechat_images")
    b = sub.add_parser("build", help="build the showcase webpage")
    b.add_argument("content", help="content.json")
    b.add_argument("images", help="directory with downloaded images")
    b.add_argument("output", help="output html path")
    args = p.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    sys.exit(cmd_extract(args) if args.cmd == "extract" else cmd_build(args))


if __name__ == "__main__":
    main()
