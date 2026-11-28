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

    # delete sections of chapters not kept
    for num, parts in chapters.items():
        if num not in keep:
            for sec, _h2, _t in parts:
                sec.getparent().remove(sec)

    # renumber in the order the user listed the chapters
    if args.renumber:
        for new_idx, old_num in enumerate(keep, start=1):
            for sec, h2, title in chapters[old_num]:
                # h2 里可能有子元素承载文本（如 <h2><span>04</span> · 标题</h2>），
                # 直接写 h2.text 会丢掉子元素，所以统一写整段文本。
                for ch in list(h2):
                    h2.remove(ch)
                h2.text = f'第 {new_idx} 章 · {title}'
                if old_num != new_idx:
                    for el in sec.iter():
                        if el.text and re.fullmatch(rf'{old_num}\.\d+', el.text.strip()):
                            el.text = f'{new_idx}.' + el.text.strip().split('.', 1)[1]
                        elif el.tag in ('h3', 'h4') and el.text and el.text.strip().startswith(f'{old_num}.'):
                            el.text = f'{new_idx}.' + el.text.strip().split('.', 1)[1]

    out_html = etree.tostring(tree, method='html', encoding='unicode')
    # lxml 在 method='html' 下可能已自带 DOCTYPE，避免重复写
    if out_html.lstrip().lower().startswith('<!doctype'):
        payload = out_html
    else:
        payload = '<!DOCTYPE html>\n' + out_html
    with open(args.out, 'w', encoding='utf-8') as f:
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
    print('verify OK ->', args.out)

if __name__ == '__main__':
    main()
