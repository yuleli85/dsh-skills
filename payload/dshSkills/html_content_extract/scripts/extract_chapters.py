#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Extract selected chapters from a section-based HTML document.

Keeps the original file's head/CSS/cover untouched, deletes the unwanted
<section> blocks in the DOM, optionally renumbers chapters (第 N 章) and
their second-level subsection numbers (e.g. span.num "4.1" -> "2.1"),
then verifies the result by re-parsing it.

A chapter may span several <section> elements (e.g. "04 · 算法内核",
"04 · 算法内核（续）", "04 · 实现"); sections are grouped by their printed
chapter number. Any section whose <h2> does not start with a number is a
hard error: stop and inspect the document structure instead of guessing.

Usage:
  python3 extract_chapters.py --src in.html --keep 0,4,9 --out out.html [--renumber]
"""
import argparse, re, sys
from lxml import html as lh, etree

# 正文里对子节的交叉引用，例如「把 4.2 的结论正面化」「就在 4.2 节」「照 4.8 节」
XREF_RE = re.compile(r'(?<![\d.])(?P<ch>\d+)\.(?P<sub>\d{1,2})(?![\d])')


def normalize_newlines(root):
    """lxml 解析 HTML 时会把源文件的 \\r 留在文本节点里，序列化后变成 \\r\\r\\n。
    统一折成 \\n，写盘时再按源文件的 CRLF 习惯还原。"""
    for el in root.iter():
        if el.text:
            el.text = el.text.replace('\r\n', '\n').replace('\r', '\n')
        if el.tail:
            el.tail = el.tail.replace('\r\n', '\n').replace('\r', '\n')


def subsection_nums(sections, chapter_nums):
    """收集每个保留章节实际存在的子节号（如 4.1、4.2…），作为交叉引用重映射的白名单。"""
    have = {}
    for num in chapter_nums:
        subs = set()
        for sec in sections:
            for el in sec.iter():
                txt = (el.text or '').strip()
                if el.get('class') and 'num' in (el.get('class') or ''):
                    m = re.fullmatch(rf'{num}\.(\d{{1,2}})', txt)
                    if m:
                        subs.add(m.group(1))
        have[num] = subs
    return have


def remap_xrefs(root, num_map, subs_by_chapter):
    """把正文里的子节交叉引用从旧章节号改成新章节号。
    只改真正存在的子节号、且不在 <pre>/<code> 代码块内的文本，避免误伤数字。"""
    if not num_map:
        return 0
    changed = 0
    for el in root.iter():
        if el.tag in ('pre', 'code', 'style', 'script'):
            continue
        # 标题和 <span class="num"> 里的编号已经由重编号逻辑改过，
        # 再跑一遍会把新编号当成旧编号二次改写，必须跳过。
        cls = el.get('class') or ''
        if el.tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6') or 'num' in cls.split():
            continue
        for attr in ('text', 'tail'):
            s = getattr(el, attr)
            if not s or '.' not in s:
                continue

            def sub(m):
                nonlocal changed
                old = int(m.group('ch'))
                if old not in num_map:
                    return m.group(0)
                if m.group('sub') not in subs_by_chapter.get(old, set()):
                    return m.group(0)
                changed += 1
                return f'{num_map[old]}.{m.group("sub")}'

            new = XREF_RE.sub(sub, s)
            if new != s:
                setattr(el, attr, new)
    return changed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True)
    ap.add_argument('--keep', required=True, help='original chapter numbers, e.g. 0,4,9')
    ap.add_argument('--out', required=True)
    ap.add_argument('--renumber', action='store_true',
                    help='renumber kept chapters to 第 1/2/3 章 and remap subsection numbers')
    args = ap.parse_args()

    keep = [int(t) for t in args.keep.split(',') if t.strip() != '']
    tree = lh.parse(args.src)
    root = tree.getroot()
    body = root.find('body')
    container = body.find('div') if body is not None and body.find('div') is not None else body
    sections = list(container.iter('section'))
    if not sections:
        sys.exit('No <section> chapters found; inspect the document structure first.')

    # group sections by printed chapter number
    # 支持两种排版：
    #   1) "04 · 算法内核"        —— 原脚本格式
    #   2) "第 4 章 · 算法内核"    —— 中文文档常见格式
    CHAPTER_RE = re.compile(
        r'(?:第\s*(?P<cn>\d+)\s*章\s*[·:：\-—]?\s*(?P<ct>.*)'
        r'|(?P<n>\d+)\s*·\s*(?P<t>.*))'
    )
    chapters = {}
    for sec in sections:
        h2 = sec.find('.//h2')
        if h2 is None:
            sys.exit('A <section> has no <h2>; inspect the document structure first.')
        title = ' '.join(h2.text_content().split())
        m = CHAPTER_RE.match(title)
        if not m:
            sys.exit(f'Unparseable chapter heading: {title!r}; inspect the structure first.')
        num = int(m.group('cn')) if m.group('cn') else int(m.group('n'))
        name = (m.group('ct') if m.group('cn') else m.group('t')) or ''
        chapters.setdefault(num, []).append((sec, h2, name.strip()))
        h2_is_cn_style = bool(m.group('cn'))
        chapters.setdefault('_style', {})[num] = h2_is_cn_style

    style_cn = chapters.pop('_style', {})

    missing = [n for n in keep if n not in chapters]
    if missing:
        sys.exit(f'Chapters not found in document: {missing}; available: {sorted(chapters)}')

    # 记录每个被保留章节里真实存在的子节号，供交叉引用重映射判定
    all_secs = [s for parts in chapters.values() for s, _h2, _t in parts]
    subs_map = subsection_nums(all_secs, list(chapters.keys()))

    # delete sections of chapters not kept
    for num, parts in chapters.items():
        if num not in keep:
            for sec, _h2, _t in parts:
                sec.getparent().remove(sec)

    # renumber in the order the user listed the chapters
    num_map = {}
    if args.renumber:
        for new_idx, old_num in enumerate(keep, start=1):
            num_map[old_num] = new_idx
            for sec, h2, title in chapters[old_num]:
                # h2 里可能有子元素承载文本（如 <h2><span>04</span> · 标题</h2>），
                # 直接写 h2.text 会丢掉子元素，所以统一写整段文本。
                for ch in list(h2):
                    h2.remove(ch)
                h2.text = f'第 {new_idx} 章 · {title}'
                if old_num != new_idx:
                    for el in sec.iter():
                        # 只认真正的节号载体：<span class="num">4.1</span> 或 h3/h4 开头的编号。
                        # 早先这里用 re.fullmatch 匹配任意元素的 text，会把表格里
                        # 「4.2279」「2.5210」这类数值当成节号改掉（数值被静默篡改），
                        # 所以必须限定到 num 类元素。
                        cls = (el.get('class') or '').split()
                        is_num_span = 'num' in cls
                        if is_num_span and el.text and re.fullmatch(rf'{old_num}\.\d+', el.text.strip()):
                            el.text = f'{new_idx}.' + el.text.strip().split('.', 1)[1]
                        elif el.tag in ('h3', 'h4') and el.text:
                            hm = re.match(rf'{old_num}\.(\d{{1,2}})(?!\d)(.*)$', el.text.strip(), re.S)
                            if hm:
                                el.text = f'{new_idx}.{hm.group(1)}{hm.group(2)}'

    # 正文里的子节交叉引用（「把 4.2 的结论正面化」）也要跟着改，
    # 否则正文会指向不存在的旧编号。
    xref_changed = remap_xrefs(root, num_map, subs_map)

    normalize_newlines(root)

    out_html = etree.tostring(tree, method='html', encoding='unicode')
    # lxml 在 method='html' 下可能已自带 DOCTYPE，避免重复写
    if out_html.lstrip().lower().startswith('<!doctype'):
        payload = out_html
    else:
        payload = '<!DOCTYPE html>\n' + out_html
    # 还原源文件的换行风格：源用 CRLF 就写 CRLF，避免整份文件变成 LF
    src_nl = '\r\n' if b'\r\n' in open(args.src, 'rb').read(4096) else '\n'
    with open(args.out, 'w', encoding='utf-8', newline=src_nl) as f:
        f.write(payload)

    # verify by re-parsing
    expected = sum(len(chapters[n]) for n in keep)
    t2 = lh.parse(args.out)
    c2 = t2.getroot().find('body')
    cont2 = c2.find('div') if c2.find('div') is not None else c2
    kept_secs = list(cont2.iter('section'))
    print(f'kept {len(kept_secs)} sections (expected {expected}):')
    for sec in kept_secs:
        h2 = sec.find('.//h2')
        print(' ', ' '.join(h2.text_content().split()))
        for h3 in sec.iter('h3'):
            print('    ', ' '.join(h3.text_content().split()))
    if len(kept_secs) != expected:
        sys.exit('VERIFY FAILED: section count mismatch')
    if xref_changed:
        print(f'remapped {xref_changed} subsection cross-reference(s) in body text')
    print('verify OK ->', args.out)

if __name__ == '__main__':
    main()
